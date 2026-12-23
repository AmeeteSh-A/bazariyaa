import {intentMatch,tentativeFruitPack} from './shopping-intent';
import { normalizePack, parseSize, safeUrl, type CartItem, type Preferences, type Requirement } from './basket';
import { offerCartItem, trustedQuantity } from './offer-types';
import type { GroupedOffer } from './grouped-shape';
import { titleSignature } from './identity';
const norm=(x:unknown)=>String(x??'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const known=(x:unknown)=>!!norm(x)&&!['unknown','generic','unbranded','na','n a','none'].includes(norm(x));
const hasConflict=(o:GroupedOffer)=>o.flags.some(f=>/conflict|disagreement|unverified|unknown_retailer|invalid_|preorder|snapshot_date_mismatch/.test(f));
const cleanTitle=(o:GroupedOffer,removeBrand=false,removeOrigin=false)=>{
 let t=' '+norm(titleSignature(o.title))+' ';
 for(const value of [removeBrand?o.brand:null,removeOrigin?o.display_origin:null]){const n=norm(value);if(n)t=t.replace(' '+n+' ',' ');}
 return t.trim().replace(/\s+/g,' ');
};
export function exactOfferPack(o:GroupedOffer){return o.exact_pack===true&&trustedQuantity(o)&&!!normalizePack(o.quantity_min,o.quantity_unit);}
export function comparableOffer(o:GroupedOffer){return exactOfferPack(o)&&!hasConflict(o);}
export function compatibleOffer(a:GroupedOffer,b:GroupedOffer,allowBrands=false):boolean{
 if(!comparableOffer(a)||!comparableOffer(b)||a.quantity_unit!==b.quantity_unit)return false;
 if(a.offer_id===b.offer_id)return true;
 if((a.comparison_group||a.display_group)!==(b.comparison_group||b.display_group)||a.organic_evidence!==b.organic_evidence||norm(a.display_form)!==norm(b.display_form))return false;
 const produce=['fruits','vegetables'].includes(norm(a.department))&&norm(a.department)===norm(b.department);
 const brandA=norm(a.brand||a.display_brand),brandB=norm(b.brand||b.display_brand);
 const sameBrand=brandA===brandB;
 if(!sameBrand&&(!allowBrands||!known(brandA)||!known(brandB)))return false;
 if(produce){
  // Origin can vary, but explicit variety/form evidence is mandatory for automatic replacement.
  if(!known(a.display_variety)||norm(a.display_variety)!==norm(b.display_variety)||norm(a.display_form)!=='fresh')return false;
  return (sameBrand&&(known(brandA)||['generic','unbranded'].includes(brandA))||!sameBrand&&allowBrands)&&cleanTitle(a,!sameBrand,true)===cleanTitle(b,!sameBrand,true);
 }
 if(!known(brandA)||!known(brandB)||norm(a.display_origin)!==norm(b.display_origin)||norm(a.display_variety)!==norm(b.display_variety))return false;
 // Same explicit title signature, real brand and common group; display grouping alone is insufficient.
 // Different brands require structured common concept and explicit opt-in, not fuzzy similarity.
 if(!sameBrand)return !!a.concept_id&&a.concept_id===b.concept_id&&known(a.display_form)&&cleanTitle(a,true)===cleanTitle(b,true);
 return cleanTitle(a)===cleanTitle(b);
}
export function currentOfferItem(o:GroupedOffer,qty:number):CartItem|null{
 const i=offerCartItem(o,qty);if(!i)return null;
 return {...i,groupKey:o.comparison_group||o.display_group,productKey:o.comparison_group||o.display_group,variantLabel:o.display_brand||o.brand||'',...(!exactOfferPack(o)?{sizeKey:'unknown',sizeLabel:i.sizeLabel}:{})};
}
export function matchesSavedOffer(i:CartItem,o:GroupedOffer,next:CartItem){
 const same=(a:unknown,b:unknown)=>String(a??'').trim().toLowerCase()===String(b??'').trim().toLowerCase();
 const old=parseSize(i.sizeKey),actual=parseSize(next.sizeKey);
 const packOk=old&&actual?old.value===actual.value&&old.unit===actual.unit:!old&&!actual&&same(i.sizeLabel.replace(/\s*·\s*unverified$/i,''),next.sizeLabel);
 return !!packOk&&same(i.listingTitle,o.title)&&same(i.storeName,o.retailer)&&(!i.productId||i.productId===o.product_id)&&safeUrl(i.storeUrl)===next.storeUrl;
}
export function requirementsFromOffers(items:CartItem[],sources:GroupedOffer[],candidates:GroupedOffer[],prefs:Preferences,aliases:ReadonlyMap<string,string>=new Map()):Requirement[]{
 const map=new Map(sources.map(o=>[o.offer_id,o]));
 return items.map(i=>{
  const source=map.get(aliases.get(i.id)||i.id),next=source&&currentOfferItem(source,i.qty);
  const tentative=source&&prefs.shoppingIntent&&prefs.allowUnconfirmed?tentativeFruitPack(source):null;
  const existingPack=parseSize(i.sizeKey);
  // An unknown package can be retained as itself, never compared to another unknown package.
  const opaque=source&&prefs.shoppingIntent&&prefs.allowUnconfirmed&&!existingPack&&!tentative&&next&&matchesSavedOffer(i,source,next)&&!source.flags.some(f=>/invalid_|unknown_retailer|source_identity|snapshot_date_mismatch|preorder/.test(f))?{value:1,unit:"pack"}:null;
  const pack=existingPack||tentative||opaque||null;
  const offers:CartItem[]=[];
  if(source&&next&&pack&&matchesSavedOffer(i,source,next)&&(comparableOffer(source)||tentative)){
   for(const o of new Map([source,...candidates].map(o=>[o.offer_id,o])).values()){
    if(hasConflict(o))continue;
    const verified=comparableOffer(o), provisional=!verified&&prefs.shoppingIntent&&prefs.allowUnconfirmed?tentativeFruitPack(o):null;
    const p=verified?normalizePack(o.quantity_min,o.quantity_unit):provisional;
    if(!p||p.unit!==pack.unit)continue;
    const exact=compatibleOffer(source,o,prefs.shoppingIntent?false:prefs.allowBrandSubstitution===true);
    const match=o.offer_id===source.offer_id||exact?{rank:0,note:o.offer_id===source.offer_id?'Original offer':'Compatible product'}:prefs.shoppingIntent?intentMatch(source,o,prefs.allowBrandSubstitution===true,prefs.allowFatChange===true):null;
    if(!match)continue;
    const item=currentOfferItem(o,i.qty);if(!item)continue;
    offers.push({...item,matchRank:match.rank,matchNote:match.note,...(provisional?{planningPack:provisional}:{})});
   }
  }
  if(opaque&&next)offers.push({...next,planningPack:opaque,matchRank:0,matchNote:"Keep original package; exact contents unspecified"});
  return {id:i.id,title:i.listingTitle||i.title,pack,qty:i.qty,offers,quantityUnconfirmed:!existingPack&&!!(tentative||opaque)};
 });
}
