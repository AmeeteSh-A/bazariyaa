import {countryRecords} from './country-data';
import type {GroceryFilters,Unit} from './query';

const N='(?:\\d+(?:\\.\\d+)?|\\.\\d+)';
const Q='(?:\\d+\\s+\\d+/\\d+|\\d+/\\d+|'+N+')';
const units:Record<string,[Unit,number]>={kg:['g',1000],kgs:['g',1000],kilo:['g',1000],kilos:['g',1000],kilogram:['g',1000],kilograms:['g',1000],g:['g',1],gm:['g',1],gms:['g',1],grm:['g',1],gram:['g',1],grams:['g',1],l:['ml',1000],lt:['ml',1000],ltr:['ml',1000],liter:['ml',1000],liters:['ml',1000],litre:['ml',1000],litres:['ml',1000],ml:['ml',1],milliliter:['ml',1],milliliters:['ml',1],millilitre:['ml',1],millilitres:['ml',1],pc:['pc',1],pcs:['pc',1],piece:['pc',1],pieces:['pc',1],dozen:['pc',12],dozens:['pc',12]};
const U=Object.keys(units).sort((a,b)=>b.length-a.length).join('|');
const amount=(raw:string)=>raw.trim().split(/\s+/).reduce((s,v)=>{const [n,d]=v.split('/').map(Number);return s+(d===undefined?n:n/d);},0);
const LOWER='(?:at least|no less than|not less than|minimum(?: of)?|min|over|above|more than|from)';
const UPPER='(?:at most|no more than|not more than|maximum(?: of)?|max|under|below|less than|up\\s*to)';
export function parseBrowseBounds(source:string):{text:string;filters:GroceryFilters;error?:string}{
 let text=source;const filters:GroceryFilters={};
 const bound=(key:string,n:number)=>{filters[key]=key.endsWith('_min')||key.startsWith('min_')?Math.max(Number(filters[key]??0),n):Math.min(Number(filters[key]??Infinity),n);};
 let error='';
 const unitMarkers=new RegExp('(?:^|\\s)(?:per|by)\\s+('+U+'|weight|volume|count)(?=\\s|$|[,;])','giu');
 text=text.replace(unitMarkers,(_m,u:string)=>{const token=u.toLowerCase();const unit=units[token]?.[0]||({weight:'g',volume:'ml',count:'pc'} as Record<string,Unit>)[token];if(filters.unit&&filters.unit!==unit)error='Choose one comparison unit.';filters.unit=unit;return ' ';});
 const quantity=(side:'min'|'max',v:string,u:string)=>{
   const [unit,factor]=units[u.toLowerCase()];const n=amount(v)*factor;
   if(!Number.isFinite(n)||n<=0||n>1000000||(unit==='pc'&&!Number.isInteger(n))||(filters.quantity_unit&&filters.quantity_unit!==unit)){error='Invalid or mixed quantity units.';return;}
   filters.quantity_unit=unit;bound('quantity_'+side,n);
 };
 const qRange=new RegExp('(?:^|\\s)(?:(?:quantity|weight|pack size|size)\\s+)?(?:(?:between|from)\\s+)?('+Q+')\\s*('+U+')?\\s*(?:[-–—]|to|and)\\s*('+Q+')\\s*('+U+')(?=\\s|$|[,;])','giu');
 text=text.replace(qRange,(_m,a,u,b,v)=>{quantity('min',a,u||v);quantity('max',b,v);return ' ';});
 for(const [side,op] of [['min',LOWER],['max',UPPER]] as const){
   const pattern=new RegExp('(?:^|\\s)(?:(?:quantity|weight|pack size|size)\\s+)?'+op+'\\s+('+Q+')\\s*('+U+')(?=\\s|$|[,;])','giu');
   text=text.replace(pattern,(_m,v,u)=>{quantity(side,v,u);return ' ';});
 }
 const price=(side:'min'|'max',v:string)=>{const n=Number(v);if(!Number.isFinite(n)||n<0||n>10000000){error='Invalid price range.';return;}bound(side+'_price',n);};
 // A price range without currency is accepted only with an explicit price marker or between/from wording.
 const pRange=new RegExp('(?:^|\\s)(?:(?:(?:price(?: range)?\\s+)(?:(?:between|from)\\s+)?|(?:between|from)\\s+)(?:aed\\s*)?('+N+')\\s*(?:aed\\s*)?(?:to|and|[-–])\\s*(?:aed\\s*)?('+N+')(?:\\s*aed)?|(?:aed\\s*)?('+N+')\\s*(?:aed\\s*)?(?:[-–]|to)\\s*(?:aed\\s*)?('+N+')\\s*aed)(?=\\s|$|[,;])','giu');
 text=text.replace(pRange,(_m,a,b,c,d)=>{price('min',a||c);price('max',b||d);return ' ';});
 for(const [side,op] of [['min',LOWER],['max',UPPER]] as const){
   const pattern=new RegExp('(?:^|\\s)(?:price\\s+)?'+op+'\\s+(?:aed\\s*)?('+N+')(?:\\s*aed)?(?=\\s|$|[,;])','giu');
   text=text.replace(pattern,(_m,v)=>{price(side,v);return ' ';});
 }
 if(Number(filters.quantity_min??0)>Number(filters.quantity_max??Infinity))error='Minimum quantity must not exceed maximum quantity.';
 if(Number(filters.min_price??0)>Number(filters.max_price??Infinity))error='Minimum price must not exceed maximum price.';
 return {text,filters,...(error?{error}:{})};
}
// Match origin identities independently of product text. Unknown regional or
// missing-data labels such as ME and NA must not become countries.
const norm=(s:string)=>s.normalize('NFKD').replace(/\p{M}+/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const queryNorm=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\p{M}+/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const unknownOrigins=new Set(['na','n a','me','gcc','unknown','unspecified','not available','none']);
const aliases=new Map<string,string>();
const queryAliases=new Map<string,string>();
function addOriginAlias(alias:string,canonical:string){
 const key=norm(alias);if(!key||unknownOrigins.has(key))return;
 if(!aliases.has(key))aliases.set(key,canonical);
 for(const value of [key,queryNorm(alias)])if(value&&!queryAliases.has(value))queryAliases.set(value,canonical);
}
for(const [a2,a3,name,common,official,canonical] of countryRecords)for(const alias of [a2,a3,name,common,official,canonical])addOriginAlias(alias,canonical);
for(const [alias,country] of Object.entries({
 'UAE':'United Arab Emirates','U.A.E.':'United Arab Emirates','USA':'United States','U.S.A.':'United States','U.S.':'United States','UK':'United Kingdom','U.K.':'United Kingdom','RSA':'South Africa','KSA':'Saudi Arabia','Holland':'Netherlands','Newzealand':'New Zealand','Turkey':'Türkiye','Czech Republic':'Czechia','South Korea':'South Korea','Vietnam':'Vietnam'
}))addOriginAlias(alias,country);

export function canonicalOriginFilter(value:string):string {
 return aliases.get(norm(value))||value.trim();
}

const entries=[...queryAliases].sort((a,b)=>b[0].length-a[0].length);
const unambiguousShort=new Set(['us','usa','uae','uk','ksa','rsa','u s a','u s','u a e','u k']);
const ambiguousBare=new Set(['turkey','georgia','chad','jordan','guinea','jersey','congo','mali']);
// Country phrases are matched longest-first, so e.g. Trinidad and Tobago
// is one country, not a list. Connectors are removed only when followed by
// another recognized country, leaving product and other filter text intact.
const marker='(?:countr(?:y|ies) of origin|origins?(?: from)?|made in|grown in|produced in|product of|from)';
const escapeRx=(s:string)=>s; // country aliases contain only letters, numbers and spaces
const allowedBare=([alias]:[string,string])=>(alias.length>=4||unambiguousShort.has(alias))&&!ambiguousBare.has(alias);
const explicitAliases=entries.map(([alias])=>escapeRx(alias)).join('|');
const continuationAliases=entries.filter(([alias])=>alias.length>=4||unambiguousShort.has(alias)).map(([alias])=>escapeRx(alias)).join('|');
const bareAliases=entries.filter(allowedBare).map(([alias])=>escapeRx(alias)).join('|');
const connector=' +(?:and|or) +';
const explicitStart=new RegExp('(?:^| )'+marker+' +(?:the +)?('+explicitAliases+')(?= |$)','g');
const continuation=new RegExp('^ +(?:(?:and|or) +)?(?:'+marker+' +)?(?:the +)?('+continuationAliases+')(?= |$)');
const bareChain='(?:'+bareAliases+')(?:'+connector+'(?:'+bareAliases+'))*';
const bareEnd=new RegExp('(?:^| )('+bareChain+')$');
const bareStart=new RegExp('^('+bareChain+')(?= |$)');
const readCountryChain=(chain:string)=>{
 const result:string[]=[];let rest=chain;
 const first=new RegExp('^('+bareAliases+')(?= |$)');
 const next=new RegExp('^'+connector+'('+bareAliases+')(?= |$)');
 const initial=first.exec(rest);if(!initial)return result;
 result.push(queryAliases.get(initial[1])!);rest=rest.slice(initial[0].length);
 let m:RegExpExecArray|null;while((m=next.exec(rest))){result.push(queryAliases.get(m[1])!);rest=rest.slice(m[0].length);}
 return result;
};
export function extractBrowseOrigin(normalized:string,explicitOnly=false):{text:string;origin?:string;origins:string[];error?:string}{
 let text=normalized;const origins:string[]=[];
 const add=(country:string)=>{if(!origins.includes(country))origins.push(country);};
 // Repeated explicit markers and coordinated lists, in source order.
 while(true){
   explicitStart.lastIndex=0;const m=explicitStart.exec(text);if(!m)break;
   let end=m.index+m[0].length;add(queryAliases.get(m[1])!);
   let more:RegExpExecArray|null;
   while((more=continuation.exec(text.slice(end)))){
     add(queryAliases.get(more[1])!);end+=more[0].length;
   }
   text=(text.slice(0,m.index)+' '+text.slice(end)).trim().replace(/ +/g,' ');
 }
 // Preserve previous bare-country behavior, extending it to explicit lists.
 if(!origins.length&&!explicitOnly){
   const tail=bareEnd.exec(text),head=bareStart.exec(text);
   const found=tail&&(tail[1]!=='china'||tail[0]!==text)?tail:head&&head[1]!=='china'?head:null;
   if(found){
     for(const v of readCountryChain(found[1]))add(v);
     if(origins.length)text=(text.slice(0,found.index)+' '+text.slice(found.index+found[0].length)).trim().replace(/ +/g,' ');
   }
 }
 return {text,origin:origins[0],origins};
}
