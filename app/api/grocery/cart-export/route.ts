import { NextResponse } from 'next/server';
import { serverSupabase } from '@/lib/supabaseServer';
import { admit } from '@/lib/grocery/limits';
import { refreshBasket } from '@/actions';
import type { CartItem } from '@/lib/grocery/basket';
import { shopifyProduct, selectedPack, validVariant, linkForCart, type ShopifyRetailer } from '@/lib/grocery/retailer-cart';

export const maxDuration=30;
const headers={'Cache-Control':'no-store'};
type Row={offer_id:string;catalog_kind:string;retailer:string;sku_key:string;product_url:string;
  quantity_kind:string|null;quantity_min:number|string|null;quantity_max:number|string|null;quantity_unit:string|null};
type Mapping=Row&{candidate_variant_id:string};
type Product={title:string;handle:string;variants:{id:string|number;sku:string|null;title:string;available:boolean}[]};
const same=(a:Row,b:Row)=>a.offer_id===b.offer_id && a.catalog_kind===b.catalog_kind &&
  a.retailer===b.retailer && a.sku_key===b.sku_key && a.product_url===b.product_url &&
  a.quantity_kind===b.quantity_kind && a.quantity_unit===b.quantity_unit &&
  (a.quantity_min===null?b.quantity_min===null:b.quantity_min!==null&&Number(a.quantity_min)===Number(b.quantity_min)) &&
  (a.quantity_max===null?b.quantity_max===null:b.quantity_max!==null&&Number(a.quantity_max)===Number(b.quantity_max));
