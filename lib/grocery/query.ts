import {parseBrowseBounds,extractBrowseOrigin,canonicalOriginFilter} from './browse-language';
import {filterValues,filterSelection} from './filter-values';
export type Unit = 'g' | 'ml' | 'pc';
export type Quantity = { value: number; unit: Unit };
export type GroceryFilters = Record<string, string | number | boolean | string[]>;
export type ParsedGroceryQuery = { text: string; filters: GroceryFilters; quantity?: Quantity; packCount?: number; packQuantity?: Quantity; original: string; error?: string };

const units: Record<string, [Unit, number]> = {
  kg:['g',1000], kgs:['g',1000], kilo:['g',1000], kilos:['g',1000], kilogram:['g',1000], kilograms:['g',1000],
  g:['g',1], gm:['g',1], gms:['g',1], grm:['g',1], gram:['g',1], grams:['g',1],
  l:['ml',1000], lt:['ml',1000], ltr:['ml',1000], liter:['ml',1000], liters:['ml',1000], litre:['ml',1000], litres:['ml',1000],
  ml:['ml',1], milliliter:['ml',1], milliliters:['ml',1], millilitre:['ml',1], millilitres:['ml',1],
  pc:['pc',1], pcs:['pc',1], piece:['pc',1], pieces:['pc',1], dozen:['pc',12], dozens:['pc',12],
};
const unitPattern = Object.keys(units).sort((a,b)=>b.length-a.length).join('|');
const numberPattern = '(?:\\d+\\s+\\d+/\\d+|\\d+/\\d+|\\d+(?:\\.\\d+)?|\\.\\d+)';
const quantityPattern = new RegExp(`(?:^|\\s)(?:(${numberPattern})\\s*[x×]\\s*)?(${numberPattern})\\s*(${unitPattern})(?=\\s|$|[,;])`, 'iu');

export function normalizeText(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/\p{M}+/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
}
/** Shared, conservative English inflection for UI/list matching only.
 * Database aliases and transliterations remain authoritative for search. */
export function groceryWord(word:string){
 if(word==='leaves')return 'leaf';
 if(word==='loaves')return 'loaf';
 if(word.length>4&&word.endsWith('ies'))return word.slice(0,-3)+'y';
 if(word.length>4&&/(?:oes|ches|shes|xes|sses|zzes)$/.test(word))return word.slice(0,-2);
 if(word.length>3&&word.endsWith('s')&&!word.endsWith('ss')&&!word.endsWith('us'))return word.slice(0,-1);
 return word;
}
type EntityKind='retailer'|'brand';
const unknownBrands=new Set(['unknown','generic','unbranded','no brand','na','n a','none','other']);
function aliases(value:string,kind:EntityKind) {
  const clean=normalizeText(value), stem=kind==='retailer'?normalizeText(value.replace(/\.(?:ae|com|net|org)(?:\.ae)?$/i,'')):clean;
  return [...new Set([clean,stem,stem.replace(/ /g,'')])].filter(Boolean);
}
export function extractEntities(raw:string,retailers:string[],brands:string[],families:string[],browse=false) {
  let text=normalizeText(raw);
  const filters:GroceryFilters={};
  const add=(kind:EntityKind,value:string)=>{filters[kind]=filterSelection([...filterValues(filters[kind]),value])!;};
  const familyNames=new Set(families.map(x=>normalizeText(x).split(' ').sort().join(' ')));
  const entries:{kind:EntityKind;value:string;alias:string}[]=[];
  for(const [kind,values] of [['retailer',retailers],['brand',brands]] as const)
    for(const value of values)if(kind!=='brand'||!unknownBrands.has(normalizeText(value)))
      for(const alias of aliases(value,kind))entries.push({kind,value,alias});
  // Prefer longer exact names, not substring matching or a speculative unknown brand.
  entries.sort((a,b)=>b.alias.replace(/ /g,'').length-a.alias.replace(/ /g,'').length||Number(b.kind==='retailer')-Number(a.kind==='retailer')||b.alias.length-a.alias.length);
  const matches=(e:{kind:EntityKind;alias:string},marker='')=>{
    const literal=e.alias.replace(/ /g,' +');
    const compact=e.kind==='retailer'&&e.alias.replace(/ /g,'').length>=4?Array.from(e.alias.replace(/ /g,'')).join(' *'):literal;
    return new RegExp(`(?:^| )${marker?marker+' +':''}(?:${literal}|${compact})(?= |$)`);
  };
  for(const marked of [...(browse?[{kind:'retailer' as const,marker:'from retailers'},{kind:'retailer' as const,marker:'from retailer'},{kind:'retailer' as const,marker:'retailers'},{kind:'brand' as const,marker:'brands'}]:[]),{kind:'retailer' as const,marker:'from'},{kind:'retailer' as const,marker:'retailer'},{kind:'brand' as const,marker:'brand'},...(browse?[{kind:'retailer' as const,marker:'sold by'},{kind:'retailer' as const,marker:'available at'},{kind:'retailer' as const,marker:'at'},{kind:'brand' as const,marker:'by'}]:[])]) {
    for(const e of entries.filter(e=>e.kind===marked.kind)){
      const pattern=matches(e,marked.marker);if(!pattern.test(text))continue;
      if(!browse&&filters[e.kind]&&filters[e.kind]!==e.value)return {text,filters,error:`Choose one ${e.kind} per search.`};
      const span=text.match(pattern)![0].trim();
      const same=entries.filter(x=>x.kind===e.kind&&span.match(matches(x,marked.marker))?.[0].trim()===span);
      if(new Set(same.map(x=>x.value.toLowerCase().trim())).size>1)return {text,filters,error:`Ambiguous ${e.kind}; use its full catalogue name.`};
      add(e.kind,e.value);text=text.replace(pattern,' ').trim().replace(/ +/g,' ');
    }
  }
  for(const e of entries){
    const pattern=matches(e);if(!pattern.test(text))continue;
    // An unmarked, unambiguous country qualifier must not become a legacy
    // retailer/brand field. Explicit brand/retailer markers were handled above.
    if(browse){
      const country=extractBrowseOrigin(text);
      if(country.origins.includes(canonicalOriginFilter(e.alias)))continue;
    }
    if(e.kind==='brand'&&(familyNames.has(e.alias.split(' ').sort().join(' '))||e.alias.length<3||['fresh','organic','green','red','gold','low fat','full fat'].includes(e.alias)))continue;
    // Ambiguous aliases are left as product terms; explicit markers can resolve retailer vs brand.
    const span=text.match(pattern)![0].trim();
    const same=entries.filter(x=>x.kind===e.kind&&span.match(matches(x))?.[0].trim()===span);
    if(new Set(same.map(x=>x.value.toLowerCase().trim())).size>1)continue;
    if(!browse&&filters[e.kind]&&filters[e.kind]!==e.value)continue;
    add(e.kind,e.value);text=text.replace(pattern,' ').trim().replace(/ +/g,' ');
  }
  return {text,filters};
}
function numberValue(raw: string) {
  return raw.trim().split(/\s+/).reduce((sum,part)=> {
    if (part.includes('/')) { const [n,d]=part.split('/').map(Number); return sum+n/d; }
    return sum+Number(part);
  },0);
}

