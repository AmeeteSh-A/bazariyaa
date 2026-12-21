'use client';
import { useState, type CSSProperties } from 'react';
import styles from './LoadingUI.module.css';
function ImageAttempt({src,alt,style,reason}:{src:string;alt:string;style?:CSSProperties;reason:string}) {
 const [failed,setFailed]=useState(false);
 const [loaded,setLoaded]=useState(false);
 if(!src||failed){const message=failed?'Retailer image URL failed to load in this browser':reason;return <span role="img" aria-label={message} title={message} className="emoji" style={style}>🛒</span>;}
 return <img src={src} alt={alt} loading="lazy" className={loaded?undefined:styles.imageLoading} style={style} onLoad={()=>setLoaded(true)} onError={()=>setFailed(true)}/>;
}
export function VendorImage({src,alt,style}:{src?:string|null;alt:string;style?:CSSProperties}) {
 let safe='',reason='No retailer image URL supplied';
 if(src?.trim()){reason='Invalid or unsupported retailer image URL';try{const u=new URL(src.trim());if(['https:','http:'].includes(u.protocol)&&!u.username&&!u.password){safe=src.trim();reason='';}}catch{/* invalid source */}}
 return <ImageAttempt key={safe+'|'+reason} src={safe} alt={alt} style={style} reason={reason}/>;
}
