/** Conservative equivalence rules for purchase/optimizer flows. Never fuzzy-match an order. */
export type ListingIdentity = {
    id: string;
    product_id: string;
    concept_id: string | null;
    title: string;
    form: string | null;
    variety: string | null;
    origin: string | null;
    is_organic: boolean | null;
    brand: string | null;
};
export type CanonicalIdentity = {
    id: string;
    brand: string | null;
    variant: string | null;
};
export const sameText = (a: unknown, b: unknown) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
export function titleSignature(title: string) { return title.toLowerCase().replace(/\b\d+(?:\.\d+)?\s*(?:kg|g|gm|ml|l|pcs?|pieces?|dozen)\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' '); }
export function compatibleListing(source: ListingIdentity, other: ListingIdentity, products: ReadonlyMap<string, CanonicalIdentity>): boolean {
    if (source.id === other.id)
        return true;
    const a = products.get(source.product_id), b = products.get(other.product_id);
    const canonical = source.product_id === other.product_id || Boolean(source.concept_id && source.concept_id === other.concept_id && a?.variant?.trim() && b?.variant?.trim() && a?.brand?.trim() && b?.brand?.trim() && sameText(a.variant, b.variant) && sameText(a.brand, b.brand));
    return canonical && source.concept_id === other.concept_id && source.is_organic === other.is_organic && sameText(source.form, other.form) && sameText(source.variety, other.variety) && sameText(source.origin, other.origin) && sameText(source.brand, other.brand) && titleSignature(source.title) === titleSignature(other.title);
}
