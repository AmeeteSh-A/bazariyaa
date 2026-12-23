import { NextResponse } from 'next/server';
import { serverSupabase } from '@/lib/supabaseServer';
import { resolveOfferAliases } from '@/lib/grocery/offer-aliases';
import { admit } from '@/lib/grocery/limits';
import { groupedSection, type GroupedOffer } from '@/lib/grocery/grouped-shape';
import { type PostgresGroceryProduct } from '@/components/GroceryCard';

type CacheRow={offer_id:string;group_key:string;card_title:string;comparison_group:string};
const headers={'Cache-Control':'no-store'};
export async function POST(request:Request){
  let ids:string[];
  try{
    const body=await request.json();
    if(!Array.isArray(body.ids)||body.ids.length>40||body.ids.some((id:unknown)=>typeof id!=='string'||!id.length||id.length>300||id==='__proto__'||id==='constructor'||id==='prototype'))return NextResponse.json({error:'Invalid saved IDs'},{status:400});
    ids=[...new Set<string>(body.ids)];
  }catch{return NextResponse.json({error:'Invalid request'},{status:400});}
  const release=admit('saved-product-cards',120,8);
  if(!release)return NextResponse.json({error:'Saved products service busy'},{status:429});
  try{
    const db=serverSupabase();if(!db)throw Error('Database unavailable');
    // Cache membership excludes hidden duplicates and dummy records.
    const read=async(field:'offer_id'|'group_key'|'comparison_group',keys:string[])=>{
      const rows:CacheRow[]=[];
      if(!keys.length)return rows;
      for(let offset=0;;offset+=500){
        const {data,error}=await db.from('grocery_presentation_cache').select('offer_id,group_key,card_title,comparison_group').in(field,keys).order('offer_id').range(offset,offset+499);
        if(error)throw Error(error.message);
        rows.push(...(data||[]) as CacheRow[]);
        if((data?.length||0)<500)break;
        if(rows.length>20000)throw Error('Too many saved group offers');
      }
      return rows;
    };
    const exact=new Map((await read('offer_id',ids)).map(r=>[r.offer_id,r]));
    const aliases=await resolveOfferAliases(ids.filter(id=>!exact.has(id)));
    const canonical=new Map((await read('offer_id',[...new Set(aliases.values())])).map(r=>[r.offer_id,r]));
    for(const [oldId,newId] of aliases){const row=canonical.get(newId);if(row)exact.set(oldId,row);}
    const missing=ids.filter(id=>!exact.has(id));
    const redirects=new Map<string,string>();
    if(missing.length){
      const {data,error}=await db.from('grocery_presentation_group_redirect_v1').select('old_group,new_group').in('old_group',missing);
      if(error)throw Error(error.message);
      for(const r of data||[])redirects.set(r.old_group,r.new_group);
    }
    const first=(rows:CacheRow[],field:'group_key'|'comparison_group')=>{
      const map=new Map<string,CacheRow>();
      for(const row of rows)if(!map.has(row[field]))map.set(row[field],row);
      return map;
    };
    const groups=first(await read('group_key',[...new Set(missing.map(id=>redirects.get(id)||id))]),'group_key');
    const legacy=first(await read('comparison_group',missing.filter(id=>!groups.has(redirects.get(id)||id))),'comparison_group');
    const resolved=ids.flatMap(id=>{
      const row=exact.get(id)||groups.get(redirects.get(id)||id)||legacy.get(id);
      return row?[{id,row,legacy:!exact.has(id)}]:[];
    });
    const offerIds=[...new Set(resolved.map(r=>r.row.offer_id))];
    const offers=new Map<string,GroupedOffer>();
    if(offerIds.length){
      const {data,error}=await db.from('grocery_presentation_catalog').select('*').in('offer_id',offerIds);
      if(error)throw Error(error.message);
      for(const o of (data||[]) as GroupedOffer[])offers.set(o.offer_id,o);
    }
    const result:Record<string,{product:PostgresGroceryProduct;legacy:boolean}|null>=Object.create(null);
    for(const id of ids)result[id]=null;
    for(const {id,row,legacy} of resolved){
      const offer=offers.get(row.offer_id);
      if(!offer||offer.display_group!==row.group_key)continue;
      result[id]={product:groupedSection({key:row.group_key,title:row.card_title,offers:[offer]}),legacy};
    }
    return NextResponse.json(result,{headers});
  }catch(e){
    console.error('Saved products',e);
    return NextResponse.json({error:'Unable to load saved products'},{status:503,headers});
  }finally{release();}
}
