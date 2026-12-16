import {stockStatus} from './stock-status';
import { safeUrl, priceFils, normalizePack, type CartItem } from './basket';
export type Offer={offer_id:string;retailer:string;sku_key:string;title:string;brand:string|null;category:string|null;category_filter:string;product_url:string;image_url:string|null;price:number|null;observed_date:string|null;source_stock:boolean|null;quantity_kind:'exact'|'approx'|'range'|'unknown';quantity_min:number|null;quantity_max:number|null;quantity_unit:string|null;shared_page:boolean;flags:string[];catalog_kind:'comparison'|'additional';product_id:string|null;concept_id:string|null;group_key:string|null;last_seen_at:string|null};
export type HistoryPoint={observed_date:string;price:number;in_stock:boolean|null;source:string};
export type OfferResults={total:number;items:Offer[];retailers:string[];categories:string[]};
export const isBrowseId=(id:string)=>/^browse:[0-9a-f]{32}$/.test(id);
export const offerHref=(id:string)=>'/grocery?'+new URLSearchParams({offer:id});
export function packLabel(o:Offer){
  if(o.quantity_kind==='unknown'||!o.quantity_unit||o.quantity_min==null||o.quantity_max==null)return 'Package size unspecified';
  const factor=(o.quantity_unit==='g'||o.quantity_unit==='ml')&&Number(o.quantity_min)>=1000?1000:1;
  const unit=factor===1000?(o.quantity_unit==='g'?'kg':'L'):o.quantity_unit;
  return `${o.quantity_kind==='approx'?'Approx. ':''}${Number(o.quantity_min)/factor}${Number(o.quantity_max)!==Number(o.quantity_min)?'–'+Number(o.quantity_max)/factor:''} ${unit}`;
}
// A legacy "1 pc" may mean one case/box. A SKU is not a quantity source,
 // but it can be evidence AGAINST the recorded size. Never upgrade from SKU.
export function legacyPackageRisk(o:Offer):boolean {
 if(o.catalog_kind!=='comparison'||o.quantity_unit!=='pc'||Number(o.quantity_min)!==1)return false;
 if(/\b(box|tray|tube|bag|case|bundle|bulk|pack|carton)\b/i.test(o.title||''))return true;
 const matches=(o.sku_key||'').matchAll(/(?:^|[^a-z0-9])([0-9]+(?:[.,][0-9]+)?)[\s_-]*(kg|kgs|g|gm|gms|grm|ml|ltr|l|pcs|pc|pieces|piece)(?![a-z0-9])/gi);
 for(const m of matches)if(!['pcs','pc','pieces','piece'].includes(m[2].toLowerCase())||Number(m[1].replace(',','.'))!==1)return true;
 return false;
}
export type QuantityEvidence={status:'recorded'|'approximate'|'conflicting'|'unknown'|'legacy-unconfirmed';reason:string};
export function quantityEvidence(o:Offer,serverExact?:boolean):QuantityEvidence {
 if(legacyPackageRisk(o))return {status:'conflicting',reason:'Legacy 1 pc may be a container, or the SKU indicates a different amount. Confirm package contents at the retailer.'};
 if(o.flags.some(f=>['quantity_conflict','multiple_quantity_dimensions','sku_quantity_disagreement'].includes(f)))return {status:'conflicting',reason:'Recorded quantity evidence disagrees. Unit price and automatic quantity substitution are disabled.'};
 if(o.quantity_kind==='approx'||o.quantity_kind==='range'||o.flags.includes('variable_or_approx_quantity'))return {status:'approximate',reason:'Retailer amount is approximate or a range; no exact unit price.'};
 if(o.quantity_kind==='unknown'||o.flags.includes('unknown_quantity')||!normalizePack(o.quantity_min,o.quantity_unit)||o.quantity_max==null)return {status:'unknown',reason:'No reliable package quantity is recorded.'};
 if(o.catalog_kind==='comparison'&&!o.observed_date)return {status:'legacy-unconfirmed',reason:'Legacy catalogue quantity lacks a dated retailer observation. Confirm the actual pack.'};
 if(serverExact===false||!trustedQuantity(o))return {status:'unknown',reason:'Recorded package amount does not pass exact-size checks.'};
 return {status:'recorded',reason:'Recorded retailer package passes current exact-size checks; actual delivered quantity is not independently verified.'};
}
export function trustedQuantity(o:Offer){return !legacyPackageRisk(o) && o.quantity_kind==='exact' && !!normalizePack(o.quantity_min,o.quantity_unit) && (o.quantity_unit!=='pc'||Number.isInteger(Number(o.quantity_min))) && o.quantity_min!=null && Number(o.quantity_min)===Number(o.quantity_max) && !o.flags.some(f=>['unknown_quantity','quantity_conflict','multiple_quantity_dimensions','sku_quantity_disagreement','variable_or_approx_quantity'].includes(f)) && (o.catalog_kind==='additional'||!!o.observed_date);}
export function offerCartItem(o:Offer,qty=1):CartItem|null{
  if(!priceFils(o.price)||!safeUrl(o.product_url)||!Number.isSafeInteger(qty)||qty<1||qty>1000)return null;
  const pack=trustedQuantity(o)?normalizePack(o.quantity_min,o.quantity_unit):null;
  return {id:o.offer_id,productId:o.product_id||undefined,conceptId:o.concept_id||undefined,groupKey:o.group_key||undefined,productKey:o.group_key||o.offer_id,sizeKey:pack?`${pack.value}${pack.unit}`:'unknown',sizeLabel:packLabel(o)+(o.quantity_kind==='exact'&&!pack?' · unverified':''),title:o.title,variantLabel:o.brand||'',price:Number(o.price),storeName:o.retailer,storeUrl:safeUrl(o.product_url),listingTitle:o.title,imageUrl:safeUrl(o.image_url),qty,inStock:stockStatus({stock:o.source_stock,date:o.observed_date,preorder:o.flags.includes('preorder')}).recentIn?true:stockStatus({stock:o.source_stock,date:o.observed_date,preorder:o.flags.includes('preorder')}).recentOut?false:null,recordedStock:o.source_stock,preorder:o.flags.includes('preorder'),lastSeenAt:o.observed_date};
}
