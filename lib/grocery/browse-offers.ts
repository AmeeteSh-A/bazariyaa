import { serverSupabase } from '@/lib/supabaseServer';

export type BrowseOffer = {
  retailer:string; sku_key:string; title:string; brand:string|null; category:string|null;
  product_url:string; image_url:string|null; price:number; observed_date:string;
  source_stock:boolean|null; quantity_kind:'exact'|'approx'|'range'|'unknown';
  quantity_min:number|null; quantity_max:number|null; quantity_unit:string|null; shared_page:boolean; flags:string[];
};
export type BrowseOffers = {total:number;items:BrowseOffer[];retailers:string[]};
export async function getBrowseOffers(q:string, vendor='', offset=0, limit=48):Promise<BrowseOffers> {
  const db=serverSupabase(); if(!db) throw new Error('Grocery database unavailable');
  const {data,error}=await db.rpc('search_grocery_browse_offers',{q:q.slice(0,200),vendor:vendor.slice(0,100),page_offset:offset,page_size:limit});
  if(error) throw new Error(error.message);
  if(!data||!Array.isArray(data.items)||!Array.isArray(data.retailers)||!Number.isSafeInteger(data.total))throw new Error('Invalid additional inventory response');
  return data as BrowseOffers;
}
export function browseCatalogHref(q='',vendor='',page=1){
  const p=new URLSearchParams(); if(q)p.set('q',q); if(vendor)p.set('retailer',vendor); if(page>1)p.set('page',String(page));
  return `/grocery/catalog${p.size?'?'+p.toString():''}`;
}
