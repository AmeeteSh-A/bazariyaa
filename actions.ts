'use server';
import { serverSupabase } from '@/lib/supabaseServer';
import { formatNormalizedUnit } from '@/utils/format';
import { searchGroceries } from '@/lib/grocery/search';
import { parseGroceryQuery } from '@/lib/grocery/query';
import { admit } from '@/lib/grocery/limits';
import { sameText as same, compatibleListing, type CanonicalIdentity } from '@/lib/grocery/identity';
import { normalizeListLine } from '@/lib/grocery/list-input';
import { uuid, safeUrl, normalizePack, parseSize, priceFils, optimizeRequirements, MAX_LINES, MAX_PACKS, type CartItem, type Preferences, type Requirement } from '@/lib/grocery/basket';
type Listing = {
    id: string;
    product_id: string;
    concept_id: string | null;
    title: string;
    retailer: string;
    product_url: string;
    image_url: string | null;
    price: number;
    currency: string;
    base_qty: number;
    base_unit: string;
    in_stock: boolean | null;
    last_seen_at: string | null;
    form: string | null;
    variety: string | null;
    origin: string | null;
    is_organic: boolean | null;
    brand: string | null;
};
const columns = 'id,product_id,concept_id,title,retailer,product_url,image_url,price,currency,base_qty,base_unit,in_stock,last_seen_at,form,variety,origin,is_organic,brand';
function validRequest(items: unknown): items is CartItem[] {
    return Array.isArray(items) && items.length > 0 && items.length <= MAX_LINES && items.every(i => i && typeof i.id === 'string' && i.id.length <= 500 && Number.isSafeInteger(i.qty) && i.qty >= 1 && i.qty <= MAX_PACKS && typeof i.sizeKey === 'string' && i.sizeKey.length <= 80 && typeof i.title === 'string' && i.title.length <= 500 && ['productKey', 'variantLabel', 'listingTitle', 'sizeLabel', 'storeName', 'storeUrl', 'imageUrl'].every(k => typeof i[k] === 'string' && i[k].length <= 4096) && (!i.productId || uuid(i.productId))) && new Set(items.map(i => i.id)).size === items.length;
}
async function fetchRows(field: 'id' | 'product_id', ids: string[]): Promise<Listing[]> {
    const db = serverSupabase();
    if (!db)
        throw new Error('Database unavailable');
    const rows: Listing[] = [];
    for (let i = 0; i < ids.length; i += 40) {
        const chunk = ids.slice(i, i + 40);
        for (let from = 0;; from += 500) {
            const { data, error } = await db.from('grocery_listings').select(columns).in(field, chunk).order('id').range(from, from + 499);
            if (error)
                throw new Error('Catalog lookup failed');
            rows.push(...(data || []) as Listing[]);
            if ((data?.length || 0) < 500)
                break;
            if (rows.length >= 10000)
                throw new Error('Too many eligible listings. Try a smaller basket.');
        }
    }
    return rows;
}
function asItem(row: Listing, base: CartItem, qty = base.qty): CartItem | null {
    const pack = normalizePack(row.base_qty, row.base_unit);
    const price = priceFils(row.price);
    if (!pack || !price || row.currency !== 'AED')
        return null;
    return { ...base, id: row.id, productId: row.product_id, conceptId: row.concept_id || undefined, sizeKey: `${pack.value}${pack.unit}`, sizeLabel: formatNormalizedUnit(pack.value, pack.unit), price: price / 100, storeName: row.retailer, storeUrl: safeUrl(row.product_url), listingTitle: row.title, imageUrl: safeUrl(row.image_url), qty, inStock: row.in_stock, lastSeenAt: row.last_seen_at };
}
// Canonical variants can have separate product IDs for different normalized pack sizes.
// Expand only exact canonical brand + variant matches; the identity helper still
// requires the same concept, listing descriptors and conservative title signature.
async function candidateRows(sources: Listing[]) {
    const db = serverSupabase();
    if (!db)
        throw new Error('Database unavailable');
    const ids = [...new Set(sources.map(r => r.product_id).filter(uuid))];
    const products = new Map<string, CanonicalIdentity>();
    for (let i = 0; i < ids.length; i += 40) {
        const { data, error } = await db.from('grocery_products').select('id,brand,variant').in('id', ids.slice(i, i + 40));
        if (error)
            throw new Error('Product identity lookup failed');
        for (const p of (data || []) as CanonicalIdentity[])
            products.set(p.id, p);
    }
    const identities = [...products.values()].filter(p => p.brand?.trim() && p.variant?.trim());
    for (let i = 0; i < identities.length; i += 20) {
        const subset = identities.slice(i, i + 20);
        const variants = [...new Set(subset.map(p => p.variant!))], brands = [...new Set(subset.map(p => p.brand!))];
        for (let from = 0;; from += 500) {
            const { data, error } = await db.from('grocery_products').select('id,brand,variant').in('variant', variants).in('brand', brands).order('id').range(from, from + 499);
            if (error)
                throw new Error('Equivalent product lookup failed');
            for (const p of (data || []) as CanonicalIdentity[])
                if (subset.some(a => same(a.brand, p.brand) && same(a.variant, p.variant)))
                    products.set(p.id, p);
            if ((data?.length || 0) < 500)
                break;
            if (from >= 9500)
                throw new Error('Too many product candidates. Reduce basket size.');
        }
    }
    return { products, rows: await fetchRows('product_id', [...new Set([...ids, ...products.keys()])]) };
}
export async function refreshBasket(items: CartItem[]) {
    if (!validRequest(items))
        return { error: 'Invalid basket. Use up to 50 product lines and 1,000 packs per line.' };
    const release = admit('basket-refresh', 120, 12);
    if (!release)
        return { error: 'Basket service busy. Retry shortly.' };
    try {
        const rows = await fetchRows('id', items.map(i => i.id).filter(uuid));
        const map = new Map(rows.map(r => [r.id, r]));
        const changes: {
            id: string;
            message: string;
        }[] = [];
        const refreshed = items.map(i => {
            const row = map.get(i.id);
            const next = row && asItem(row, i);
            const oldPack = parseSize(i.sizeKey), newPack = next && parseSize(next.sizeKey);
            if (!row || !next || !oldPack || !newPack || oldPack.unit !== newPack.unit || oldPack.value !== newPack.value || (i.productId && i.productId !== next.productId) || !same(i.listingTitle, row.title) || !same(i.storeName, row.retailer)) {
                changes.push({ id: i.id, message: 'Listing unavailable or identity/pack changed. Review before buying.' });
                return { ...i, inStock: false, storeUrl: '' };
            }
            if (next.storeUrl !== safeUrl(i.storeUrl))
                changes.push({ id: i.id, message: 'Retailer link changed. Review the updated link.' });
            if (next.price !== i.price)
                changes.push({ id: i.id, message: `Price changed from AED ${i.price} to AED ${next.price}` });
            if (next.inStock !== true)
                changes.push({ id: i.id, message: 'Currently unavailable or stock not confirmed.' });
            if (!next.storeUrl)
                changes.push({ id: i.id, message: 'Retailer link unavailable.' });
            return next;
        });
        return { items: refreshed, changes };
    }
    catch (error) {
        console.error('Basket refresh:', error);
        return { error: 'Unable to verify current prices. Your basket has not changed.' };
    }
    finally {
        release();
    }
}
export async function optimizeBasket(items: CartItem[], preferences: Preferences = { flexiblePacks: false, allowExcess: false, deliveryEstimate: null }) {
    if (!validRequest(items))
        return { error: 'Invalid basket. Use up to 50 product lines.' };
    if (!preferences || typeof preferences.flexiblePacks !== 'boolean' || typeof preferences.allowExcess !== 'boolean' || (preferences.deliveryEstimate !== null && (!Number.isFinite(preferences.deliveryEstimate) || preferences.deliveryEstimate < 0 || preferences.deliveryEstimate > 1000)))
        return { error: 'Invalid optimization preferences.' };
    const release = admit('basket-optimizer', 60, 6);
    if (!release)
        return { error: 'Basket service busy. Retry shortly.' };
    try {
        const sources = await fetchRows('id', items.map(i => i.id).filter(uuid));
        const sourceMap = new Map(sources.map(r => [r.id, r]));
        const { rows: candidates, products } = await candidateRows(sources);
        const reqs: Requirement[] = items.map(i => {
            const source = sourceMap.get(i.id), pack = parseSize(i.sizeKey);
            const verified = source && asItem(source, i);
            const actual = verified && parseSize(verified.sizeKey);
            const eligible = source && pack && actual && pack.value === actual.value && pack.unit === actual.unit && (!i.productId || i.productId === source.product_id) && same(i.listingTitle, source.title) && same(i.storeName, source.retailer) ? candidates.filter(row => compatibleListing(source, row, products)).map(row => asItem(row, i)).filter((o): o is CartItem => !!o) : [];
            return { id: i.id, title: i.listingTitle || i.title, pack, qty: i.qty, offers: eligible };
        });
        return { options: optimizeRequirements(reqs, preferences) };
    }
    catch (error) {
        console.error('Basket optimization:', error);
        return { error: 'Could not optimize the basket. Your original items are unchanged.' };
    }
    finally {
        release();
    }
}
/** User-selected replacement, never automatic. Exact quantity only. */
export async function basketAlternatives(item: CartItem) {
    if (!validRequest([item]) || !uuid(item.id))
        return { error: 'Re-add this older item from search to compare offers.' };
    const release = admit('basket-alternatives', 120, 10);
    if (!release)
        return { error: 'Basket service busy. Retry shortly.' };
    try {
        const source = (await fetchRows('id', [item.id]))[0];
        const pack = parseSize(item.sizeKey);
        const original = source && asItem(source, item);
        const actual = original && parseSize(original.sizeKey);
        if (!source || !pack || !actual || pack.value !== actual.value || pack.unit !== actual.unit || (item.productId && item.productId !== source.product_id) || !same(item.listingTitle, source.title) || !same(item.storeName, source.retailer))
            return { error: 'Original listing changed or is unavailable. Review the product again.' };
        const target = pack.value * item.qty;
        const { rows: candidates, products } = await candidateRows([source]);
        const offers = candidates.filter(row => row.id !== source.id && compatibleListing(source, row, products)).flatMap(row => { const o = asItem(row, item); const size = o && parseSize(o.sizeKey); if (!o || !size || size.unit !== pack.unit || o.inStock !== true || !o.storeUrl || (size.unit === 'pc' && (!Number.isInteger(size.value) || !Number.isInteger(pack.value))))
            return []; const packs = target / size.value; return Number.isSafeInteger(packs) && packs > 0 && packs <= MAX_PACKS ? [{ ...o, qty: packs }] : []; }).sort((a, b) => a.price * a.qty - b.price * b.qty).slice(0, 20);
        return { offers };
    }
    catch (error) {
        console.error('Basket alternatives:', error);
        return { error: 'Unable to compare alternatives. Your item is unchanged.' };
    }
    finally {
        release();
    }
}
export async function processSmartList(listText: string) {
    if (typeof listText !== 'string' || listText.length > 10000)
        return { error: 'List is too long.' };
    const lines = listText.split(/\n|;|,\s+/).map(l => l.trim().replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)/, '')).filter(Boolean);
    if (lines.length > 50)
        return { error: 'Please use at most 50 list lines.' };
    const release = admit('grocery-smart-list', 30, 4);
    if (!release)
        return { error: 'List processing busy. Retry shortly.' };
    try {
        const items: any[] = [];
        const summary: any[] = [];
        const resolve = async (line: string) => {
            const normalized = normalizeListLine(line);
            const parsed = parseGroceryQuery(normalized.text, 'list');
            const miss = (msg: string) => ({ items: [], summaryItem: { line, status: 'miss', msg } });
            if (normalized.error)
                return miss(normalized.error);
            if (parsed.error)
                return miss(parsed.error);
            if (!parsed.text)
                return miss('Specify a product name.');
            try {
                const data = await searchGroceries(normalized.text, { mode: 'list', limit: 100 });
                const candidates: any[] = [];
                for (const section of data.sections) {
                    for (const variant of section.variants || []) {
                        let best: any = null;
                        for (const size of variant.sizes || []) {
                            const pack = Number(size.size_value);
                            if (!Number.isFinite(pack) || pack <= 0)
                                continue;
                            if (parsed.quantity && size.size_unit !== parsed.quantity.unit)
                                continue;
                            if (parsed.packQuantity && (size.size_unit !== parsed.packQuantity.unit || pack !== parsed.packQuantity.value))
                                continue;
                            const qty = parsed.packCount ?? (parsed.quantity ? Math.ceil(parsed.quantity.value / pack) : 1);
                            if (!Number.isSafeInteger(qty) || qty < 1 || qty > MAX_PACKS)
                                continue;
                            for (const store of size.stores || []) {
                                const price = Number(store.price);
                                if (store.inStock !== true || !uuid(store.id) || !safeUrl(store.url) || !priceFils(price))
                                    continue;
                                const cost = Math.round(price * 100) * qty;
                                const excess = parsed.quantity ? qty * pack - parsed.quantity.value : 0;
                                if (parsed.filters.max_price && cost > Number(parsed.filters.max_price) * 100)
                                    continue;
                                if (!best || cost < best.cost || (cost === best.cost && excess < best.excess)) {
                                    best = { cost, excess, qty, section, variant, size, store, price };
                                }
                            }
                        }
                        if (best)
                            candidates.push(best);
                    }
                }
                candidates.sort((a, b) => b.section.relevance - a.section.relevance || a.cost - b.cost || a.excess - b.excess);
                if (!candidates.length)
                    return miss('No available compatible product or pack was found.');
                const makeItem = (c: any) => ({
                    id: c.store.id, productId: c.store.product_id, conceptId: c.store.concept_id, groupKey: c.section.key, inStock: true, lastSeenAt: c.store.last_seen_at,
                    productKey: c.variant.legacy_key || c.section.legacy_key || c.section.key, title: c.section.title, variantLabel: c.variant.variant_label,
                    sizeKey: c.size.sizeKey, sizeLabel: formatNormalizedUnit(c.size.size_value, c.size.size_unit),
                    price: c.price, storeName: c.store.name, storeUrl: c.store.url, listingTitle: c.store.listing_title,
                    imageUrl: c.store.image_url || '', qty: c.qty,
                });
                const first = candidates[0];
                const corrected = data.interpreted?.corrected_query;
                const label = (c: any) => `${c.store.listing_title || c.section.title} · ${c.store.name} · ${c.qty} × ${formatNormalizedUnit(c.size.size_value, c.size.size_unit)} · AED ${(c.cost / 100).toFixed(2)}${c.excess > 0 ? ` · extra ${c.excess} ${parsed.quantity?.unit || ''}` : ''}`;
                if (candidates.length === 1 && data.total === 1 && !corrected && !!(parsed.quantity || parsed.packCount) && first.excess === 0 && first.section.relevance >= 51000) {
                    return { items: [makeItem(first)], summaryItem: { line, status: 'success', msg: `Ready: ${label(first)}`, items: [makeItem(first)] } };
                }
                const choices = candidates.slice(0, 5).map(c => ({ label: label(c), items: [makeItem(c)] }));
                return { items: [], summaryItem: { line, status: 'suggestion', msg: corrected ? `Did you mean ${corrected}? Choose an available product.` : 'Confirm the product, brand and pack before adding.', choices } };
            }
            catch (error) {
                console.error('Smart grocery search:', error);
                return miss('Search failed. Please retry this item.');
            }
        };
        for (let i = 0; i < lines.length; i += 5) {
            const batch = await Promise.all(lines.slice(i, i + 5).map(resolve));
            for (const result of batch) {
                items.push(...result.items);
                summary.push(result.summaryItem);
            }
        }
        return { items, summary };
    }
    finally {
        release();
    }
}
export async function extractTextFromImage(base64Image: string) {
    if (typeof base64Image !== 'string' || base64Image.length > 3 * 1024 * 1024 || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(base64Image))
        return { error: 'Use a JPEG, PNG or WebP image no larger than 2MB.' };
    const release = admit('grocery-ocr', 20, 3);
    if (!release)
        return { error: 'Image processing busy. Retry shortly.' };
    try {
        const apiKey = process.env.GROQ_API_KEY;
        const model = process.env.GROQ_VISION_MODEL;
        if (!model)
            return { error: "Image reading is not configured. Paste your list or upload a text file." };
        if (!apiKey)
            return { error: "Missing GROQ_API_KEY in environment." };
        const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            signal: AbortSignal.timeout(25000),
            headers: {
                "Authorization": `Bearer ${apiKey}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                model,
                messages: [
                    {
                        role: "user",
                        content: [
                            {
                                type: "text",
                                text: "Extract the grocery list from this image. Return ONLY the items and their quantities, one per line. Do not include introductory text, markdown formatting, bullet points, or numbers at the start of the lines."
                            },
                            {
                                type: "image_url",
                                image_url: { url: base64Image }
                            }
                        ]
                    }
                ],
                temperature: 0.1,
                max_tokens: 512
            })
        });
        if (!response.ok) {
            console.error("Vision API Error:", await response.text());
            return { error: "Failed to read the image. The image might be too complex or blurry." };
        }
        const data = await response.json();
        const text = data?.choices?.[0]?.message?.content;
        return typeof text === 'string' && text.trim() ? { text: text.trim().slice(0, 10000) } : { error: 'No grocery text found.' };
    }
    catch (error: any) {
        console.error("OCR Exception:", error);
        return { error: "Network error while reading the image." };
    }
    finally {
        release();
    }
}
