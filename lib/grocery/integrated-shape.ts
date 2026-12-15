import { packLabel, trustedQuantity, type Offer } from './offer-types';
import type { PostgresGroceryProduct } from '@/components/GroceryCard';
// Stable alternating sequence; after either catalog is exhausted the other fills remaining slots.
export function pageSplit(offset:number,limit:number,originalTotal:number,importTotal:number){
 if(![originalTotal,importTotal,offset,limit].every(n=>Number.isSafeInteger(n)&&n>=0))throw Error('Invalid pagination bounds');
 const paired=Math.min(originalTotal,importTotal),total=originalTotal+importTotal;
 const prefix=(k:number)=>{k=Math.min(total,k);const n=Math.min(k,paired*2),extra=k-n;return {original:Math.ceil(n/2)+(originalTotal>paired?extra:0),imported:Math.floor(n/2)+(importTotal>paired?extra:0)};};
 const a=prefix(offset),b=prefix(offset+limit);
 return {originalOffset:a.original,originalLimit:b.original-a.original,importOffset:a.imported,importLimit:b.imported-a.imported,paired};
}
export function weavePage<T>(original:T[],imported:T[],offset:number,paired:number):T[]{
 const out:T[]=[];let a=0,b=0;while(a<original.length||b<imported.length){
  const at=offset+out.length,preferOriginal=at<paired*2?at%2===0:a<original.length;
  if(preferOriginal&&a<original.length)out.push(original[a++]);else if(b<imported.length)out.push(imported[b++]);else out.push(original[a++]);
 }return out;
}
export function importedSection(o:Offer):PostgresGroceryProduct{
 const verified=trustedQuantity(o)&&['g','ml','pc'].includes(o.quantity_unit||'')&&Number(o.quantity_min)>0;
 // Zero is a view-only unavailable-quantity sentinel. It is never written to the database or used for optimization.
 const value=verified?Number(o.quantity_min):0, unit=verified?o.quantity_unit!:'unknown';
 return {key:o.offer_id,title:o.title,image_url:null,variants:[{brand:o.brand||'Generic',variant:o.title,form:'unknown',variant_label:o.brand||'Generic',sizes:[{sizeKey:verified?`${value}${unit}`:'unknown',size_value:value,size_unit:unit,displayLabel:packLabel(o)+(o.quantity_kind==='exact'&&!verified?' · unverified':''),from_unit_price:null,stores:[{id:o.offer_id,name:o.retailer,listing_title:o.title,price:Number(o.price),inStock:null,url:o.product_url,image_url:o.image_url,observedDate:o.observed_date,importedOffer:o}]}]}]};
}
export function mergeFacets(a:Record<string,any[]>={},b:Record<string,any[]>={}){
 const result:Record<string,any[]>={};for(const key of new Set([...Object.keys(a),...Object.keys(b)])){
 const m=new Map<string,any>();for(const f of [...(a[key]||[]),...(b[key]||[])]){if(typeof f.value!=='string')continue;const prior=m.get(f.value);m.set(f.value,{...f,count:Number(f.count||0)+Number(prior?.count||0),label:prior?.label||f.label||f.value});}result[key]=[...m.values()].sort((x,y)=>y.count-x.count||x.value.localeCompare(y.value));}return result;
}
