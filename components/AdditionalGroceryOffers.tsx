import Link from 'next/link';
import BrowseOfferCard from './BrowseOfferCard';
import { getBrowseOffers,browseCatalogHref,type BrowseOffers } from '@/lib/grocery/browse-offers';
export default async function AdditionalGroceryOffers({q,vendor,showPreview}:{q:string;vendor:string;showPreview:boolean}){
  const href=browseCatalogHref(q,vendor);
  let data:BrowseOffers|null=null;
  if(showPreview){try{data=await getBrowseOffers(q,vendor,0,6);}catch(e){console.error('Additional inventory:',e);}}
  return <section aria-label="Additional grocery offers" style={{margin:'18px 0 28px',padding:16,border:'1px solid var(--divider)',borderRadius:12}}>
    <div style={{display:'flex',justifyContent:'space-between',gap:12,flexWrap:'wrap',alignItems:'center'}}>
      <div><h2 className="h3" style={{fontSize:18}}>Additional grocery offers{data?` (${data.total.toLocaleString()})`:''}</h2><p className="muted" style={{fontSize:13}}>Last recorded prices. Separate from verified comparison and basket results.{!showPreview?' Comparison filters do not apply to this catalog.':''}</p></div>
      <Link className="chip" href={href}>Explore additional offers</Link>
    </div>
    {!!data?.items.length&&<div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(180px,1fr))',gap:12,marginTop:14}}>{data.items.map(o=><BrowseOfferCard key={`${o.retailer}:${o.sku_key}`} offer={o}/>)}</div>}
  </section>;
}
