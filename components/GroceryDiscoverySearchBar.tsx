'use client';

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { SearchIcon } from './Icons';
import { VendorImage } from './VendorImage';
import { groceryHref, validGroceryHref, type Suggestion, type SuggestionGroup } from '@/lib/grocery/discovery';

const HISTORY_KEY='bazariyaa:grocery-search-history:v1';
function readHistory():Suggestion[] {
  try {
    const saved:unknown=JSON.parse(localStorage.getItem(HISTORY_KEY)||'[]');
    if(!Array.isArray(saved))return [];
    return saved.filter((s):s is Suggestion=>s&&typeof s.label==='string'&&validGroceryHref(s.href))
      .slice(0,5).map(s=>({id:`history:${s.href}`,label:s.label,href:s.href,fill:s.label,kind:'history'}));
  }catch{return [];}
}
function remember(s:Suggestion) {
  try {localStorage.setItem(HISTORY_KEY,JSON.stringify([s,...readHistory().filter(h=>h.href!==s.href)].slice(0,5)));}catch{/* optional local history */}
}
function legacyGroups(data:any,query:string):SuggestionGroup[] {
  const seen=new Set<string>();let remaining=10;
  const groups:SuggestionGroup[]=[];
  for(const [key,label] of [['exact','Products'],['similar','Similar products']] as const){
    const items:Suggestion[]=[];
    for(const r of (Array.isArray(data[key])?data[key]:[])) {
      if(remaining<=0||!r?.name||seen.has(r.id))continue;
      const href=validGroceryHref(r.href)?r.href:groceryHref({q:r.name});
      seen.add(r.id);remaining--;
      items.push({id:`legacy:${r.id}`,label:r.name,kind:'product',href,fill:r.name,image:r.image,meta:[r.category,r.price].filter(Boolean).join(' · ')});
    }
    if(items.length)groups.push({label,items});
  }
  if(!groups.length && data.normalized_query && data.normalized_query!==query) {
    groups.push({label:'Suggested search',items:[{id:'correction',label:data.normalized_query,fill:data.normalized_query,kind:'keyword',href:groceryHref({q:data.normalized_query})}]});
  }
  return groups;
}

