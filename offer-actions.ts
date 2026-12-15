'use server';
import { admit } from '@/lib/grocery/limits';
import { groupedRows } from '@/lib/grocery/integrated-search';
import { serverSupabase } from '@/lib/supabaseServer';
import { offerDetail,lookupOffers } from '@/lib/grocery/unified-offers';
import { offerCartItem,isBrowseId,packLabel,trustedQuantity,type Offer } from '@/lib/grocery/offer-types';
import { normalizeListLine } from '@/lib/grocery/list-input';
import { parseGroceryQuery } from '@/lib/grocery/query';
import { uuid,priceFils,type CartItem } from '@/lib/grocery/basket';
export async function getOfferHistory(id:string){
 if(typeof id!=='string'||(!uuid(id)&&!isBrowseId(id)))return {error:'Invalid offer'};
 const release=admit('unified-history',120,12);if(!release)return {error:'History service busy'};
 try{return await offerDetail(id);}catch(e){console.error('Offer history',e);return {error:'Could not load price history.'};}finally{release();}
}
type Choice={label:string;item:CartItem};
export async function resolveUnifiedList(text:string):Promise<{lines?:{line:string;choices:Choice[];message?:string}[];error?:string}>{
 if(typeof text!=='string'||text.length>10000)return {error:'List is too long.'};
 const lines=text.split(/\n|;|,\s+/).map(l=>l.trim().replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)/,'')).filter(Boolean);
 if(!lines.length||lines.length>50)return {error:'Enter 1–50 list items.'};
 const release=admit('unified-smart-list',30,4);if(!release)return {error:'List service busy.'};
 try{
  const resolve=async(line:string)=>{
   const normalized=normalizeListLine(line), parsed=parseGroceryQuery(normalized.text,'list');
   if(normalized.error||parsed.error||!parsed.text)return {line,choices:[],message:normalized.error||parsed.error||'Specify a product.'};
   try{
    const result=await groupedRows(parsed.text,{...parsed.filters,...(parsed.packQuantity?{preferred_quantity:parsed.packQuantity.value,preferred_unit:parsed.packQuantity.unit}:parsed.quantity?{preferred_quantity:parsed.quantity.value,preferred_unit:parsed.quantity.unit}:{})},false,0,40);
    const choices:Choice[]=[];
    for(const o of result.groups.flatMap(g=>g.offers)){
     const exact=trustedQuantity(o);
     let qty=parsed.packCount??1;
     if(parsed.quantity){if(!exact||o.quantity_unit!==parsed.quantity.unit||Number(o.quantity_min)<=0)continue;
      if(parsed.packQuantity&&Number(o.quantity_min)!==parsed.packQuantity.value)continue;
      qty=parsed.packCount??Math.ceil(parsed.quantity.value/Number(o.quantity_min));}
     if(o.source_stock===false||!priceFils(o.price)||qty<1||qty>1000)continue;
     if(parsed.filters.max_price&&Number(o.price)*qty>Number(parsed.filters.max_price))continue;
     const item=offerCartItem(o,qty);if(!item)continue;item.groupKey=o.display_group;item.productKey=o.display_group;
     choices.push({item,label:`${o.title} · ${o.retailer} · ${qty} × ${packLabel(o)} · AED ${(Number(o.price)*qty).toFixed(2)} · ${o.observed_date||'date unverified'}${parsed.quantity&&qty*Number(o.quantity_min)>parsed.quantity.value?' · extra quantity':''}`});
     if(choices.length>=12)break;
    }
    return {line,choices,message:choices.length?(result.corrected?`Possible match: ${result.corrected}. Choose a retailer offer and confirm quantity.`:'Choose a retailer offer; confirm current price and quantity.'):'No matching pack found. Try searching without a quantity or choose manually.'};
   }catch(e){console.error('Unified list',e);return {line,choices:[],message:'Search unavailable. Try again.'};}
  };
  const out=[];for(let i=0;i<lines.length;i+=5)out.push(...await Promise.all(lines.slice(i,i+5).map(resolve)));
  return {lines:out};
 }finally{release();}
}

export async function getSavedOfferNames(ids:string[]):Promise<Record<string,string>>{
 if(!Array.isArray(ids)||ids.length>500)return {};const valid=[...new Set(ids.filter(id=>typeof id==='string'&&id.length<=300))];const release=admit('saved-offer-names',60,6);if(!release)return {};
 try{const out:Record<string,string>={};const db=serverSupabase();if(!db)return out;
 for(let i=0;i<valid.length;i+=40){const batch=valid.slice(i,i+40);const offerIds=batch.filter(id=>uuid(id)||isBrowseId(id));for(const o of await lookupOffers(offerIds))out[o.offer_id]=`${o.title} · ${o.retailer}`;const groupIds=batch.filter(id=>!out[id]);if(!groupIds.length)continue;const {data,error}=await db.from('grocery_grouped_offer_catalog').select('display_group,display_title').in('display_group',groupIds).limit(1000);if(!error)for(const r of data||[])out[r.display_group]=r.display_title;}
 return out;}catch{return {};}finally{release();}
}
