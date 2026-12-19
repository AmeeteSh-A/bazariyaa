import {serverSupabase} from '@/lib/supabaseServer';
import {parseGroceryQuery,correctedDisplay,groceryWord,normalizeText,type ParsedGroceryQuery,type GroceryFilters} from './query';
import {broadDepartment,type BrowseRow} from './navigation';
import {groupedSection,type GroupedRow} from './grouped-shape';
import {stockStatus} from './stock-status';
import {spacingCandidates} from './search-tolerance';
import {effectiveFilterState,stripOverriddenTerms,hasRelaxableFilters,type FilterParam} from './filter-state';
type Options={exact?:boolean;filters?:GroceryFilters;overrides?:FilterParam[];defaultAvailable?:boolean;offset?:number;limit?:number;autocomplete?:boolean;importedNav?:string};
type Entry<T>={expires:number;promise:Promise<T>};
function singleFlight<T>(cache:Map<string,Entry<T>>,key:string,ttl:number,load:()=>Promise<T>):Promise<T>{
 const now=Date.now(),old=cache.get(key);if(old&&old.expires>now)return old.promise;
 if(cache.size>=128){for(const [k,v] of cache){if(v.expires<=now)cache.delete(k);}if(cache.size>=128)cache.delete(cache.keys().next().value!);}
 // Keep an in-flight request shared until it settles; failed requests are not cached.
 const entry:Entry<T>={expires:Infinity,promise:Promise.resolve().then(load)};
 cache.set(key,entry);
 entry.promise.then(()=>{entry.expires=Date.now()+ttl;},()=>{if(cache.get(key)===entry)cache.delete(key);});
 return entry.promise;
}
const navCache=new Map<string,Entry<BrowseRow[]>>();
export function groupedBrowseRows():Promise<BrowseRow[]>{
 return singleFlight(navCache,'nav',60000,async()=>{
  const db=serverSupabase();if(!db)throw Error('Database unavailable');
  const {data,error}=await db.rpc('grocery_grouped_browse_nodes');if(error||!Array.isArray(data))throw Error(error?.message||'Invalid navigation response');return data;
 });
}
type GroupedResults={groups:GroupedRow[];total:number;offer_total:number;facets:Record<string,any[]>;corrected?:string;spacing?:string[];matched_terms?:number|null;query_terms?:number;partial?:{matched:number;total:number};navigation_matches?:unknown};
const suggestionCache=new Map<string,Entry<GroupedResults>>();
export async function groupedRows(q:string,filters:GroceryFilters={},exact=false,offset=0,limit=50,autocomplete=false,browseFallback=false):Promise<GroupedResults>{
 const run=async()=>{
  const db=serverSupabase();if(!db)throw Error('Database unavailable');
  const spacing=browseFallback&&!exact&&q.trim()?spacingCandidates(q,await groupedBrowseRows().catch(()=>[])):[];
  const fetch=async(text:string,relax=false):Promise<GroupedResults>=>{const {data,error}=await db.rpc('grocery_search_grouped',{q:text,filters:{...filters,...(autocomplete?{_autocomplete:true}:{}),...(relax?{_relax_tokens:true}:{}),...(text===q&&!relax&&spacing.length?{_spacing_queries:spacing}:{})},exact_mode:exact,page_offset:offset,page_size:limit});if(error||!data||!Array.isArray(data.groups)||!Number.isSafeInteger(data.total)||!Number.isSafeInteger(data.offer_total))throw Error(error?.message||'Invalid grouped search response');return data;};
  const initial=await fetch(q);
  // Fix only the PRODUCT text; a retailer/brand already resolved from the catalogue stays intact.
  if(initial.total||exact||!q.trim()||filters.type)return {...initial,spacing};
  if(!autocomplete&&q.split(/ +/).length<=8){
   const {data:corrected,error}=await db.rpc('grocery_grouped_correct_query',{q});
   if(!error&&typeof corrected==='string'&&corrected!==q){
    const result=await fetch(corrected);if(result.total)return {...result,corrected};
   }
  }
  // One SQL fallback across all word subsets, with real counts, facets,
  // retailer offer membership and pagination. Never relax cart/list matching.
  const relaxText=spacing.find(candidate=>candidate.split(' ').length>q.split(' ').length)||q;
  if(browseFallback&&!autocomplete&&new Set(relaxText.split(/ +/).filter(Boolean)).size>=2){
   const result=await fetch(relaxText,true);
   if(result.total&&Number.isInteger(result.matched_terms)&&Number.isInteger(result.query_terms))
    return {...result,partial:{matched:Number(result.matched_terms),total:Number(result.query_terms)}};
  }
  return initial;
 };
 const key=JSON.stringify([q,Object.entries(filters).sort(([a],[b])=>a.localeCompare(b)),exact,offset,limit,browseFallback]);
 return autocomplete?singleFlight(suggestionCache,key,10000,run):run();
}
export function groupHref(key:string,listing?:string,query?:string){return '/grocery?'+new URLSearchParams({type:key,expand:key,...(listing?{listing}:{}),...(query?{q:query,prefix:'1'}:{})});}
export function groupSuggestions(rows:GroupedRow[],query?:string){return rows.flatMap(g=>{const rank=(o:GroupedRow['offers'][number])=>{const status=stockStatus({stock:o.source_stock,date:o.observed_date,preorder:o.flags.includes('preorder')});return status.recentOut?4:o.preferred_pack?(status.recentIn?0:1):(status.recentIn?2:3);};const o=[...g.offers].sort((a,b)=>rank(a)-rank(b)||Number(a.price)-Number(b.price))[0];return o?[{id:g.key,label:g.title,fill:query||g.title,kind:'product' as const,href:groupHref(g.key,o.offer_id,query),image:o.image_url,meta:`${new Set(g.offers.map(x=>x.retailer)).size} retailer(s) · AED ${Number(o.price).toFixed(2)} recorded`}]:[];});}
type Entities={retailers:string[];brands:string[];families:string[];produceFamilies:string[];identityAliases:Record<string,string>};
const entityCache=new Map<string,Entry<Entities>>();
export async function parseCatalogQuery(query:string,mode:'browse'|'list'='browse'):Promise<ParsedGroceryQuery&{produceIntent?:boolean;identityAlias?:string}>{
 if(!query.trim()||query.trim().length>200)return parseGroceryQuery(query,mode);
 const entities=await singleFlight(entityCache,'entities',300000,async()=>{
  const db=serverSupabase();if(!db)throw Error('Database unavailable');
  const {data,error}=await db.rpc('grocery_search_entities');
  if(error||!data||!Array.isArray(data.retailers)||!Array.isArray(data.brands)||!Array.isArray(data.families)||!Array.isArray(data.produce_families))throw Error(error?.message||'Invalid search entity metadata; apply migration 15');
  const strings=(x:unknown[])=>x.filter((r):r is string=>typeof r==='string');
  return {retailers:strings(data.retailers),brands:strings(data.brands),families:strings(data.families),produceFamilies:strings(data.produce_families),identityAliases:Object.fromEntries(Object.entries(data.identity_aliases||{}).filter(([,v])=>typeof v==='string')) as Record<string,string>};
 });
 const parsed=parseGroceryQuery(query,mode,entities.retailers,entities.brands,[...entities.families,...Object.keys(entities.identityAliases)]);
 const identityAlias=Object.hasOwn(entities.identityAliases,parsed.text)?entities.identityAliases[parsed.text]:undefined;
 const words=new Set((parsed.text+' '+(identityAlias||'')).split(' ').filter(Boolean).map(groceryWord));
 const produceIntent=entities.produceFamilies.some(f=>{const terms=normalizeText(f).split(' ').filter(Boolean).map(groceryWord);return terms.length>0&&terms.every(w=>words.has(w));});
 return {...parsed,produceIntent,identityAlias};
}
export async function searchIntegratedGroceries(query:string,options:Options={}){
 const parsed=await parseCatalogQuery(query);if(parsed.error)throw Error(parsed.error);
 const filters=effectiveFilterState(parsed.filters,options.filters,options.overrides,options.defaultAvailable);
 if(!hasRelaxableFilters(filters))delete filters.show_others;
 const stripped=stripOverriddenTerms(parsed.text,parsed.filters,filters.show_others?[...(options.overrides||[]),'form','phrase']:options.overrides||[]);
 const productText=filters.show_others?(stripped||parsed.text):stripped;
 if(typeof filters.min_price==='number'&&typeof filters.max_price==='number'&&filters.min_price>filters.max_price)throw Error('Minimum price must not exceed maximum price.');
 if(typeof filters.quantity_min==='number'&&typeof filters.quantity_max==='number'&&filters.quantity_min>filters.quantity_max)throw Error('Minimum quantity must not exceed maximum quantity.');
 const department=broadDepartment(productText);if(department&&!filters.nav)filters.nav=department;
 const offset=options.offset??0,limit=options.limit??50;
 // Only the full grocery page opts into the new navigation metadata, not lists or suggestions.
 const navigationRequested=!!query.trim()||hasRelaxableFilters(filters)||filters.available_only===false;
 const requestFilters={...filters,...(options.autocomplete?{_prefix:true}:{}),...(navigationRequested?{_navigation_matches:true}:{})};
 const data=await groupedRows(department?'':productText,requestFilters,!!options.exact,offset,limit,false,true);
 return {sections:(data.groups as GroupedRow[]).map(groupedSection),facets:data.facets||{},navigation_matches:data.navigation_matches,total:data.total,offer_total:data.offer_total,next_cursor:offset+limit<data.total?offset+limit:null,interpreted:{query:parsed.original,product_query:data.corrected||productText,partial_match:data.partial??null,corrected_query:correctedDisplay({...parsed,filters,quantity:undefined,packQuantity:undefined,packCount:undefined},data.corrected||null),quantity:filters.preferred_quantity&&filters.preferred_unit?{value:Number(filters.preferred_quantity),unit:filters.preferred_unit}:undefined,pack_pattern:filters.preferred_pack_pattern??null,department:department??null,filters}};
}
