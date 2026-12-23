'use server';
import { serverSupabase } from '@/lib/supabaseServer';
import { resolveOfferAliases } from '@/lib/grocery/offer-aliases';
import { admit } from '@/lib/grocery/limits';
import { resolveUnifiedList } from '@/offer-actions';
import { isBrowseId } from '@/lib/grocery/offer-types';
import { uuid, parseSize, optimizeRequirements, retailerCoverage, MAX_LINES, MAX_PACKS, type CartItem, type Preferences } from '@/lib/grocery/basket';
import type { GroupedOffer } from '@/lib/grocery/grouped-shape';
import { currentOfferItem, matchesSavedOffer, requirementsFromOffers } from '@/lib/grocery/comparison';
function validRequest(items: unknown): items is CartItem[] {
    return Array.isArray(items) && items.length > 0 && items.length <= MAX_LINES && items.every(i => i && typeof i.id === 'string' && i.id.length <= 500 && Number.isSafeInteger(i.qty) && i.qty >= 1 && i.qty <= MAX_PACKS && typeof i.sizeKey === 'string' && i.sizeKey.length <= 80 && typeof i.title === 'string' && i.title.length <= 500 && ['productKey', 'variantLabel', 'listingTitle', 'sizeLabel', 'storeName', 'storeUrl', 'imageUrl'].every(k => typeof i[k] === 'string' && i[k].length <= 4096) && (!i.productId || uuid(i.productId))) && new Set(items.map(i => i.id)).size === items.length;
}
async function groupedLookup(field:'offer_id'|'display_group'|'department',ids:string[]):Promise<GroupedOffer[]> {
 const db=serverSupabase();if(!db)throw Error('Database unavailable');
 const out:GroupedOffer[]=[];
 for(let i=0;i<ids.length;i+=30){for(let offset=0;;offset+=500){
  const {data,error}=await db.from('grocery_grouped_offer_catalog').select('offer_id,retailer,sku_key,title,brand,category,category_filter,product_url,image_url,price,observed_date,source_stock,quantity_kind,quantity_min,quantity_max,quantity_unit,shared_page,flags,catalog_kind,product_id,concept_id,group_key,last_seen_at,organic_evidence,display_group,display_brand,display_form,display_origin,display_variety,display_variant,name_key,exact_pack,department,family,source_quantity_label,source_origin').in(field,ids.slice(i,i+30)).order('offer_id').range(offset,offset+499);
  if(error)throw Error(error.message);out.push(...(data||[]) as GroupedOffer[]);
  if(out.length>20000)throw Error('Too many candidate offers');if((data?.length||0)<500)break;
 }}return out;
}
const validIds=(items:CartItem[])=>items.map(i=>i.id).filter(id=>uuid(id)||isBrowseId(id));
async function resolveBasketSources(items:CartItem[]){
 const ids=validIds(items),aliases=await resolveOfferAliases(ids);
 const sources=await groupedLookup('offer_id',[...new Set(ids.map(id=>aliases.get(id)||id))]);
 return {sources,aliases};
}
export async function refreshBasket(items:CartItem[]){
 if(!validRequest(items))return {error:'Invalid basket. Use up to 50 product lines and 1,000 packs per line.'};
 const release=admit('basket-refresh',120,12);if(!release)return {error:'Basket service busy. Retry shortly.'};
 try{
  const {sources:rows,aliases}=await resolveBasketSources(items),map=new Map(rows.map(o=>[o.offer_id,o]));
  const changes:{id:string;message:string}[]=[];
  const refreshed=items.map(i=>{const o=map.get(aliases.get(i.id)||i.id),next=o&&currentOfferItem(o,i.qty);
   if(!o||!next||!matchesSavedOffer(i,o,next)){changes.push({id:i.id,message:'Offer identity, link or pack changed. Re-add from search.'});return {...i,inStock:false,storeUrl:''};}
   if(next.id!==i.id)changes.push({id:i.id,message:'Duplicate retailer listing resolved to the same product. Review the updated offer.'});
   if(next.price!==i.price)changes.push({id:i.id,message:`Recorded price changed from AED ${i.price} to AED ${next.price}`});
   if(!!next.preorder!==!!i.preorder)changes.push({id:i.id,message:'Recorded preorder status changed. Review the updated offer.'});
   if(next.inStock!==true)changes.push({id:i.id,message:'Currently unavailable or stock not confirmed.'});
   return next;
  });
  // An old and a canonical ID can both occur in saved baskets. Preserve all
  // requested packs or fail without changing the basket.
  const merged=new Map<string,CartItem>();
  for(const item of refreshed){
   const prior=merged.get(item.id);
   if(prior){
    if(prior.qty+item.qty>MAX_PACKS||!prior.storeUrl||!item.storeUrl)return {error:'Duplicate offers cannot be safely combined within the basket limits. Your basket is unchanged.'};
    merged.set(item.id,{...item,qty:prior.qty+item.qty});
   }else merged.set(item.id,item);
  }
  return {items:[...merged.values()],changes};
 }catch(e){console.error('Basket refresh:',e);return {error:'Unable to verify recorded prices. Your basket has not changed.'};}finally{release();}
}
export async function optimizeBasket(items:CartItem[],preferences:Preferences={flexiblePacks:false,allowExcess:false,deliveryEstimate:null}){
 if(!validRequest(items))return {error:'Invalid basket. Use up to 50 product lines.',options:[],diagnostics:null};
 if(!preferences||typeof preferences.flexiblePacks!=='boolean'||typeof preferences.allowExcess!=='boolean'||['singleRetailer','splitRequirement','allowBrandSubstitution','allowUnconfirmed','allowPreorders','allowFatChange','shoppingIntent'].some(k=>{const v=preferences[k as keyof Preferences];return v!==undefined&&typeof v!=='boolean';})||(preferences.deliveryEstimate!==null&&(!Number.isFinite(preferences.deliveryEstimate)||preferences.deliveryEstimate<0||preferences.deliveryEstimate>1000)))return {error:'Invalid optimization preferences.',options:[],diagnostics:null};
 const release=admit('basket-optimizer',60,6);if(!release)return {error:'Basket service busy. Retry shortly.',options:[],diagnostics:null};
 try{
  const {sources,aliases}=await resolveBasketSources(items);
  const groupCandidates=await groupedLookup('display_group',[...new Set(sources.map(o=>o.display_group))]);
  const departments=[...new Set(sources.flatMap(o=>o.department?[o.department]:[]))];
  const broad=preferences.shoppingIntent?await groupedLookup('department',departments):[];
  const candidates=[...new Map([...groupCandidates,...broad].map(o=>[o.offer_id,o])).values()];
  let reqs=requirementsFromOffers(items,sources,candidates,{...preferences,allowFatChange:false},aliases);
  let options=optimizeRequirements(reqs,preferences);
  // Offer the milk fallback only if it demonstrably improves fulfillment.
  // Never select it until the user explicitly opts in for this attempt.
  let canTryFatChange=false;
  if(preferences.shoppingIntent&&sources.some(o=>/\bmilk\b/i.test(o.title)&&/\b(?:low[- ]fat|reduced[- ]fat|semi[- ]skimmed)\b/i.test(o.title))&&!options.some(p=>p.missing.length===0)){
   const fallbackPrefs={...preferences,allowFatChange:true};
   const fallbackReqs=requirementsFromOffers(items,sources,candidates,fallbackPrefs,aliases);
   const fallback=optimizeRequirements(fallbackReqs,fallbackPrefs);
   const bestMissing=(plans:typeof options)=>Math.min(items.length,...plans.map(p=>p.missing.length));
   const improves=bestMissing(fallback)<bestMissing(options)&&fallback.some(p=>p.missing.length===bestMissing(fallback)&&p.lines.some(l=>l.items.some(i=>i.matchNote?.includes('full-cream milk'))));
   if(improves){if(preferences.allowFatChange){reqs=fallbackReqs;options=fallback;}else canTryFatChange=true;}
  }
  const coverage=preferences.singleRetailer&&!options.length?retailerCoverage(reqs,preferences).slice(0,3):[];
  const closest=coverage[0];
  const reason=preferences.singleRetailer?`No single retailer can fulfil all ${reqs.length} basket lines under your current comparison rules.${closest?` Closest: ${closest.store} (${closest.matched}/${reqs.length}); missing: ${closest.missing.slice(0,5).join(', ')}${closest.missing.length>5?'…':''}.`:''}  ${reqs.filter(r=>r.offers.some(o=>o.inStock===true)).length}/${reqs.length} lines have at least one recently reported in-stock compatible offer. ${reqs.filter(r=>r.offers.some(o=>o.recordedStock!==false&&o.inStock!==false&&(!o.preorder||preferences.allowPreorders===true))).length}/${reqs.length} have compatible recorded offers not explicitly out of stock. Try allowing different packs, other brands or recorded offers with unconfirmed stock. If no store covers all items, try multiple retailers. Your original basket is unchanged.`:'No compatible plan satisfies these preferences. Your original basket is unchanged.';
  return {options,diagnostics:{canTryFatChange,sources:sources.length,candidates:candidates.length,requirementsWithRecentOffers:reqs.filter(r=>r.offers.some(o=>o.inStock===true)).length,requirementsWithRecordedOffers:reqs.filter(r=>r.offers.some(o=>o.recordedStock!==false&&o.inStock!==false&&(!o.preorder||preferences.allowPreorders===true))).length,coverage},...(!options.length?{error:reason}:{})};
 }catch(e){console.error('Basket optimization:',e);return {error:'Could not optimize the basket. Your original items are unchanged.',options:[],diagnostics:null};}finally{release();}
}
export async function basketAlternatives(item:CartItem){
 if(!validRequest([item])||!validIds([item]).length)return {error:'Re-add this older item from search to compare offers.'};
 const release=admit('basket-alternatives',120,10);if(!release)return {error:'Basket service busy. Retry shortly.'};
 try{const {sources,aliases}=await resolveBasketSources([item]);const candidates=await groupedLookup('display_group',[...new Set(sources.map(o=>o.display_group))]);
 const req=requirementsFromOffers([item],sources,candidates,{flexiblePacks:true,allowExcess:false,deliveryEstimate:null},aliases)[0];
 if(!req.pack)return {offers:[]};const target=req.pack.value*req.qty;
 return {offers:req.offers.flatMap(o=>{const size=parseSize(o.sizeKey);if(o.id===(aliases.get(item.id)||item.id)||!size||o.inStock!==true||!o.storeUrl)return [];const qty=target/size.value;return Number.isSafeInteger(qty)&&qty>0&&qty<=MAX_PACKS?[{...o,qty}]:[];}).sort((a,b)=>a.price*a.qty-b.price*b.qty).slice(0,20)};
 }catch(e){console.error('Basket alternatives:',e);return {error:'Unable to compare alternatives. Your item is unchanged.'};}finally{release();}
}
export async function processSmartList(listText: string) {
 const result=await resolveUnifiedList(listText);
 if(result.error)return {error:result.error};
 return {items:[],summary:(result.lines||[]).map(l=>({line:l.line,status:l.choices.length?'suggestion':'miss',msg:l.message,choices:l.choices.map(c=>({label:c.label,items:[c.item],mismatches:c.mismatches}))}))};
}
export async function extractTextFromImage(base64Image: string) {
    if (typeof base64Image !== 'string' || base64Image.length > 3 * 1024 * 1024 || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(base64Image))
        return { error: 'Use a JPEG, PNG or WebP image no larger than 2MB.' };
    const release = admit('grocery-ocr', 20, 3);
    if (!release)
        return { error: 'Image processing busy. Retry shortly.' };
    try {
        const apiKey = process.env.GROQ_API_KEY;
        const model = process.env.GROQ_VISION_MODEL;
        if (!model)
            return { error: "Image reading is not configured. Paste your list or upload a text file." };
        if (!apiKey)
            return { error: "Missing GROQ_API_KEY in environment." };
        const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            signal: AbortSignal.timeout(25000),
            headers: {
                "Authorization": `Bearer ${apiKey}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                model,
                messages: [
                    {
                        role: "user",
                        content: [
                            {
                                type: "text",
                                text: "Extract the grocery list from this image. Return ONLY the items and their quantities, one per line. Do not include introductory text, markdown formatting, bullet points, or numbers at the start of the lines."
                            },
                            {
                                type: "image_url",
                                image_url: { url: base64Image }
                            }
                        ]
                    }
                ],
                temperature: 0.1,
                max_tokens: 512
            })
        });
        if (!response.ok) {
            console.error("Vision API Error:", await response.text());
            return { error: "Failed to read the image. The image might be too complex or blurry." };
        }
        const data = await response.json();
        const text = data?.choices?.[0]?.message?.content;
        return typeof text === 'string' && text.trim() ? { text: text.trim().slice(0, 10000) } : { error: 'No grocery text found.' };
    }
    catch (error: any) {
        console.error("OCR Exception:", error);
        return { error: "Network error while reading the image." };
    }
    finally {
        release();
    }
}
