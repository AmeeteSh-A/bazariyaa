import { serverSupabase } from '@/lib/supabaseServer';
import type { Offer,OfferResults,HistoryPoint } from './offer-types';
export async function unifiedSearch(q='',vendor='',category='',sort='relevance',offset=0,limit=48,constraints:Record<string,string|number|boolean>={}):Promise<OfferResults>{
 const db=serverSupabase();if(!db)throw new Error('Database unavailable');
 const {data,error}=await db.rpc('grocery_search_unified',{q:q.slice(0,200),vendor:vendor.slice(0,100),cat:category.slice(0,500),sort_by:sort,page_offset:offset,page_size:limit,opts:constraints});
 if(error||!data||!Array.isArray(data.items)||!Array.isArray(data.retailers)||!Array.isArray(data.categories)||!Number.isSafeInteger(data.total))throw new Error(error?.message||'Invalid catalog response');
 return data;
}
export async function offerDetail(id:string):Promise<{offer:Offer|null;history:HistoryPoint[]}>{
 const db=serverSupabase();if(!db)throw new Error('Database unavailable');
 const {data,error}=await db.rpc('grocery_offer_history',{offer:id});
 if(error||!data||!Array.isArray(data.history))throw new Error(error?.message||'Invalid history response');return data;
}
export async function lookupOffers(ids:string[]):Promise<Offer[]>{
 if(!ids.length)return [];const db=serverSupabase();if(!db)throw new Error('Database unavailable');
 const {data,error}=await db.from('grocery_offer_catalog').select('*').in('offer_id',ids);
 if(error)throw new Error(error.message);return (data||[]) as Offer[];
}
