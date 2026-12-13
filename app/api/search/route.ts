import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { parseQuery } from "../../../lib/search/queryParser";
import { inr } from "../../../utils/format";
import { searchGroceries } from "@/lib/grocery/search";
import { defaultSelection, sortedPackSizes, sortedOffers } from "@/lib/grocery/selection";
import { parseGroceryQuery } from "@/lib/grocery/query";
import { admit } from "@/lib/grocery/limits";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseKey = process.env.SUPABASE_SECRET_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";


export type SearchDbRow = {
  id: string;
  name: string;
  brand: string;
  category: string;
  price: string;
  image: string | null;
  bucket: 'exact' | 'similar' | 'associated';
  rank: number;
};

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q") || "";
    const type = searchParams.get("type") || "general";
    const trimmed = q.trim();

    if (trimmed.length === 0) {
      return NextResponse.json({
        query: q,
        normalized_query: "",
        exact: [],
        similar: [],
        associated: [],
        meta: { total: 0 }
      });
    }

    if (type === "grocery") {
      const validation=parseGroceryQuery(trimmed);
      if(validation.error) return NextResponse.json({error:validation.error},{status:400});
      const release=admit('grocery-autocomplete-fallback',240,12);
      if(!release)return NextResponse.json({error:'Grocery search busy. Retry shortly.'},{status:429,headers:{'Retry-After':'2'}});
      try {
      const data=await searchGroceries(trimmed,{autocomplete:true,limit:12});
      const mapped=(data.sections||[]).map((sec:any,idx:number)=>{
        const stores=sec.variants.flatMap((v:any)=>v.sizes.flatMap((s:any)=>s.stores.map((st:any)=>({...st,brand:v.brand}))));
        const available=stores.filter((st:any)=>st.inStock===true&&Number(st.price)>0).sort((a:any,b:any)=>Number(a.price)-Number(b.price));
        const preferred=data.interpreted?.quantity;
        const chosen=defaultSelection(sec.variants,null,'price',undefined,preferred,data.interpreted?.pack_pattern);
        const v=sec.variants[chosen.variant];
        const size=v&&sortedPackSizes(v.sizes)[chosen.size];
        const st=size&&sortedOffers(size.stores)[chosen.store];
        const offer=st?.inStock===true?{...st,brand:v.brand}:available[0];
        const count=new Set(stores.map((st:any)=>st.name)).size;
        const url=new URLSearchParams({q:data.interpreted.corrected_query||trimmed,expand:sec.key,type:sec.key});
        if(sec.relevance===30000) url.set("prefix","1");
        if(offer?.id) url.set("listing",String(offer.id));
        return {id:sec.key,name:sec.title,brand:offer?.brand||'',category:`${count} ${count===1?'retailer':'retailers'}${offer?' · '+offer.name:''}`,
          price:offer?`From ${inr(Number(offer.price))}`:'',image:offer?.image_url||undefined,
          href:`/grocery?${url}`,bucket:sec.relevance>=51000?'exact':'similar',rank:idx+1};
      });
      return NextResponse.json({query:trimmed,normalized_query:data.interpreted.corrected_query||trimmed,
        exact:mapped.filter((r:any)=>r.bucket==='exact'),similar:mapped.filter((r:any)=>r.bucket==='similar'),associated:[],meta:{total:mapped.length}});
      }finally{release();}
    }

    const supabase = createClient(supabaseUrl, supabaseKey);
    const parsedQuery = parseQuery(q);
    const { data, error } = await supabase.rpc("search_catalog", {
      search_query: parsedQuery.normalizedQuery
    });

    if (error) throw error;

    const rows = ((data || []) as SearchDbRow[]).map((r) => ({
      ...r,
      href: `/product/${encodeURIComponent(r.id)}`
    }));

    return NextResponse.json({
      query: parsedQuery.original,
      normalized_query: parsedQuery.normalizedQuery,
      exact: rows.filter((r) => r.bucket === "exact"),
      similar: rows.filter((r) => r.bucket === "similar"),
      associated: rows.filter((r) => r.bucket === "associated"),
      meta: { total: rows.length }
    });
  } catch (err) {
    console.error("Search API Error:", err);
    return NextResponse.json({ error: "Internal search error" }, { status: 500 });
  }
}