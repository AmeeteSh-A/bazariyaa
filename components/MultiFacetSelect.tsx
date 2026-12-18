'use client';
import {useEffect,useId,useMemo,useRef,useState} from 'react';
import {filterValues} from '@/lib/grocery/filter-values';
import styles from './MultiFacetSelect.module.css';
type Choice={value:string;label:string;count:number};
const key=(value:string)=>value.toLowerCase();
export default function MultiFacetSelect({label,selected,options,onApply}:{label:string;selected:string[];options:Choice[];onApply:(values:string[])=>void}){
 const id=useId(),root=useRef<HTMLDetailsElement>(null);
 const signature=JSON.stringify(selected);
 const [draft,setDraft]=useState(selected),[search,setSearch]=useState('');
 useEffect(()=>{setDraft(JSON.parse(signature));},[signature]);
 const rows=useMemo(()=>{
  const result=new Map<string,Choice>();
  for(const option of options)if(!result.has(key(option.value)))result.set(key(option.value),option);
  for(const value of [...selected,...draft])if(!result.has(key(value)))result.set(key(value),{value,label:value,count:0});
  return [...result.values()].sort((a,b)=>Number(selected.some(v=>key(v)===key(b.value)))-Number(selected.some(v=>key(v)===key(a.value)))||a.label.localeCompare(b.label));
 },[options,selected,draft]);
 const visible=rows.filter(o=>o.label.toLowerCase().includes(search.toLowerCase()));
 const close=()=>{if(root.current)root.current.open=false;setSearch('');};
 const apply=()=>{close();onApply(filterValues(draft));};
 const summary=selected.length?selected.join(', '):'All';
 return <details ref={root} className={styles.dropdown} onToggle={e=>{if(e.currentTarget.open){setDraft(selected);setSearch('');}}} onKeyDown={e=>{if(e.key==='Escape'){close();root.current?.querySelector('summary')?.focus();}}}>
  <summary className="chip" title={summary} aria-label={label+': '+summary}><span>{summary}</span><span aria-hidden="true">⌄</span></summary>
  <div className={styles.panel} aria-label={label+' choices'}>
   {rows.length>8&&<input type="search" aria-label={'Find '+label.toLowerCase()} placeholder={'Find '+label.toLowerCase()} value={search} onChange={e=>setSearch(e.target.value)}/>}
   <fieldset className={styles.options}><legend id={id} className="visually-hidden">{label}</legend>
    {visible.map(o=>{const checked=draft.some(v=>key(v)===key(o.value));return <label key={o.value} className={styles.option}>
     <input type="checkbox" checked={checked} disabled={!checked&&draft.length>=20} onChange={e=>setDraft(previous=>e.target.checked?filterValues([...previous,o.value]):previous.filter(v=>key(v)!==key(o.value)))}/>
     <span>{o.label}</span><small>{o.count}</small>
    </label>;})}
    {!visible.length&&<small className="muted">No available options</small>}
   </fieldset>
   <div className={styles.actions}><button type="button" className="chip" onClick={()=>setDraft([])}>Clear</button><button type="button" className="chip" onClick={apply}>Apply{draft.length?' ('+draft.length+')':''}</button></div>
  </div>
 </details>;
}
