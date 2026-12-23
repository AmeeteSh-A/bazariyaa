'use server';
import { resolveOfferAliases } from '@/lib/grocery/offer-aliases';
import { admit } from '@/lib/grocery/limits';
import { groupedRows, parseCatalogQuery } from '@/lib/grocery/integrated-search';
import { serverSupabase } from '@/lib/supabaseServer';
import { offerDetail,lookupOffers } from '@/lib/grocery/unified-offers';
import { isBrowseId,packLabel } from '@/lib/grocery/offer-types';
import { currentOfferItem, exactOfferPack } from '@/lib/grocery/comparison';
import { stockStatus } from '@/lib/grocery/stock-status';
import { listProductRank,safeIdentityAlias } from '@/lib/grocery/list-ranking';
import { normalizeListLine } from '@/lib/grocery/list-input';
import type {GroceryFilters} from '@/lib/grocery/query';
import { listFulfillment,type ListMismatch } from '@/lib/grocery/list-fulfillment';
import { uuid,priceFils,type CartItem } from '@/lib/grocery/basket';
export async function getOfferHistory(id:string){
 if(typeof id!=='string'||(!uuid(id)&&!isBrowseId(id)))return {error:'Invalid offer'};
 const release=admit('unified-history',120,12);if(!release)return {error:'History service busy'};
 try{const aliases=await resolveOfferAliases([id]);return await offerDetail(aliases.get(id)||id);}catch(e){console.error('Offer history',e);return {error:'Could not load price history.'};}finally{release();}
}
type Choice={label:string;item:CartItem;mismatches:ListMismatch[]};
export async function resolveUnifiedList(text:string):Promise<{lines?:{line:string;choices:Choice[];message?:string}[];error?:string}>{
 if(typeof text!=='string'||text.length>10000)return {error:'List is too long.'};
 const lines=text.split(/\n|;|,\s+/).map(l=>l.trim().replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)/,'')).filter(Boolean);
 if(!lines.length||lines.length>50)return {error:'Enter 1–50 list items.'};
 const release=admit('unified-smart-list',30,4);if(!release)return {error:'List service busy.'};
 try{
  const resolve=async(line:string)=>{
   try{
    const normalized=normalizeListLine(line);
    if(normalized.error)return {line,choices:[],message:normalized.error};
    const parsed=await parseCatalogQuery(normalized.text,'list');
    if(parsed.error||!parsed.text)return {line,choices:[],message:parsed.error||'Specify a product.'};
    const preferred=parsed.packQuantity||parsed.quantity;
    const strictFilters:GroceryFilters={...parsed.filters,...(preferred?{preferred_quantity:preferred.value,preferred_unit:preferred.unit}:{})};
    const result=await groupedRows(parsed.text,strictFilters,false,0,40);
    const choices:(Choice&{intentRank:number;groupRank:number;distance:number;productKey:string})[]=[];
    const seenOffers=new Set<string>();
    const add=(rows:typeof result.groups,effective=result.corrected||parsed.text)=>{
     for(const [groupRank,g] of rows.entries())for(const o of g.offers){
      if(seenOffers.has(o.offer_id))continue;seenOffers.add(o.offer_id);
      const alias=safeIdentityAlias(parsed.text,parsed.identityAlias);
      const primaryRank=listProductRank(effective,g.title,o,parsed.produceIntent);
      const intentRank=primaryRank??(alias?listProductRank(alias,g.title,o,parsed.produceIntent):null);if(intentRank===null)continue;
      if((o.source_stock===false&&o.flags.includes('preorder'))||stockStatus({stock:o.source_stock,date:o.observed_date,preorder:o.flags.includes('preorder')}).recentOut||!priceFils(o.price))continue;
      const fulfillment=listFulfillment(parsed,o,exactOfferPack(o),packLabel(o));
      const {qty,mismatches,distance,cost}=fulfillment;
      if(!Number.isSafeInteger(qty)||qty<1||qty>1000)continue;
      const item=currentOfferItem(o,qty);if(!item)continue;
      choices.push({item,mismatches,intentRank,groupRank,distance,productKey:JSON.stringify([o.display_group,o.display_brand,o.display_variant,o.display_form,o.display_origin,o.display_variety,item.sizeKey,item.sizeLabel,o.retailer,o.title.trim().toLowerCase()]),label:`${o.title} · ${o.retailer} · ${qty} × ${packLabel(o)} · AED ${cost.toFixed(2)} · ${o.observed_date||'date unverified'}`});
     }
    };
    add(result.groups);
    // Relax ONLY reviewable fields. A form, variety, dietary requirement or
    // product term is never swapped automatically. Fetch alternatives only
    // when fewer than two strict choices actually fulfill the line.
    if(new Set(choices.filter(c=>!c.mismatches.length).map(c=>c.productKey)).size<2&&['brand','retailer','max_price'].some(k=>k in parsed.filters)){
      const relaxed:GroceryFilters={...strictFilters};delete relaxed.brand;delete relaxed.retailer;delete relaxed.max_price;
      const fallback=await groupedRows(result.corrected||parsed.text,relaxed,false,0,40);
      add(fallback.groups,fallback.corrected||result.corrected||parsed.text);
    }
    choices.sort((a,b)=>Number(!!a.mismatches.length)-Number(!!b.mismatches.length)
      ||Number(!Number.isFinite(a.distance))-Number(!Number.isFinite(b.distance))
      ||(a.distance===b.distance?0:a.distance-b.distance)
      ||a.mismatches.length-b.mismatches.length||a.intentRank-b.intentRank||Number(b.item.inStock===true)-Number(a.item.inStock===true)
      ||a.item.qty*a.item.price-b.item.qty*b.item.price||a.groupRank-b.groupRank);
    const seen=new Set<string>();const distinct=choices.filter(c=>{if(seen.has(c.productKey))return false;seen.add(c.productKey);return true;});
    const selected=distinct.slice(0,12).map(({item,label,mismatches})=>({item,label,mismatches}));
    return {line,choices:selected,message:selected.length?((result.corrected?`Possible match: ${result.corrected}. `:'')+(selected.some(c=>c.mismatches.length)?'Choose an offer. Differences from your request are marked in red; nothing is substituted automatically.':'Choose a retailer offer; confirm current price and quantity.')):'No compatible product found. Try another description; unrelated products were excluded.'};
   }catch(e){console.error('Unified list',e);return {line,choices:[],message:'Search unavailable. Try again.'};}
  };
  const out=[];for(let i=0;i<lines.length;i+=5)out.push(...await Promise.all(lines.slice(i,i+5).map(resolve)));
  return {lines:out};
 }finally{release();}
}

