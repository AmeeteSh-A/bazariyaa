// Server-side, exact reviewed offer identity resolution. No fuzzy matching.
import { serverSupabase } from '@/lib/supabaseServer';
import { isBrowseId } from '@/lib/grocery/offer-types';

export async function resolveOfferAliases(ids: readonly string[]): Promise<Map<string,string>> {
  const keys=[...new Set(ids.filter(isBrowseId))];
  const aliases=new Map<string,string>();
  if(!keys.length)return aliases;
  const db=serverSupabase();
  if(!db)throw Error('Database unavailable');
  for(let i=0;i<keys.length;i+=100){
    const batch=keys.slice(i,i+100);
    const {data,error}=await db.from('grocery_freshleaf_offer_alias_v1')
      .select('old_offer_id,canonical_offer_id').in('old_offer_id',batch);
    // Backward compatibility during deployment and after rollback.
    if(error && ['42P01','PGRST205'].includes(error.code))return new Map();
    if(error)throw Error(error.message);
    for(const r of data||[]){
      if(!batch.includes(r.old_offer_id)||!isBrowseId(r.canonical_offer_id)||r.old_offer_id===r.canonical_offer_id)
        throw Error('Invalid reviewed offer alias');
      aliases.set(r.old_offer_id,r.canonical_offer_id);
    }
  }
  return aliases;
}
