import { normalizeText, parseGroceryQuery } from './query';
import { broadDepartment, type BrowseRow } from './navigation';

export type DiscoveryProduct = {
  listing_id: string; group_key: string; path: string; title: string; listing_title: string;
  retailer: string; price: number; image_url: string | null;
  qty: number; unit: string; retailer_count: number;
  relation_label?: string; target_path?: string; target_term?: string;
};
export type DiscoveryCatalog = {
  focus: { path: string; label: string; kind: 'family' | 'department' } | null;
  departments: {path: string;n: number}[];
  family_matches?: {path:string;label:string;priority:number;n:number}[];
  products: DiscoveryProduct[]; related: DiscoveryProduct[];
  facts: {min_price: number | null; retailers: {retailer: string;n: number}[];
    sizes: {qty:number;unit:string;n:number}[]; organic:boolean; origins:{origin:string;n:number}[]};
};
export type Suggestion = { id:string; label:string; href:string; fill:string;
  meta?:string; image?:string|null; kind:'product'|'keyword'|'category'|'history' };
export type SuggestionGroup = { label:string; items:Suggestion[] };
export const DEPARTMENT_NAMES: Record<string,string> = {
  fruits:'Fruits', vegetables:'Vegetables', 'dairy-eggs':'Dairy & Eggs', munchies:'Munchies',
  beverages:'Beverages', staples:'Rice, Flour & Pulses', 'meat-seafood':'Meat & Seafood',
  bakery:'Bakery', frozen:'Frozen Foods', household:'Household Essentials', other:'Other Groceries'
};
export const titleCase = (s:string) => s.replace(/(^|\s)\p{L}/gu,c=>c.toUpperCase());
export function groceryHref(params:Record<string,string> = {}) {
  const query=new URLSearchParams(params).toString();
  return query ? `/grocery?${query}` : '/grocery';
}
export function validGroceryHref(href:unknown): href is string {
  return typeof href==='string' && (href==='/grocery'||href.startsWith('/grocery?'));
}
function pluralMatch(a:string,b:string) {
  return a===b || (a.length>=3 && (b===a+'s'||b===a+'es')) ||
    (b.length>=3 && (a===b+'s'||a===b+'es')) ||
    (a.length>=4&&a.endsWith('y')&&b===a.slice(0,-1)+'ies') ||
    (b.length>=4&&b.endsWith('y')&&a===b.slice(0,-1)+'ies');
}
export function exactFamilyPath(rows:BrowseRow[], query:string) {
  const parsed=parseGroceryQuery(query);
  if(parsed.error||!parsed.text||broadDepartment(parsed.text)) return '';
  const paths=[...new Set(rows.filter(r=>pluralMatch(parsed.text,normalizeText(r.family)))
    .map(r=>`${r.department}|${r.family}`))];
  return paths.length===1 ? paths[0] : '';
}
export function isFamilyPath(rows:BrowseRow[], path:string) {
  return path.split('|').length===2 && rows.some(r=>`${r.department}|${r.family}`===path);
}
export function packLabel(qty:number,unit:string) {
  if(unit==='g'&&qty>=1000&&qty%1000===0) return `${qty/1000}kg`;
  if(unit==='ml'&&qty>=1000&&qty%1000===0) return `${qty/1000}L`;
  return `${qty}${unit==='pc'?' pc':unit}`;
}
function retailerLabel(raw:string) {
  const known:Record<string,string>={razitrade:'Razi Trade', 'barakatfresh.ae':'Barakat Fresh', alnamoosfresh:'Al Namoos Fresh',bigfresh:'Big Fresh',falconfresh:'Falcon Fresh'};
  return known[raw.toLowerCase()]||raw;
}
export function productSuggestion(p:DiscoveryProduct):Suggestion {
  return {id:`product:${p.group_key}`,label:titleCase(p.title),kind:'product',fill:titleCase(p.title),
    href:groceryHref({nav:p.path,type:p.group_key,expand:p.group_key,listing:p.listing_id}),image:p.image_url,
    meta:`AED ${Number(p.price).toLocaleString('en-AE',{maximumFractionDigits:2})} · ${packLabel(Number(p.qty),p.unit)} · ${retailerLabel(p.retailer)}`};
}
function keyword(label:string,params:Record<string,string>,fill=label):Suggestion {
  return {id:`keyword:${new URLSearchParams(params)}`,label,fill,kind:'keyword',href:groceryHref(params)};
}
export function relatedKeyword(p:DiscoveryProduct):Suggestion|null {
  if(!p.relation_label||!p.target_path) return null;
  const label=titleCase(p.relation_label);
  return keyword(`All ${label}`,p.target_term?{nav:p.target_path,q:p.relation_label}:{nav:p.target_path},label);
}
function uniqueProducts(rows:DiscoveryProduct[]) {
  const seen=new Set<string>();
  return rows.filter(p=>{ const key=normalizeText(p.title); if(!key||seen.has(key))return false;seen.add(key);return true; });
}
export function relatedProductSuggestions(rows:DiscoveryProduct[], limit=6):Suggestion[] {
  return uniqueProducts(rows).slice(0,limit).map(productSuggestion);
}
export function buildDiscoverySuggestions(data:DiscoveryCatalog,query:string):SuggestionGroup[] {
  if(!query.trim()) return [{label:'Browse departments',items:data.departments.slice(0,5).map(d=>({id:`dept:${d.path}`,label:DEPARTMENT_NAMES[d.path]||titleCase(d.path),kind:'category',fill:DEPARTMENT_NAMES[d.path]||titleCase(d.path),href:groceryHref({nav:d.path})}))}];
  const focus=data.focus;
  if(!focus) return [];
  const label=focus.kind==='department'?(DEPARTMENT_NAMES[focus.path]||titleCase(focus.label)):titleCase(focus.label);
  const direct=uniqueProducts(data.products);
  const generic=direct.find(p=>normalizeText(p.title)===normalizeText(focus.label));
  const top:Suggestion={id:`focus:${focus.path}`,label,fill:label,kind:'category',href:groceryHref({nav:focus.path}),
    meta:focus.kind==='department'?'Browse department':'Browse all varieties'};

  const variants=direct.filter(p=>p!==generic).map(productSuggestion);
  const alternatives:Suggestion[] = focus.kind==='family' && !pluralMatch(normalizeText(query),normalizeText(focus.label))
    ? (data.family_matches||[]).filter(m=>m.path!==focus.path).slice(0,2).map(m=>({id:`focus:${m.path}`,label:titleCase(m.label),fill:titleCase(m.label),kind:'category',href:groceryHref({nav:m.path})})) : [];
  const keywords:Suggestion[]=[...alternatives];
  const f=data.facts;
  if(f.min_price!=null&&Number(f.min_price)>0) {
    const min=Number(f.min_price);
    const max=[5,10,20,30,50,100,200,500,1000].find(n=>n>=min)??Math.ceil(min/100)*100;
    keywords.push(keyword(`${label} up to AED ${max}`,{nav:focus.path,max:String(max)},`${label} under ${max}`));
  }
  if(focus.kind==='family') {
    const sizes=f.sizes||[];
    const size=sizes.find(s=>Number(s.qty)===1000&&['g','ml'].includes(s.unit))||sizes.find(s=>Number(s.qty)===500&&['g','ml'].includes(s.unit))||sizes[0];
    if(size) {const text=`${label} ${packLabel(Number(size.qty),size.unit)}`;keywords.push(keyword(text,{nav:focus.path,q:text},text));}
  }
  if(f.retailers?.length) {
    const vendor=f.retailers[0].retailer;
    keywords.push(keyword(`${label} from ${retailerLabel(vendor)}`,{nav:focus.path,retailer:vendor},`${label} from ${retailerLabel(vendor)}`));
  }
  if(f.organic) keywords.push(keyword(`Organic ${label}`,{nav:focus.path,organic:'1'},`organic ${label}`));
  if(f.origins?.length) {const origin=f.origins[0].origin; keywords.push(keyword(`${label} from ${origin}`,{nav:focus.path,origin},`${label} from ${origin}`));}
  if(f.min_price!=null) keywords.push(keyword(`Cheapest ${label}`,{nav:focus.path,sort:'price'},`Cheapest ${label}`));
  const relatedRows=uniqueProducts(data.related).filter(p=>!direct.some(d=>d.group_key===p.group_key));
  const related=relatedRows.slice(0,3).map(productSuggestion);
  const relKey=relatedRows.find(p=>relatedRows.filter(r=>r.relation_label===p.relation_label).length>1);
  const explore=relKey&&relatedKeyword(relKey);
  if(explore) related.push(explore);
  const main=variants.slice(0,3);
  const keyItems=keywords.slice(0,Math.min(3,10-1-main.length-related.length));
  let slots=10-1-main.length-keyItems.length-related.length;
  for(const v of variants.slice(main.length)) {if(slots<=0)break;main.push(v);slots--;}
  if(explore&&slots>0&&!related.some(r=>r.id===explore.id)){related.push(explore);slots--;}
  for(const k of keywords.slice(keyItems.length)){if(slots<=0)break;keyItems.push(k);slots--;}
  return [{label:'Top match',items:[top]}, {label:focus.kind==='family'?'Product varieties':'Products',items:main},
    {label:'Suggested searches',items:keyItems},{label:'Related products',items:related}].filter(g=>g.items.length>0);
}
