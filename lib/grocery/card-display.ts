import {sortCardOffers, type CardOffer, type CardFilters} from './card-facets';
import type {GroceryStore} from '@/components/GroceryCard';

export type CardSort = 'relevance'|'brand'|'price-asc'|'price-desc'|'unit'|'country'|'size'|'retailer';

export function displayStock(store:GroceryStore):boolean|null {
  const raw=store.catalogOffer?store.catalogOffer.source_stock:store.importedOffer?.source_stock;
  if(store.catalogOffer || store.importedOffer) return typeof raw==='boolean'?raw:null;
  const stock=store.reportedStock===undefined?store.inStock:store.reportedStock;
  return typeof stock==='boolean'?stock:null;
}
export function definiteLabel(s:string):boolean {
  return !!s.trim()&&!/^(unspecified|unknown|n\/?a|none|not specified|unbranded|generic|-)$/i.test(s.trim());
}
export function definedAttributes(o:CardOffer,filters:CardFilters):string[]{
  return [
    !filters.brand&&definiteLabel(o.brand)?o.brand:null,
    !filters.country&&definiteLabel(o.country)?o.country:null,
    (!filters.size||o.pack.kind==='approx'||o.pack.kind==='range')&&o.pack.min!=null&&o.pack.max!=null&&o.pack.unit?o.pack.label:null
  ].filter((v):v is string=>v!==null);
}
const alpha=(a:string,b:string)=>Number(!definiteLabel(a))-Number(!definiteLabel(b))||a.localeCompare(b,'en',{sensitivity:'base',numeric:true});
const number=(a:number,b:number)=>a===b?0:a-b;
const packValue=(o:CardOffer)=>o.pack.min??Infinity;
const unitValue=(o:CardOffer)=>o.pack.min&&o.pack.unit&&['exact','approx'].includes(o.pack.kind)?o.offer.price/o.pack.min:Infinity;
const dimension=(o:CardOffer)=>o.pack.min==null?'~':o.pack.unit||'~';
export function orderCardOffers(offers:CardOffer[],mode:CardSort,pageSort?:string,selectedUnit?:string){
  const base=sortCardOffers(offers,pageSort,selectedUnit);
  if(mode==='relevance')return base.sort((a,b)=>Number(displayStock(a.offer)===false)-Number(displayStock(b.offer)===false));
  const by=(a:CardOffer,b:CardOffer)=>{
    switch(mode){
      case 'brand':return alpha(a.brand,b.brand);
      case 'country':return alpha(a.country,b.country);
      case 'retailer':return alpha(a.offer.name,b.offer.name);
      case 'price-asc':return number(a.offer.price,b.offer.price);
      case 'price-desc':return number(b.offer.price,a.offer.price);
      // Do not compare mass, volume and count as if their unit prices are equivalent.
      case 'unit':return Number(!Number.isFinite(unitValue(a)))-Number(!Number.isFinite(unitValue(b)))||dimension(a).localeCompare(dimension(b))||number(unitValue(a),unitValue(b));
      case 'size':return Number(a.pack.min==null)-Number(b.pack.min==null)||dimension(a).localeCompare(dimension(b))||number(packValue(a),packValue(b))||number(a.pack.max??Infinity,b.pack.max??Infinity);
      default:return 0;
    }
  };
  return base.sort(by);
}
export function retailerLogoKey(name:string){
  return name.toLowerCase().trim().replace(/^www\./,'').replace(/\.(?:com|ae)(?:\.ae)?$/,'').replace(/[^a-z0-9]/g,'');
}
export function offerWindow<T>(offers:T[],columns:number,expanded:boolean){
  const capacity=Math.max(1,columns)*2;
  const hasMore=offers.length>capacity;
  return {hasMore,items:hasMore&&!expanded?offers.slice(0,capacity-1):offers,hidden:hasMore?offers.length-capacity+1:0};
}
