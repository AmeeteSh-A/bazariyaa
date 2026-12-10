import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import GrocerySearch from '@/views/GrocerySearch';
import { serverSupabase } from '@/lib/supabaseServer';
import { searchGroceries } from '@/lib/grocery/search';
import type { GroceryFilters } from '@/lib/grocery/query';
import { CartProvider } from '@/components/Cart';

export const revalidate = 60;
export default async function Page({ searchParams }: { searchParams: Promise<Record<string,string|string[]|undefined>> }) {
  const params = await searchParams;
  const get=(key:string)=>typeof params[key]==='string'?String(params[key]):'';
  const q=get('q'), exact=get('exact')==='1';
  const filters:GroceryFilters={ sort: ['price','unit','relevance'].includes(get('sort'))?get('sort'):(q?'relevance':'price') };
  for (const key of [
  'category', 'brand', 'form', 'type',
  'retailer', 'unit', 'origin', 'variety'
]) {
    const value=get(key); if(value&&value!=='All'&&value.length<=300&&(key!=='unit'||['g','ml','pc'].includes(value))) filters[key]=value;
  }
  for(const [param,key] of [['min','min_price'],['max','max_price']]) {const value=get(param);const n=Number(value);if(value&&Number.isFinite(n)&&n>=0)filters[key]=n;}
  if(get('organic')==='1') filters.organic=true;
  if(get('stock')==='1') filters.in_stock=true;
  const offset=Math.floor(Math.min(100000,Math.max(0,Number.parseInt(get('offset'),10)||0))/50)*50;
  const supabase=serverSupabase();
  let categories:any[]=[];
  let searchResults:any={interpreted:{query:q},sections:[],facets:{},total:0,next_cursor:null};
  let searchError='';
  const [cats,results]=await Promise.allSettled([
    supabase ? supabase.rpc('grocery_categories_v2') : Promise.reject(new Error('No database connection')),
    searchGroceries(q,{exact,filters,offset,limit:50,autocomplete:get("prefix")==="1"}),
  ]);
  if(cats.status==='fulfilled'&&!cats.value.error) categories=cats.value.data||[];
  if(results.status==='fulfilled') {
    searchResults=results.value;
    if(offset>0&&offset>=searchResults.total){
      const next=new URLSearchParams();for(const [k,v] of Object.entries(params))if(typeof v==='string')next.set(k,v);
      next.delete('expand');next.set('offset',String(Math.max(0,(Math.ceil(searchResults.total/50)-1)*50)));
      redirect(`/grocery?${next.toString()}`);
    }
  }
  else { console.error('Grocery search:',results.reason); searchError='Search could not be completed. Please try again.'; }
  return <Suspense fallback={<div className="container" style={{padding:'64px 0',textAlign:'center'}}>Loading shelves...</div>}>
    <CartProvider><GrocerySearch categories={categories} searchResults={searchResults} searchError={searchError}/></CartProvider>
  </Suspense>;
}