const fields='offer_id,catalog_kind,retailer,sku_key,product_url,quantity_kind,quantity_min,quantity_max,quantity_unit';
const reply=(data:unknown,status=200)=>NextResponse.json(data,{status,headers});
export async function POST(request:Request){
  const release=admit('retailer-cart-export',30,3);
  if(!release)return reply({error:'Cart export is busy. Try again shortly.'},429);
  try{
    const raw=await request.text();
    if(raw.length>256000)return reply({error:'Basket request is too large.'},413);
    let items:CartItem[];
    try{items=JSON.parse(raw).items;}catch{return reply({error:'Invalid basket.'},400);}
    if(!Array.isArray(items)||!items.length||items.length>50)return reply({error:'Invalid basket.'},400);
    const checked=await refreshBasket(items);
    if(!checked.items)return reply({error:checked.error||'Could not verify your basket.'},400);
    if(checked.changes?.some(c=>!['Recorded offer only. Confirm current price and stock at retailer.','Currently unavailable or stock not confirmed.'].includes(c.message)))
      return reply({error:'Your offers changed. Recheck your basket before exporting.'},409);
    const current=checked.items;
    if(current.length!==items.length||current.some((x,i)=>x.id!==items[i].id||x.qty!==items[i].qty||!x.storeUrl))
      return reply({error:'Could not verify the selected offers.'},409);
    const db=serverSupabase();
    if(!db)return reply({error:'Cart export is unavailable. Use the manual checklist.'},503);
    const ids=current.map(i=>i.id);
    const [m,c]=await Promise.all([
      db.from('grocery_retailer_cart_metadata').select(fields+',candidate_variant_id').in('offer_id',ids),
      db.from('grocery_presentation_catalog').select(fields+',source_stock').in('offer_id',ids)
    ]);
    if(m.error||c.error)throw Error('Cart metadata unavailable');
    const mappings=new Map(((m.data||[]) as unknown as Mapping[]).map(y=>[y.offer_id,y] as const));
    const liveRows=new Map(((c.data||[]) as unknown as (Row&{source_stock:boolean|null})[]).map(y=>[y.offer_id,y] as const));
    let retailer:ShopifyRetailer|undefined;
    const jobs:{item:CartItem;map:Mapping;url:string;handle:string}[]=[];
    const problems:{id:string;reason:string}[]=[];
    for(const item of current){
      const candidate=mappings.get(item.id),offer=liveRows.get(item.id);
      const reject=(reason:string)=>problems.push({id:item.id,reason});
      if(!candidate||!offer||!same(candidate,offer)){reject('No current exact cart mapping');continue;}
      const p=shopifyProduct(offer.product_url,offer.retailer);
      const saved=shopifyProduct(item.storeUrl,offer.retailer);
      if(!p||!saved||p.handle!==saved.handle||!validVariant(candidate.candidate_variant_id)||
         (p.variant&&p.variant!==candidate.candidate_variant_id)||(saved.variant&&saved.variant!==candidate.candidate_variant_id)){
        reject('Product link or variant differs');continue;
      }
      if(retailer&&retailer!==p.store){reject('Export one retailer at a time');continue;}
      retailer=p.store;
      if(offer.source_stock===false||item.preorder){reject('Reported unavailable or preorder');continue;}
      if(candidate.quantity_kind!=='exact'||candidate.quantity_min===null||candidate.quantity_max===null||
         Number(candidate.quantity_min)<=0||Number(candidate.quantity_min)!==Number(candidate.quantity_max)||
         !['g','ml','pc'].includes(candidate.quantity_unit||'')){
        reject('Pack is not an exact verified quantity');continue;
      }
      jobs.push({item,map:candidate,url:'https://'+p.host+'/products/'+p.handle+'.js',handle:p.handle});
    }
    if(problems.length||!retailer)return reply({error:'This retailer basket cannot be exported in full yet. Use the existing checklist.',problems},422);
    // Read-only public Shopify endpoint; never send cookies, auth, customer details,
    // cart mutations or follow redirects. Limit concurrency and overall wait.
    const deadline=AbortSignal.timeout(14000);
    const cache=new Map<string,Promise<Product>>();
    const get=(url:string)=>{
      let task=cache.get(url);
      if(!task){task=(async()=>{
        const r=await fetch(url,{cache:'no-store',redirect:'error',credentials:'omit',
          signal:AbortSignal.any([deadline,AbortSignal.timeout(4500)]),headers:{Accept:'application/json'}});
        if(!r.ok)throw Error('Merchant product unavailable');
        const p=await r.json() as Product;
        if(!p||typeof p.title!=='string'||typeof p.handle!=='string'||!Array.isArray(p.variants))throw Error('Unexpected merchant data');
        return p;
      })();cache.set(url,task);}
      return task;
    };
    const lines:{variant:string;qty:number}[]=[];
    for(let i=0;i<jobs.length;i+=5){
      await Promise.all(jobs.slice(i,i+5).map(async j=>{
        const reject=(reason:string)=>problems.push({id:j.item.id,reason});
        try{
          const p=await get(j.url);
          if(p.handle!==j.handle){reject('Merchant product handle changed');return;}
          const matches=p.variants.filter(v=>
            (typeof v.id==='string'||Number.isSafeInteger(v.id))&&String(v.id)===j.map.candidate_variant_id);
          const v=matches[0];
          if(matches.length!==1||!v||typeof v.sku!=='string'||v.sku.trim().toLowerCase()!==j.map.sku_key.trim().toLowerCase()){
            reject('Live variant or SKU differs');return;
          }
          if(v.available!==true){reject('Merchant reports unavailable');return;}
          const pack=typeof v.title==='string'?selectedPack(p.title,v.title,p.variants.length):null;
          if(!pack||pack.unit!==j.map.quantity_unit||pack.value!==Number(j.map.quantity_min)){
            reject('Live pack size could not be confirmed');return;
          }
          lines.push({variant:j.map.candidate_variant_id,qty:j.item.qty});
        }catch{reject('Merchant verification unavailable');}
      }));
    }
    if(problems.length||lines.length!==items.length)return reply({error:'Some items could not be verified with the retailer. No partial cart was created.',problems},422);
    // Preserve input order, and reject duplicate variants rather than silently merge.
    const url=linkForCart(retailer, jobs.map(j=>({variant:j.map.candidate_variant_id,qty:j.item.qty})));
    if(!url)return reply({error:'This basket cannot be exported safely. Use the checklist.'},422);
    return reply({url,packs:current.reduce((n,x)=>n+x.qty,0)});
  }catch(e){
    console.error('Retailer cart export:',e);
    return reply({error:'Cart export is unavailable. Your basket is unchanged; use the manual checklist.'},503);
  }finally{release();}
}
