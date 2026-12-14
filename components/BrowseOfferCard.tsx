import { VendorImage } from '@/components/VendorImage';
import type { BrowseOffer } from '@/lib/grocery/browse-offers';
import { safeUrl } from '@/lib/grocery/basket';
const names:Record<string,string>={'barakatfresh.ae':'Barakat Fresh',alnamoosfresh:'Al Namoos Fresh',bigfresh:'Big Fresh',falconfresh:'Falcon Fresh',razitrade:'Razi Trade',freshleafuae:'FreshLeaf UAE','kibsons.com':'Kibsons',thefreshmarketdubai:'The Fresh Market Dubai',farzana:'Farzana','sunberryfresh.com':'Sunberry Fresh'};
export const browseRetailerName=(s:string)=>names[s]||s;
function quantity(o:BrowseOffer){
  const n=o.quantity_min,m=o.quantity_max,u=o.quantity_unit;
  if(o.quantity_kind==='unknown'||n==null||m==null||!u)return 'Package size unspecified';
  const factor=(u==='g'||u==='ml')&&n>=1000&&m>=1000?1000:1;
  const unit=factor===1000?(u==='g'?'kg':'L'):u;
  const value=n===m?`${n/factor}`:`${n/factor}–${m/factor}`;
  return `${o.quantity_kind==='approx'?'Approx. ':''}${value} ${unit}`;
}
export default function BrowseOfferCard({offer:o}:{offer:BrowseOffer}){
  const href=safeUrl(o.product_url);
  return <article className="card" style={{padding:16,display:'flex',flexDirection:'column',gap:8,minWidth:0}}>
    <div style={{height:135,display:'flex',alignItems:'center',justifyContent:'center'}}><VendorImage src={o.image_url} alt={o.title} style={{maxWidth:'100%',maxHeight:'100%',objectFit:'contain'}}/></div>
    <span className="muted" style={{fontSize:12}}>{browseRetailerName(o.retailer)}</span>
    <b style={{overflowWrap:'anywhere'}}>{o.title}</b>
    <span className="muted" style={{fontSize:13}}>{quantity(o)}</span>
    <strong>AED {Number(o.price).toFixed(2)}</strong>
    <span className="muted" style={{fontSize:12}}>Last recorded: {o.observed_date}</span>
    <span className="muted" style={{fontSize:12}}>{o.source_stock===false?'Reported out of stock on that date.':o.flags.includes('preorder')?'Reported as preorder; confirm with retailer.':'Confirm current price and availability with retailer.'}</span>
    {o.shared_page&&<span className="muted" style={{fontSize:12}}>Choose the matching variant on the retailer site.</span>}
    {href&&<a className="chip" style={{marginTop:'auto',textAlign:'center'}} href={href} target="_blank" rel="noopener noreferrer">View at retailer</a>}
  </article>;
}
