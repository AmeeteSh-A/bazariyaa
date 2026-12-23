'use client';
import { createContext, useContext, useState, useEffect, useRef, type ReactNode } from 'react';
import { inr } from '@/utils/format';
import {stockStatus} from '@/lib/grocery/stock-status';
import {shoppingPlanItems,shoppingPlanSummary} from '@/lib/grocery/cart-plan';
import { isBrowseId, offerHref } from '@/lib/grocery/offer-types';
import { VendorImage } from './VendorImage';
import RetailerCartExport from './RetailerCartExport';
import { PendingRows } from './LoadingUI';
import {PlanReview,planCaveat} from './PlanReview';
import { optimizeBasket, refreshBasket, basketAlternatives } from '@/actions';
import { getSavedOfferAliases } from '@/offer-actions';
import { addItems, readBasket, subtotal, cartUnitPrice, safeUrl, uuid, MAX_LINES, MAX_PACKS, type CartItem, type Plan } from '@/lib/grocery/basket';
export type { CartItem } from '@/lib/grocery/basket';
const STORAGE = 'bazariyaa_cart';
const LISTS = 'bazariyaa_grocery_saved_lists_v1';
type SavedList = {
    name: string;
    items: CartItem[];
};
type CartContextType = {
    items: CartItem[];
    addToCart: (item: Omit<CartItem, 'qty'> & {
        qty?: number;
    }) => void;
    addMany: (items: CartItem[]) => void;
    removeFromCart: (id: string) => void;
    updateQty: (id: string, delta: number) => void;
    setQty: (id: string, qty: number) => void;
    clearCart: () => void;
    setItems: (items: CartItem[]) => void;
    isCartOpen: boolean;
    setCartOpen: (open: boolean) => void;
    totalItems: number;
    totalPrice: number;
    wishes: string[];
    toggleWish: (key: string) => void;
    recent: string[];
    rememberProduct: (key: string) => void;
};
const CartContext = createContext<CartContextType | null>(null);
export function useCart() { const ctx = useContext(CartContext); if (!ctx)
    throw new Error('useCart must be used within CartProvider'); return ctx; }
