import {serverSupabase} from '@/lib/supabaseServer';
import {parseGroceryQuery,correctedDisplay,type GroceryFilters} from './query';
import {broadDepartment,type BrowseRow} from './navigation';
import {groupedSection,type GroupedRow} from './grouped-shape';
type Options={exact?:boolean;filters?:GroceryFilters;offset?:number;limit?:number;autocomplete?:boolean;importedNav?:string};
export async function groupedBrowseRows():Promise<BrowseRow[]>{
 const db=serverSupabase();if(!db)throw Error('Database unavailable');const {data,error}=await db.rpc('grocery_grouped_browse_nodes');if(error||!Array.isArray(data))throw Error(error?.message||'Invalid navigation response');return data;
}
type GroupedResults={groups:GroupedRow[];total:number;offer_total:number;facets:Record<string,any[]>;corrected?:string};
export async function groupedRows(q:string,filters:GroceryFilters={},exact=false,offset=0,limit=50,autocomplete=false):Promise<GroupedResults>{
 const db=serverSupabase();if(!db)throw Error('Database unavailable');
 const fetch=async(text:string):Promise<GroupedResults>=>{const {data,error}=await db.rpc('grocery_search_grouped',{q:text,filters:autocomplete?{...filters,_autocomplete:true}:filters,exact_mode:exact,page_offset:offset,page_size:limit});if(error||!data||!Array.isArray(data.groups)||!Number.isSafeInteger(data.total)||!Number.isSafeInteger(data.offer_total))throw Error(error?.message||'Invalid grouped search response');return data;};
 const initial=await fetch(q);
 if(initial.total||exact||autocomplete||!q.trim()||filters.type||q.split(/ +/).length>8)return initial;
 const {data:corrected,error}=await db.rpc('grocery_grouped_correct_query',{q});
 if(error||typeof corrected!=='string'||corrected===q)return initial;
 const result=await fetch(corrected);return result.total?{...result,corrected}:initial;
}
export function groupHref(key:string,listing?:string){return '/grocery?'+new URLSearchParams({type:key,expand:key,...(listing?{listing}:{})});}
export function groupSuggestions(rows:GroupedRow[]){return rows.flatMap(g=>{const o=g.offers[0];return o?[{id:g.key,label:g.title,fill:g.title,kind:'product' as const,href:groupHref(g.key,o.offer_id),image:o.image_url,meta:`${new Set(g.offers.map(x=>x.retailer)).size} retailer(s) · AED ${Number(o.price).toFixed(2)} recorded`}]:[];});}
export async function searchIntegratedGroceries(query:string,options:Options={}){
 const parsed=parseGroceryQuery(query);if(parsed.error)throw Error(parsed.error);
 const filters:GroceryFilters={...options.filters,...parsed.filters};
 if(typeof options.filters?.max_price==='number'&&typeof parsed.filters.max_price==='number')filters.max_price=Math.min(options.filters.max_price,parsed.filters.max_price);
 const department=broadDepartment(parsed.text);if(department&&!filters.nav)filters.nav=department;
 const offset=options.offset??0,limit=options.limit??50;
 const data=await groupedRows(department?'':parsed.text,options.autocomplete?{...filters,_prefix:true}:filters,!!options.exact,offset,limit);
 return {sections:(data.groups as GroupedRow[]).map(groupedSection),facets:data.facets||{},total:data.total,offer_total:data.offer_total,next_cursor:offset+limit<data.total?offset+limit:null,interpreted:{query:parsed.original,corrected_query:correctedDisplay(parsed,data.corrected||null),quantity:parsed.quantity,pack_pattern:parsed.filters.preferred_pack_pattern??null,department:department??null,filters}};
}
