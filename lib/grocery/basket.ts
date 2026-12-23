export type CartItem = {
    id: string;
    productKey: string;
    sizeKey: string;
    title: string;
    variantLabel: string;
    sizeLabel: string;
    price: number;
    storeName: string;
    storeUrl: string;
    listingTitle: string;
    imageUrl: string;
    qty: number;
    /** Planning-only evidence, never used for displayed unit price. */
    planningPack?: {value:number;unit:string};
    matchRank?: number;
    matchNote?: string;
    productId?: string;
    conceptId?: string;
    groupKey?: string;
    inStock?: boolean | null;
    recordedStock?: boolean | null;
    preorder?: boolean;
    preorderDelivery12?: boolean;
    lastSeenAt?: string | null;
};
export const MAX_LINES = 50, MAX_PACKS = 1000;
export const uuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export function safeUrl(value: unknown): string {
    if (typeof value !== 'string' || value.length > 4096)
        return '';
    try {
        const u = new URL(value);
        return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? u.href : '';
    }
    catch {
        return '';
    }
}
export function priceFils(value: unknown): number { const n = Number(value); return Number.isFinite(n) && n > 0 && n <= 1e7 ? Math.round(n * 100) : 0; }
export function normalizePack(value: unknown, unit: unknown): {
    value: number;
    unit: string;
} | null {
    let n = Number(value);
    let u = String(unit || '').trim().toLowerCase();
    if (['kg', 'kgs', 'kilo', 'kilogram', 'kilograms'].includes(u)) {
        n *= 1000;
        u = 'g';
    }
    if (['l', 'lt', 'ltr', 'liter', 'liters', 'litre', 'litres'].includes(u)) {
        n *= 1000;
        u = 'ml';
    }
    if (['dozen', 'dozens'].includes(u)) {
        n *= 12;
        u = 'pc';
    }
    if (['gm', 'gms', 'grm', 'gram', 'grams'].includes(u))
        u = 'g';
    if (['mili', 'milliliter', 'milliliters', 'millilitre', 'millilitres'].includes(u))
        u = 'ml';
    if (['pcs', 'piece', 'pieces'].includes(u))
        u = 'pc';
    return Number.isFinite(n) && n > 0 && n <= 1e7 && ['g', 'ml', 'pc'].includes(u) ? { value: n, unit: u } : null;
}
export function parseSize(key: string) { const m = String(key).match(/^\s*(\d+(?:\.\d+)?)\s*([a-z]+)\s*$/i); return m ? normalizePack(m[1], m[2]) : null; }
export function cartUnitPrice(item:Pick<CartItem,'sizeKey'|'price'>):string {
 const pack=parseSize(item.sizeKey);if(!pack||!priceFils(item.price))return 'Unit price unavailable (size not exact)';
 const amount=item.price/pack.value;
 return amount<0.000001?`< AED 0.000001/${pack.unit}`:`AED ${amount.toLocaleString('en-AE',{minimumFractionDigits:2,maximumFractionDigits:6})}/${pack.unit}`;
}
export const subtotal = (items: CartItem[]) => items.reduce((sum, i) => sum + priceFils(i.price) * i.qty, 0) / 100;
export function readBasket(raw: unknown): CartItem[] {
    const rows = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && 'items' in raw && Array.isArray(raw.items) ? raw.items : [];
    const out: CartItem[] = [];
    for (const item of rows) {
        if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id || !priceFils(item.price) || !Number.isSafeInteger(item.qty) || item.qty < 1)
            continue;
        if (!['productKey', 'sizeKey', 'title', 'variantLabel', 'sizeLabel', 'storeName', 'listingTitle'].every(k => typeof item[k] === 'string'))
            continue;
        const clean: CartItem = { id: item.id.slice(0, 500), productKey: item.productKey, sizeKey: item.sizeKey, title: item.title, variantLabel: item.variantLabel, sizeLabel: item.sizeLabel, price: Number(item.price), storeName: item.storeName, storeUrl: safeUrl(item.storeUrl), listingTitle: item.listingTitle, imageUrl: safeUrl(item.imageUrl), qty: item.qty, productId: uuid(item.productId) ? item.productId : undefined, conceptId: uuid(item.conceptId) ? item.conceptId : undefined, groupKey: typeof item.groupKey === 'string' ? item.groupKey : undefined, inStock: typeof item.inStock === 'boolean' ? item.inStock : null, lastSeenAt: typeof item.lastSeenAt === 'string' ? item.lastSeenAt : null, recordedStock: typeof item.recordedStock === 'boolean' ? item.recordedStock : item.recordedStock===null?null:undefined, preorder: item.preorder===true, preorderDelivery12: item.preorder===true&&item.preorderDelivery12===true };
        const index = out.findIndex(i => i.id === clean.id);
        if (index >= 0)
            out[index] = { ...clean, qty: Math.min(Number.MAX_SAFE_INTEGER, out[index].qty + clean.qty) };
        else
            out.push(clean);
    }
    return out;
}
/** Atomic addition. Preserve existing oversized legacy baskets; never truncate them. */
export function addItems(current: CartItem[], additions: CartItem[]): CartItem[] {
    const incoming = readBasket(additions);
    if (!incoming.length)
        return current;
    const expected = additions.reduce((n, i) => n + (Number.isSafeInteger(i.qty) && i.qty > 0 ? i.qty : 0), 0);
    if (incoming.reduce((n, i) => n + i.qty, 0) !== expected)
        return current;
    const out = current.slice();
    for (const item of incoming) {
        const idx = out.findIndex(i => i.id === item.id);
        if (idx < 0) {
            if (out.length >= MAX_LINES || item.qty > MAX_PACKS)
                return current;
            out.push(item);
        }
        else {
            const qty = out[idx].qty + item.qty;
            if (qty > MAX_PACKS)
                return current;
            out[idx] = { ...item, qty };
        }
    }
    return out;
}
export type Requirement = {
    id: string;
    title: string;
    pack: ReturnType<typeof parseSize>;
    qty: number;
    offers: CartItem[];
    quantityUnconfirmed?: boolean;
};
export type Preferences = {
    flexiblePacks: boolean;
    allowExcess: boolean;
    deliveryEstimate: number | null;
    singleRetailer?: boolean;
    splitRequirement?: boolean;
    allowBrandSubstitution?: boolean;
    allowUnconfirmed?: boolean;
    allowPreorders?: boolean;
    allowFatChange?: boolean;
    shoppingIntent?: boolean;
};
export type PlanLine = {
    requirementId: string;
    title: string;
    items: CartItem[];
    requested: number;
    supplied: number;
    unit: string;
    quantityUnconfirmed?: boolean;
};
export type Plan = {
    id: string;
    label: string;
    lines: PlanLine[];
    missing: {
        id: string;
        title: string;
    }[];
    items: CartItem[];
    subtotal: number;
    stores: string[];
    delivery: number | null;
    total: number | null;
    exhaustive: boolean;
};
function gcd(a: number, b: number): number { while (b) {
    [a, b] = [b, a % b];
} return a; }
/** Solve quantity fulfillment at one retailer. Bounded integer DP, never silently overbuy. */
const planPack=(o:CartItem)=>o.planningPack??parseSize(o.sizeKey);
export const eligibleStock=(o:CartItem,p:Preferences)=>{
 if(o.recordedStock===false||o.inStock===false)return false;
 if(!o.preorder)return o.inStock===true||p.allowUnconfirmed===true;
 if(p.allowPreorders!==true)return false;
 const age=(Date.parse(new Date().toISOString().slice(0,10))-Date.parse((o.lastSeenAt||'').slice(0,10)))/86400000;
 return (o.recordedStock===true&&Number.isFinite(age)&&age>=0&&age<=3)||p.allowUnconfirmed===true;
};
const lineRisk=(l:PlanLine)=>Math.max(0,...l.items.map(o=>(o.matchRank??0)*4+(o.inStock===true?0:1)+(o.planningPack?2:0)));
export function fulfill(req: Requirement, offers: CartItem[], prefs: Preferences): PlanLine | null {
    if (!req.pack || req.qty < 1 || req.qty > MAX_PACKS)
        return null;
    const pack = req.pack, target = pack.value * req.qty;
    const eligible = offers.filter(o => (prefs.flexiblePacks || planPack(o)?.value===pack.value) && (pack.unit !== 'pc' || Number.isInteger(pack.value) || o.id === req.id) && eligibleStock(o,prefs) && priceFils(o.price) > 0 && safeUrl(o.storeUrl) && planPack(o)?.unit === pack.unit);
    let best: {
        cost: number;
        risk: number;
        supplied: number;
        items: CartItem[];
    } | null = null;
    const consider = (cost: number, supplied: number, items: CartItem[]) => { if (supplied + 1e-7 < target || (!prefs.allowExcess && Math.abs(supplied - target) > 1e-7))
        return; const risk=Math.max(0,...items.map(o=>(o.matchRank??0)*4+(o.inStock===true?0:1)+(o.planningPack?2:0))); if (!best || risk<best.risk || (risk===best.risk&&(cost < best.cost || (cost === best.cost && supplied < best.supplied))))
        best = { cost, risk, supplied, items }; };
    for (const o of eligible) {
        const size = planPack(o)!.value;
        if (!prefs.flexiblePacks && size !== pack.value)
            continue;
        const qty = Math.ceil(target / size - 1e-10);
        if (qty > 0 && qty <= MAX_PACKS)
            consider(priceFils(o.price) * qty, qty * size, [{ ...o, qty }]);
    }
    if ((prefs.flexiblePacks || prefs.splitRequirement) && eligible.length && (pack.unit !== 'pc' || Number.isInteger(pack.value))) {
        // Work in thousandths of the base unit, then divide by the GCD to keep DP small.
        const scale = 1000;
        const amounts = eligible.map(o => planPack(o)!.value * scale);
        const targetRaw = target * scale;
        if ([targetRaw, ...amounts].every(n => Number.isSafeInteger(n) && n > 0)) {
            const divisor = amounts.reduce(gcd, targetRaw);
            const sizes = amounts.map(n => n / divisor);
            const goal = targetRaw / divisor;
            const limit = prefs.allowExcess ? goal + Math.max(...sizes) - 1 : goal;
            if (limit <= 20000 && eligible.length <= 100) {
                const cost = new Float64Array(limit + 1);
                cost.fill(Infinity);
                cost[0] = 0;
                const prev = new Int32Array(limit + 1);
                prev.fill(-1);
                const count = new Int32Array(limit + 1);
                for (let n = 1; n <= limit; n++)
                    for (let j = 0; j < sizes.length; j++) {
                        const from = n - sizes[j];
                        if (from < 0 || count[from] >= MAX_PACKS)
                            continue;
                        const c = cost[from] + priceFils(eligible[j].price);
                        if (c < cost[n]) {
                            cost[n] = c;
                            prev[n] = j;
                            count[n] = count[from] + 1;
                        }
                    }
                let chosen = -1;
                for (let n = goal; n <= limit; n++)
                    if (Number.isFinite(cost[n]) && (chosen < 0 || cost[n] < cost[chosen]))
                        chosen = n;
                if (chosen >= 0) {
                    const counts = new Map<number, number>();
                    let n = chosen;
                    while (n > 0) {
                        const j = prev[n];
                        if (j < 0)
                            break;
                        counts.set(j, (counts.get(j) || 0) + 1);
                        n -= sizes[j];
                    }
                    if (n === 0)
                        consider(cost[chosen], chosen * divisor / scale, [...counts].map(([j, qty]) => ({ ...eligible[j], qty })));
                }
            }
        }
    }
    const result = best as {
        cost: number;
        risk: number;
        supplied: number;
        items: CartItem[];
    } | null;
    return result ? { requirementId: req.id, title: req.title, items: result.items, requested: target, supplied: result.supplied, unit: pack.unit, quantityUnconfirmed:req.quantityUnconfirmed } : null;
}
export function retailerCoverage(reqs:Requirement[],prefs:Preferences){
 const stores=[...new Set(reqs.flatMap(r=>r.offers.map(o=>o.storeName)))];
 return stores.map(store=>{const missing=reqs.filter(r=>!fulfill(r,r.offers.filter(o=>o.storeName===store),{...prefs,splitRequirement:false})).map(r=>r.title);return {store,matched:reqs.length-missing.length,missing};}).sort((a,b)=>b.matched-a.matched||a.store.localeCompare(b.store));
}
export function optimizeRequirements(reqs: Requirement[], prefs: Preferences): Plan[] {
    if (!reqs.length)
        return [];
    const stores = [...new Set(reqs.flatMap(r => r.offers.map(o => o.storeName)))].sort();
    const options = reqs.map(r => stores.map(store => fulfill(r, r.offers.filter(o => o.storeName === store), prefs)));
    const enumerate = stores.length <= 10;
    // Bounded pack search and per-line allocation are not a global optimality proof.
    const exhaustive = false;
    let splitWork=0;
    const make = (allowed: number[]): Plan => {
        const lines: PlanLine[] = [], missing: Plan['missing'] = [];
        reqs.forEach((r, i) => { const choices = allowed.map(j => options[i][j]).filter((x): x is PlanLine => !!x).sort((a, b) => lineRisk(a)-lineRisk(b)||subtotal(a.items) - subtotal(b.items) || a.supplied - b.supplied); if(prefs.splitRequirement && allowed.length>1 && splitWork<12000000){
            const candidates=r.offers.filter(o=>allowed.some(j=>stores[j]===o.storeName));
            // Conservative request-wide work budget, even for many retailer subsets.
            const work=20000*Math.min(candidates.length,100);
            if(splitWork+work<=12000000){splitWork+=work;const mixed=fulfill(r,candidates,prefs);if(mixed)choices.push(mixed);}
            choices.sort((a,b)=>lineRisk(a)-lineRisk(b)||subtotal(a.items)-subtotal(b.items)||a.supplied-b.supplied);
        } if (choices[0])
            lines.push(choices[0]);
        else
            missing.push({ id: r.id, title: r.title }); });
        const items = lines.flatMap(l => l.items);
        const used = [...new Set(items.map(o => o.storeName))].sort();
        const sum = subtotal(items);
        const delivery = prefs.deliveryEstimate === null ? null : Math.round(prefs.deliveryEstimate * 100) * used.length / 100;
        return { id: '', label: '', lines, missing, items, subtotal: sum, stores: used, delivery, total: delivery === null ? null : Math.round((sum + delivery) * 100) / 100, exhaustive };
    };
    const all = stores.map((_, i) => i);
    const singles = all.map(i => make([i]));
    const validTotals=(p:Plan)=>{const quantities=new Map<string,number>();for(const i of p.items)quantities.set(i.id,(quantities.get(i.id)||0)+i.qty);return quantities.size<=MAX_LINES&&[...quantities.values()].every(n=>n<=MAX_PACKS);};
    const pool = prefs.singleRetailer ? singles.filter(p=>p.missing.length===0&&validTotals(p)) : [make(all), ...singles];
    if (!prefs.singleRetailer && enumerate)
        for (let mask = 1; mask < (1 << stores.length); mask++) {
            if ((mask & (mask - 1)) === 0)
                continue;
            pool.push(make(all.filter(i => mask & (1 << i))));
        }
    const rank = (a: Plan, b: Plan) => a.missing.length - b.missing.length;
    const risk=(p:Plan)=>p.lines.reduce((n,l)=>n+lineRisk(l),0);
    const pick = (rows: Plan[], id: string, label: string, cmp: (a: Plan, b: Plan) => number) => { const p = rows.filter(validTotals).sort((a, b) => rank(a, b) || cmp(a, b))[0]; return p && p.lines.length ? { ...p, id, label } : null; };
    if(prefs.singleRetailer){const p=pick(pool,'single','Single retailer — complete basket',(a,b)=>risk(a)-risk(b)||a.subtotal-b.subtotal);return p?[p]:[];}
    const out = [pick(pool, 'lowest', 'Lowest recorded subtotal (preferred matches)', (a, b) => a.subtotal - b.subtotal || a.stores.length - b.stores.length), pick(pool, 'fewest', 'Fewest retailers', (a, b) => a.stores.length - b.stores.length || a.subtotal - b.subtotal), pick(singles.filter(p=>p.missing.length===0), 'single', 'Single retailer', (a, b) => a.subtotal - b.subtotal)];
    if (prefs.deliveryEstimate !== null)
        out.unshift(pick(pool, 'estimated', 'Lowest estimated total', (a, b) => (a.total ?? Infinity) - (b.total ?? Infinity) || a.stores.length - b.stores.length));
    return out.filter((p): p is Plan => p !== null);
}
