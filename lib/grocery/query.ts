export type Unit = 'g' | 'ml' | 'pc';
export type Quantity = { value: number; unit: Unit };
export type GroceryFilters = Record<string, string | number | boolean>;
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
function numberValue(raw: string) {
  return raw.trim().split(/\s+/).reduce((sum,part)=> {
    if (part.includes('/')) { const [n,d]=part.split('/').map(Number); return sum+n/d; }
    return sum+Number(part);
  },0);
}

// Browse: explicit quantity is a preferred pack, not a hard filter. Lists: quantity is a fulfillment target.
export function parseGroceryQuery(raw: string, mode: 'browse' | 'list' = 'browse'): ParsedGroceryQuery {
  const original = raw.trim();
  const filters: GroceryFilters = {};
  if (original.length > 200) return { original, text:'', filters, error:'Search must be at most 200 characters.' };
  let text = original.toLowerCase().replace(/([\d])([½¼¾])/g,'$1 $2')
    .replace(/½/g,'1/2').replace(/¼/g,'1/4').replace(/¾/g,'3/4')
    .replace(/\bhalf\b/g,'1/2').replace(/\b(?:a|one)\s+dozen\b/g,'1 dozen').replace(/^dozen(?=\s|$)/g,'1 dozen');
  const budget = text.match(/\b(?:under|below|up to|max(?:imum)?)\s*(?:aed\s*)?(\d+(?:\.\d+)?)\s*(?:aed\b)?/i);
  if (budget) {
    const n=Number(budget[1]);
    if (!Number.isFinite(n)||n<=0) return {original,text:'',filters,error:'Enter a positive budget.'};
    filters.max_price=n; text=text.replace(budget[0],' ');
  }
  let quantity: Quantity | undefined;
  let packCount: number | undefined;
  let packQuantity: Quantity | undefined;
  if (/(?:^|\s)-\d/.test(text)) return {original,text:'',filters,error:'Quantity must be positive.'};
  const m = text.match(quantityPattern);
  if (m) {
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
  if (/\borganic\b/.test(text) && !/\b(?:non[ -]organic|not organic)\b/.test(text)) {
    filters.organic_required=true; text=text.replace(/\borganic(?:\s+only)?\b/g,' ').replace(/\bonly\s*$/,' ');
  }
  // Explicit verified form constraints; never strip "fresh" from a potential brand name.
  for (const form of ['frozen','dried','canned']) {
    if(new RegExp(`\\b${form}\\b`).test(text)) { filters.required_form=form; break; }
  }
  const normalized=normalizeText(text);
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
  if(parsed.filters.organic_required) parts.unshift('organic');
  if(parsed.filters.preferred_pack_pattern) parts.push(String(parsed.filters.preferred_pack_pattern));
  else if(parsed.packQuantity && parsed.packCount) parts.push(`${parsed.packCount} x ${parsed.packQuantity.value}${parsed.packQuantity.unit}`);
  else if(parsed.quantity) parts.push(`${parsed.quantity.value}${parsed.quantity.unit}`);
  else if(parsed.packCount) parts.push(`${parsed.packCount} packs`);
  if(parsed.filters.max_price) parts.push(`under AED ${parsed.filters.max_price}`);
  return parts.join(' ');
}
