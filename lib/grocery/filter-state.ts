import type {GroceryFilters} from './query';
import {canonicalOriginFilter} from './browse-language';
export const filterParamKeys={
 brand:'brand',retailer:'retailer',category:'category',type:'type',form:'form',origin:'origin',variety:'variety',unit:'unit',
 min:'min_price',max:'max_price',organic:'organic',stock:'available_only',
 qmin:'quantity_min',qmax:'quantity_max',qunit:'quantity_unit',
 preferred:'preferred_quantity',punit:'preferred_unit',phrase:'required_phrase',sort:'sort',others:'show_others'
} as const;
export type FilterParam=keyof typeof filterParamKeys;
const values=new Set<string>(Object.keys(filterParamKeys));
export function filterOverrides(raw:string):FilterParam[]{return [...new Set(raw.split(',').filter((v):v is FilterParam=>values.has(v)))];}
export function effectiveFilterState(parsed:GroceryFilters,explicit:GroceryFilters={},overrides:FilterParam[]=[],defaultAvailable=false){
 const result:GroceryFilters={...parsed,...explicit};
 for(const param of overrides){
   const key=filterParamKeys[param];if(!(key in explicit))delete result[key];
   if(param==='form')delete result.required_form;
   if(param==='organic')delete result.organic_required;
   if(param==='preferred'||param==='punit')delete result.preferred_pack_pattern;
 }
 if(typeof result.origin==='string')result.origin=canonicalOriginFilter(result.origin);
 if(!('available_only' in result)&&defaultAvailable)result.available_only=true;
 if(!result.quantity_unit||(!result.quantity_min&&!result.quantity_max)){delete result.quantity_min;delete result.quantity_max;delete result.quantity_unit;}
 if(!result.preferred_quantity||!result.preferred_unit){delete result.preferred_quantity;delete result.preferred_unit;delete result.preferred_pack_pattern;}
 return result;
}
export function stripOverriddenTerms(text:string,parsed:GroceryFilters,overrides:FilterParam[]){
 for(const param of ['form','phrase'] as const)if(overrides.includes(param)){
  const old=parsed[param==='form'?'required_form':'required_phrase'];
  if(typeof old==='string')text=text.split(' ').join(' ').replace(new RegExp('(?:^| )'+old.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,'\\$&')+'(?= |$)','g'),' ').trim().replace(/ +/g,' ');
 }
 return text;
}

// Default stock availability and display preferences alone are not search filters.
export function hasRelaxableFilters(f:GroceryFilters):boolean{
 return ['brand','retailer','category','form','origin','variety','unit','min_price','max_price','quantity_min','quantity_max','required_form','required_phrase'].some(k=>f[k]!==undefined&&f[k]!=='')||f.organic===true||f.organic_required===true;
}