export async function getSavedOfferNames(ids:string[]):Promise<Record<string,string>>{
 if(!Array.isArray(ids)||ids.length>500)return {};const valid=[...new Set(ids.filter(id=>typeof id==='string'&&id.length<=300))];const release=admit('saved-offer-names',60,6);if(!release)return {};
 try{const out:Record<string,string>={};const db=serverSupabase();if(!db)return out;
 for(let i=0;i<valid.length;i+=40){const batch=valid.slice(i,i+40);const offerIds=batch.filter(id=>uuid(id)||isBrowseId(id));const aliases=await resolveOfferAliases(offerIds);const canonical=[...new Set(offerIds.map(id=>aliases.get(id)||id))];const found=new Map((await lookupOffers(canonical)).map(o=>[o.offer_id,`${o.title} · ${o.retailer}`]));for(const id of offerIds){const name=found.get(aliases.get(id)||id);if(name)out[id]=name;}const groupIds=batch.filter(id=>!out[id]);if(!groupIds.length)continue;const presentationIds=groupIds.filter(id=>id.startsWith('presentation:'));if(presentationIds.length){const {data:groups,error:groupError}=await db.from('grocery_presentation_cache').select('group_key,card_title').in('group_key',presentationIds).limit(1000);if(!groupError)for(const r of groups||[])out[r.group_key]=r.card_title;}const legacyIds=groupIds.filter(id=>!out[id]);if(!legacyIds.length)continue;const {data,error}=await db.from('grocery_grouped_offer_catalog').select('display_group,display_title').in('display_group',legacyIds).limit(1000);if(!error)for(const r of data||[])out[r.display_group]=r.display_title;}
 return out;}catch{return {};}finally{release();}
}

export async function getSavedOfferAliases(ids:string[]):Promise<Record<string,string>>{
 if(!Array.isArray(ids)||ids.length>512||ids.some(id=>typeof id!=='string'||id.length>300))return {};
 const release=admit('saved-offer-aliases',60,6);if(!release)return {};
 try{return Object.fromEntries(await resolveOfferAliases(ids));}
 catch(e){console.error('Saved offer aliases',e);return {};}finally{release();}
}
