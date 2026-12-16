export type PreferredQuantity = {value:number;unit:string};
type Offer = {id?:string;name:string;price:number;inStock:boolean|null;preferred_pack?:boolean;listing_title?:string};
type Size = {size_unit:string;size_value:number;stores:Offer[]};
type Variant = {brand:string;sizes:Size[]};
export function sortedPackSizes<T extends Size>(sizes:T[]):T[] {
  return [...sizes].sort((a,b)=>a.size_unit.localeCompare(b.size_unit)||Number(a.size_value)-Number(b.size_value));
}
export function sortedOffers<T extends Offer>(stores:T[]):T[] {
  return [...stores].sort((a,b)=>Number(b.inStock===true)-Number(a.inStock===true)||Number(a.inStock===false)-Number(b.inStock===false)||Number(a.price)-Number(b.price)||String(a.id||a.name).localeCompare(String(b.id||b.name)));
}
export function matchesPreferred(size:Size,offer:Offer,preferred?:PreferredQuantity|null,packPattern?:string|null) {
  if(!preferred||Number(size.size_value)!==preferred.value||size.size_unit!==preferred.unit) return false;
  return !packPattern||offer.preferred_pack===true||!!offer.listing_title?.toLowerCase().replace(/×/g,'x').replace(/\s+/g,'').includes(packPattern);
}
export function defaultSelection(variants:Variant[],preferredBrand?:string|null,sort?:string,unit?:string,preferred?:PreferredQuantity|null,packPattern?:string|null) {
  let best={variant:0,size:0,store:0,preferred:false};
  let bestRank=Infinity,bestCost=Infinity;
  variants.forEach((v,vi)=>{
    if(preferredBrand&&v.brand.toLowerCase()!==preferredBrand.toLowerCase())return;
    sortedPackSizes(v.sizes||[]).forEach((size,si)=>{
      if(unit&&size.size_unit!==unit)return;
      sortedOffers(size.stores||[]).forEach((offer,oi)=>{
        const price=Number(offer.price);
        if(!Number.isFinite(price)||price<=0)return;
        const exact=matchesPreferred(size,offer,preferred,packPattern);
        const rank=offer.inStock===true?(exact?0:2):offer.inStock===null?(exact?1:3):(exact?4:5);
        const cost=sort==='unit'&&unit?price/Number(size.size_value):price;
        if(rank<bestRank||(rank===bestRank&&cost<bestCost)){
          bestRank=rank;bestCost=cost;best={variant:vi,size:si,store:oi,preferred:exact&&offer.inStock!==false};
        }
      });
    });
  });
  return best;
}
