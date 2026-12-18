import { groupedRows,groupSuggestions,parseCatalogQuery } from '@/lib/grocery/integrated-search';
import { NextResponse } from 'next/server';
import { admit } from '@/lib/grocery/limits';
import { serverSupabase } from '@/lib/supabaseServer';
import { broadDepartment } from '@/lib/grocery/navigation';
import { buildDiscoverySuggestions, relatedProductSuggestions, type DiscoveryCatalog } from '@/lib/grocery/discovery';

export async function GET(request:Request) {
  const params=new URL(request.url).searchParams;
  const q=(params.get('q')||'').trim();
  const source=params.get('source')||'';
  const relatedOnly=params.get('mode')==='related';
  if(q.length>200||source.length>300|| (relatedOnly && source.split('|').length!==2))
    return NextResponse.json({error:'Invalid discovery query'},{status:400});
  const supabase=serverSupabase();
  if(!supabase) return NextResponse.json({error:'Grocery database unavailable'},{status:503});
  const release=admit('grocery-discovery',600,20);
  if(!release)return NextResponse.json({error:'Grocery suggestions busy. Retry shortly.'},{status:429,headers:{'Retry-After':'2'}});
  try {
    const parsed=await parseCatalogQuery(q);
    if(parsed.error)return NextResponse.json({error:parsed.error},{status:400});
    let groups:ReturnType<typeof buildDiscoverySuggestions>=[];
    const department=broadDepartment(parsed.text);
    const constrained=Object.keys(parsed.filters).length>0;
    // Related discovery still uses the existing relation catalogue. For a
    // constrained keystroke, do NOT call it and then invoke a second API.
    const legacy=()=>supabase.rpc('grocery_discovery_catalog',{search_q:relatedOnly?'':parsed.text,requested_path:relatedOnly?source:(department||'')});
    if(relatedOnly){const {data,error}=await legacy();if(error)throw error;const catalog=data as DiscoveryCatalog;if(!catalog||!Array.isArray(catalog.related))throw Error('Invalid related response');return NextResponse.json({items:relatedProductSuggestions(catalog.related)});}
    if(!q){const {data,error}=await legacy();if(error)throw error;return NextResponse.json({groups:buildDiscoverySuggestions(data as DiscoveryCatalog,'')});}
    else {
      const [found,old]=await Promise.all([
        groupedRows(department?'':parsed.text,department?{available_only:true,...parsed.filters,nav:department}:{available_only:true,...parsed.filters},false,0,10,true),
        constrained?Promise.resolve(null):legacy()
      ]);
      const data=old?.data;
      const discovery=!old?.error&&data&&Array.isArray(data.products)&&Array.isArray(data.related)?buildDiscoverySuggestions(data as DiscoveryCatalog,q):[];
      const items=groupSuggestions(found.groups,constrained?q:undefined);
      if(constrained){
        const search={id:'query:'+q,label:q,fill:q,kind:'keyword' as const,href:'/grocery?'+new URLSearchParams({q})};
        const groups=[{label:'Top products',items:items.slice(0,2)},{label:'Suggested search',items:[search]},{label:'Product varieties',items:items.slice(2,4)}].filter(g=>g.items.length);
        return NextResponse.json({groups,fallback:false});
      }
      const focusPath=(data?.focus?.kind==='family'&&typeof data.focus.path==='string')?data.focus.path:null;
      const familyKeys=new Set(found.groups.filter(g=>focusPath&&g.offers.some(o=>`${o.department}|${o.family}`===focusPath)).map(g=>g.key));
      const relatedKeys=new Set((data?.related||[]).map((r:any)=>r.group_key));
      const direct=items.filter(i=>familyKeys.size?familyKeys.has(i.id):!relatedKeys.has(i.id));
      const related=discovery.find(g=>g.label==='Related products')?.items.filter(i=>i.kind==='product')||[];
      const keywords=discovery.find(g=>g.label==='Suggested searches')?.items||[];
      const focus=discovery.find(g=>g.label==='Top match')?.items||[];
      const first=focus.length?focus.slice(0,1):[{id:'query:'+q,label:q,fill:q,kind:'keyword' as const,href:'/grocery?'+new URLSearchParams({q})}];
      const secondary=keywords.filter(k=>k.id!==first[0].id).slice(0,1);
      const directItems=direct.length?direct:items;
      const shown=new Set(directItems.slice(0,4).map(i=>i.id));
      const relatedItems=[...items.filter(i=>!shown.has(i.id)&&(familyKeys.size?!familyKeys.has(i.id):relatedKeys.has(i.id))),...related.filter(r=>!shown.has(r.id.replace(/^product:/,'')))].slice(0,1);
      groups=[{label:'Top products',items:directItems.slice(0,2)},{label:'Suggested search',items:first},{label:'Product varieties',items:directItems.slice(2,4)},{label:'Explore',items:secondary},{label:'Related products',items:relatedItems}].filter(g=>g.items.length);
    }
    return NextResponse.json({groups,fallback:!!q&&!groups.some(g=>g.items.length)});
  } catch(error) {
    console.error('Grocery discovery:',error);
    return NextResponse.json({error:'Discovery unavailable'},{status:503});
  } finally {release();}
}
