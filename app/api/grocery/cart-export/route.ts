import { NextResponse } from 'next/server';
import { serverSupabase } from '@/lib/supabaseServer';
import { admit } from '@/lib/grocery/limits';
import { refreshBasket } from '@/actions';
import type { CartItem } from '@/lib/grocery/basket';
import { shopifyProduct, validVariant, linkForCart, type ShopifyRetailer } from '@/lib/grocery/retailer-cart';

export const maxDuration=30;
const headers={'Cache-Control':'no-store'};
type Row={offer_id:string;catalog_kind:string;retailer:string;sku_key:string;product_url:string;
  quantity_kind:string|null;quantity_min:number|string|null;quantity_max:number|string|null;quantity_unit:string|null};
type SourceMeasure={kind:string;min:number|string;max:number|string;unit:string};
type Proof=Row&{pack_basis?:string;source_quantity?:SourceMeasure|null;selling_unit?:string|null;version:number;candidate_variant_id:string;source_snapshot:string;source_stock:boolean|null;source_url:string;source:string;source_id:string};
type Mapping=Row&{candidate_variant_id:string;source_snapshot:string;offline_evidence:Proof|null};
const same=(a:Row,b:Row)=>a.offer_id===b.offer_id && a.catalog_kind===b.catalog_kind &&
  a.retailer===b.retailer && a.sku_key===b.sku_key && a.product_url===b.product_url &&
  a.quantity_kind===b.quantity_kind && a.quantity_unit===b.quantity_unit &&
  (a.quantity_min===null?b.quantity_min===null:b.quantity_min!==null&&Number(a.quantity_min)===Number(b.quantity_min)) &&
  (a.quantity_max===null?b.quantity_max===null:b.quantity_max!==null&&Number(a.quantity_max)===Number(b.quantity_max));
type Measure={kind:string;min:number;max:number;unit:string};
function measure(kind:unknown,low:unknown,high:unknown,unit:unknown):Measure|null{
  if((typeof low!=='number'&&typeof low!=='string')||(typeof high!=='number'&&typeof high!=='string')||
     !['g','ml','pc'].includes(String(unit)))return null;
  const min=Number(low),max=Number(high);
  if(!Number.isFinite(min)||!Number.isFinite(max)||min<=0||
     (unit==='pc'&&(!Number.isInteger(min)||!Number.isInteger(max)))||
     !(kind==='range'?max>min:(kind==='exact'||kind==='approx')&&max===min))return null;
  return {kind:String(kind),min,max,unit:String(unit)};
}
function compatible(a:Measure,b:Measure){
  return a.unit===b.unit&&((a.min===b.min&&a.max===b.max)||
    (a.min===a.max&&b.min<=a.min&&a.min<=b.max)||(b.min===b.max&&a.min<=b.min&&b.min<=a.max));
}
function provenPack(m:Mapping,p:Proof){
  const a=measure(m.quantity_kind,m.quantity_min,m.quantity_max,m.quantity_unit);
  if(p.version===1)return !!a;
  const q=p.source_quantity,b=q&&measure(q.kind,q.min,q.max,q.unit);
  if(p.pack_basis==='compatible_measure')return !!a&&!!b&&compatible(a,b);
  const unknown=(m.quantity_kind===null||m.quantity_kind==='unknown')&&m.quantity_min===null&&m.quantity_max===null&&m.quantity_unit===null;
  if(p.pack_basis==='source_measure')return unknown&&!!b;
  if(p.pack_basis==='selling_unit')return unknown&&!q&&['bunch','pack','box','bag','tray','bundle','carton'].includes(p.selling_unit||'');
  return false;
}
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
      db.from('grocery_retailer_cart_metadata').select(fields+',candidate_variant_id,source_snapshot,offline_evidence').in('offer_id',ids),
      db.from('grocery_presentation_catalog').select(fields+',source_stock,flags').in('offer_id',ids)
    ]);
    if(m.error||c.error)throw Error('Cart metadata unavailable');
    const mappings=new Map(((m.data||[]) as unknown as Mapping[]).map(y=>[y.offer_id,y] as const));
    const liveRows=new Map(((c.data||[]) as unknown as (Row&{source_stock:boolean|null;flags:string[]|null})[]).map(y=>[y.offer_id,y] as const));
    let retailer:ShopifyRetailer|undefined;
    const jobs:{item:CartItem;map:Mapping}[]=[];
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
      if(p.store==='razitrade'&&[
        ['banana-5kg','44104765276358'],
        ['apple-royal-gala-box-18-kg','46086377078982'],
        ['avocado-fuerte-box-approx-4kg','44199710195910'],
      ].some(([h,v])=>p.handle===h&&candidate.candidate_variant_id===v)){
        reject('Retailer listing was confirmed unavailable');continue;
      }
      if(retailer&&retailer!==p.store){reject('Export one retailer at a time');continue;}
      retailer=p.store;
      if(offer.source_stock===false||item.preorder||offer.flags?.includes('preorder')){
        reject('Reported unavailable or preorder');continue;
      }
      // Only accept the installed, proven variant and pack binding.
      // Existing seed mappings without proof are deliberately not eligible.
      const proof=candidate.offline_evidence;
      if(!proof||![1,2].includes(proof.version)||!same(proof,candidate)||
         proof.candidate_variant_id!==candidate.candidate_variant_id||
         proof.source_snapshot!==candidate.source_snapshot||
         !/^\d{4}-\d{2}-\d{2}$/.test(proof.source_snapshot)||
         typeof proof.source!=='string'||!proof.source||typeof proof.source_id!=='string'||(!proof.source_id&&proof.source!=='excel')||
         ![true,false,null].includes(proof.source_stock)){
        reject('No verified stored variant and pack evidence');continue;
      }
      const source=typeof proof.source_url==='string'?shopifyProduct(proof.source_url,offer.retailer):null;
      if(!source||source.handle!==p.handle||(source.variant&&source.variant!==candidate.candidate_variant_id)){
        reject('Stored source product link differs');continue;
      }
      if(proof.source_stock===false){reject('Stored source reports unavailable');continue;}
      if(!provenPack(candidate,proof)){
        reject('Pack quantity could not be verified');continue;
      }
      // The variant identifies the retailer's actual sellable pack. For
      // approximate/range packs no exact weight is inferred or sent.
      jobs.push({item,map:candidate});
    }
    if(problems.length||!retailer||jobs.length!==items.length)
      return reply({error:'This retailer basket cannot be exported in full yet. Use the existing checklist.',problems},422);
    // Offline link construction only: no retailer requests, cookies or cart mutation.
    // Preserve input order, and reject duplicate variants rather than silently merge.
    const url=linkForCart(retailer, jobs.map(j=>({variant:j.map.candidate_variant_id,qty:j.item.qty})));
    if(!url)return reply({error:'This basket cannot be exported safely. Use the checklist.'},422);
    return reply({url,packs:current.reduce((n,x)=>n+x.qty,0)});
  }catch(e){
    console.error('Retailer cart export:',e);
    return reply({error:'Cart export is unavailable. Your basket is unchanged; use the manual checklist.'},503);
  }finally{release();}
}
