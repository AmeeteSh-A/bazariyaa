'use client';
import { ProgressBar } from './LoadingUI';
import {useState, type FormEvent} from 'react';
import {createPortal} from 'react-dom';
import {Modal} from './Modal';
import {reportReasons,type ReportReason} from '@/lib/grocery/report-reasons';

export function OfferReportButton({id,title,retailer}:{id:string;title:string;retailer:string}){
  const [open,setOpen]=useState(false);
  const [reason,setReason]=useState<ReportReason>('image_not_loading');
  const [details,setDetails]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [success,setSuccess]=useState(false);
  function close(){if(!busy)setOpen(false);}
  async function submit(e:FormEvent){
    e.preventDefault();
    if(busy)return;
    if(reason==='other'&&!details.trim()){setMessage('Please describe the issue.');return;}
    setBusy(true);setMessage('');
    try{
      const r=await fetch('/api/grocery/reports',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({offerId:id,reason,details:details.trim()})});
      const result=await r.json();
      if(!r.ok){setMessage(result.error||'Could not submit the report. Please try again.');return;}
      setSuccess(true);setMessage('Report submitted. Thank you!');
    }catch{setMessage('Could not submit the report. Please try again.');}
    finally{setBusy(false);}
  }
  return <>
    <button type="button" className="icon-btn" aria-label="Report an issue" title="Report an issue" onClick={()=>{setOpen(true);setReason('image_not_loading');setDetails('');setMessage('');setSuccess(false);}}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 22V3m0 1c6-5 10 5 16 0v12c-6 5-10-5-16 0"/></svg>
    </button>
    {open&&createPortal(<Modal title="Report an issue" subtitle={title+' · '+retailer} onClose={close}>
      {success?<><p role="status">{message}</p><button type="button" className="btn btn--primary" onClick={close}>Done</button></>:
      <form onSubmit={submit} style={{display:'grid',gap:12}}>
        <label style={{display:'grid',gap:6}}>Reason<select value={reason} onChange={e=>setReason(e.target.value as ReportReason)} disabled={busy} className="chip">
          {Object.entries(reportReasons).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></label>
        <label style={{display:'grid',gap:6}}>Details {reason==='other'?'(required)':'(optional)'}<textarea value={details} onChange={e=>setDetails(e.target.value)} maxLength={1000} required={reason==='other'} disabled={busy} rows={4} placeholder="Tell us what is wrong with this offer." style={{width:'100%',padding:8,border:'1px solid var(--border)',borderRadius:8,resize:'vertical'}}/></label>
        {message&&<p role="alert" style={{color:'var(--red)'}}>{message}</p>}
        {busy&&<ProgressBar/>}<button type="submit" className="btn btn--primary" disabled={busy}>{busy?'Submitting…':'Submit report'}</button>
      </form>}
    </Modal>,document.body)}
  </>;
}
