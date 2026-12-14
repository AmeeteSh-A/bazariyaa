import { Suspense } from 'react';
import { redirect } from 'next/navigation';

import GrocerySearch from '@/views/GrocerySearch';
import AdditionalGroceryOffers from '@/components/AdditionalGroceryOffers';

import { serverSupabase } from '@/lib/supabaseServer';

import { searchGroceries } from '@/lib/grocery/search';

import { parseGroceryQuery, type GroceryFilters } from '@/lib/grocery/query';
import { exactFamilyPath, isFamilyPath } from '@/lib/grocery/discovery';

import {
  buildBrowseNodes,
  resolveBrowsePath,
  type BrowseRow
} from '@/lib/grocery/navigation';


export const revalidate = 60;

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

  const q = get('q');
  const exact = get('exact') === '1';

  const filters: GroceryFilters = {
    sort: ['price', 'unit', 'relevance'].includes(
      get('sort')
    )
      ? get('sort')
      : q
        ? 'relevance'
        : 'price'
  };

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

  if (get('stock') === '1') {
    filters.in_stock = true;
  }

  const offset = Math.floor(
    Math.min(
      100000,
      Math.max(
        0,
        Number.parseInt(get('offset'), 10) || 0
      )
    ) / 50
  ) * 50;

  const supabase = serverSupabase();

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

  const catalogPromise = supabase
    ? Promise.resolve(supabase.rpc('grocery_browse_nodes'))
    : Promise.reject(new Error('No database connection'));
  let inferredFamily = '';

  const primarySearch = async () => {
    if (q && !exact && !filters.nav && !filters.type) {
      try {
        const result = await catalogPromise;
        if (!result.error && Array.isArray(result.data)) {
          inferredFamily = exactFamilyPath(result.data, q);
        }
      } catch { /* taxonomy unavailable: preserve ordinary search */ }
    }
    const data=await searchGroceries(q, {
      exact,
      filters: inferredFamily ? { ...filters, nav: inferredFamily } : filters,
      offset,
      limit: 50,
      autocomplete: get('prefix') === '1'
    });
    if(inferredFamily&&data.total===0&&offset===0&&Object.keys(filters).every(k=>k==='sort')&&Object.keys(parseGroceryQuery(q).filters).length===0){inferredFamily='';return searchGroceries(q,{exact,filters,offset,limit:50,autocomplete:get('prefix')==='1'});}
    return data;
  };

  const [catalog, results] = await Promise.allSettled([
    catalogPromise, primarySearch()
  ]);

  if (
    catalog.status === 'fulfilled' &&
    !catalog.value.error &&
    Array.isArray(catalog.value.data)
  ) {
    rows = catalog.value.data;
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
        }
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
  const family = get('nav') || inferredFamily;
  const hasConstraints = Object.keys(filters).some(k => !['nav','sort'].includes(k))
    || Object.keys(parsed.filters).length > 0 || !!parsed.error;
  const relatedFamily = !searchError && !exact && !hasConstraints
    && isFamilyPath(rows, family)
    && (!q || exactFamilyPath(rows, q) === family)
    ? family : '';

  return (
    <Suspense
      fallback={
        <div
          className="container"
          style={{
            padding: '64px 0',
            textAlign: 'center'
          }}
        >
          Loading shelves...
        </div>
      }
    >
        <GrocerySearch
          navigation={navigation}
          activeNavigation={activeNavigation}
          navigationError={navigationError}
          searchResults={searchResults}
          searchError={searchError}
          relatedFamily={relatedFamily}
          additionalOffers={<AdditionalGroceryOffers q={parsed.text || ''} vendor={get('retailer')}
            showPreview={!exact && !get('prefix') && !get('list') && offset===0 && !parsed.error && Object.keys(filters).every(k=>['sort','retailer'].includes(k)) && Object.keys(parsed.filters).length===0}/>}
        />
    </Suspense>
  );
}