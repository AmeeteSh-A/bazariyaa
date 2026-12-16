import { sortedPackSizes, sortedOffers, defaultSelection, type PreferredQuantity } from './selection';

type PackStore = { id?: string; name: string; price: number; inStock: boolean | null; preferred_pack?: boolean; listing_title?: string };
type PackSize = { sizeKey: string; size_value: number; size_unit: string; displayLabel?: string; stores: PackStore[] };
type PackVariant = { brand: string; sizes: PackSize[] };
type Selection = { variant: number; size: number; store: number; preferred: boolean };
export type PackOption<T extends PackSize = PackSize> = { key: string; size: T; choices: { variant: number; size: number }[] };

// Exact packs share a chip across brand/origin/form options, not a store list.
// Uncertain sizes share only a display label, never a verified quantity.
export function packOptionKey(size: PackSize): string {
  const n = Number(size.size_value);
  return n > 0 && Number.isFinite(n) && ['g','ml','pc'].includes(size.size_unit)
    ? `exact:${n}:${size.size_unit}` : `unverified:${(size.displayLabel||size.sizeKey).trim().toLowerCase()}`;
}
export function groupPackOptions<T extends PackSize>(variants: {sizes:T[]}[]): PackOption<T>[] {
  const options = new Map<string, PackOption<T>>();
  variants.forEach((v, vi) => sortedPackSizes(v.sizes).forEach((s, si) => {
    if (!s.stores.length) return;
    const key = packOptionKey(s);
    const existing = options.get(key);
    if (existing) existing.choices.push({variant:vi,size:si});
    else options.set(key,{key,size:s,choices:[{variant:vi,size:si}]});
  }));
  return [...options.values()].sort((a,b) => {
    const uncertain = Number(a.key.startsWith('unverified:')) - Number(b.key.startsWith('unverified:'));
    return uncertain || a.size.size_unit.localeCompare(b.size.size_unit) || Number(a.size.size_value)-Number(b.size.size_value) || (a.size.displayLabel||'').localeCompare(b.size.displayLabel||'') || a.key.localeCompare(b.key);
  });
}
export function selectGroupPack(variants: PackVariant[], option: PackOption, currentVariant: number, preferredBrand?: string|null, preferred?: PreferredQuantity|null, pattern?:string|null): Selection|null {
  const candidates = option.choices.flatMap(c => {
    const v=variants[c.variant];
    const s=v&&sortedPackSizes(v.sizes)[c.size];
    if (!s || packOptionKey(s)!==option.key || !s.stores.length) return [];
    const store=sortedOffers(s.stores)[0];
    if (!store || !Number.isFinite(Number(store.price)) || Number(store.price)<=0) return [];
    const selected=defaultSelection([{...v,sizes:[s]}],null,undefined,undefined,preferred,pattern);
    return [{...c,store:selected.store,preferred:selected.preferred,brand:v.brand,stock:store.inStock===true,price:Number(store.price)}];
  });
  const current=candidates.find(c=>c.variant===currentVariant);
  const picked=current||candidates.sort((a,b)=>Number(b.stock)-Number(a.stock)||Number(!!preferredBrand&&b.brand.toLowerCase()===preferredBrand.toLowerCase())-Number(!!preferredBrand&&a.brand.toLowerCase()===preferredBrand.toLowerCase())||a.price-b.price||a.variant-b.variant||a.size-b.size)[0];
  return picked?{variant:picked.variant,size:picked.size,store:picked.store,preferred:picked.preferred}:null;
}