function parseStorage(value: string | null) { try {
    return readBasket(JSON.parse(value || '[]'));
}
catch {
    return [];
} }
export function CartProvider({ children }: {
    children: ReactNode;
}) {
    const [items, setItems] = useState<CartItem[]>([]), [isCartOpen, setCartOpen] = useState(false), [ready, setReady] = useState(false), [notice, setNotice] = useState(''), [undo, setUndo] = useState<CartItem | null>(null), [wishes, setWishes] = useState<string[]>([]), [recent, setRecent] = useState<string[]>([]);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => { try {
        setItems(parseStorage(localStorage.getItem(STORAGE)));
        const w = JSON.parse(localStorage.getItem('bazariyaa_grocery_wishes') || '[]');
        if (Array.isArray(w))
            setWishes(w.filter(x => typeof x === 'string').slice(0, 500));
        const r = JSON.parse(localStorage.getItem('bazariyaa_grocery_recent') || '[]');
        if (Array.isArray(r))
            setRecent(r.filter(x => typeof x === 'string').slice(0, 12));
    }
    catch { } setReady(true); const sync = (e: StorageEvent) => { if (e.key === STORAGE)
        setItems(parseStorage(e.newValue)); if (e.key === null)
        setItems([]); }; window.addEventListener('storage', sync); return () => window.removeEventListener('storage', sync); }, []);
    useEffect(() => { if (ready)
        try {
            localStorage.setItem(STORAGE, JSON.stringify(items));
        }
        catch {
            setNotice('Basket storage unavailable. Keep this tab open.');
        } }, [items, ready]);
    useEffect(() => { if (ready)
        try {
            localStorage.setItem('bazariyaa_grocery_wishes', JSON.stringify(wishes));
        }
        catch { } }, [wishes, ready]);
    useEffect(() => { if (ready)
        try {
            localStorage.setItem('bazariyaa_grocery_recent', JSON.stringify(recent));
        }
        catch { } }, [recent, ready]);
    // Normalize reviewed aliases in saved/recent keys after reading storage.
    // The server resolves only exact reviewed IDs; carts remain unchanged
    // until the existing verification action checks price, pack and identity.
    useEffect(() => {
        if(!ready)return;
        const ids=[...new Set([...wishes,...recent])].filter(isBrowseId);
        if(!ids.length)return;
        let cancelled=false;
        void getSavedOfferAliases(ids).then(aliases=>{
            if(cancelled||!Object.keys(aliases).length)return;
            const remap=(prev:string[])=>{
                const next=[...new Set(prev.map(id=>isBrowseId(id)&&Object.hasOwn(aliases,id)?aliases[id]:id))];
                return next.length===prev.length&&next.every((id,i)=>id===prev[i])?prev:next;
            };
            setWishes(remap);setRecent(remap);
        }).catch(()=>{});
        return ()=>{cancelled=true;};
    },[ready,wishes,recent]);
    useEffect(() => () => { if (timer.current)
        clearTimeout(timer.current); }, []);
    function notify(text: string, removed: CartItem | null = null) { setNotice(text); setUndo(removed); if (timer.current)
        clearTimeout(timer.current); timer.current = setTimeout(() => { setNotice(''); setUndo(null); }, 5000); }
    function addMany(additions: CartItem[]) { if (!ready) {
        notify('Basket is loading. Please try again.');
        return;
    } const next = addItems(items, additions); const expected = items.reduce((n, i) => n + i.qty, 0) + additions.reduce((n, i) => n + i.qty, 0); setItems(prev => addItems(prev, additions)); if (next !== items)
        setRecent(prev => [...new Set([...additions.flatMap(i => i.groupKey ? [i.groupKey] : []), ...prev])].slice(0, 12)); notify(next.reduce((n, i) => n + i.qty, 0) < expected ? 'Basket limit reached (50 lines / 1,000 packs each).' : 'Added to basket'); }
    const addToCart = (item: Omit<CartItem, 'qty'> & {
        qty?: number;
    }) => addMany([{ ...item, qty: item.qty ?? 1 }]);
    function removeFromCart(id: string) { const removed = items.find(i => i.id === id); setItems(prev => prev.filter(i => i.id !== id)); if (removed)
        notify('Removed from basket', removed); }
    function setQty(id: string, qty: number) { if (!Number.isSafeInteger(qty))
        return; if (qty <= 0) {
        removeFromCart(id);
        return;
    } setItems(prev => prev.map(i => i.id === id ? { ...i, qty: Math.min(Math.max(i.qty, MAX_PACKS), qty) } : i)); }
    function updateQty(id: string, delta: number) { const item = items.find(i => i.id === id); if (!item)
        return; if (delta < 0 && item.qty <= 1) {
        removeFromCart(id);
        return;
    } setItems(prev => prev.flatMap(i => i.id !== id ? [i] : i.qty + delta > 0 ? [{ ...i, qty: Math.min(Math.max(i.qty, MAX_PACKS), i.qty + delta) }] : [])); }
    const clearCart = () => setItems([]);
    const rememberProduct = (key: string) => { if (key)
        setRecent(prev => [key, ...prev.filter(k => k !== key)].slice(0, 12)); };
    const toggleWish = (key: string) => setWishes(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key].slice(-500));
    return <CartContext.Provider value={{ items, addToCart, addMany, removeFromCart, updateQty, setQty, clearCart, setItems, isCartOpen, setCartOpen, totalItems: items.reduce((n, i) => n + i.qty, 0), totalPrice: subtotal(items), wishes, toggleWish, recent, rememberProduct }}>{children}<CartDrawer />{notice && <div role="status" style={{ position: 'fixed', bottom: 105, right: 24, zIndex: 10001, background: '#26232c', color: 'white', padding: '12px 16px', borderRadius: 10, maxWidth: 'calc(100vw - 48px)' }}>{notice} {undo && <button className="chip" onClick={() => { setItems(prev => addItems(prev, [undo])); setUndo(null); setNotice('Restored'); }}>Undo</button>}</div>}</CartContext.Provider>;
}
function compareHref(i: CartItem) { if(i.groupKey)return '/grocery?'+new URLSearchParams({type:i.groupKey,expand:i.groupKey,listing:i.id}); if(isBrowseId(i.id)||uuid(i.id))return '/grocery?'+new URLSearchParams({type:i.id,listing:i.id}); const p = new URLSearchParams(i.groupKey ? { type: i.groupKey, expand: i.groupKey, listing: i.id } : { q: i.title }); return '/grocery?' + p; }
function CartDrawer() {
    const { items, isCartOpen, setCartOpen, setQty, removeFromCart, clearCart, setItems } = useCart();
    const [busy, setBusy] = useState(false), [error, setError] = useState(''), [changes, setChanges] = useState<{
        id: string;
        message: string;
    }[]>([]), [plans, setPlans] = useState<Plan[]>([]), [selected, setSelected] = useState<Plan | null>(null), [flex, setFlex] = useState(true), [single,setSingle]=useState(false), [split,setSplit]=useState(false), [brandSub,setBrandSub]=useState(true), [unconfirmed,setUnconfirmed]=useState(true), [milkFallback,setMilkFallback]=useState(false), [allowPreorders,setAllowPreorders]=useState(false), [excess, setExcess] = useState(false), [fee, setFee] = useState(''), [budget, setBudget] = useState(''), [checked, setChecked] = useState<string[]>([]), [verified, setVerified] = useState(false), [shopping, setShopping] = useState(false), [saved, setSaved] = useState<SavedList[]>([]), [listName, setListName] = useState(''), [notice, setNotice] = useState(''), [alternatives, setAlternatives] = useState<{
        originalId: string;
        offers: CartItem[];
    } | null>(null);
    const revision = useRef(0), panel = useRef<HTMLDivElement>(null), lastFocus = useRef<HTMLElement | null>(null);
    useEffect(() => { revision.current++; setBusy(false); setMilkFallback(false); setPlans([]); setSelected(null); setVerified(false); setShopping(false); setChecked([]); setAlternatives(null); }, [items]);
    useEffect(() => { if (!isCartOpen) {
        revision.current++;
        setBusy(false);
        setMilkFallback(false);
        setPlans([]);
        setSelected(null);
        setVerified(false);
        setShopping(false);
        setChecked([]);
        setAlternatives(null);
        return;
    } try {
        const raw = JSON.parse(localStorage.getItem(LISTS) || '[]');
        if (Array.isArray(raw))
            setSaved(raw.filter(x => x && typeof x.name === 'string').slice(0, 20).map(x => ({ name: x.name, items: readBasket(x.items) })));
    }
    catch { } lastFocus.current = document.activeElement as HTMLElement; const overflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; panel.current?.focus(); const key = (e: KeyboardEvent) => { if (e.key === 'Escape') {
        e.preventDefault();
        setCartOpen(false);
    } if (e.key === 'Tab') {
        const els = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select,textarea,[tabindex="0"]') || []).filter(el => el.getClientRects().length > 0);
        if (!els.length) {
            e.preventDefault();
            return;
        }
        if (e.shiftKey && (document.activeElement === els[0] || document.activeElement === panel.current)) {
            e.preventDefault();
            els.at(-1)?.focus();
        }
        else if (!e.shiftKey && document.activeElement === els.at(-1)) {
            e.preventDefault();
            els[0].focus();
        }
    } }; document.addEventListener('keydown', key); return () => { document.body.style.overflow = overflow; document.removeEventListener('keydown', key); lastFocus.current?.focus(); }; }, [isCartOpen, setCartOpen]);
    function persistLists(next: SavedList[]) { setSaved(next); try {
        localStorage.setItem(LISTS, JSON.stringify(next));
    }
    catch {
        setNotice('Could not save to this browser.');
    } }
    async function verify() { const token = ++revision.current; setBusy(true); setError(''); setChanges([]); try {
        const result = await refreshBasket(items);
        if (token !== revision.current)
            return;
        if ('error' in result && result.error) {
            setError(result.error);
            return;
        }
        if (result.items) {
            setItems(result.items);
            setChanges(result.changes || []);
            setNotice('Recorded prices checked. Review changes before shopping; retailers confirm final prices.');
        }
    }
    catch {
        if (token === revision.current)
            setError('Price check failed. Your basket is unchanged.');
    }
    finally {
        if (token === revision.current)
            setBusy(false);
    } }
    async function optimize(singleOverride=single,fatOverride=false) { const estimate = fee.trim() === '' ? null : Number(fee); if (estimate !== null && (!Number.isFinite(estimate) || estimate < 0 || estimate > 1000)) {
        setError('Enter a delivery estimate between AED 0 and 1,000.');
        return;
    } const token = ++revision.current; setBusy(true); setMilkFallback(false); setError(''); setNotice(''); setPlans([]); setSelected(null); setShopping(false); try {
        const result = await optimizeBasket(items, { flexiblePacks: flex, allowExcess: flex && excess, deliveryEstimate: estimate, singleRetailer:singleOverride, splitRequirement:!singleOverride&&split, allowBrandSubstitution:brandSub,shoppingIntent:true,allowUnconfirmed:unconfirmed,allowPreorders,allowFatChange:fatOverride });
        if (token !== revision.current)
            return;
        setMilkFallback(result.diagnostics?.canTryFatChange===true);
        if ('error' in result && result.error) {
            setError(result.error);
            return;
        }
        if (!('options' in result) || !result.options?.length) {
            setError('No compatible offers. Review your original items.');
            return;
        }
        setPlans(result.options);
        const d=result.diagnostics;if(d)setNotice(`${d.requirementsWithRecentOffers} of ${items.length} items have compatible recently reported offers; ${d.requirementsWithRecordedOffers} have recorded offers not explicitly out of stock. ${d.candidates} catalogue candidates checked. Compare the recorded totals below.`);
    }
    catch {
        if (token === revision.current)
            setError('Optimization failed. Your basket is unchanged.');
    }
    finally {
        if (token === revision.current)
            setBusy(false);
    } }
    async function compareItem(item: CartItem) { const token = ++revision.current; setBusy(true); setError(''); setAlternatives(null); try {
        const res = await basketAlternatives(item);
        if (token !== revision.current)
            return;
        if (res.error) {
            setError(res.error);
            return;
        }
        setAlternatives({ originalId: item.id, offers: res.offers || [] });
    }
    catch {
        if (token === revision.current)
            setError('Could not compare alternatives. Your item is unchanged.');
    }
    finally {
        if (token === revision.current)
            setBusy(false);
    } }
    function replaceItem(originalId: string, offer: CartItem) { const remaining = items.filter(i => i.id !== originalId); const next = addItems(remaining, [offer]); if (next.reduce((n, i) => n + i.qty, 0) !== remaining.reduce((n, i) => n + i.qty, 0) + offer.qty) {
        setError('Basket quantity limit reached. Nothing was changed.');
        return;
    } setItems(next); setAlternatives(null); setNotice('Selected offer replaced, preserving requested total quantity.'); }
    // Revalidate the exact plan/original offers immediately before showing shopping links.
    async function startShopping() { if(selected&&planCaveat(selected)&&!window.confirm('This recommendation includes substitutions or unconfirmed offers. Confirm the listed quantities, price and stock at the retailer. Continue with this reviewed plan?'))return; const display = selected ? shoppingPlanItems(selected,items) : items; if(!display){setError('This plan exceeds basket limits. Choose the original basket.');return;} const combined = addItems([], display); if (combined.length !== new Set(display.map(x => x.id)).size || combined.reduce((n, i) => n + i.qty, 0) !== display.reduce((n, i) => n + i.qty, 0)) {
        setError('Shopping quantities exceed basket limits. Split the list.');
        return;
    } const token = ++revision.current; setBusy(true); setError(''); try {
        const r = await refreshBasket(combined);
        if (token !== revision.current)
            return;
        if ('error' in r && r.error) {
            setError(r.error);
            return;
        }
        if (!r.items)
            return;
        setChanges(r.changes || []);
        if ((r.changes || []).some(c=>!['Recorded offer only. Confirm current price and stock at retailer.','Currently unavailable or stock not confirmed.'].includes(c.message)) || r.items.some(i => !safeUrl(i.storeUrl))) {
            setError('Offers changed or are unavailable. Recheck the basket or rerun optimization before shopping.');
            return;
        }
        setVerified(true);
        setShopping(true);
        setNotice('Recorded offers checked against catalog. Verify stock, price and quantity on the retailer site.');
        setChecked([]);
    }
    catch {
        if (token === revision.current)
            setError('Could not verify offers. Please retry.');
    }
    finally {
        if (token === revision.current)
            setBusy(false);
    } }
    if (!isCartOpen)
        return null;
    const estimate=fee.trim()===''?null:Number(fee);
    const selectedSummary=selected?shoppingPlanSummary(selected,items,estimate):null;
    const display = selected ? (selectedSummary?.rows||items) : items;
    const grouped = new Map<string, CartItem[]>();
    for (const i of display) {
        const group = grouped.get(i.storeName) || [];
        group.push(i);
        grouped.set(i.storeName, group);
    }
    const sum = subtotal(display), budgetN = budget.trim() ? Number(budget) : null;
    const copy = async (rows: CartItem[]) => { try {
        await navigator.clipboard.writeText(rows.map(i => `${i.qty} × ${i.listingTitle || i.title} (${i.sizeLabel}) — ${i.storeName} — ${inr(i.price * i.qty)}${safeUrl(i.storeUrl) ? '\n' + i.storeUrl : ''}`).join('\n') + '\nRecorded product subtotal: ' + inr(subtotal(rows)) + ' (delivery excluded)');
        setNotice('Shopping list copied.');
    }
    catch {
        setNotice('Clipboard unavailable in this browser.');
    } };
    const invalidate = () => { setMilkFallback(false); revision.current++; setBusy(false); setSelected(null); setPlans([]); setShopping(false); setVerified(false); setAlternatives(null); setError(''); setNotice(''); };
    return <><div onClick={() => setCartOpen(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.4)', zIndex: 9998 }}/><div className="grocery-cart-panel" ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Grocery basket" style={{ position: 'fixed', top: 0, right: 0, bottom: 0, width: '100%', maxWidth: 460, background: '#fff', zIndex: 9999, display: 'flex', flexDirection: 'column', boxShadow: '-4px 0 24px #0002' }}>
 <header style={{ padding: '16px 20px', borderBottom: '1px solid var(--divider)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><div><h2 className="h3">{shopping?'Shopping checklist':selected?'Review savings':'Your basket'}</h2><small className="muted">{shopping?'Open each retailer and tick off your items.':selected?'Your original basket stays unchanged.':'Review your items, then shop by retailer.'}</small></div><button className="icon-btn" aria-label="Close basket" onClick={() => setCartOpen(false)}>×</button></header>
 <div className="grocery-cart-body" style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'grid', alignContent: 'start', gap: 14 }}>
 {busy&&<PendingRows label="Checking basket offers" count={2}/>}
 {(items.length > MAX_LINES || items.some(i => i.qty > MAX_PACKS)) && <p role="alert">Your saved basket exceeds the current limits. Reduce it to 50 lines and 1,000 packs per line before checking prices or optimizing. Existing items have been preserved.</p>}{error && <p role="alert" style={{ color: 'var(--red)' }}>{error}</p>}{notice && <p role="status" className="muted">{notice}</p>}
 {changes.length > 0 && <div className="card" style={{ padding: 12 }}><b>Catalog changes</b>{changes.map((c, i) => <p key={i} className="muted" style={{ fontSize: 12 }}>{items.find(x => x.id === c.id)?.listingTitle || c.id}: {c.message}</p>)}</div>}
 {selected && <><button className="chip" onClick={() => { revision.current++; setBusy(false); setSelected(null); setShopping(false); setVerified(false); }}>← Original basket (unchanged)</button><p>{selected.label} · {selected.lines.length} matched · {selected.missing.length} kept unchanged</p><PlanReview plan={selected} original={items}/><button className="btn btn--secondary" disabled={busy||!selectedSummary} onClick={()=>{if(!selectedSummary)return;if(planCaveat(selected)&&!window.confirm('Apply these reviewed substitutions? Confirm quantity, price and availability at each retailer.'))return;setItems(selectedSummary.rows);setNotice('Reviewed plan applied to your basket. Confirm prices and availability at retailer.');}}>Apply reviewed plan to basket</button>{selected.missing.length > 0 && <div role="status" style={{ color: 'var(--red)' }}><b>Kept as originally selected — no reliable replacement</b>{selected.missing.map(m => <p key={m.id}>{m.title}</p>)}</div>}{selected.lines.filter(l => l.supplied > l.requested + 1e-7).map(l => <p key={l.requirementId}>Extra quantity: {l.title} — {l.supplied - l.requested} {l.unit}</p>)}</>}
 {!display.length && <p className="muted">Your basket is empty. Add groceries or load a saved list.</p>}
 {Array.from(grouped).map(([store, rows]) => <section key={store} className="card" style={{ padding: 12, display: 'grid', gap: 12 }}><div className="row" style={{ justifyContent: 'space-between' }}><b>{store}</b><b>{inr(subtotal(rows))}</b></div>{rows.map((item, index) => <div key={item.id + ':' + index} className="grocery-cart-line" style={{ display: 'flex', gap: 10, alignItems: 'start', borderTop: '1px solid var(--divider)', paddingTop: 10 }}><VendorImage src={item.imageUrl} alt={item.listingTitle} style={{ width: 48, height: 48, objectFit: 'contain' }}/><div style={{ flex: 1, minWidth: 0 }}><a href={compareHref(item)} onClick={() => setCartOpen(false)}><b style={{ fontSize: 13 }}>{item.listingTitle || item.title}</b></a><p className="muted" tabIndex={0} title={cartUnitPrice(item)} style={{ fontSize: 12 }}>{item.sizeLabel} · {inr(item.price)} / pack</p><p className="muted" style={{fontSize:12}}>{stockStatus({stock:item.recordedStock===undefined?item.inStock:item.recordedStock,date:item.lastSeenAt,preorder:item.preorder,preorderDelivery12:item.preorderDelivery12}).label}{item.lastSeenAt?' · '+item.lastSeenAt.slice(0,10):''}</p>{!uuid(item.id) && !isBrowseId(item.id) && <p className="muted" style={{ fontSize: 12 }}>Older saved item — re-add from search to verify.</p>}{!selected && !shopping ? <div className="row" style={{ gap: 6 }}><button className="chip" onClick={() => setQty(item.id, item.qty - 1)} aria-label="Decrease quantity">−</button><input key={item.id + ':' + item.qty} aria-label="Packs" type="number" min={1} max={Math.max(item.qty, MAX_PACKS)} defaultValue={item.qty} onBlur={e => { const n = Number(e.currentTarget.value); if (Number.isInteger(n) && n > 0)
        setQty(item.id, n);
    else
        e.currentTarget.value = String(item.qty); }} style={{ width: 55 }}/><button className="chip" onClick={() => setQty(item.id, item.qty + 1)} aria-label="Increase quantity">+</button><button className="chip" onClick={() => removeFromCart(item.id)}>Remove</button><a className="chip" href={compareHref(item)} onClick={()=>setCartOpen(false)}>Compare offers</a></div> : <span>{item.qty} × pack</span>}{!selected&&!shopping&&(uuid(item.id)||isBrowseId(item.id))&&<details style={{fontSize:12,marginTop:5}}><summary className="muted">Switch to a verified equivalent</summary><button className="chip" disabled={busy} onClick={()=>compareItem(item)}>Find equivalent packs</button></details>}{!selected && alternatives?.originalId === item.id && <div style={{ display: 'grid', gap: 6, marginTop: 6 }}><b style={{ fontSize: 12 }}>Compatible exact-quantity offers</b>{!alternatives.offers.length && <p className="muted" style={{ fontSize: 12 }}>No verified alternatives. Keep this item or compare manually.</p>}{alternatives.offers.map(o => <button key={o.id} className="chip" style={{ whiteSpace: 'normal', textAlign: 'left' }} onClick={() => replaceItem(item.id, o)}>{o.storeName} · {o.qty} × {o.sizeLabel} · {inr(o.qty * o.price)}</button>)}<button className="chip" onClick={() => setAlternatives(null)}>Keep original</button></div>}{!shopping&&safeUrl(item.storeUrl)&&<p style={{fontSize:12}}><a href={item.storeUrl} target="_blank" rel="noopener noreferrer">View recorded offer at retailer ↗</a><br/>Confirm current price and availability.</p>}{shopping && verified && safeUrl(item.storeUrl) && <div><a href={item.storeUrl} target="_blank" rel="noopener noreferrer" className="chip">Open retailer listing ↗</a><label style={{ display: 'block', fontSize: 12 }}><input type="checkbox" checked={checked.includes(item.id)} onChange={e => setChecked(prev => e.target.checked ? [...prev, item.id] : prev.filter(id => id !== item.id))}/> Added at retailer</label></div>}</div><b style={{ fontSize: 13 }}>{inr(item.price * item.qty)}</b></div>)}{shopping && verified && <RetailerCartExport key={JSON.stringify(rows.map(i=>[i.id,i.qty,i.storeUrl,i.price]))} rows={rows}/>}{shopping && <button className="chip" onClick={() => copy(rows)}>Copy {store} list</button>}</section>)}
 {shopping && <p className="muted">Shopping checklist only. Add each item on the retailer website and verify final prices, stock and delivery. No order has been placed.</p>}
 {!selected && items.length > 0 && <section className="card" style={{ padding: 12, display: 'grid', gap: 9 }}><details open><summary style={{cursor:'pointer',fontWeight:600}}>Optimize basket</summary><div style={{display:'grid',gap:9,paddingTop:10}}><p className="muted" style={{fontSize:12}}>Find a cheaper or simpler basket using similar products. Review any changes, recorded prices and availability before shopping.</p><details><summary className="muted" style={{cursor:'pointer'}}>Comparison preferences</summary><div style={{display:'grid',gap:8,paddingTop:8}}><label><input type="checkbox" checked={single} onChange={e=>{const checked=e.target.checked;setSingle(checked);invalidate();if(checked)void optimize(true);}}/> Only one retailer</label>{!single&&<label><input type="checkbox" checked={split} onChange={e=>{setSplit(e.target.checked);invalidate();}}/> Allow splitting a product across retailers</label>}<label><input type="checkbox" checked={flex} onChange={e => { setFlex(e.target.checked); invalidate(); }}/> Allow different pack sizes</label><label><input type="checkbox" checked={brandSub} onChange={e=>{setBrandSub(e.target.checked);invalidate();}}/> Allow other brands of the same product type</label><label><input type="checkbox" checked={unconfirmed} onChange={e=>{setUnconfirmed(e.target.checked);invalidate();}}/> Include recorded offers with unconfirmed stock or listed fruit counts</label><label><input type="checkbox" checked={allowPreorders} onChange={e=>{setAllowPreorders(e.target.checked);invalidate();}}/> Include preorder offers (delivery may take longer)</label>{flex && <label><input type="checkbox" checked={excess} onChange={e => { setExcess(e.target.checked); invalidate(); }}/> Allow extra quantity</label>}<label>Estimated delivery per retailer (AED, optional)<input type="number" min={0} max={1000} step="0.01" value={fee} onChange={e => { setFee(e.target.value); invalidate(); }} placeholder="Unknown" style={{ width: '100%' }}/></label></div></details><p className="muted" style={{fontSize:12}}>{single?'Looking for one retailer that can supply every item.':'Compare across multiple retailers.'} Your original basket is not changed automatically.</p><button className="btn btn--secondary" disabled={busy} onClick={()=>void optimize()}>{busy ? 'Checking catalog…' : single?'Find single-retailer basket':'Compare basket options'}</button>{error&&<p role="alert" style={{fontSize:12,color:'var(--red)'}}>{error}</p>}{milkFallback&&<button className="chip" disabled={busy} onClick={()=>void optimize(single,true)}>Try full-cream milk to improve fulfillment (review required)</button>}{plans.map(p=>{const summary=shoppingPlanSummary(p,items,estimate);return summary&&p.lines.length>0?<button key={p.id} className="chip" disabled={busy} style={{display:'block',textAlign:'left',whiteSpace:'normal'}} onClick={()=>{setSelected(p);setVerified(false);setShopping(false);setChanges([]);}}><b>{p.label}</b><br/>{p.lines.length} matched · {p.missing.length} kept · {summary.stores} retailers · {inr(summary.products)} products{summary.total!==null?` · ${inr(summary.total)} estimated total`:' + delivery'}{!p.exhaustive?' · limited combinations':''}{planCaveat(p)?' · '+planCaveat(p):''}<br/><small>{summary.products<subtotal(items)?`${inr(subtotal(items)-summary.products)} below original recorded product total`:summary.products===subtotal(items)?'Same recorded product total':`${inr(summary.products-subtotal(items))} above original recorded product total`}</small></button>:null;})}{plans.length>0&&!plans.some(p=>p.lines.length>0&&shoppingPlanSummary(p,items,estimate))&&<p className="muted">No reliable alternatives found. Your basket is unchanged.</p>}</div></details></section>}
 {!selected && <section className="card" style={{ padding: 12, display: 'grid', gap: 8 }}><details><summary style={{cursor:'pointer',fontWeight:600}}>Saved lists ({saved.length})</summary><div style={{display:'grid',gap:8,paddingTop:10}}><div className="row"><input aria-label="List name" placeholder="Weekly groceries" value={listName} maxLength={60} onChange={e => setListName(e.target.value)} style={{ minWidth: 0, flex: 1 }}/><button className="chip" disabled={!items.length || !listName.trim()} onClick={() => { persistLists([{ name: listName.trim(), items }, ...saved.filter(l => l.name !== listName.trim())].slice(0, 20)); setListName(''); }}>Save</button></div>{saved.map(l => <div key={l.name} className="row"><span style={{ flex: 1 }}>{l.name} ({l.items.length})</span><button className="chip" onClick={() => { if (!items.length || window.confirm('Replace your current basket with this saved list?')) {
        setItems(l.items);
        setNotice('Saved basket loaded. Refresh prices before buying.');
    } }}>Load</button><button className="chip" onClick={() => persistLists(saved.filter(x => x.name !== l.name))} aria-label={'Delete ' + l.name}>×</button></div>)}</div></details></section>}
 </div><footer style={{ padding: 16, borderTop: '1px solid var(--divider)', display: 'grid', gap: 8 }}><details><summary className="muted" style={{fontSize:12,cursor:'pointer'}}>Set a budget (optional)</summary><label style={{ fontSize: 12 }}>Product budget (AED) <input type="number" min={0} value={budget} onChange={e => setBudget(e.target.value)} placeholder="Optional" style={{ width: 85 }}/></label>{budgetN !== null && Number.isFinite(budgetN) && budgetN >= 0 && <p style={{ fontSize: 12, color: sum > budgetN ? 'var(--red)' : 'inherit' }}>{sum > budgetN ? `${inr(sum - budgetN)} over budget` : `${inr(budgetN - sum)} remaining`} (products only)</p>}</details><div className="row" style={{ justifyContent: 'space-between' }}><span>{display.reduce((n, i) => n + i.qty, 0)} packs · {grouped.size} retailers</span><b>{inr(sum)}</b></div><p className="muted" style={{ fontSize: 12 }}>{selectedSummary?.total != null ? `Estimated total ${inr(selectedSummary.total)} including your delivery estimate.` : 'Recorded prices; current price, availability, delivery and final retailer charges must be confirmed.'}</p><div className="row" style={{ gap: 6 }}><button className="btn btn--primary" disabled={busy || !display.length} onClick={startShopping}>{busy?'Checking…':shopping?'Recheck shopping links':'Continue to shopping'}</button>{!shopping&&!selected&&<button className="chip" disabled={busy||!items.length} onClick={verify}>Check prices</button>}<details style={{fontSize:12}}><summary className="chip" style={{cursor:'pointer'}}>More</summary><div style={{display:'grid',gap:6,marginTop:6}}><button className="chip" disabled={!display.length} onClick={() => copy(display)}>Copy list</button>{!selected&&<button className="chip" disabled={!items.length} onClick={()=>{if(window.confirm('Clear this basket?'))clearCart();}}>Clear basket</button>}</div></details></div></footer></div></>;
}
