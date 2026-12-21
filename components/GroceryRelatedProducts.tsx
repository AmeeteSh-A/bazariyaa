'use client';
import { useEffect, useState } from 'react';
import Link from '@/components/NavigationLoading';
import { ResultsSkeleton, ProgressBar } from '@/components/LoadingUI';
import { VendorImage } from './VendorImage';
import type { Suggestion } from '@/lib/grocery/discovery';

export default function GroceryRelatedProducts({source}:{source:string}) {
  const [items,setItems]=useState<Suggestion[]>([]);
  const [loadedSource,setLoadedSource]=useState('');
  const [pendingSource,setPendingSource]=useState(source);
  useEffect(()=>{
    const controller=new AbortController();setItems([]);setLoadedSource('');setPendingSource(source);
    fetch(`/api/grocery/discovery?mode=related&source=${encodeURIComponent(source)}`,{signal:controller.signal,cache:'no-store'})
      .then(async r=>{if(!r.ok)throw new Error('Related discovery unavailable');return r.json();})
      .then(data=>{if(!controller.signal.aborted&&Array.isArray(data.items)){setItems(data.items);setLoadedSource(source);}})
      .catch(()=>{/* optional */})
      .finally(()=>{if(!controller.signal.aborted)setPendingSource('');});
    return ()=>controller.abort();
  },[source]);
  if(pendingSource===source)return <section aria-label="Loading related products" style={{marginTop:32}}><ProgressBar/><div style={{marginTop:12}}><ResultsSkeleton grid count={4} label="Loading related products"/></div></section>;
  if(loadedSource!==source||!items.length)return null;
  return <section aria-label="Related products" style={{marginTop:32}}>
    <h2 className="h3" style={{fontSize:22,marginBottom:4}}>Related products</h2>
    <p className="muted" style={{fontSize:13,marginBottom:14}}>Other items you may be looking for. Open a product to compare its retailers.</p>
    <div className="ggrid">
      {items.map(item=><Link key={item.id} href={item.href} className="card" style={{display:'flex',flexDirection:'column',gap:8,padding:14,minWidth:0}}>
        <div style={{height:100,display:'grid',placeItems:'center'}}><VendorImage src={item.image} alt={item.label} style={{maxWidth:'100%',height:100,objectFit:'contain'}}/></div>
        <b>{item.label}</b><span className="muted" style={{fontSize:12}}>{item.meta}</span><span style={{color:'var(--violet)',fontSize:13}}>Compare retailers →</span>
      </Link>)}
    </div>
  </section>;
}
