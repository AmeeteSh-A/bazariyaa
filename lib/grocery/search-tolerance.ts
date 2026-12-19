import {normalizeText,groceryWord,correctedDisplay,type ParsedGroceryQuery} from './query';
import type {BrowseRow} from './navigation';
import type {GroupedRow} from './grouped-shape';
import {exactOfferPack} from './comparison';
import {groceryHref,type Suggestion} from './discovery';

const dictionaries=new WeakMap<BrowseRow[],{vocabulary:Set<string>;splits:Map<string,Set<string>>;reverseSplits:Map<string,Set<string>>}>();
function spacingDictionary(rows:BrowseRow[]){
 const cached=dictionaries.get(rows);if(cached)return cached;
 const vocabulary=new Set<string>(),splits=new Map<string,Set<string>>(),reverseSplits=new Map<string,Set<string>>();
 for(const row of rows)for(const label of [row.family,row.variant]){
  const terms=normalizeText(label||'').split(' ').filter(Boolean);
  for(let i=0;i<terms.length;i++){
   if(/^[\p{L}]+$/u.test(terms[i]))vocabulary.add(terms[i]);
   for(let n=2;n<=4&&i+n<=terms.length;n++){
    const part=terms.slice(i,i+n);if(!part.every(w=>/^[\p{L}]+$/u.test(w)))continue;
    const key=part.join('');if(key.length<5)continue;
    const phrase=part.join(' ');
    const variants=splits.get(key)||new Set<string>();variants.add(phrase);splits.set(key,variants);
    
    const reverse=[...part].reverse().join('');
    const alternatives=reverseSplits.get(reverse)||new Set<string>();
    alternatives.add(phrase);reverseSplits.set(reverse,alternatives);
   }
  }
 }
 const dictionary={vocabulary,splits,reverseSplits};dictionaries.set(rows,dictionary);return dictionary;
}
export function spacingCandidates(query:string,rows:BrowseRow[]):string[]{
 const words=normalizeText(query).split(' ').filter(Boolean);
 if(!words.length||words.length>12)return [];
 const {vocabulary,splits,reverseSplits}=spacingDictionary(rows);
 const candidates=new Set<string>();
 const rewritten=words.map(w=>{
  const options=splits.get(w)||reverseSplits.get(w);
  if(!options?.size)return w;
  const signatures=new Set([...options].map(phrase=>phrase.split(' ').sort().join(' ')));
  return signatures.size===1?[...options][0]:w;
 }).join(' ');
 if(rewritten!==words.join(' '))candidates.add(rewritten);
 for(let i=0;i<words.length;i++)for(let n=2;n<=4&&i+n<=words.length;n++){
  const joined=words.slice(i,i+n).join('');
  if(joined.length>=5&&vocabulary.has(joined))candidates.add([...words.slice(0,i),joined,...words.slice(i+n)].join(' '));
  const reversed=words.slice(i,i+n).reverse().join('');
  if(reversed.length>=5&&vocabulary.has(reversed))candidates.add([...words.slice(0,i),reversed,...words.slice(i+n)].join(' '));
 }
 return [...candidates].slice(0,2);
}
function completes(query:string,title:string){
 const q=normalizeText(query).split(' ').filter(Boolean),t=normalizeText(title).split(' ').filter(Boolean);
 const used=new Set<number>();
 return q.every((w,i)=>{
  const exact=t.findIndex((x,j)=>!used.has(j)&&groceryWord(x)===groceryWord(w));
  const idx=exact>=0?exact:i===q.length-1&&w.length>=2?t.findIndex((x,j)=>!used.has(j)&&x.startsWith(w)):-1;
  if(idx<0)return false;used.add(idx);return true;
 });
}
export function completionSuggestions(query:string,parsed:ParsedGroceryQuery,groups:GroupedRow[],corrected?:string,spacing:string[]=[]):Suggestion[]{
 const text=corrected||parsed.text;
 if(!text.trim())return [];
 const ranked=groups.filter(g=>[text,...spacing].some(q=>completes(q,g.title)))
  .sort((a,b)=>normalizeText(a.title).split(' ').length-normalizeText(b.title).split(' ').length);
 const seen=new Set([normalizeText(query),normalizeText(correctedDisplay(parsed,parsed.text)||query)]);
 const suggestions:Suggestion[]=[];
 const add=(title:string,filters=parsed.filters)=>{
  const label=correctedDisplay({...parsed,filters},title);
  if(!label||seen.has(normalizeText(label)))return;
  seen.add(normalizeText(label));
  suggestions.push({id:'completion:'+normalizeText(label),label,fill:label,kind:'keyword',href:groceryHref({q:label})});
 };
 const first=ranked[0];
 if(!first)return [];
 for(const g of ranked){add(g.title);if(suggestions.length)break;}
 const chosen=ranked.find(g=>suggestions[0]?.label===correctedDisplay(parsed,g.title))||first;
 const offers=chosen.offers;
 if(!parsed.filters.preferred_quantity&&!parsed.filters.preferred_pack_pattern&&parsed.filters.quantity_min==null&&parsed.filters.quantity_max==null){
  const pack=offers.find(o=>exactOfferPack(o)&&['g','ml','pc'].includes(o.quantity_unit||'')&&Number(o.quantity_min)>0);
  if(pack)add(chosen.title,{...parsed.filters,preferred_quantity:Number(pack.quantity_min),preferred_unit:pack.quantity_unit!});
 }
 if(suggestions.length<2&&parsed.filters.max_price==null&&parsed.filters.min_price==null){
  const prices=offers.map(o=>Number(o.price)).filter(n=>Number.isFinite(n)&&n>0);
  if(prices.length)add(chosen.title,{...parsed.filters,max_price:Math.ceil(Math.min(...prices))});
 }
 if(suggestions.length<2&&!parsed.filters.retailer&&offers[0]?.retailer)
  add(chosen.title,{...parsed.filters,retailer:offers[0].retailer});
 for(const g of ranked){if(suggestions.length>=2)break;add(g.title);}
 return suggestions.slice(0,2);
}
