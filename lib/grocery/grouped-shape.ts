import { packLabel,type Offer } from './offer-types';
import {exactOfferPack} from './comparison';
import {stockStatus} from './stock-status';
import type {PostgresGroceryProduct,GrocerySize,GroceryVariant,GroceryStore} from '@/components/GroceryCard';
export type GroupedOffer=Offer & {department?:string;family?:string;display_group:string;comparison_group?:string;presentation_variant?:string|null;display_brand:string;display_form:string;display_origin:string|null;display_variety:string|null;display_variant:string;name_key:string;exact_pack:boolean;recent_stock:boolean|null;preferred_pack:boolean|null;organic_evidence:boolean;browse_filter_match?:boolean;filter_origin?:string|null};
export type GroupedRow={key:string;title:string;offers:GroupedOffer[]};
const text=(v:unknown)=>String(v??'').trim();
export function groupedSection(row:GroupedRow):PostgresGroceryProduct{
 const variants=new Map<string,{variant:GroceryVariant;sizes:Map<string,GrocerySize>}>();
 const seen=new Set<string>();
 for(const o of row.offers){
  if(seen.has(o.offer_id))throw Error('Duplicate retailer offer in group');seen.add(o.offer_id);
  if(o.display_group!==row.key)throw Error('Incorrect group membership');
  const imported=o.catalog_kind==='additional',brand=text(o.display_brand)||'Unknown',name=text(o.presentation_variant)||text(o.display_variant)||o.title,form=text(o.display_form)||'unknown';
  const origin=text(o.filter_origin??o.display_origin),variety=text(o.display_variety);
  // Keep uncertain attributes in a separate variant; no automatic equivalence claim.
  const displayBrandKey=['generic','unbranded','n/a','na','-'].includes(brand.toLowerCase())?'generic':brand.toLowerCase();
  const vk=JSON.stringify([displayBrandKey,name.toLowerCase(),form,origin.toLowerCase(),variety.toLowerCase(),!!o.organic_evidence]);
  let v=variants.get(vk);
  if(!v){v={variant:{brand,variant:name,variant_label:[brand,name,form==='unknown'?'':form,origin,variety,o.organic_evidence?'Organic':''].filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i).join(' · '),form,origin:origin||null,variety:variety||null,is_organic:!!o.organic_evidence,legacy_key:imported?undefined:name,sizes:[]},sizes:new Map()};variants.set(vk,v);}
  const exact=exactOfferPack(o);
  const value=exact?Number(o.quantity_min):0,unit=exact?o.quantity_unit!:'unknown';
  const label=packLabel(o);
  // Display buckets only: uncertain offers stay individually identified and never gain a trusted quantity.
  const key=exact?`${value}${unit}`:`unknown:${label.toLowerCase()}`;
  let s=v.sizes.get(key);
  if(!s){s={sizeKey:key,size_value:value,size_unit:unit,displayLabel:label,from_unit_price:null,stores:[]};v.sizes.set(key,s);v.variant.sizes.push(s);}
  const status=stockStatus({stock:o.source_stock,date:o.observed_date,preorder:o.flags.includes('preorder')});
  const store:GroceryStore={id:o.offer_id,product_id:o.product_id||undefined,concept_id:o.concept_id||undefined,name:o.retailer,listing_title:o.title,price:Number(o.price),url:o.product_url,image_url:o.image_url,inStock:status.recentIn?true:status.recentOut?false:null,reportedStock:o.source_stock,observedDate:o.observed_date,last_seen_at:o.observed_date,origin:origin||null,variety:variety||null,is_organic:o.organic_evidence,preferred_pack:!!o.preferred_pack,catalogOffer:o,...(imported?{importedOffer:o}:{})};
  s.stores.push(store);
  if(exact&&status.recentIn){const up=Number(o.price)/value;s.from_unit_price=s.from_unit_price===null?up:Math.min(s.from_unit_price,up);}
 }
 return {key:row.key,title:row.title||row.offers[0]?.title||'Grocery',image_url:null,variants:[...variants.values()].map(v=>v.variant)};
}
