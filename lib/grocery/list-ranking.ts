/** Product identity is a hard constraint; brand, price and pack size may be reviewed separately. */
import {normalizeText,groceryWord} from './query';
const words=(x:unknown)=>normalizeText(String(x??'')).split(' ').filter(Boolean);
const tokens=(x:unknown)=>words(x).map(groceryWord);
const same=(a:string[],b:string[])=>[...a].sort().join(' ') === [...b].sort().join(' ');
const forms=new Set(['leaf','leave','stem','seed','peel','skin','juice','nectar','drink','smoothie','powder','flour','chip','crisp','puree','purée','sauce','paste','extract','essence','flavor','flavour','flavored','flavoured','jam','jelly','syrup','dried','candied','frozen','canned','slice','sliced','cube','cubed','chopped','diced','cut','salad','mix','mixed','assorted','medley','serum','shampoo','soap','oil','vinegar','biscuit','cake','candy','yogurt','yoghurt','milk','tea','bar','snack']);
const materialForms=new Set(['juice','nectar','powder','flour','puree','purée','paste','extract','essence','sauce','chip','crisp','jam','jelly','syrup','dried','candied','frozen','canned','vinegar','processed']);
const descriptors=new Set([...forms,'green','red','golden','yellow','black','white','unripe','ripe','cooking','raw','fresh','low','full','fat','cream','skimmed','organic','salted','unsalted','lactose','sugar','gluten','free','non']);
export function safeIdentityAlias(query:string,canonical:string|undefined){
 if(!canonical)return undefined;
 const target=tokens(canonical);
 return tokens(query).some(w=>descriptors.has(w)&&!target.includes(w))?undefined:canonical;
}
export function listProductRank(query:string,groupTitle:string,offer:{title:string;display_variant?:string;display_variety?:string|null;display_form?:string;family?:string;department?:string;display_brand?:string},intendedProduce=false):number|null{
 const q=tokens(query),family=tokens(offer.family);
 const brand=tokens(offer.display_brand);
 const clean=(value:unknown)=>{
  const words=tokens(value);
  if(!brand.length||brand.some(w=>q.includes(w)))return words;
  const at=words.findIndex((_,i)=>brand.every((w,j)=>words[i+j]===w));
  return at<0?words:[...words.slice(0,at),...words.slice(at+brand.length)];
 };
 const group=clean(groupTitle),variant=clean(offer.display_variant),title=clean(offer.title);
 if(!q.length)return null;
 // Group and variant are preferred to seller titles; a brand can contain a product/form word.
 const semantic=[...group,...variant,...tokens(offer.display_form),...title];
 const match=q.every(w=>semantic.includes(w)||family.includes(w));
 if(!match)return null;
 // A plain fruit/vegetable is not its leaf, juice, powder, cosmetic or another processed product.
 // For produce, require the catalogue family where present; this also rejects apple-flavoured snacks.
 const produce=['fruits','vegetables'].includes(offer.department||'');
 const familyMatches=family.length>0&&family.every(w=>q.includes(w));
 const plainProduce=produce||intendedProduce||!offer.department;
 if(semantic.some(w=>(materialForms.has(w)||(plainProduce&&forms.has(w)))&&!q.includes(w)&&!family.includes(w)))return null;
 if(q.length===1&&family.length&&!familyMatches&&!same(q,group)&&!same(q,variant))return null;
 // Preserve the existing explicit banana/cooking-banana policy.
 if(q.join(' ')==='banana'&&([groupTitle,offer.display_variant,offer.title].some(v=>/\b((?:green|unripe|cooking|raw|dried) bananas?|bananas? (?:green|unripe|cooking|raw|dried)|plantains?)\b/.test(normalizeText(v||'')))||/^(green|unripe|cooking|plantain)$/.test(normalizeText(offer.display_variety||''))))return null;
 if(same(q,group)||same(q,variant))return 0;
 // A brand/title may contain a query word even if a different group owns it.
 if(!q.every(w=>group.includes(w)||variant.includes(w)||family.includes(w))&&family.length&&!familyMatches)return null;
 if(familyMatches)return 1;
 return 2;
}
