'use client';
import { useState, type CSSProperties } from 'react';

function ImageAttempt({src,alt,style}:{src:string;alt:string;style?:CSSProperties}) {
  const [failed,setFailed]=useState(false);
  if(!src || failed) return <span role="img" aria-label="Product image unavailable" className="emoji" style={style}>🛒</span>;
  return <img src={src} alt={alt} loading="lazy" style={style} onError={()=>setFailed(true)}/>;
}
export function VendorImage({src,alt,style}:{src?:string|null;alt:string;style?:CSSProperties}) {
  let safe='';
  try { const u=new URL(src||''); if(['https:','http:'].includes(u.protocol)) safe=src||''; } catch { /* invalid/absent source */ }
  return <ImageAttempt key={safe} src={safe} alt={alt} style={style}/>;
}
