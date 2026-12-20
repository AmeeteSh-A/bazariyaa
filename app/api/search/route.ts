import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { parseQuery } from "../../../lib/search/queryParser";
import { inr } from "../../../utils/format";
import { groupedRows,groupSuggestions,parseCatalogQuery } from "@/lib/grocery/integrated-search";

import { admit } from "@/lib/grocery/limits";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseKey = process.env.SUPABASE_SECRET_KEY || "";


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
      const validation=await parseCatalogQuery(trimmed);
      if(validation.error) return NextResponse.json({error:validation.error},{status:400});
      const release=admit('grocery-autocomplete-fallback',240,12);
      if(!release)return NextResponse.json({error:'Grocery search busy. Retry shortly.'},{status:429,headers:{'Retry-After':'2'}});
      try {
      const data=await groupedRows(validation.text,validation.filters,false,0,12,true,true);
      const suggestions=groupSuggestions(data.groups,Object.keys(validation.filters).length?trimmed:undefined);
      const mapped=suggestions.map((s,idx)=>{const group=data.groups.find(g=>g.key===s.id);const listing=new URL(s.href,'https://local.invalid').searchParams.get('listing');const o=group?.offers.find(x=>x.offer_id===listing);
      return {id:s.id,name:s.label,brand:o?.display_brand||'',category:`${new Set(group?.offers.map(r=>r.retailer)||[]).size} retailer(s)`,price:o?.price==null?'':inr(Number(o.price)),image:s.image||undefined,href:s.href,bucket:'exact',rank:idx+1};});
      return NextResponse.json({query:trimmed,normalized_query:trimmed,exact:mapped,similar:[],associated:[],meta:{total:data.total}});
      }finally{release();}
    }

    if (!supabaseUrl || !supabaseKey) return NextResponse.json({error:"Search is temporarily unavailable."},{status:503});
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