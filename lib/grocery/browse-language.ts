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
export function extractBrowseOrigin(normalized:string,explicitOnly=false):{text:string;origin?:string;error?:string}{
 let text=normalized;let origin:string|undefined;
 for(const [alias,country] of entries){
   const pattern=new RegExp('(?:^| )(?:country of origin|origin(?: from)?|made in|grown in|produced in|product of|from) +'+alias+'(?= |$)','g');
   if(!pattern.test(text))continue;pattern.lastIndex=0;
   if(origin&&origin!==country)return {text,error:'Choose one country of origin per search.'};
   origin=country;text=text.replace(pattern,' ').trim().replace(/ +/g,' ');
 }
 // Bare country-only searches and terminal/prefix qualifiers are permitted
 // for unambiguous names; ambiguous product words still need "origin/from".
 if(!origin&&!explicitOnly)for(const [alias,country] of entries){
   if((alias.length<4&&!unambiguousShort.has(alias))||ambiguousBare.has(alias))continue;
   if(text===alias&&alias!=='china'){origin=country;text='';break;}
   if(text.endsWith(' '+alias)&&text.length>alias.length+1){origin=country;text=text.slice(0,-alias.length).trim();break;}
   if(text.startsWith(alias+' ')&&text.length>alias.length+1&&alias!=='china'){origin=country;text=text.slice(alias.length).trim();break;}
 }
 return {text,origin};
}