export default function GroceryDiscoverySearchBar({placeholder,initialValue='',size}:{placeholder?:string;initialValue?:string;size?:'sm'|'md'}) {
  const router=useRouter();
  const listId=useId();
  const container=useRef<HTMLDivElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const fillAction=useRef<Suggestion|null>(null);
  const [query,setQuery]=useState(initialValue);
  const [open,setOpen]=useState(false);
  const [groups,setGroups]=useState<SuggestionGroup[]>([]);
  const [history,setHistory]=useState<Suggestion[]>([]);
  const [loading,setLoading]=useState(false);
  const [failed,setFailed]=useState(false);
  const [correction,setCorrection]=useState('');
  const [active,setActive]=useState(-1);
  const [revision,setRevision]=useState(0);
  const [resolvedQuery,setResolvedQuery]=useState<string|null>(null);
  const [dismissed,setDismissed]=useState(false);
  const compact=size!=='md';

  useEffect(()=>{setQuery(initialValue);setOpen(false);setGroups([]);setResolvedQuery(null);fillAction.current=null;},[initialValue]);
  useEffect(()=>{
    const outside=(event:MouseEvent)=>{if(container.current&&!container.current.contains(event.target as Node))setOpen(false);};
    document.addEventListener('mousedown',outside);
    return ()=>document.removeEventListener('mousedown',outside);
  },[]);
  useEffect(()=>{
    if(!open)return;
    const q=query.trim();
    const controller=new AbortController();
    setGroups([]);setResolvedQuery(null);setActive(-1);setFailed(false);setCorrection('');
    if(q.length===1){setLoading(false);setResolvedQuery(q);return ()=>controller.abort();}
    setLoading(true);
    const timer=setTimeout(async()=>{
      try {
        let discovered=false;
        const response=await fetch(`/api/grocery/discovery?q=${encodeURIComponent(q)}`,{signal:controller.signal,cache:'no-store'});
        if(!response.ok)throw new Error('Discovery failed');
        const data=await response.json();
        if(!data.fallback && Array.isArray(data.groups)){
          if(!controller.signal.aborted){setGroups(data.groups);setResolvedQuery(q);}
          discovered=true;
        }else if(data.fallback!==true){
          throw new Error('Invalid discovery response');
        }
        if(!discovered&&q) {
          const response=await fetch(`/api/search?q=${encodeURIComponent(q)}&type=grocery`,{signal:controller.signal,cache:'no-store'});
          if(!response.ok)throw new Error('Search failed');
          const data=await response.json();
          if(!controller.signal.aborted){setGroups(legacyGroups(data,q));setResolvedQuery(q);setCorrection(data.normalized_query&&data.normalized_query.toLowerCase()!==q.toLowerCase()?data.normalized_query:'');}
        }else if(!discovered&&!controller.signal.aborted){setResolvedQuery(q);}
      }catch(err){if(!controller.signal.aborted){setFailed(true);setResolvedQuery(q);}}
      finally{if(!controller.signal.aborted)setLoading(false);}
    },q?300:0);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[query,open,revision]);

  const currentGroups=resolvedQuery===query.trim()?groups:[];
  const displayed:SuggestionGroup[]=[...(!query.trim()&&history.length?[{label:'Recent searches',items:history}]:[]),...currentGroups].filter(g=>g.items.length);
  const options=displayed.flatMap(g=>g.items);
  const selected=active>=0?options[active]:undefined;
  useEffect(()=>{if(open&&active>=0)document.getElementById(`${listId}-option-${active}`)?.scrollIntoView({block:'nearest'});},[active,open,listId]);
  function select(s:Suggestion){remember(s);setHistory(readHistory());setOpen(false);setDismissed(true);setActive(-1);setQuery(s.fill);fillAction.current=null;router.push(s.href);}
  function submit(e:FormEvent){
    e.preventDefault();const q=query.trim();
    if(open&&selected){select(selected);return;}
    if(fillAction.current&&fillAction.current.fill===query){select(fillAction.current);return;}
    if(!q){setOpen(false);router.push('/grocery');return;}
    select({id:`query:${q}`,label:q,fill:q,kind:'keyword',href:groceryHref({q})});
  }
  function onKeyDown(e:KeyboardEvent<HTMLInputElement>){
    if(e.key==='Escape'){e.preventDefault();setOpen(false);setDismissed(true);setActive(-1);return;}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();setOpen(true);setDismissed(false);
      if(options.length)setActive(i=>e.key==='ArrowDown'?(i+1)%options.length:(i<=0?options.length-1:i-1));
    }
  }
  function fill(s:Suggestion){fillAction.current=s;setQuery(s.fill);setActive(-1);setDismissed(false);setOpen(true);input.current?.focus();}
  function focus(){setHistory(readHistory());setDismissed(false);setOpen(true);setRevision(n=>n+1);}
  const viewAllHref=fillAction.current?.fill===query?fillAction.current.href:groceryHref({q:query.trim()});
  let optionIndex=0;
  return <div ref={container} className={`search ${compact?'search--sm':''}`} style={{width:'100%',position:'relative',zIndex:open?9999:'auto'}}
    onBlur={e=>{if(e.relatedTarget&&!container.current?.contains(e.relatedTarget as Node))setOpen(false);}}>
    <form onSubmit={submit} className="search__bar">
      <SearchIcon size={20} className="faint"/>
      <input ref={input} type="text" role="combobox" aria-label="Search groceries" aria-autocomplete="list" aria-expanded={open} aria-controls={listId}
        aria-activedescendant={open&&selected?`${listId}-option-${active}`:undefined} autoComplete="off" value={query}
        placeholder={placeholder||'Search groceries, brands or products…'} onFocus={focus} onKeyDown={onKeyDown}
        onChange={e=>{fillAction.current=null;setQuery(e.target.value);setGroups([]);setResolvedQuery(null);setCorrection('');setActive(-1);setFailed(false);setDismissed(false);setOpen(true);}}/>
      <button type="submit" className="btn btn--primary">Search</button>
    </form>
    {open&&!dismissed&&<div className="search__drop" style={{maxHeight:'min(60vh,480px)',overflowY:'auto',overscrollBehavior:'contain',boxShadow:'0 12px 48px rgba(0,0,0,.15)',...(compact?{left:'auto',minWidth:'min(400px,calc(100vw - 32px))'}:{})}}>
      <div id={listId} role="listbox" aria-label="Grocery suggestions" aria-busy={loading}>
        {displayed.map(group=><div key={group.label} role="group" aria-label={group.label}>
          <div className="search__label" aria-hidden="true">{group.label}</div>
          {group.items.map(s=>{const index=optionIndex++;return <div key={s.id} role="presentation" style={{display:'flex',alignItems:'center',gap:4}}>
            <button id={`${listId}-option-${index}`} type="button" role="option" aria-selected={active===index} className="search__item" onMouseDown={e=>e.preventDefault()} onClick={()=>select(s)} style={{minWidth:0,flex:1,cursor:'pointer'}}>
              <span className="search__ic" style={{borderRadius:8,overflow:'hidden'}}>{s.kind==='product'&&s.image?<VendorImage src={s.image} alt={s.label} style={{width:'100%',height:'100%',objectFit:'contain'}}/>:<SearchIcon size={17} className="faint"/>}</span>
              <span style={{flex:1,minWidth:0}}><span className="search__title" style={{color:'#000',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{s.label}</span>{s.meta&&<span className="search__meta">{s.meta}</span>}</span>
            </button>
            <button type="button" aria-label={`Fill search with ${s.fill}`} title="Use in search" onMouseDown={e=>e.preventDefault()} onClick={()=>fill(s)} style={{border:0,background:'transparent',padding:'8px',cursor:'pointer',color:'var(--muted)'}}>↖</button>
          </div>;})}
        </div>)}
      </div>
      {correction&&resolvedQuery===query.trim()&&<div className="search__label" style={{color:'var(--violet)'}}>Showing matches for {correction}</div>}
      {loading&&<div className="search__label" role="status">Searching groceries…</div>}
      {!loading&&failed&&<div className="search__label" role="alert">Suggestions unavailable. You can still search.</div>}
      {!loading&&!failed&&query.trim().length>=2&&!options.length&&resolvedQuery===query.trim()&&<div className="search__label">No suggestions found.</div>}
      {query.trim().length===1&&<div className="search__label">Type at least two characters.</div>}
      {query.trim()&&<button type="button" className="search__item" style={{justifyContent:'center',fontWeight:600,color:'var(--violet)',cursor:'pointer'}} onClick={()=>select({id:'all',label:query.trim(),fill:query.trim(),kind:'keyword',href:viewAllHref})}>View all results for “{query.trim()}” →</button>}
      {!query.trim()&&history.length>0&&<button type="button" className="search__item" style={{fontSize:12,color:'var(--muted)',cursor:'pointer'}} onClick={()=>{try{localStorage.removeItem(HISTORY_KEY);}catch{}setHistory([]);}}>Clear recent searches</button>}
    </div>}
  </div>;
}
