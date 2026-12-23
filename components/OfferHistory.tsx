'use client';
import { useEffect,useState,useRef } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from './Modal';
import { HistorySkeleton } from './LoadingUI';
import { VendorImage } from './VendorImage';
import { useCart } from './Cart';
import type { getOfferHistory } from '@/offer-actions';
import { offerCartItem,packLabel,type HistoryPoint } from '@/lib/grocery/offer-types';
import { stockStatus } from '@/lib/grocery/stock-status';
import { safeUrl } from '@/lib/grocery/basket';
import { compressPriceRuns } from '@/lib/grocery/history';
import { inr } from '@/utils/format';
// Display the recorded calendar date, without timezone conversion.
function displayHistoryDate(value:string){
 const match=/^(\d{4})-(\d{2})-(\d{2})/.exec(value);
 return match?match[3]+'/'+match[2]+'/'+match[1]:value;
}
function History({points}:{points:HistoryPoint[]}){
 const rows=points.filter(p=>Number.isFinite(Number(p.price))&&Number(p.price)>0&&Number.isFinite(Date.parse(p.observed_date))).sort((a,b)=>a.observed_date.localeCompare(b.observed_date));
 if(!rows.length)return <section className="card" style={{padding:16,background:'var(--surface)'}}><b>No dated price history yet</b><p className="muted" style={{marginTop:6}}>This retailer offer has no verified dated observation. Its displayed price may come from an older import. More observations will appear as source data is collected.</p></section>;
 const prices=rows.map(r=>Number(r.price)),min=Math.min(...prices),max=Math.max(...prices),start=Date.parse(rows[0].observed_date),end=Date.parse(rows[rows.length-1].observed_date),spread=max-min;
 const chartRows=compressPriceRuns(rows);
 const coords=chartRows.map(r=>[end===start?160:36+252*(Date.parse(r.observed_date)-start)/(end-start),spread===0?65:110-90*(Number(r.price)-min)/spread]);
 return <section className="card" style={{padding:16,background:'var(--surface)',minWidth:0}}>
 <div style={{display:'flex',justifyContent:'space-between',alignItems:'baseline',gap:8,flexWrap:'wrap'}}><b>Recorded prices</b><span className="muted" style={{fontSize:12}}>{rows.length} observation{rows.length===1?'':'s'}</span></div>
 <p className="muted" style={{fontSize:12,margin:'8px 0'}}>{displayHistoryDate(rows[0].observed_date)}{rows.length>1?' – '+displayHistoryDate(rows[rows.length-1].observed_date):''}</p>
 {rows.length===1?<div style={{background:'var(--fill-soft)',borderRadius:10,padding:14,margin:'12px 0'}}><strong style={{fontSize:22}}>{inr(prices[0])}</strong><p className="muted" style={{fontSize:12,marginTop:4}}>One recorded price. A trend needs more observations.</p></div>:<>
 <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,margin:'12px 0'}}>{[['Lowest',min],['Highest',max]].map(([label,value])=><div key={label} style={{background:'var(--fill-soft)',borderRadius:10,padding:10}}><div className="muted" style={{fontSize:12}}>{label}</div><b>{inr(Number(value))}</b></div>)}</div>
 <svg viewBox="0 0 320 142" style={{display:'block',width:'100%',height:'auto',overflow:'visible'}} role="img" aria-label="Recorded price history"><path d="M36 110 H288 M36 20 V110" stroke="var(--border)" fill="none"/><polyline fill="none" stroke="var(--violet)" strokeWidth="2" points={coords.map(p=>p.join(',')).join(' ')}/>{coords.map((p,i)=><circle key={i} cx={p[0]} cy={p[1]} r="2.8" fill="var(--violet)"><title>{displayHistoryDate(chartRows[i].observed_date)}: {inr(Number(chartRows[i].price))}</title></circle>)}<text x="36" y="133" fontSize="10" fill="var(--muted)">{displayHistoryDate(rows[0].observed_date)}</text><text x="288" y="133" textAnchor="end" fontSize="10" fill="var(--muted)">{displayHistoryDate(rows[rows.length-1].observed_date)}</text></svg></>}
 <details style={{marginTop:10}}><summary style={{cursor:'pointer',fontSize:13,fontWeight:600}}>Recorded observations</summary><div style={{maxHeight:200,overflowY:'auto',marginTop:8}}>{[...rows].reverse().map(p=><div key={p.observed_date} style={{display:'flex',justifyContent:'space-between',padding:'6px 0',borderBottom:'1px solid var(--divider)',fontSize:12}}><span>{displayHistoryDate(p.observed_date)}</span><b>{inr(Number(p.price))}</b></div>)}</div></details>
 <p className="muted" style={{fontSize:11,marginTop:10}}>Recorded observations only. Dates between observations are not verified.</p></section>;
}
type HistoryResult=Awaited<ReturnType<typeof getOfferHistory>>;
async function loadOfferHistory(id:string,signal?:AbortSignal):Promise<HistoryResult>{
 const r=await fetch('/api/grocery/offer-history?'+new URLSearchParams({id}),{signal,cache:'no-store'});
 return await r.json();
}
export function OfferHistoryDialog({id,onClose,initialResult}:{id:string;onClose:()=>void;initialResult?:HistoryResult|null}){
 const [result,setResult]=useState<HistoryResult|null>(initialResult||null);
 const [attempt,setAttempt]=useState(0);
 const {items,addToCart,setQty,wishes,toggleWish}=useCart();
 useEffect(()=>{
 if(attempt===0&&initialResult&&!('error' in initialResult)){setResult(initialResult);return;}
 const controller=new AbortController();setResult(null);
 loadOfferHistory(id,controller.signal).then(r=>{if(!controller.signal.aborted)setResult(r);}).catch(()=>{if(!controller.signal.aborted)setResult({error:'Unable to load price history.'});});
 return ()=>controller.abort();
 },[id,attempt,initialResult]);
 const offer=result&&'offer' in result?result.offer:null, item=offer?offerCartItem(offer):null, qty=items.find(i=>i.id===id)?.qty||0;
 // A fixed dialog nested in a transformed .card--hover is not viewport-fixed.
 // Portal to body, outside the card's containing block and stacking context.
 if(typeof document==='undefined')return null;
 return createPortal(<div onClick={e=>e.stopPropagation()}><Modal title="Price history" subtitle="Recorded retailer observations" onClose={onClose}>
 {!result?<HistorySkeleton/>:'error' in result?<div role="alert"><p>{result.error}</p><button type="button" className="btn btn--secondary" onClick={()=>setAttempt(n=>n+1)}>Try again</button></div>:!offer?<p>Offer no longer available.</p>:<>
 <div style={{display:'flex',gap:12,alignItems:'center',marginBottom:12}}><VendorImage src={offer.image_url} alt={offer.title} style={{width:80,height:80,flexShrink:0,objectFit:'contain',background:'#fff',borderRadius:8}}/><div style={{minWidth:0,overflowWrap:'anywhere'}}><b>{offer.title}</b><p className="muted" style={{fontSize:12}}>{offer.retailer} · {packLabel(offer)}</p><strong style={{fontSize:20}}>{offer.price==null?'Price unavailable':inr(Number(offer.price))}</strong><p className="muted" style={{fontSize:12}}>{offer.observed_date?`Last recorded: ${displayHistoryDate(offer.observed_date)}`:'Observation date unverified'}</p><p style={{fontSize:12}}>{stockStatus({stock:offer.source_stock,date:offer.observed_date,preorder:offer.flags.includes('preorder'),preorderDelivery12:offer.flags.includes('preorder_delivery_1_2_days')}).label}</p></div></div>
 {offer.shared_page&&<p className="muted">Select the matching variant at the retailer.</p>}
 <div className="row" style={{gap:8,flexWrap:'wrap',margin:'12px 0'}}>{qty>0?<><button type="button" className="chip" aria-label="Remove one pack" onClick={()=>setQty(id,qty-1)}>−</button><b>{qty}</b><button type="button" className="chip" aria-label="Add one pack" disabled={!item||qty>=1000} onClick={()=>setQty(id,qty+1)}>+</button></>:<button type="button" className="btn btn--primary" disabled={!item} onClick={()=>item&&addToCart(item)}>Add to Cart</button>}<button type="button" className="chip" onClick={()=>toggleWish(id)}>{wishes.includes(id)?'Saved':'Save'}</button>{safeUrl(offer.product_url)&&<a className="chip" href={safeUrl(offer.product_url)} target="_blank" rel="noopener noreferrer">View at retailer</a>}</div>
 <History points={'history' in result?result.history||[]:[]}/>
 </>}
 </Modal></div>,document.body);
}
export function PriceHistoryButton({id}:{id:string}){const [open,setOpen]=useState(false);return <><button type="button" className="chip" style={{fontSize:11,marginTop:4}} onClick={e=>{e.stopPropagation();setOpen(true);}}>Price history</button>{open&&<OfferHistoryDialog key={id} id={id} onClose={()=>setOpen(false)}/>}</>;}