// Browse: explicit quantity is a preferred pack, not a hard filter. Lists: quantity is a fulfillment target.
export function parseGroceryQuery(raw: string, mode: 'browse' | 'list' = 'browse', retailers: string[] = [], brands: string[] = [], families: string[] = []): ParsedGroceryQuery {
  const original = raw.trim();
  const filters: GroceryFilters = {};
  if (original.length > 200) return { original, text:'', filters, error:'Search must be at most 200 characters.' };
  let text = original.toLowerCase().replace(/([\d])([½¼¾])/g,'$1 $2')
    .replace(/½/g,'1/2').replace(/¼/g,'1/4').replace(/¾/g,'3/4')
    .replace(/\bhalf\b/g,'1/2').replace(/\b(?:a|one)\s+dozen\b/g,'1 dozen').replace(/^dozen(?=\s|$)/g,'1 dozen');
  text=text.replace(/\b\d{1,3}(?:,\d{3})+(?=\s*(?:kg|g|ml|l|pc|pcs)\b)/gi,m=>m.replace(/,/g,''));
  if(mode==='browse' && /\b(?:cheapest|lowest price|least expensive)\b/i.test(text)){filters.sort='price';text=text.replace(/\b(?:cheapest|lowest price|least expensive)\b/gi,' ');}
  if(/\b(?:non[ -]organic|not organic)\b/.test(text)&&/\borganic\b/.test(text.replace(/\b(?:non[ -]organic|not organic)\b/g,'')))return {original,text:'',filters,error:'Choose organic or non-organic, not both.'};
  if(mode==='browse'){
    const bounds=parseBrowseBounds(text);
    if(bounds.error)return {original,text:'',filters,error:bounds.error};
    text=bounds.text;Object.assign(filters,bounds.filters);if(filters.unit&&filters.sort==='price')filters.sort='unit';
  }
  // Currency-qualified amounts and explicit ceilings are equivalent anywhere in the line.
  const budgets = [...text.matchAll(/(?:\b(?:under|below|up to|max(?:imum)?)\s*(?:aed\s*)?(\d+(?:\.\d+)?)\s*(?:aed\b)?(?![\d.])|\baed\s*(\d+(?:\.\d+)?)(?![\d.])|\b(\d+(?:\.\d+)?)\s*aed\b)/gi)];
  for(const budget of budgets) {
    const n=Number(budget[1]||budget[2]||budget[3]);
    if(!Number.isFinite(n)||n<=0)return {original,text:'',filters,error:'Enter a positive budget.'};
    filters.max_price=Math.min(Number(filters.max_price??Infinity),n);
    text=text.replace(budget[0],' ');
  }
  let quantity: Quantity | undefined;
  let packCount: number | undefined;
  let packQuantity: Quantity | undefined;
  if (/(?:^|\s)-\d/.test(text)) return {original,text:'',filters,error:'Quantity must be positive.'};
  const rangePattern=new RegExp(`(?:^|\\s)(${numberPattern})\\s*(${unitPattern})?\\s*(?:[-–]|to)\\s*(${numberPattern})\\s*(${unitPattern})(?=\\s|$|[,;])`,'iu');
  const range=text.match(rangePattern);
  if(range){
    if(mode==='list')return {original,text:'',filters,error:'Specify one exact total quantity for a list item.'};
    const [u1,f1]=units[(range[2]||range[4]).toLowerCase()], [u2,f2]=units[range[4].toLowerCase()];
    const lo=numberValue(range[1])*f1,hi=numberValue(range[3])*f2;
    if(u1!==u2||!Number.isFinite(lo)||!Number.isFinite(hi)||lo<=0||hi<lo||hi>1000000||(u1==='pc'&&(!Number.isInteger(lo)||!Number.isInteger(hi))))return {original,text:'',filters,error:'Invalid quantity range.'};
    filters.quantity_min=lo;filters.quantity_max=hi;filters.quantity_unit=u1;text=text.replace(range[0],' ');
  }
  const m = text.match(quantityPattern);
  if (m) {
    if(range||filters.quantity_unit)return {original,text:'',filters,error:'Specify one quantity range or preferred pack.'};
    const [unit,factor]=units[m[3].toLowerCase()];
    const value=(m[1]?numberValue(m[1]):1)*numberValue(m[2])*factor;
    if (!Number.isFinite(value)||value<=0||value>1000000||(unit==='pc'&&!Number.isInteger(value)))
      return {original,text:'',filters,error:'Invalid or excessive quantity.'};
    quantity={value,unit};
    if (m[1]) {
      packCount=numberValue(m[1]); packQuantity={value:numberValue(m[2])*factor,unit};
      if(!Number.isSafeInteger(packCount)||packCount<1||packCount>10000) return {original,text:'',filters,error:'Invalid pack count.'};
    }
    text=text.replace(m[0],' ').replace(/^\s*of\s+/i,'');
    if (quantityPattern.test(text)) return {original,text:'',filters,error:'Specify one quantity per product.'};
    if(mode==='browse') {
      filters.preferred_quantity=value; filters.preferred_unit=unit;
      if(m[1]) filters.preferred_pack_pattern=m[0].trim().toLowerCase().replace(/×/g,'x').replace(/\s+/g,'');
    }
  }
  // Pack counts are distinct from product measurement counts. Only handle explicit packaging
  // instructions in list mode; no conversion from a box/bottle to grams or millilitres.
  if (mode==='list' && !quantity) {
    const packs=text.match(/(?:^|\s)(\d+)\s*(?:packs?|packets?|pkts?|boxes?|bottles?|pouches?|tins?|cans?)(?=\s|$)/i);
    if(packs) {
      packCount=Number(packs[1]);
      if(!Number.isSafeInteger(packCount)||packCount<1||packCount>10000) return {original,text:'',filters,error:'Invalid pack count.'};
      text=text.replace(packs[0],' ').replace(/^\s*of\s+/i,'');
    }
  }
  // Resolve only catalogue-backed names, including joined/spaced domain aliases.
  // Explicit "from" or "brand" disambiguates names that occur in both vocabularies.
  // Explicit country qualifiers take precedence over catalogue brand aliases.
  // Otherwise a legacy brand named "United States" can consume the country
  // and leave the word "from" in the product query.
  if(mode==='browse'){
    const explicitOrigin=extractBrowseOrigin(normalizeText(text),true);
    if(explicitOrigin.error)return {original,text:'',filters,error:explicitOrigin.error};
    if(explicitOrigin.origins.length){text=explicitOrigin.text;filters.origin=filterSelection(explicitOrigin.origins)!;}
  }
  const resolved=extractEntities(text,retailers,brands,families,mode==='browse');
  if(resolved.error)return {original,text:'',filters,error:resolved.error};
  text=resolved.text; Object.assign(filters,resolved.filters);
  if(mode==='browse'){
    const origin=extractBrowseOrigin(text);
    if(origin.error)return {original,text:'',filters,error:origin.error};
    text=origin.text;if(origin.origins.length)filters.origin=filterSelection([...filterValues(filters.origin),...origin.origins])!;
    if(/\b(?:in stock only|in stock|available only|available now)\b/.test(text)){filters.available_only=true;text=text.replace(/\b(?:in stock only|in stock|available only|available now)\b/g,' ');}
    if(/\b(?:include out of stock|all stock)\b/.test(text)){filters.available_only=false;text=text.replace(/\b(?:include out of stock|all stock)\b/g,' ');}
    if(/\b(?:best value|lowest unit price)\b/.test(text)){filters.sort='unit';text=text.replace(/\b(?:best value|lowest unit price)\b/g,' ');}
    if(typeof filters.min_price==='number'&&typeof filters.max_price==='number'&&filters.min_price>filters.max_price)return {original,text:'',filters,error:'Minimum price must not exceed maximum price.'};
  }
  if (/\borganic\b/.test(text) && !/\b(?:non[ -]organic|not organic)\b/.test(text)) {
    filters.organic_required=true; text=text.replace(/\borganic(?:\s+only)?\b/g,' ').replace(/\bonly\s*$/,' ');
  }
  // Explicit verified form constraints; never strip "fresh" from a potential brand name.
  for (const form of ['frozen','dried','canned']) {
    if(new RegExp(`\\b${form}\\b`).test(text)) { filters.required_form=form; break; }
  }
  const normalized=normalizeText(text).replace(mode==='browse'&&Object.keys(filters).length?/^(?:(?:and|or|with) +)+|(?: +(?:and|or|with))+$/g:/$^/g,'').trim();
  for(const phrase of ['non organic','lactose free','sugar free','gluten free','unsalted','full fat','low fat']) {
    if (` ${normalized} `.includes(` ${phrase} `)) { filters.required_phrase=phrase; break; }
  }
  if(original && !normalized && Object.keys(filters).length===0 && !quantity && !packCount) return {original,text:'',filters,error:'Enter a grocery product or filter.'};
  return { original, text:normalized, filters, quantity, packCount, packQuantity };
}

