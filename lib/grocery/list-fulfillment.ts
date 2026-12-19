import type {ParsedGroceryQuery} from './query';
import {filterValues} from './filter-values';
export type ListMismatch={field:'size'|'quantity'|'brand'|'retailer'|'price';requested:string;actual:string;detail?:string};
const measurement=(value:number,unit:string)=>`${Number(value.toFixed(3))} ${unit}`;
export function listFulfillment(parsed:ParsedGroceryQuery,offer:{quantity_min:number|null;quantity_unit:string|null;price:number|null;retailer:string;display_brand:string},trusted:boolean,listedLabel?:string){
 const mismatches:ListMismatch[]=[];
 let qty=parsed.packCount??1, distance=0;
 const target=parsed.quantity,pack=Number(offer.quantity_min),known=trusted&&Number.isFinite(pack)&&pack>0&&!!offer.quantity_unit;
 if(target){
  if(!known||offer.quantity_unit!==target.unit){

   mismatches.push({field:'quantity',requested:measurement(target.value,target.unit),actual:known?measurement(pack*qty,offer.quantity_unit!):(listedLabel||'Size unspecified')});
   distance=Infinity;
  }else{
   if(!parsed.packCount){
    const lo=Math.max(1,Math.floor(target.value/pack)),hi=Math.max(1,Math.ceil(target.value/pack));
    qty=Math.abs(lo*pack-target.value)<Math.abs(hi*pack-target.value)?lo:hi;
   }
   const actual=qty*pack, delta=actual-target.value;
   distance=Math.abs(delta)/target.value;
   if(parsed.packQuantity&&Math.abs(parsed.packQuantity.value-pack)>1e-7)mismatches.push({field:'size',requested:measurement(parsed.packQuantity.value,target.unit),actual:measurement(pack,target.unit)});
   if(Math.abs(delta)>1e-7)mismatches.push({field:'quantity',requested:measurement(target.value,target.unit),actual:measurement(actual,target.unit),detail:(delta>0?'+':'')+measurement(delta,target.unit)});
  }
 }
 for(const [field,value] of [['brand',offer.display_brand],['retailer',offer.retailer]] as const){
  const requested=filterValues(parsed.filters[field]);if(requested.length&&!requested.some(v=>v.toLowerCase()===(value||'').toLowerCase()))mismatches.push({field,requested:requested.join(' or '),actual:value||'Unknown'});
 }
 const cost=Number(offer.price)*qty;
 if(parsed.filters.max_price&&cost>Number(parsed.filters.max_price)+1e-7)mismatches.push({field:'price',requested:`≤ AED ${Number(parsed.filters.max_price).toFixed(2)}`,actual:`AED ${cost.toFixed(2)}`});
 return {qty,mismatches,distance,cost};
}