// Scoped icon used on the main grocery card. Fetch only after deliberate hover
// or keyboard focus; opening the modal reuses a successfully loaded preview.
export function OfferHistoryIcon({id}:{id:string}){
 const [open,setOpen]=useState(false),[preview,setPreview]=useState(false),[result,setResult]=useState<HistoryResult|null>(null);
 const [above,setAbove]=useState(false);
 const anchor=useRef<HTMLDivElement>(null);
 const leave=useRef<ReturnType<typeof setTimeout>|null>(null);
 const enter=()=>{
   if(leave.current)clearTimeout(leave.current);
   const rect=anchor.current?.getBoundingClientRect();
   setAbove(!!rect&&window.innerHeight-rect.bottom<320&&rect.top>window.innerHeight-rect.bottom);
   if(!open)setPreview(true);
 };
 const exit=()=>{if(leave.current)clearTimeout(leave.current);leave.current=setTimeout(()=>setPreview(false),120);};
 useEffect(()=>()=>{if(leave.current)clearTimeout(leave.current);},[]);
 useEffect(()=>{
   if(!preview||open||result)return;
   const controller=new AbortController();
   const timer=setTimeout(()=>loadOfferHistory(id,controller.signal).then(r=>{if(!controller.signal.aborted)setResult(r);}).catch(()=>{if(!controller.signal.aborted)setResult({error:'Unable to load price history.'});}),250);
   return ()=>{clearTimeout(timer);controller.abort();};
 },[id,preview,open,result]);
 return <>
   <div ref={anchor} style={{position:'relative',display:'inline-flex'}} onMouseEnter={enter} onMouseLeave={exit}
     onFocus={enter} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget))exit();}}
     onKeyDown={e=>{if(e.key==='Escape')setPreview(false);}}>
     <button type="button" className="icon-btn" aria-label="Price history" title="Price history" aria-expanded={preview||open}
       onClick={()=>{setPreview(false);setOpen(true);}}>
       <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3v18h18M6 15l5-5 4 3 6-7"/></svg>
     </button>
     {preview&&!open&&<div className="grocery-history-preview" style={{position:'absolute',right:0,...(above?{bottom:'100%'}:{top:'100%'}),width:'min(320px,calc(100vw - 32px))',maxHeight:'min(45vh,360px)',overflowY:'auto',zIndex:100,background:'#fff',border:'1px solid var(--border)',borderRadius:12,boxShadow:'0 8px 30px #0002',padding:8}}>
       {!result?<HistorySkeleton compact/>:'error' in result?<p style={{padding:8,fontSize:12}}>{result.error} Click to retry.</p>:<History points={result.history}/>}
     </div>}
   </div>
   {open&&<OfferHistoryDialog id={id} initialResult={result} onClose={()=>{setOpen(false);setPreview(false);}}/>}
 </>;
}
