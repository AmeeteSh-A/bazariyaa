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
export function orderCardOffers(offers:CardOffer[],mode:CardSort,pageSort?:string,selectedUnit?:string,prioritize=false){
  const base=sortCardOffers(offers,pageSort,selectedUnit);
  const matches=(a:CardOffer,b:CardOffer)=>prioritize?Number(b.offer.catalogOffer?.browse_filter_match===true)-Number(a.offer.catalogOffer?.browse_filter_match===true):0;
  if(mode==='relevance')return base.sort((a,b)=>matches(a,b)||Number(displayStock(a.offer)===false)-Number(displayStock(b.offer)===false));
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
  return base.sort((a,b)=>matches(a,b)||by(a,b));
}
export function retailerLogoKey(name:string){
  return name.toLowerCase().trim().replace(/^www\./,'').replace(/\.(?:com|ae)(?:\.ae)?$/,'').replace(/[^a-z0-9]/g,'');
}
export function offerWindow<T>(offers:T[],columns:number,expanded:boolean,rows=2){
  const capacity=Math.max(2,Math.max(1,columns)*Math.max(1,rows));
  const hasMore=offers.length>capacity;
  return {hasMore,items:hasMore&&!expanded?offers.slice(0,capacity-1):offers,hidden:hasMore?offers.length-capacity+1:0};
}

/** Count rows against the independent columns, never against the grid's own height. */
export function visibleOfferRows(height:number,headerHeight:number,rowHeight:number,gap:number,columns:number,stacked:boolean){
  if(stacked)return 2;
  const minRows=columns===1?2:1;
  if(!Number.isFinite(height)||!Number.isFinite(headerHeight)||rowHeight<=0)return Math.max(minRows,2);
  return Math.max(minRows,Math.floor((height-headerHeight+gap+0.5)/(rowHeight+gap)));
}

/** Recommendations are display-only and never change comparison/optimizer eligibility. */
export function cardHighlights(offers:CardOffer[]){
  // Publish unknown-stock prices with an explicit warning; never recommend
  // a recorded out-of-stock offer or a missing/nonpositive price.
  const candidates=offers.filter(o=>displayStock(o.offer)!==false&&Number.isFinite(o.offer.price)&&o.offer.price>0);
  const tie=(a:CardOffer,b:CardOffer)=>Number(displayStock(b.offer)===true)-Number(displayStock(a.offer)===true)||a.key.localeCompare(b.key);
  const cheapest=[...candidates].sort((a,b)=>a.offer.price-b.offer.price||tie(a,b))[0];
  const eligible=candidates.filter(o=>['g','ml','pc'].includes(o.pack.unit||'')&&['exact','approx','range'].includes(o.pack.kind)&&o.pack.min!=null&&o.pack.max!=null&&o.pack.min>0&&o.pack.max>=o.pack.min&&(o.pack.kind!=='exact'||o.pack.explicit||o.size.size_unit!=='unknown'));
  // Compare only within one dimension. For ranges use the minimum listed
  // quantity (worst-case price per unit); approximate packs remain estimates.
  const dimension=['g','ml','pc'].find(unit=>eligible.some(o=>o.pack.unit===unit));
  const best=eligible.filter(o=>o.pack.unit===dimension).sort((a,b)=>
    a.offer.price/a.pack.min!-b.offer.price/b.pack.min!||
    Number(a.pack.kind!=='exact')-Number(b.pack.kind!=='exact')||
    a.offer.price-b.offer.price||tie(a,b)
  )[0];
  return {cheapest,best};
}
