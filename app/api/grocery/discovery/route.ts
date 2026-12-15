import { groupedRows,groupSuggestions } from '@/lib/grocery/integrated-search';
import { NextResponse } from 'next/server';
import { admit } from '@/lib/grocery/limits';
import { serverSupabase } from '@/lib/supabaseServer';
import { parseGroceryQuery } from '@/lib/grocery/query';
import { broadDepartment } from '@/lib/grocery/navigation';
import { buildDiscoverySuggestions, relatedProductSuggestions, type DiscoveryCatalog } from '@/lib/grocery/discovery';

export async function GET(request:Request) {
  const params=new URL(request.url).searchParams;
  const q=(params.get('q')||'').trim();
  const source=params.get('source')||'';
  const relatedOnly=params.get('mode')==='related';
  if(q.length>200||source.length>300|| (relatedOnly && source.split('|').length!==2))
    return NextResponse.json({error:'Invalid discovery query'},{status:400});
  const parsed=parseGroceryQuery(q);
  if(parsed.error) return NextResponse.json({error:parsed.error},{status:400});
  
  if(!relatedOnly && Object.keys(parsed.filters).length) return NextResponse.json({groups:[],fallback:true});
  const supabase=serverSupabase();
  if(!supabase) return NextResponse.json({error:'Grocery database unavailable'},{status:503});
  const release=admit('grocery-discovery',600,20);
  if(!release)return NextResponse.json({error:'Grocery suggestions busy. Retry shortly.'},{status:429,headers:{'Retry-After':'2'}});
  try {
    let groups:ReturnType<typeof buildDiscoverySuggestions>=[];
    const department=broadDepartment(parsed.text);
    const {data,error}=await supabase.rpc('grocery_discovery_catalog',{search_q:relatedOnly?'':parsed.text,requested_path:relatedOnly?source:(department||'')});
    if(relatedOnly){if(error)throw error;const catalog=data as DiscoveryCatalog;if(!catalog||!Array.isArray(catalog.related))throw Error('Invalid related response');return NextResponse.json({items:relatedProductSuggestions(catalog.related)});}
    if(!error&&data&&Array.isArray(data.products)&&Array.isArray(data.related))groups=buildDiscoverySuggestions(data as DiscoveryCatalog,q).map(g=>({...g,items:g.items.filter(i=>i.kind!=='product')})).filter(g=>g.items.length);
    if(q){const found=await groupedRows(department?'':parsed.text,department?{...parsed.filters,nav:department}:parsed.filters,false,0,8,true);const items=groupSuggestions(found.groups);if(items.length)groups.push({label:'Products',items});}
    return NextResponse.json({groups,fallback:!!q&&!groups.some(g=>g.items.length)});
  } catch(error) {
    console.error('Grocery discovery:',error);
    return NextResponse.json({error:'Discovery unavailable'},{status:503});
  } finally {release();}
}
