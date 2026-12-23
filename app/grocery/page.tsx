import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { resolveOfferAliases } from '@/lib/grocery/offer-aliases';
import { isBrowseId } from '@/lib/grocery/offer-types';

import GrocerySearch from '@/views/GrocerySearch';
import Loading from './loading';


import { searchIntegratedGroceries, groupedBrowseRows } from '@/lib/grocery/integrated-search';

import {filterOverrides} from '@/lib/grocery/filter-state';
import {isMultiFilterKey,filterSelection} from '@/lib/grocery/filter-values';
import { parseGroceryQuery, type GroceryFilters } from '@/lib/grocery/query';
import { exactFamilyPath, isFamilyPath } from '@/lib/grocery/discovery';

import {
  buildBrowseNodes,
  resolveBrowsePath,
  groupBrowsePath,
  type BrowseRow
} from '@/lib/grocery/navigation';


export const dynamic = 'force-dynamic';

export default async function Page({
  searchParams
}: {
  searchParams: Promise<
    Record<string, string | string[] | undefined>
  >
}) {

  const params = await searchParams;

  const get = (key: string) =>
    typeof params[key] === 'string'
      ? String(params[key])
      : '';

  // Old bookmarks and selected retailer links retain their search parameters.
  const aliasKeys=['offer','listing','type','expand'];
  const aliasIds=aliasKeys.map(get).filter(isBrowseId);
  if(aliasIds.length){
    let aliases=new Map<string,string>();
    try{aliases=await resolveOfferAliases(aliasIds);}catch(e){console.error('Offer alias lookup',e);}
    if(aliases.size){
      const next=new URLSearchParams();
      for(const [key,val] of Object.entries(params)){
        if(typeof val==='string')next.set(key,aliasKeys.includes(key)?aliases.get(val)||val:val);
        else if(Array.isArray(val))for(const v of val)next.append(key,v);
      }
      redirect('/grocery?'+next.toString());
    }
  }
  const q = get('q');
  const exact = get('exact') === '1';

  const filters: GroceryFilters = {};
  if (['price','unit','relevance'].includes(get('sort'))) filters.sort=get('sort');
  else if(!q) filters.sort='price';

  for (const key of [
    'category',
    'brand',
    'form',
    'type',
    'retailer',
    'unit',
    'origin',
    'variety',
    'nav'
  ]) {
    if(isMultiFilterKey(key)){const selection=filterSelection(params[key]);if(selection)filters[key]=selection;continue;}
    const value = get(key);

    if (
      value &&
      value !== 'All' &&
      value.length <= 300 &&
      (
        key !== 'unit' ||
        ['g', 'ml', 'pc'].includes(value)
      )
    ) {
      filters[key] = value;
    }
  }

  for (const [param, key] of [
    ['min', 'min_price'],
    ['max', 'max_price']
  ]) {
    const value = get(param);
    const n = Number(value);

    if (
      value &&
      Number.isFinite(n) &&
      n >= 0
    ) {
      filters[key] = n;
    }
  }

  if (get('organic') === '1') {
    filters.organic = true;
  }

  if (get('stock') === '1'||get('stock') === '0') filters.available_only=get('stock')==='1';
  if(get('others')==='1')filters.show_others=true;
  if(get('organic')==='0')filters.organic=false;
  for(const [param,key] of [['qmin','quantity_min'],['qmax','quantity_max'],['preferred','preferred_quantity']]){
    const raw=get(param),n=Number(raw);if(raw&&Number.isFinite(n)&&n>0&&n<=1000000)filters[key]=n;
  }
  for(const [param,key] of [['qunit','quantity_unit'],['punit','preferred_unit']]){
    const value=get(param);if(['g','ml','pc'].includes(value))filters[key]=value;
  }
  const phrases=['non organic','lactose free','sugar free','gluten free','unsalted','full fat','low fat'];
  if(phrases.includes(get('phrase')))filters.required_phrase=get('phrase');
  const overrides=filterOverrides(get('overrides'));

  const offset = Math.floor(
    Math.min(
      100000,
      Math.max(
        0,
        Number.parseInt(get('offset'), 10) || 0
      )
    ) / 50
  ) * 50;


  let rows: BrowseRow[] = [];

  let searchResults: any = {
    interpreted: { query: q },
    sections: [],
    facets: {},
    total: 0,
    next_cursor: null
  };

  let searchError = '';
  let navigationError = '';

  const catalogPromise = groupedBrowseRows();
  const inferredFamily = '';
  const primarySearch = () => searchIntegratedGroceries(q,{exact,filters,overrides,defaultAvailable:true,offset,limit:50,autocomplete:get('prefix')==='1'});

  const [catalog, results] = await Promise.allSettled([
    catalogPromise, primarySearch()
  ]);

  if (
    catalog.status === 'fulfilled' &&
    Array.isArray(catalog.value)
  ) {
    rows = catalog.value;
  } else {
    navigationError =
      'Category navigation could not be loaded.';

    console.error('Grocery navigation:', catalog);
  }

  if (results.status === 'fulfilled') {
    searchResults = results.value;

    if (
      offset > 0 &&
      offset >= searchResults.total
    ) {
      const next = new URLSearchParams();

      for (
        const [key, value]
        of Object.entries(params)
      ) {
        if (typeof value === 'string') {
          next.set(key, value);
        } else if(Array.isArray(value)){for(const v of value)next.append(key,v);}
      }

      next.delete('expand');

      next.set(
        'offset',
        String(
          Math.max(
            0,
            (
              Math.ceil(searchResults.total / 50) - 1
            ) * 50
          )
        )
      );

      redirect(`/grocery?${next.toString()}`);
    }

  } else {
    console.error(
      'Grocery search:',
      results.reason
    );

    searchError =
      'Search could not be completed. Please try again.';
  }

  const navigation = buildBrowseNodes(rows);

  const activeNavigation = resolveBrowsePath(
    rows,
    navigation,
    q,
    get('nav') || inferredFamily,
    get('type'),
    searchResults
  );


  const parsed = parseGroceryQuery(q);
  const family = get('nav') || activeNavigation;
  const hasConstraints = Object.keys(filters).some(k => !['nav','sort','available_only','show_others'].includes(k))
    || Object.keys(searchResults?.interpreted?.filters || parsed.filters).some(k=>!['nav','sort','available_only','show_others'].includes(k)) || !!parsed.error;
  const relatedFamily = !searchError && !exact && !hasConstraints
    && isFamilyPath(rows, family)
    && (!q || exactFamilyPath(rows, searchResults?.interpreted?.product_query || q) === family)
    ? family : '';

  return (
    <Suspense
      fallback={<Loading/>}
    >
        <GrocerySearch
          navigation={navigation}
          activeNavigation={activeNavigation}
          groupPaths={Object.fromEntries((searchResults.sections||[]).map((s:any)=>[String(s.key).toLowerCase(),groupBrowsePath(rows,String(s.key))]))}
          navigationError={navigationError}
          searchResults={searchResults}
          searchError={searchError}
          relatedFamily={relatedFamily}
        />
    </Suspense>
  );
}