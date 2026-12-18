// Multi-valued browse filters retain scalar compatibility for old links and
// the list/optimizer paths. Arrays are used in RPCs only for multiple values.
export const multiFilterKeys=['brand','retailer','origin'] as const;
export type MultiFilterKey=typeof multiFilterKeys[number];
export function isMultiFilterKey(key:string):key is MultiFilterKey{return (multiFilterKeys as readonly string[]).includes(key);}
export function filterValues(value:unknown):string[]{
 const items=Array.isArray(value)?value:[value];
 const unique=new Map<string,string>();
 for(const item of items){
  if(typeof item!=='string')continue;
  const text=item.trim();if(!text||text==='All'||text.length>300)continue;
  if(!unique.has(text.toLowerCase()))unique.set(text.toLowerCase(),text);
 }
 return [...unique.values()].slice(0,20);
}
export function filterSelection(value:unknown):string|string[]|undefined{
 const values=filterValues(value);
 return values.length>1?values:values[0];
}
