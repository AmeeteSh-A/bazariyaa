import Link from 'next/link';
import BrowseOfferCard,{browseRetailerName} from '@/components/BrowseOfferCard';
import { getBrowseOffers,browseCatalogHref,type BrowseOffers } from '@/lib/grocery/browse-offers';
export const dynamic='force-dynamic';
export default async function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  const p=await searchParams; const get=(k:string)=>typeof p[k]==='string'?String(p[k]):'';
  const q=get('q').trim().slice(0,200),vendor=get('retailer').slice(0,100);
  const page=Math.max(1,Math.min(2000,Number.parseInt(get('page'),10)||1)); const size=48;
  let data:BrowseOffers|null=null;
  try{data=await getBrowseOffers(q,vendor,(page-1)*size,size);}catch(e){console.error('Additional grocery inventory:',e);}
  const totalPages=Math.max(1,Math.ceil((data?.total||0)/size));
  return <main className="container container--wide" style={{paddingTop:28,paddingBottom:48}}>
    <Link href={`/grocery${q?'?q='+encodeURIComponent(q):''}`}>← Back to grocery comparisons</Link>
    <h1 className="h2" style={{margin:'16px 0'}}>Additional grocery offers</h1>
    <p className="muted">Explore more retailer listings, including historical offers and products with incomplete package information. Prices are last recorded; these offers are not used in basket optimization.</p>
    <form action="/grocery/catalog" method="get" style={{display:'flex',gap:8,flexWrap:'wrap',margin:'20px 0'}}>
      <input name="q" aria-label="Search additional offers" placeholder="Search products" defaultValue={q} maxLength={200} style={{padding:10,flex:'1 1 220px'}}/>
      <select name="retailer" aria-label="Retailer" defaultValue={vendor} className="chip"><option value="">All retailers</option>{[...new Set([...(data?.retailers||[]),...(vendor?[vendor]:[])])].map(r=><option key={r} value={r}>{browseRetailerName(r)}</option>)}</select>
      <button className="chip" type="submit">Search</button>
    </form>
    {!data?<p role="alert">Additional inventory is unavailable. Try again later.</p>:<>
      <p className="muted" style={{marginBottom:12}}>{data.total.toLocaleString()} offers{q?` matching “${q}”`:''}</p>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(200px,1fr))',gap:16}}>{data.items.map(o=><BrowseOfferCard key={`${o.retailer}:${o.sku_key}`} offer={o}/>)}</div>
      {!data.items.length&&<p>No offers on this page. Try a different search or return to the first page.</p>}
      <nav aria-label="Additional offer pages" style={{display:'flex',justifyContent:'center',alignItems:'center',gap:16,marginTop:24}}>
        {page>1&&<Link className="chip" href={browseCatalogHref(q,vendor,page-1)}>Previous</Link>}
        <span>Page {page} of {totalPages}</span>
        {page<totalPages&&<Link className="chip" href={browseCatalogHref(q,vendor,page+1)}>Next</Link>}
        {page>totalPages&&<Link className="chip" href={browseCatalogHref(q,vendor)}>First page</Link>}
      </nav>
    </>}
  </main>;
}
