import {listedOrigin,listedPack,displayBrand,type ListedPack} from './retail-attributes';
import {sortedPackSizes,sortedOffers,type PreferredQuantity} from './selection';
import type {GroceryVariant,GroceryStore,GrocerySize} from '@/components/GroceryCard';
export type Facet='brand'|'country'|'size';
export type CardFilters=Record<Facet,string>;
export const allFilters:CardFilters={brand:'',country:'',size:''};
export type CardOffer={
 key:string;offer:GroceryStore;variant:GroceryVariant;size:GrocerySize;
 brand:string;country:string;pack:ListedPack;facetPack:ListedPack;values:CardFilters;
};
const canonical=(s:string)=>s.normalize('NFKC').toLowerCase().trim();
export function cardOffers(variants:GroceryVariant[]):CardOffer[]{
 const all:CardOffer[]=variants.flatMap((variant,vi)=>sortedPackSizes(variant.sizes).flatMap((size,si)=>sortedOffers(size.stores).map((offer,oi)=>{
  const source=offer.catalogOffer||offer.importedOffer;
  const fallback={title:offer.listing_title,quantity_kind:size.size_unit!=='unknown'?'exact':'unknown',quantity_min:size.size_value||null,quantity_max:size.size_value||null,quantity_unit:size.size_unit};
  const pack=listedPack(source||fallback);
  const brand=displayBrand(offer.catalogOffer?.display_brand||variant.brand||source?.brand,offer.name);
  const country=offer.catalogOffer?.filter_origin??listedOrigin({origin:offer.origin||variant.origin,source_origin:source?.source_origin,display_origin:offer.catalogOffer?.display_origin,title:offer.listing_title,brand:source?.brand||variant.brand,department:offer.catalogOffer?.department,family:offer.catalogOffer?.family},true).country??'Unspecified';
  return {key:offer.id||`${vi}:${si}:${oi}:${offer.url}`,offer,variant,size,brand,country,pack,facetPack:pack,values:{brand:canonical(brand),country:canonical(country),size:pack.key}};
 })));
 // Presentation buckets are separate from the original seller quantity.
 // Exact and approximate point packs share the same normalized tile.
 // A range belongs to ONE eligible point (nearest midpoint, then smaller
 // point); if no exact point fits, try an approximate point, otherwise
 // preserve the range as its own tile. Never manufacture an exact pack.
 const points=new Map<string,ListedPack>();
 for(const o of all){
  const p=o.pack;
  if(!p.unit||p.min==null||p.max!==p.min||!['exact','approx'].includes(p.kind))continue;
  const key=`point:${p.unit}:${p.min}`;
  const previous=points.get(key);
  if(!previous||p.kind==='exact')points.set(key,p);
 }
 const asPoint=(p:ListedPack):ListedPack=>{const key=`point:${p.unit}:${p.min}`;return {...(points.get(key)||p),key};};
 return all.map(o=>{
  const p=o.pack;let facet=p;
  if(p.min!=null&&p.max===p.min&&['exact','approx'].includes(p.kind))facet=asPoint(p);
  else if(p.kind==='range'&&p.min!=null&&p.max!=null){
   const middle=(p.min+p.max)/2;
   const eligible=[...points.values()].filter(x=>x.unit===p.unit&&x.min!=null&&x.min>=p.min!&&x.min<=p.max!);
   const best=eligible.sort((a,b)=>Number(b.kind==='exact')-Number(a.kind==='exact')||Math.abs(a.min!-middle)-Math.abs(b.min!-middle)||a.min!-b.min!)[0];
   if(best)facet=asPoint(best);
  }
  return {...o,facetPack:facet,values:{...o.values,size:facet.key}};
 });
}
export function filterCardOffers(offers:CardOffer[],filters:CardFilters,except?:Facet){
 return offers.filter(o=>(['brand','country','size'] as const).every(k=>k===except||!filters[k]||o.values[k]===filters[k]));
}
export function facetOptions(offers:CardOffer[],filters:CardFilters,field:Facet){
 const counts=new Map<string,number>();
 for(const o of filterCardOffers(offers,filters,field))counts.set(o.values[field],(counts.get(o.values[field])||0)+1);
 const unique=new Map<string,{value:string;label:string;count:number;pack:ListedPack}>();
 for(const o of offers){
  const value=o.values[field],label=field==='brand'?o.brand:field==='country'?o.country:o.facetPack.label;
  if(!unique.has(value))unique.set(value,{value,label,count:counts.get(value)||0,pack:o.facetPack});
 }
 return [...unique.values()].sort((a,b)=>{
  if(field==='size'){
   const unknown=(p:ListedPack)=>p.min==null?1:0;
   return unknown(a.pack)-unknown(b.pack)||String(a.pack.unit||'').localeCompare(String(b.pack.unit||''))||(a.pack.min??0)-(b.pack.min??0)||(a.pack.max??0)-(b.pack.max??0)||a.label.localeCompare(b.label);
  }
  return Number(a.label==='Unspecified')-Number(b.label==='Unspecified')||a.label.localeCompare(b.label);
 });
}
export function matchPreferred(offer:CardOffer,preferred?:PreferredQuantity|null,pattern?:string|null){
 return !!preferred&&offer.pack.kind==='exact'&&offer.pack.min===preferred.value&&offer.pack.unit===preferred.unit&&(!pattern||offer.offer.preferred_pack===true||offer.offer.listing_title.toLowerCase().replace(/×/g,'x').replace(/\s+/g,'').includes(pattern));
}
export function initialCardFilters(offers:CardOffer[],brand?:string|null,preferred?:PreferredQuantity|null,pattern?:string|null,selectedListing?:string,origin?:string|null):CardFilters{
 const filters={...allFilters};
 const brandKey=brand?canonical(displayBrand(brand)):'';
 if(brandKey&&offers.some(o=>o.values.brand===brandKey))filters.brand=brandKey;
 const countryKey=origin?canonical(listedOrigin({origin}).country||origin):'';
 if(countryKey&&filterCardOffers(offers,filters).some(o=>o.values.country===countryKey))filters.country=countryKey;
 const direct=offers.find(o=>o.offer.id===selectedListing);
 // Direct offer links must select the actual named listing, not a different retailer.
 if(direct){if(filters.brand&&direct.values.brand!==filters.brand)filters.brand='';if(filters.country&&direct.values.country!==filters.country)filters.country='';}
 const candidates=filterCardOffers(offers,filters).filter(o=>o.offer.inStock!==false);
 const preferredOffer=candidates.find(o=>matchPreferred(o,preferred,pattern))||(!pattern&&preferred?candidates.find(o=>o.pack.kind==='approx'&&o.pack.min===preferred.value&&o.pack.unit===preferred.unit):undefined);
 if(preferredOffer&&(!direct||direct.values.size===preferredOffer.values.size))filters.size=preferredOffer.values.size;
 return filters;
}
export function sortCardOffers(offers:CardOffer[],sort?:string,selectedUnit?:string){
 return [...offers].sort((a,b)=>{
  const stock=(o:CardOffer)=>o.offer.inStock===true?0:o.offer.inStock===false?2:1;
  const cost=(o:CardOffer)=>sort==='unit'&&selectedUnit?o.pack.kind==='exact'&&o.pack.unit===selectedUnit&&o.pack.min?Number(o.offer.price)/o.pack.min:Infinity:Number(o.offer.price);
  const ac=cost(a),bc=cost(b);
  return stock(a)-stock(b)||(ac===bc?0:ac-bc)||Number(a.offer.price)-Number(b.offer.price)||a.key.localeCompare(b.key);
 });
}
export function remainingAttributes(o:CardOffer,filters:CardFilters){
 return [!filters.brand?o.brand:null,!filters.country?o.country:null,!filters.size||o.pack.kind==='approx'||o.pack.kind==='range'?o.pack.label:null].filter((v):v is string=>v!==null);
}

