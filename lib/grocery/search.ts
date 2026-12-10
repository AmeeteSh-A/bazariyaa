import { serverSupabase } from '@/lib/supabaseServer';
import { parseGroceryQuery, correctedDisplay, type GroceryFilters } from './query';

export async function searchGroceries(query: string, options: {
  exact?: boolean; filters?: GroceryFilters; offset?: number; limit?: number; autocomplete?: boolean;
  mode?: 'browse' | 'list';
} = {}) {
  const parsed = parseGroceryQuery(query, options.mode);
  if (parsed.error) throw new Error(parsed.error);
  const supabase = serverSupabase();
  if (!supabase) throw new Error('Grocery database is unavailable.');
  const filters = { ...options.filters, ...parsed.filters };
  if (typeof options.filters?.max_price==='number' && typeof parsed.filters.max_price==='number') filters.max_price=Math.min(options.filters.max_price,parsed.filters.max_price);
  const { data, error } = await supabase.rpc('search_grocery', {
    search_q: parsed.text, exact_mode: options.exact ?? false,
    filters, page_offset: options.offset ?? 0,
    page_size: options.limit ?? 50, autocomplete: options.autocomplete ?? false,
  });
  if (error) throw new Error(error.message);
  if (!data || !Array.isArray(data.sections)) throw new Error('Invalid grocery search response.');
  return { ...data, interpreted: { ...data.interpreted, query: parsed.original,
    corrected_query: correctedDisplay(parsed,data.interpreted?.corrected_query ?? null), quantity: parsed.quantity, pack_pattern: parsed.filters.preferred_pack_pattern ?? null, filters } };
}
