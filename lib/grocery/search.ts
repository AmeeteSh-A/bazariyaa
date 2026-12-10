import { serverSupabase } from '@/lib/supabaseServer';

import {
  parseGroceryQuery,
  correctedDisplay,
  type GroceryFilters
} from './query';

import { broadDepartment } from './navigation';

export async function searchGroceries(
  query: string,
  options: {
    exact?: boolean;
    filters?: GroceryFilters;
    offset?: number;
    limit?: number;
    autocomplete?: boolean;
    mode?: 'browse' | 'list';
  } = {}
) {
  const parsed = parseGroceryQuery(
    query,
    options.mode
  );

  if (parsed.error) {
    throw new Error(parsed.error);
  }

  const supabase = serverSupabase();

  if (!supabase) {
    throw new Error(
      'Grocery database is unavailable.'
    );
  }

  const filters: GroceryFilters = {
    ...options.filters,
    ...parsed.filters
  };

  if (
    typeof options.filters?.max_price === 'number' &&
    typeof parsed.filters.max_price === 'number'
  ) {
    filters.max_price = Math.min(
      options.filters.max_price,
      parsed.filters.max_price
    );
  }

  // Broad departments are catalog navigation,
  // not ordinary product-name matching.
  const department =
    options.mode !== 'list'
      ? broadDepartment(parsed.text)
      : undefined;

  if (department && !filters.nav) {
    filters.nav = department;
  }

  const { data, error } = await supabase.rpc(
    'search_grocery',
    {
      search_q: department ? '' : parsed.text,
      exact_mode: options.exact ?? false,
      filters,
      page_offset: options.offset ?? 0,
      page_size: options.limit ?? 50,
      autocomplete: options.autocomplete ?? false
    }
  );

  if (error) {
    throw new Error(error.message);
  }

  if (!data || !Array.isArray(data.sections)) {
    throw new Error(
      'Invalid grocery search response.'
    );
  }

  return {
    ...data,

    interpreted: {
      ...data.interpreted,

      query: parsed.original,

      corrected_query: department
        ? null
        : correctedDisplay(
            parsed,
            data.interpreted?.corrected_query ?? null
          ),

      quantity: parsed.quantity,

      pack_pattern:
        parsed.filters.preferred_pack_pattern ?? null,

      department: department ?? null,

      filters
    }
  };
}