export function correctedDisplay(parsed: ParsedGroceryQuery, corrected: string | null): string | null {
  if(!corrected) return null;
  // Reconstruct constraints removed by parsing so clicking the correction cannot drop them.
  const parts=[corrected];
  if(parsed.filters.sort==='price') parts.unshift('Cheapest');
  if(parsed.filters.organic_required||parsed.filters.organic===true) parts.unshift('organic');
  if(parsed.filters.preferred_pack_pattern) parts.push(String(parsed.filters.preferred_pack_pattern));
  else if(parsed.packQuantity && parsed.packCount) parts.push(`${parsed.packCount} x ${parsed.packQuantity.value}${parsed.packQuantity.unit}`);
  else if(parsed.filters.preferred_quantity&&parsed.filters.preferred_unit)parts.push(`${parsed.filters.preferred_quantity}${parsed.filters.preferred_unit}`);
  else if(parsed.quantity) parts.push(`${parsed.quantity.value}${parsed.quantity.unit}`);
  else if(parsed.packCount) parts.push(`${parsed.packCount} packs`);
  if(parsed.filters.quantity_min&&parsed.filters.quantity_max)parts.push(`${parsed.filters.quantity_min}${parsed.filters.quantity_unit}–${parsed.filters.quantity_max}${parsed.filters.quantity_unit}`);
  else if(parsed.filters.quantity_min)parts.push(`at least ${parsed.filters.quantity_min}${parsed.filters.quantity_unit}`);
  else if(parsed.filters.quantity_max)parts.push(`up to ${parsed.filters.quantity_max}${parsed.filters.quantity_unit}`);
  if(parsed.filters.origin)parts.push(`origin ${filterValues(parsed.filters.origin).join(' or ')}`);
  if(parsed.filters.min_price!==undefined)parts.push(`at least AED ${parsed.filters.min_price}`);
  if(parsed.filters.available_only===false)parts.push('include out of stock');
  if(parsed.filters.sort==='unit')parts.unshift('lowest unit price');
  if(parsed.filters.unit)parts.push('per '+parsed.filters.unit);
  if(parsed.filters.brand)parts.push(`brand ${filterValues(parsed.filters.brand).join(' or ')}`);
  if(parsed.filters.retailer)parts.push(`from ${filterValues(parsed.filters.retailer).join(' or ')}`);
  if(parsed.filters.max_price!==undefined) parts.push(`under AED ${parsed.filters.max_price}`);
  return parts.join(' ');
}
