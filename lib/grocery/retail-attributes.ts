import { countryRecords } from './country-data';

export type PackKind='exact'|'approx'|'range'|'unknown'|'conflict'|'multipack';
export type ListedPack={kind:PackKind;min:number|null;max:number|null;unit:string|null;key:string;label:string;source:'title'|'source-label'|'catalogue'|'none';explicit:boolean};
type QuantityInput={title?:string|null;sku_key?:string|null;catalog_kind?:string;quantity_kind?:string|null;quantity_min?:number|null;quantity_max?:number|null;quantity_unit?:string|null;source_quantity_label?:string|null;quantity_label?:string|null;flags?:string[]};
const normal=(v:unknown)=>String(v??'').normalize('NFKD').replace(/\p{M}+/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const measurementUnits:Record<string,[string,number]>={kg:['g',1000],kgs:['g',1000],kilo:['g',1000],kilogram:['g',1000],kilograms:['g',1000],g:['g',1],gm:['g',1],gms:['g',1],grm:['g',1],grams:['g',1],gram:['g',1],l:['ml',1000],lt:['ml',1000],ltr:['ml',1000],liter:['ml',1000],liters:['ml',1000],litre:['ml',1000],litres:['ml',1000],ml:['ml',1],milliliter:['ml',1],milliliters:['ml',1],millilitre:['ml',1],millilitres:['ml',1],pc:['pc',1],pcs:['pc',1],piece:['pc',1],pieces:['pc',1],dozen:['pc',12],dozens:['pc',12]};
const U=Object.keys(measurementUnits).sort((a,b)=>b.length-a.length).join('|');
const N='(?:\\d+(?:\\.\\d+)?|\\.\\d+)';
const start='(?<![\\p{L}\\p{N}.,])',end='(?![\\p{L}\\p{N}])';
const finite=(n:number)=>Number.isFinite(n)&&n>0&&n<=1000000;
const numeric=(raw:unknown)=>Number(raw);
const formatValue=(n:number,unit:string,factor=1)=>`${Number((n/factor).toFixed(6))}`;
function makePack(kind:PackKind,min:number|null,max:number|null,unit:string|null,source:ListedPack['source'],explicit=false,label?:string):ListedPack {
 if((kind==='exact'||kind==='approx'||kind==='range')&&(min==null||max==null||!finite(min)||!finite(max)||min>max||!unit||!['g','ml','pc'].includes(unit)||(unit==='pc'&&(!Number.isInteger(min)||!Number.isInteger(max)))))return makePack('unknown',null,null,null,'none');
 if(kind==='exact'&&min!==max)kind='range';
 const factor=unit&&(unit==='g'||unit==='ml')&&min!=null&&min>=1000?1000:1;
 const printUnit=factor===1000?(unit==='g'?'kg':'L'):unit;
 const actual=label||(kind==='unknown'?'Size unspecified':kind==='conflict'?'Conflicting listed sizes':kind==='multipack'?'Multipack':`${kind==='approx'?'Approx. ':''}${formatValue(min!,unit!,factor)}${min!==max?'–'+formatValue(max!,unit!,factor):''} ${printUnit}`);
 const key=kind==='unknown'?'unknown':kind==='conflict'?`conflict:${normal(actual)}`:kind==='multipack'?`multipack:${normal(actual)}`:`${kind}:${min}:${max}:${unit}`;
 return {kind,min,max,unit,key,label:actual,source,explicit};
}
const unknown=()=>makePack('unknown',null,null,null,'none');
function fromValues(kind:PackKind,a:string|number,b:string|number,ua:string,ub:string,source:ListedPack['source'],explicit=true){
 const x=measurementUnits[ua],y=measurementUnits[ub];if(!x||!y||x[0]!==y[0])return null;
 const p=makePack(kind,numeric(a)*x[1],numeric(b)*y[1],x[0],source,explicit);
 return p.kind==='unknown'?null:p;
}
type Hit={pack:ListedPack;start:number;end:number};
const approxNear=(text:string,start:number,end:number)=>/(?:\bapprox(?:imately)?\.?|\babout|\bavg\.?|\baverage|\bvariable|~)\s*[:(. -]*$/i.test(text.slice(0,start))||/^\s*(?:[()\-]\s*)?(?:approx(?:imately)?\.?|about|avg\.?|average)\b/i.test(text.slice(end));
/** Read stated amounts, not barcodes or retailer codes. Multiple incompatible
 * amounts are deliberately not turned into one precise weight. */
export function parseListedAmount(raw:unknown,source:'title'|'source-label'='title'):ListedPack|null{
 let s=String(raw??'').slice(0,1000).normalize('NFKC').toLowerCase().replace(/[–—]/g,'-').replace(/×/g,'x').trim();
 if(!s)return null;
 // 1,500g is safe; decimal comma is ambiguous in retailer feeds.
 const numbers=s.match(/\d+(?:,\d+)+/g)||[];
 if(numbers.some(n=>!/^\d{1,3}(?:,\d{3})+$/.test(n)))return null;
 s=s.replace(/\d{1,3}(?:,\d{3})+/g,m=>m.replace(/,/g,''));
 const hits:Hit[]=[];
 const add=(m:RegExpMatchArray,p:ListedPack|null)=>{if(p&&m.index!==undefined)hits.push({pack:p,start:m.index,end:m.index+m[0].length});};
 const covered=(m:RegExpMatchArray)=>m.index!==undefined&&hits.some(h=>m.index!<h.end&&m.index!+m[0].length>h.start);
 // Range with same or different compatible units, e.g. 500g-1kg.
 for(const m of s.matchAll(new RegExp(`${start}(${N})\\s*(${U})?\\s*(?:-|to)\\s*(${N})\\s*(${U})${end}`,'giu'))){
  add(m,fromValues('range',m[1],m[3],m[2]||m[4],m[4],source));
 }
 // Multiplication: 2 x 500g or 500g x 2, total listed amount.
 for(const m of s.matchAll(new RegExp(`${start}(\\d+)\\s*x\\s*(${N})\\s*(${U})${end}`,'giu'))){
  if(covered(m))continue;const x=Number(m[1])*Number(m[2]);add(m,fromValues(approxNear(s,m.index!,m.index!+m[0].length)?'approx':'exact',x,x,m[3],m[3],source));
 }
 for(const m of s.matchAll(new RegExp(`${start}(${N})\\s*(${U})\\s*x\\s*(\\d+)${end}`,'giu'))){
  if(covered(m))continue;const x=Number(m[1])*Number(m[3]);add(m,fromValues(approxNear(s,m.index!,m.index!+m[0].length)?'approx':'exact',x,x,m[2],m[2],source));
 }
 for(const m of s.matchAll(new RegExp(`${start}(${N})\\s*(${U})${end}`,'giu'))){
  if(covered(m))continue;
  add(m,fromValues(approxNear(s,m.index!,m.index!+m[0].length)?'approx':'exact',m[1],m[1],m[2],m[2],source));
 }
 if(!hits.length){
  const multi=s.match(/\b(?:pack|box|case|carton|tray)\s+of\s+(\d+)\b/i);
  if(multi&&finite(+multi[1]))return makePack('multipack',null,null,null,source,true,`Pack of ${Number(multi[1])}`);
  return null;
 }
 // A mass/volume plus piece count often describes the same package;
 // do not calculate grams per piece. Show the one explicitly stated mass.
 const primary=hits.some(h=>h.pack.unit!=='pc')?hits.filter(h=>h.pack.unit!=='pc'):hits;
 const unique=[...new Map(primary.map(h=>[h.pack.key,h])).values()];
 if(unique.length===1)return unique[0].pack;
 // Approximate/range and exact representations of the same amount: prefer the
 // retailer's uncertainty over a falsely precise number.
 const flexible=unique.filter(h=>h.pack.kind==='approx'||h.pack.kind==='range');
 if(flexible.length===1&&unique.every(h=>h.pack.unit===flexible[0].pack.unit&&h.pack.min!>=flexible[0].pack.min!&&h.pack.max!<=flexible[0].pack.max!))return flexible[0].pack;
 // A nutritional amount before a product name is not the selling pack, when
 // the title unambiguously labels it as protein/sugar etc and ends in a pack.
 if(source==='title'){
  const last=primary[primary.length-1],prior=primary.filter(h=>h!==last);
  if(prior.length&&prior.every(h=>/^\s*(protein|sugar|carbs?|fat|fiber|fibre|sodium|salt)\b/i.test(s.slice(h.end)))&&/^\s*(?:[()\[\]., -]|pack|box|tray|bag|bottle|carton|tube|case|approx)*\s*$/.test(s.slice(last.end)))return last.pack;
 }
 return makePack('conflict',null,null,null,source,true,unique.map(h=>h.pack.label).join(' / ')+' · check size');
}
function structured(o:QuantityInput):ListedPack|null{
 const min=o.quantity_min,max=o.quantity_max,unit=String(o.quantity_unit||'').toLowerCase();
 if(!['exact','approx','range'].includes(String(o.quantity_kind))||min==null||max==null)return null;
 return fromValues(o.quantity_kind as PackKind,min,max,unit,unit,'catalogue',false);
}
function compatible(a:ListedPack,b:ListedPack){
 return a.unit===b.unit&&a.min!=null&&b.min!=null&&a.max!=null&&b.max!=null&&a.min<=b.max&&b.min<=a.max;
}
const packageWord=/\b(box|tray|tube|bag|case|bundle|bulk|pack|carton)\b/i;
function legacyDefault(o:QuantityInput,p:ListedPack|null){
 return o.catalog_kind==='comparison'&&p?.kind==='exact'&&p.unit==='pc'&&p.min===1&&
  (packageWord.test(o.title||'')||/\d\s*(?:kg|g|ml|l|pcs)\b/i.test(o.sku_key||''));
}
/** Display evidence and calculation trust are separate. A source/title amount
 * can be displayed even when the old comparison database cannot use it for
 * automatic substitutions. Never infer an amount solely from an SKU. */
export function listedPack(o:QuantityInput):ListedPack{
 const label=parseListedAmount(o.source_quantity_label||o.quantity_label,'source-label');
 const title=parseListedAmount(o.title,'title');
 const raw=structured(o),knownDefault=legacyDefault(o,raw);
 // Preserve retailer-stated uncertainty even when another field happens to be exact.
 const source=label&&title&&title.min!=null&&label.min!=null&&compatible(label,title)&&label.kind==='exact'&&['approx','range'].includes(title.kind)?title:label||title;
 if(source?.kind==='exact'&&(o.flags||[]).includes('quantity_conflict')&&!knownDefault)return makePack('conflict',null,null,null,source.source,true,`${source.label} · check size`);
 if(source?.kind==='multipack'&&(!raw||knownDefault))return source;
 if(source?.kind==='conflict'){
  // A distinct structured seller label can resolve an ambiguous title; an
  // unqualified legacy base_qty is not sufficient to guess an option.
  return source;
 }
 if(source&&source.min!=null){
  if(!raw||knownDefault)return source;
  if(compatible(source,raw)){
   if(source.kind==='range'||source.kind==='approx')return source;
   if(raw.kind==='range'||raw.kind==='approx')return raw;
   return source;
  }
  // The source label and title may describe two dimensions (weight/count).
  // Prefer an explicitly listed mass over a legacy default piece; do not
  // turn actually conflicting amounts into one exact value.
  if(raw.unit==='pc'&&source.unit!=='pc'&&raw.min===1&&o.catalog_kind==='comparison')return source;
  if(source.unit==='pc'&&raw.unit!=='pc'&&raw.source==='catalogue')return raw;
  return makePack('conflict',null,null,null,source.source,true,`${source.label} / ${raw.label} · check size`);
 }
 if(knownDefault)return unknown();
 if(raw){
  if(raw.kind==='exact'&&(o.flags||[]).some(f=>['quantity_conflict','sku_quantity_disagreement','unknown_quantity'].includes(f)))return makePack('conflict',null,null,null,'catalogue',false,`${raw.label} · check size`);
  if(raw.kind==='exact'&&(o.flags||[]).includes('variable_or_approx_quantity'))return makePack('approx',raw.min,raw.max,raw.unit,'catalogue',false);
  return raw;
 }
 return unknown();
}

const names=new Map<string,string>();
const fullNames=new Map<string,string>();
const put=(map:Map<string,string>,key:string,value:string)=>{const n=normal(key);if(n&&!map.has(n))map.set(n,value);};
for(const [a2,a3,name,common,official,canonical] of countryRecords){
 for(const alias of [a2,a3,name,common,official,canonical])put(names,alias,canonical);
 for(const alias of [name,common,official,canonical])if(normal(alias).length>=4)put(fullNames,alias,canonical);
}
for(const [alias,country] of Object.entries({'UAE':'United Arab Emirates','U.A.E.':'United Arab Emirates','USA':'United States','U.S.A.':'United States','U.S.':'United States','UK':'United Kingdom','U.K.':'United Kingdom','RSA':'South Africa','KSA':'Saudi Arabia','Holland':'Netherlands','Newzealand':'New Zealand','Turkey':'Türkiye','Czech Republic':'Czechia','South Korea':'South Korea','Vietnam':'Vietnam'})){
 put(names,alias,country);put(fullNames,alias,country);
}
const countrySuffixes=[...fullNames.entries()].sort(([a],[b])=>b.length-a.length);
export type OriginEvidence={country:string|null;source:'structured'|'title'|'none'};
export function listedOrigin(input:{origin?:string|null;source_origin?:string|null;display_origin?:string|null;title?:string|null;brand?:string|null;department?:string|null;family?:string|null},allowProduceTitle=false):OriginEvidence{
 for(const raw of [input.source_origin,input.display_origin,input.origin]){
  const value=normal(raw);if(['na','n a','me','gcc','unknown','unspecified','not available','none'].includes(value))continue;
  const country=names.get(value);if(country)return {country,source:'structured'};
 }
 const clean=normal(input.title);
 const explicit=clean.match(/\b(?:country of origin|origin|product of|made in|grown in|produced in)\s+(.+)$/);
 if(explicit){
  for(const [phrase,country] of countrySuffixes)if(explicit[1]===phrase||explicit[1].startsWith(phrase+' '))return {country,source:'title'};
 }
 if(!allowProduceTitle||!['fruits','vegetables'].includes(String(input.department)))return {country:null,source:'none'};
 // A terminal country in fresh produce listing text is an explicit
 // qualifier, not a guess from retailer/brand nationality.
 let tail=String(input.title??'').normalize('NFKC').toLowerCase();
 tail=tail.replace(new RegExp(`${N}\\s*(?:${U})?(?:\\s*[-–]\\s*${N})?\\s*(?:${U})\\b`,'giu'),' ');
 tail=normal(tail).replace(/\b(?:washed and sanitized|washed and sanitised|sanitized|sanitised|washed|by air|organic|approx(?:imately)?|about|average)\b/g,' ').replace(/\s+/g,' ').trim();
 for(let i=0;i<4;i++)tail=tail.replace(/\s+(?:family pack|value pack|bulk pack|pack|box|tray|bag|tube|case|carton)$/,'').trim();
 const brand=normal(input.brand);
 for(const [phrase,country] of countrySuffixes){
  if(tail.endsWith(' '+phrase)&&tail.length>phrase.length+1&&!(brand&&brand.endsWith(phrase)&&tail.endsWith(brand)))return {country,source:'title'};
 }
 return {country:null,source:'none'};
}
export const cleanBrand=(value:unknown)=>{const raw=String(value??'').trim();return !raw||['unknown','generic','unbranded','na','n a','none','unspecified','no brand'].includes(normal(raw))?'Unspecified':raw;};


// Source brand strings are retained for identity/history. These are exact
// retailer aliases from the ingestion registry, not fuzzy brand matches.
const retailerNames=new Set(['barakat','barakatfresh','alnamoos','alnamoosfresh','bigfresh','falconfresh','razitrade','freshleaf','freshleafuae','kibsons','thefreshmarket','thefreshmarketdubai','farzana','sunberryfresh']);
const retailerKey=(s:unknown)=>String(s??'').toLowerCase().trim().replace(/^www\./,'').replace(/\.(?:com|ae)(?:\.ae)?$/,'').replace(/[^a-z0-9]/g,'');
export function displayBrand(value:unknown,retailer?:string|null){
 const key=retailerKey(value),merchant=retailerKey(retailer);
 return key&&(retailerNames.has(key)||key===merchant)?'Unspecified':cleanBrand(value);
}
