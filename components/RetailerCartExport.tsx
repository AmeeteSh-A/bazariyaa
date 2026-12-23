'use client';
import {useState} from 'react';
import type {CartItem} from '@/lib/grocery/basket';
import {shopifyProduct,SHOPIFY_HOSTS} from '@/lib/grocery/retailer-cart';

export default function RetailerCartExport({rows}:{rows:CartItem[]}){
  const [busy,setBusy]=useState(false),[url,setUrl]=useState(''),[error,setError]=useState('');
  const [expires,setExpires]=useState(0);
  const [problems,setProblems]=useState<{id:string;reason:string}[]>([]);
  const first=rows[0]&&shopifyProduct(rows[0].storeUrl);
  const supported=first&&rows.every(r=>shopifyProduct(r.storeUrl)?.store===first.store);
  if(!supported||!first)return null;
  async function prepare(){
    if(busy)return;
    setBusy(true);setUrl('');setError('');setProblems([]);
    try{
      const r=await fetch('/api/grocery/cart-export',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:rows})});
      const data=await r.json();
      if(!r.ok){setError(data.error||'Cart export unavailable.');if(Array.isArray(data.problems))setProblems(data.problems);return;}
      const u=new URL(data.url);
      if(u.protocol!=='https:'||u.hostname!==SHOPIFY_HOSTS[first!.store]||u.port||u.username||u.password||
         !/^\/cart\/\d+:\d+(,\d+:\d+)*$/.test(u.pathname)||u.search!=='?storefront=true')
        throw Error('Invalid export link');
      setUrl(u.href);setExpires(Date.now()+60000);
    }catch{setError('Unable to prepare the retailer cart. Use the shopping checklist.');}
    finally{setBusy(false);}
  }
  return <div style={{display:'grid',gap:6}}>
    <button className="chip" type="button" disabled={busy} onClick={()=>void prepare()}>{busy?'Checking retailer packs…':url?'Recheck retailer cart':'Prepare retailer cart'}</button>
    {url&&<a className="btn btn--primary" href={url} target="_blank" rel="noopener noreferrer"
      onClick={e=>{if(Date.now()>expires){e.preventDefault();setUrl('');setError('Verification expired. Recheck the retailer cart.');return;}if(!window.confirm('Open this retailer cart? It may replace items already in your retailer cart. Check pack sizes, quantities, final prices and stock before checkout.')){e.preventDefault();return;}}}>Open retailer cart ↗</a>}
    {error&&<p role="status" style={{fontSize:12,color:'var(--red)'}}>{error}</p>}
    {!!problems.length&&<ul style={{fontSize:12,paddingLeft:16,margin:0}}>{problems.map(p=><li key={p.id}>{rows.find(r=>r.id===p.id)?.listingTitle||'Selected offer'} — {p.reason}</li>)}</ul>}
    <small className="muted">Cart export (beta). No order is placed. Manual shopping links remain available.</small>
  </div>;
}