export const facetFields:Facet[]=['brand','country','size'];
export function facetLabel(offers:CardOffer[],field:Facet,value:string){
 return facetOptions(offers,allFilters,field).find(o=>o.value===value)?.label||value;
}
export function transitionCardFilters(offers:CardOffer[],filters:CardFilters,field:Facet,value:string,priority:Facet[]=facetFields){
 const requested={...filters,[field]:value};
 if(filterCardOffers(offers,requested).length)return {filters:requested,cleared:[] as Facet[],requested};
 const others=priority.filter(k=>k!==field&&requested[k]);
 // Retain the new tile and as many earlier filters as possible. On a tie,
 // keep the most recently chosen filters (priority is newest first).
 const choices:Array<{filters:CardFilters;cleared:Facet[];score:number}>=[];
 for(let mask=0;mask<(1<<others.length);mask++){
  const next={...requested},cleared:Facet[]=[];let score=0;
  for(let i=0;i<others.length;i++){if(mask&(1<<i))score+=1<<(others.length-i-1);else{next[others[i]]='';cleared.push(others[i]);}}
  if(filterCardOffers(offers,next).length)choices.push({filters:next,cleared,score});
 }
 choices.sort((a,b)=>a.cleared.length-b.cleared.length||b.score-a.score);
 return {filters:choices[0]?.filters||requested,cleared:choices[0]?.cleared||[],requested};
}
