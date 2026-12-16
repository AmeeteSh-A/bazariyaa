'use client';


import { useState, useEffect } from 'react';
import { offerCartItem, quantityEvidence, type Offer } from '@/lib/grocery/offer-types';
import { PriceHistoryButton } from './OfferHistory';
import { stockStatus } from '@/lib/grocery/stock-status';
import { inr, formatNormalizedUnit } from '@/utils/format';
import { HeartIcon } from './Icons';
import { useCart, type CartItem } from './Cart';
import { safeUrl, uuid, priceFils } from '@/lib/grocery/basket';
import { VendorImage } from './VendorImage';
import { defaultSelection, sortedPackSizes, sortedOffers, matchesPreferred, type PreferredQuantity } from '@/lib/grocery/selection';
import { groupPackOptions, packOptionKey, selectGroupPack, type PackOption } from '@/lib/grocery/pack-options';

import { currentOfferItem } from '@/lib/grocery/comparison';
import type { GroupedOffer } from '@/lib/grocery/grouped-shape';
export type GroceryStore = { catalogOffer?:GroupedOffer; importedOffer?:Offer; reportedStock?:boolean|null; observedDate?:string|null; id?: string; product_id?:string; concept_id?:string; last_seen_at?:string|null; origin?:string|null; variety?:string|null; is_organic?:boolean|null; preferred_pack?: boolean; name: string; listing_title: string; price: number; inStock: boolean | null; url: string; image_url: string | null; };
export type GrocerySize = { displayLabel?:string; sizeKey: string; size_value: number; size_unit: string; from_unit_price: number | null; stores: GroceryStore[]; };
export type GroceryVariant = { is_organic?: boolean | null; legacy_key?: string; origin?: string|null; variety?: string|null; brand: string; variant: string; form: string; variant_label: string; sizes: GrocerySize[]; };
export type PostgresGroceryProduct = {
  key: string;
  legacy_key?: string;
  title: string;
  image_url: string | null;
  variants: GroceryVariant[];
};

function getStoreBrand(name: string) {
  const n = name.toLowerCase();
  if (n.includes('noon')) return { logo: 'n', bg: '#FEE000', color: '#1F1D1A' };
  if (n.includes('carrefour')) return { logo: 'c', bg: '#00387B', color: '#fff' };
  if (n.includes('razi')) return { logo: 'R', bg: '#1F7A5A', color: '#fff' };
  if (n.includes('barakat')) return { logo: 'B', bg: '#B4462E', color: '#fff' };
  if (n.includes('alnamoos')) return { logo: 'Al', bg: '#000000', color: '#fff' };
  if (n.includes('amazon')) return { logo: 'a', bg: '#232F3E', color: '#fff' };
  if (n.includes('talabat')) return { logo: 't', bg: '#FF5A00', color: '#fff' };
  if (n.includes('careem')) return { logo: 'C', bg: '#47A23F', color: '#fff' };
  return { logo: name[0].toUpperCase(), bg: 'var(--violet)', color: '#fff' };
}

function displayVariant(v: GroceryVariant) {
  return v.variant_label;
}

export function formatUnitPrice(
  price: number,
  size: GrocerySize
) {
  let quantity = Number(size.size_value);
  let unit = size.size_unit.toLowerCase().trim();

  if (
    !Number.isFinite(quantity) ||
    !Number.isFinite(price) ||
    quantity <= 0 ||
    price <= 0
  ) {
    return '—';
  }

  if (unit === 'kg') {
    quantity *= 1000;
    unit = 'g';
  }

  if (unit === 'l') {
    quantity *= 1000;
    unit = 'ml';
  }

  if (unit === 'dozen') {
    quantity *= 12;
    unit = 'pc';
  }

  if (!['g', 'ml', 'pc'].includes(unit)) {
    return '—';
  }

  const unitPrice = price / quantity;

  if (unitPrice < 0.000001) {
    return `< AED 0.000001/${unit}`;
  }

  return `AED ${unitPrice.toLocaleString('en-AE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6
  })}/${unit}`;
}

// The pack chip is shared across variants. The retailer tiles must be shared
// as well, but each tile retains its precise original offer coordinates.
function packStoreChoices(variants:GroceryVariant[],option:PackOption<GrocerySize>|undefined) {
  return sortedOffers((option?.choices||[]).flatMap(choice=>{
    const variant=variants[choice.variant];
    const size=variant&&sortedPackSizes(variant.sizes)[choice.size];
    if(!size||packOptionKey(size)!==option?.key)return [];
    return sortedOffers(size.stores).map((offer,store)=>({
      ...offer,
      choice:{variant:choice.variant,size:choice.size,store},
      offerSize:size,
      offerVariant:variant
    }));
  }));
}

export function GroceryCard({
  p,
  preferredBrand,
  sort,
  unit,
  preferredQuantity,
  packPattern,
  expanded,
  onExpand,
  selectedListing
}: {
  p: PostgresGroceryProduct;
  preferredBrand?: string | null;
  sort?: string;
  unit?: string;
  preferredQuantity?: PreferredQuantity|null;
  packPattern?: string|null;
  expanded?: boolean;
  onExpand?: (p: PostgresGroceryProduct) => void;
  selectedListing?:string;
}) {
  const { wishes, toggleWish } = useCart();
  const initial=defaultSelection(p.variants,preferredBrand,sort,unit,preferredQuantity,packPattern);
  const [selection,setSelection]=useState(initial);
  const {variant:variantIdx,size:sizeIdx,store:selectedStoreIndex}=selection;
  const [hoveredStoreIndex, setHoveredStoreIndex] = useState<number | null>(null);
  useEffect(() => {
    if(selectedListing){for(let vi=0;vi<p.variants.length;vi++){const sizes=sortedPackSizes(p.variants[vi].sizes);for(let si=0;si<sizes.length;si++){const st=sortedOffers(sizes[si].stores).findIndex(o=>o.id===selectedListing);if(st>=0){setSelection({variant:vi,size:si,store:st,preferred:false});setHoveredStoreIndex(null);return;}}}}
    setSelection(defaultSelection(p.variants,preferredBrand,sort,unit,preferredQuantity,packPattern));
    setHoveredStoreIndex(null);
  }, [p.key, preferredBrand, p.variants, sort, unit, preferredQuantity?.value, preferredQuantity?.unit, packPattern, selectedListing]);
  const currentVariant = p.variants[variantIdx] || p.variants[0];
  const sortedSizes = sortedPackSizes(currentVariant?.sizes || []);
  const currentSize = sortedSizes[sizeIdx] || sortedSizes[0];
  const packOptions = groupPackOptions(p.variants);
  const currentPackKey = currentSize ? packOptionKey(currentSize) : null;
  const dynamicStores = sortedOffers(currentSize?.stores || []);
  const visibleOffers=packStoreChoices(p.variants,packOptions.find(o=>o.key===currentPackKey));
  const mixedVariants=new Set(visibleOffers.map(o=>o.choice.variant)).size>1;
  const selectVisibleOffer=(offer:typeof visibleOffers[number])=>{
    setSelection({...offer.choice,preferred:offer.inStock!==false&&matchesPreferred(offer.offerSize,offer,preferredQuantity,packPattern)});
  };
  const chooseVariant=(idx:number)=>{
    const v=p.variants[idx];
    const samePack=packOptions.find(o=>o.key===currentPackKey && o.choices.some(c=>c.variant===idx));
    const chosen=samePack?selectGroupPack(p.variants,samePack,idx,preferredBrand,preferredQuantity,packPattern):null;
    setSelection(chosen?.variant===idx?chosen:{...defaultSelection([v],null,sort,unit,preferredQuantity,packPattern),variant:idx});setHoveredStoreIndex(null);
  };
  const choosePack=(option:PackOption<GrocerySize>)=>{
    const chosen=selectGroupPack(p.variants,option,variantIdx,preferredBrand,preferredQuantity,packPattern);
    if(chosen){setSelection(chosen);setHoveredStoreIndex(null);}
  };

  if (!currentVariant || !currentSize || dynamicStores.length === 0 || visibleOffers.length === 0) return null;

  const activeStore = dynamicStores[selectedStoreIndex] || dynamicStores[0];
  const displayImage = activeStore.image_url || '';
  const storeCount = visibleOffers.length;
  const storeCols = Math.min(storeCount, 3);
  const isSingleStore = storeCount === 1;
  const isTwoStores = storeCount === 2;
  const isDense = storeCount > 3 || p.variants.length > 3 || packOptions.length > 4;
  const recentVisibleOffers=visibleOffers.filter(s=>storeStockStatus(s).recentIn);
  const isLowestSelected=currentSize.size_unit!=='unknown'&&storeStockStatus(activeStore).recentIn&&recentVisibleOffers.length>1&&recentVisibleOffers.every(s=>s.price>=activeStore.price);

  const hasMoreBrands = p.variants.length > 3;
  const visibleVariantIndices = hasMoreBrands
    ? variantIdx >= 3
      ? [variantIdx, 0, 1]
      : [0, 1, 2]
    : p.variants.map((_, i) => i);

  const wished = wishes.includes(p.key);
  const setWished = () => toggleWish(p.key);
  const basketItem = makeBasketItem(activeStore,p.key,p.title,currentVariant,currentSize);

  return (
    <article
      className="card card--hover gcard"
      style={{
        alignItems: isDense ? 'start' : 'center',
        overflow: 'visible'
      }}
    >
      <div className="gcard__product" style={{ alignItems: isDense ? 'flex-start' : 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0, alignItems: 'stretch' }}>
          <a
            href={safeUrl(activeStore.url)||undefined}
            target="_blank"
            rel="noreferrer"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              padding: '4px 8px',
              fontSize: 10.5,
              fontWeight: 600,
              lineHeight: 1.2,
              textDecoration: 'none',
              color: 'var(--violet)',
              background: '#F3F0FE',
              border: '1px solid rgba(94, 53, 177, 0.16)',
              borderRadius: 7,
              whiteSpace: 'nowrap',
              transition: 'background 0.15s ease'
            }}
          >
            <span>Go to product page</span>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12h14" />
              <path d="m12 5 7 7-7 7" />
            </svg>
          </a>
          <div className="gcard__img" style={{ width: '100%' }}>
            <VendorImage src={displayImage} alt={activeStore.listing_title || p.title}/>
            <button type="button" className={'icon-btn gcard__heart' + (wished ? ' icon-btn--on' : '')} aria-label={wished?"Remove from wishlist":"Save to wishlist"} aria-pressed={wished} onClick={setWished}>
              <HeartIcon size={16} filled={wished} />
            </button>
          </div>
        </div>

        <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column' }}>
          <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <h3 className="gcard__title" style={{ margin: 0 }}>{p.title}</h3>
            {onExpand && (
              <button
                type="button"
                className="gcard__expand-btn"
                onClick={() => onExpand(p)}
                title={`${expanded?"Collapse":"Compare"} ${p.title} options`}
                aria-expanded={!!expanded}
                aria-label={`${expanded?"Collapse":"Compare"} ${p.title} options`}
              >
                <svg style={{transform:expanded?"rotate(-90deg)":"rotate(90deg)"}} width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12h14" />
                  <path d="m12 5 7 7-7 7" />
                </svg>
                <span style={{fontSize:11,marginLeft:4}}>{expanded?"Collapse":"Compare offers"}</span>
              </button>
            )}
            {p.variants.length === 1 &&
            currentVariant.brand &&
            currentVariant.brand.toLowerCase() !== 'generic' &&
            currentVariant.brand.toLowerCase() !== 'unknown' && (
              <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--faint)', background: 'var(--canvas)', padding: '2px 8px', borderRadius: 999 }}>
                {displayVariant(currentVariant)}
              </span>
            )}
          </div>

          {p.variants.length > 1 && (
            <div className="row" style={{ gap: 6, marginTop: isDense ? 8 : 10, flexWrap: 'wrap' }}>
              {visibleVariantIndices.map((idx) => {
                const v = p.variants[idx];
                return (
                  <button
                    key={`${v.brand}-${v.variant}-${v.form}-${idx}`}
                    type="button"
                    className="chip chip--soft"
                    aria-pressed={idx === variantIdx}
                    onClick={() => chooseVariant(idx)}
                    style={{ padding: isDense ? '3px 9px' : '4px 11px', fontSize: 12 }}
                  >
                    {displayVariant(v)}
                  </button>
                );
              })}
              {hasMoreBrands && (
                <select className="chip" aria-label="All brands and variants" value={variantIdx >= 3 ? String(variantIdx) : ''} onChange={e=>{if(e.target.value!=='')chooseVariant(Number(e.target.value));}} style={{maxWidth:220,cursor:'pointer'}}>
                  <option value="" disabled>More brands / variants ▾</option>
                  {p.variants.map((v,i)=><option key={i} value={i}>{displayVariant(v)}</option>)}
                </select>
              )}
            </div>
          )}

          <div className="row" role="group" aria-label="Available pack sizes" style={{ gap: 6, marginTop: p.variants.length > 1 ? 8 : 10, flexWrap: 'wrap' }}>
            {packOptions.map(option => {
              const s=option.size;
              const label=s.displayLabel || formatNormalizedUnit(s.size_value,s.size_unit);
              const otherVariant=!option.choices.some(c=>c.variant===variantIdx);
              return <button
                key={option.key}
                type="button"
                className="variant"
                aria-pressed={option.key===currentPackKey}
                title={otherVariant?`${label} · available in another brand or origin option`:label}
                onClick={()=>choosePack(option)}
                style={!isDense && packOptions.length <= 2 ? { padding: '6px 12px' } : undefined}
              >{label}</button>;
            })}
          </div>

          {preferredQuantity && <div className="muted" style={{fontSize:12,marginTop:6}}>
            {!initial.preferred ? `Requested ${formatNormalizedUnit(preferredQuantity.value,preferredQuantity.unit)} is not available in these offers.` :
            matchesPreferred(currentSize,activeStore,preferredQuantity,packPattern) ? 'Requested pack selected' : `Requested ${formatNormalizedUnit(preferredQuantity.value,preferredQuantity.unit)} · viewing another pack`}
          </div>}
          <div className="row" style={{ marginTop: isDense ? 10 : 12 }}>
            <div className="info info--violet tip" tabIndex={0}>
              <b style={{ fontVariantNumeric: 'tabular-nums' }}>{formatUnitPrice(activeStore.price, currentSize)}</b>
              <span>Unit price</span>
            </div>
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.035em', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
            {inr(activeStore.price)}
          </div>
          {isLowestSelected && (
            <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--green)', background: '#ECFDF5', padding: '2px 6px', borderRadius: 999, letterSpacing: '0.02em', textTransform: 'uppercase' }}>
              Lowest recent displayed price
            </span>
          )}
        </div>
        <div style={{ fontSize: 12, color: 'var(--faint)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          from <span style={{ color: '#55504A', fontWeight: 500 }}>{activeStore.name}</span>
        </div>
        {activeStore.listing_title && <div style={{fontSize:11,color:"var(--faint)",overflowWrap:"anywhere"}}>{activeStore.listing_title}</div>}
        <RecordedStockLabel store={activeStore}/><QuantityConfidence store={activeStore}/>
      </div>

      <div style={{ minWidth: 0, width: '100%' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.04em', color: 'var(--green)' }}>
            {storeCount > 1 ? `COMPARE ${storeCount} OFFERS` : 'RETAILER OFFER'}
          </span>
        </div>
        <div
          className="gcard__stores"
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${storeCols}, minmax(0, 1fr))`,
            gap: isSingleStore ? 0 : isTwoStores ? 8 : 6,
            alignItems: 'stretch',
            overflow: 'visible',
            width: '100%'
          }}
        >
          {visibleOffers.map((s, i) => {
            const brand = getStoreBrand(s.name);
            const isSelected = variantIdx===s.choice.variant&&sizeIdx===s.choice.size&&selectedStoreIndex===s.choice.store;
            const isHovered = hoveredStoreIndex === i;
            return (
              <div
                key={s.id||`${s.choice.variant}:${s.choice.size}:${s.choice.store}:${s.url}`}
                className={`store ${isSelected ? 'store--selected' : ''}`}
                role="button" tabIndex={0} aria-pressed={isSelected} aria-label={`${s.name}, ${displayVariant(s.offerVariant)}, ${inr(s.price)}, ${formatUnitPrice(s.price,s.offerSize)}`}
                title={s.listing_title||displayVariant(s.offerVariant)}
                onClick={() => selectVisibleOffer(s)}
                onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();selectVisibleOffer(s);}}}
                onFocus={()=>setHoveredStoreIndex(i)} onBlur={()=>setHoveredStoreIndex(null)}
                onMouseEnter={() => setHoveredStoreIndex(i)}
                onMouseLeave={() => setHoveredStoreIndex(null)}
                style={{
                  position: 'relative',
                  minWidth: 0,
                  width: '100%',
                  boxSizing: 'border-box',
                  overflow: 'visible',
                  cursor: 'pointer',
                  borderRadius: 10,
                  padding: isSingleStore ? '12px 14px' : isTwoStores ? '10px 10px' : '8px 6px',
                  display: 'flex',
                  flexDirection: isSingleStore ? 'row' : 'column',
                  alignItems: 'center',
                  justifyContent: isSingleStore ? 'space-between' : 'center',
                  gap: isSingleStore ? 12 : 4,
                  transition: 'border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease',
                  border: isSelected ? '2px solid var(--violet)' : '1px solid var(--divider)',
                  background: isSelected ? 'var(--violet-light)' : '#fff',
                  boxShadow: isHovered && !isSelected ? '0 2px 8px rgba(0,0,0,0.06)' : undefined
                }}
              >
                {isHovered && (
                  <div
                    style={{
                      position: 'absolute',
                      bottom: 'calc(100% + 6px)',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      background: '#1F1D1A',
                      color: '#fff',
                      fontSize: 11,
                      fontWeight: 600,
                      padding: '4px 8px',
                      borderRadius: 6,
                      whiteSpace: 'nowrap',
                      pointerEvents: 'none',
                      zIndex: 30,
                      boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                      fontVariantNumeric: 'tabular-nums'
                    }}
                  >
                    {formatUnitPrice(s.price, s.offerSize)}
                  </div>
                )}

                {isSingleStore ? (
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                      <span
                        className="store__logo"
                        style={{
                          background: brand.bg,
                          color: brand.color,
                          flexShrink: 0,
                          width: 26,
                          height: 26,
                          fontSize: 12,
                          display: 'grid',
                          placeItems: 'center'
                        }}
                      >
                        {brand.logo}
                      </span>
                      <div style={{ minWidth: 0, textAlign: 'left' }}>
                        <div style={{ fontSize: 13, fontWeight: 600, color: '#1F1D1A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {s.name}
                        </div>
                        {s.listing_title && (
                          <div style={{ fontSize: 11, color: 'var(--faint)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', marginTop: 1 }}>
                            {s.listing_title}
                          </div>
                        )}
                      </div>
                    </div>
                    <div
                      className="store__price"
                      style={{
                        flexShrink: 0,
                        fontSize: 15,
                        fontWeight: 700,
                        fontVariantNumeric: 'tabular-nums',
                        ...(storeStockStatus(s).recentOut ? { textDecoration: 'line-through', color: 'var(--faint)' } : {})
                      }}
                    >
                      {inr(s.price)}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="row" style={{ gap: 5, justifyContent: 'center', flexWrap: 'nowrap', minWidth: 0, width: '100%' }}>
                      <span
                        className="store__logo"
                        style={{ background: brand.bg, color: brand.color, flexShrink: 0 }}
                      >
                        {brand.logo}
                      </span>
                      <span
                        style={{
                          fontSize: isTwoStores ? 12 : 10.5,
                          fontWeight: 500,
                          color: '#55504A',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis'
                        }}
                      >
                        {s.name}
                      </span>
                    </div>
                    {mixedVariants&&<div
                      title={displayVariant(s.offerVariant)}
                      style={{fontSize:10,color:'var(--faint)',width:'100%',minWidth:0,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',textAlign:'center'}}
                    >{displayVariant(s.offerVariant)}</div>}
                    <div
                      className="store__price"
                      style={{
                        fontSize: isTwoStores ? 14 : undefined,
                        fontVariantNumeric: 'tabular-nums',
                        ...(storeStockStatus(s).recentOut ? { textDecoration: 'line-through', color: 'var(--faint)' } : {})
                      }}
                    >
                      {inr(s.price)}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
        {mixedVariants&&<small className="muted" style={{display:'block',marginTop:6,fontSize:10}}>Same listed size; brand and origin may differ.</small>}
      </div>

      <div style={{display:'grid',gap:6,minWidth:0,width:'100%'}}>
        <OfferFreshness store={activeStore}/>
        {currentSize.size_unit!=='unknown'&&<OfferSavings store={activeStore} stores={dynamicStores}/>} 
        <div style={{ display: 'flex', gap: 8, flexWrap:'wrap', marginTop: isDense ? 10 : 12, width: '100%' }}>
          <BasketControl item={basketItem}/><BuyLink store={activeStore}/>
        </div>
      </div>
    </article>
  );
}

export function GroceryGridCard({
  productKey,
  title,
  variant,
  size,
  groupKey,
  selectedListing
}: {
  productKey: string;
  groupKey?:string;
  selectedListing?:string;
  title: string;
  fallbackImage: string | null;
  variant: GroceryVariant;
  size: GrocerySize;
}) {
  const { wishes,toggleWish } = useCart();
  const [selectedStoreIndex, setSelectedStoreIndex] = useState(0);
  const [hoveredStoreIndex, setHoveredStoreIndex] = useState<number | null>(null);
  const [showAllStores, setShowAllStores] = useState(false);

  const dynamicStores = sortedOffers(size.stores || []);

  useEffect(() => {
    const selected=selectedListing?dynamicStores.findIndex(o=>o.id===selectedListing):-1;
    setSelectedStoreIndex(selected>=0?selected:0);
    setHoveredStoreIndex(null);
    setShowAllStores(selected>=4);
  }, [productKey, variant.brand, variant.form, size.sizeKey, selectedListing]);

  if (dynamicStores.length === 0) return null;

  const activeStore = dynamicStores[selectedStoreIndex] || dynamicStores[0];
  const displayImage = activeStore.image_url || '';
  const storeCount = dynamicStores.length;
  const isSingleStore = storeCount === 1;
  const isLowestSelected = size.size_unit!=='unknown' && storeCount > 1 && storeStockStatus(activeStore).recentIn && dynamicStores.filter(s=>storeStockStatus(s).recentIn).length>1 && dynamicStores.filter(s=>storeStockStatus(s).recentIn).every(s=>s.price>=activeStore.price);
  const hiddenStoreCount = storeCount > 4 && !showAllStores ? storeCount - 4 : 0;
  const visibleStores = showAllStores ? dynamicStores : dynamicStores.slice(0, 4);

  const wishKey=groupKey||productKey;
  const wished=wishes.includes(wishKey);
  const setWished=()=>toggleWish(wishKey);
  const basketItem=makeBasketItem(activeStore,wishKey,title,variant,size);

  return (
    <article className="card card--hover ggrid-card">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <a
          href={safeUrl(activeStore.url)||undefined}
          target="_blank"
          rel="noreferrer"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            padding: '4px 8px',
            fontSize: 10.5,
            fontWeight: 600,
            lineHeight: 1.2,
            textDecoration: 'none',
            color: 'var(--violet)',
            background: '#F3F0FE',
            border: '1px solid rgba(94, 53, 177, 0.16)',
            borderRadius: 7,
            whiteSpace: 'nowrap'
          }}
        >
          <span>Go to product page</span>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12h14" />
            <path d="m12 5 7 7-7 7" />
          </svg>
        </a>

        <div className="ggrid-card__img">
          <VendorImage src={displayImage} alt={`${displayVariant(variant)} ${title}`}/>
          <button type="button" className={'icon-btn gcard__heart' + (wished ? ' icon-btn--on' : '')} aria-label={wished?"Remove from wishlist":"Save to wishlist"} aria-pressed={wished} onClick={setWished}>
            <HeartIcon size={15} filled={wished} />
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
        <h3 className="gcard__title" style={{ margin: 0, fontSize: 14.5 }}>{title}</h3>
        <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
          <span
            className="chip chip--soft"
            style={{
              padding: '2px 9px',
              fontSize: 11.5,
              background: 'var(--violet-wash)',
              borderColor: 'var(--violet-border)',
              color: 'var(--violet)'
            }}
          >
            {displayVariant(variant)}
          </span>
          <span className="variant" aria-pressed="true" style={{ padding: '2px 9px', fontSize: 11.5 }}>
            {(size.displayLabel || formatNormalizedUnit(size.size_value, size.size_unit))}
          </span>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ fontSize: 21, fontWeight: 700, letterSpacing: '-0.03em', lineHeight: 1.1, fontVariantNumeric: 'tabular-nums' }}>
              {inr(activeStore.price)}
            </span>
            {isLowestSelected && (
              <span style={{ fontSize: 9.5, fontWeight: 700, color: 'var(--green)', background: '#ECFDF5', padding: '2px 5px', borderRadius: 999, textTransform: 'uppercase' }}>
                Lowest recently reported
              </span>
            )}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--faint)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            from <span style={{ color: '#55504A', fontWeight: 500 }}>{activeStore.name}</span>
          </div>
          {activeStore.listing_title && <div style={{fontSize:11,color:"var(--faint)",overflowWrap:"anywhere"}}>{activeStore.listing_title}</div>}
          <RecordedStockLabel store={activeStore}/><QuantityConfidence store={activeStore}/>
        </div>
        <div className="info info--violet" style={{ padding: '4px 8px', flexShrink: 0 }}>
          <b style={{ fontSize: 11.5, fontVariantNumeric: 'tabular-nums' }}>{formatUnitPrice(activeStore.price, size)}</b>
          <span style={{ fontSize: 10 }}>Unit price</span>
        </div>
      </div>

      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.04em', color: 'var(--green)', marginBottom: 6 }}>
          {storeCount > 1 ? `COMPARE ${storeCount} OFFERS` : 'RETAILER OFFER'}
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isSingleStore ? '1fr' : 'repeat(2, minmax(0, 1fr))',
            gap: 6,
            overflow: 'visible'
          }}
        >
          {visibleStores.map((s, i) => {
            const brand = getStoreBrand(s.name);
            const isSelected = selectedStoreIndex === i;
            const isHovered = hoveredStoreIndex === i;
            return (
              <div
                key={s.id||s.url+i}
                className={`store ${isSelected ? 'store--selected' : ''}`}
                role="button" tabIndex={0} aria-pressed={isSelected} aria-label={`${s.name}, ${inr(s.price)}, ${formatUnitPrice(s.price, size)}`}
                onClick={() => setSelectedStoreIndex(i)}
                onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelectedStoreIndex(i);}}}
                onFocus={()=>setHoveredStoreIndex(i)} onBlur={()=>setHoveredStoreIndex(null)}
                onMouseEnter={() => setHoveredStoreIndex(i)}
                onMouseLeave={() => setHoveredStoreIndex(null)}
                style={{
                  position: 'relative',
                  minWidth: 0,
                  width: '100%',
                  boxSizing: 'border-box',
                  overflow: 'visible',
                  cursor: 'pointer',
                  borderRadius: 9,
                  padding: isSingleStore ? '8px 10px' : '6px 6px',
                  display: 'flex',
                  flexDirection: isSingleStore ? 'row' : 'column',
                  alignItems: 'center',
                  justifyContent: isSingleStore ? 'space-between' : 'center',
                  gap: isSingleStore ? 8 : 3,
                  transition: 'border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease',
                  border: isSelected ? '2px solid var(--violet)' : '1px solid var(--divider)',
                  background: isSelected ? 'var(--violet-light)' : '#fff',
                  boxShadow: isHovered && !isSelected ? '0 3px 10px rgba(0,0,0,0.08)' : undefined,
                  transform: isHovered ? 'translateY(-1px)' : undefined
                }}
              >
                {isHovered && (
                  <div
                    style={{
                      position: 'absolute',
                      bottom: 'calc(100% + 6px)',
                      left: '50%',
                      transform: 'translateX(-50%)',
                      background: '#1F1D1A',
                      color: '#fff',
                      fontSize: 11,
                      fontWeight: 600,
                      padding: '4px 8px',
                      borderRadius: 6,
                      whiteSpace: 'nowrap',
                      pointerEvents: 'none',
                      zIndex: 40,
                      boxShadow: '0 4px 12px rgba(0,0,0,0.18)',
                      fontVariantNumeric: 'tabular-nums'
                    }}
                  >
                    {formatUnitPrice(s.price, size)}
                  </div>
                )}

                <div className="row" style={{ gap: 4, justifyContent: isSingleStore ? 'flex-start' : 'center', flexWrap: 'nowrap', minWidth: 0, width: isSingleStore ? 'auto' : '100%' }}>
                  <span className="store__logo" style={{ background: brand.bg, color: brand.color, flexShrink: 0 }}>
                    {brand.logo}
                  </span>
                  <span style={{ fontSize: 10.5, fontWeight: 500, color: '#55504A', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {s.name}
                  </span>
                </div>
                <div
                  className="store__price"
                  style={{
                    fontSize: 12.5,
                    fontWeight: 700,
                    fontVariantNumeric: 'tabular-nums',
                    flexShrink: 0,
                    ...(storeStockStatus(s).recentOut ? { textDecoration: 'line-through', color: 'var(--faint)' } : {})
                  }}
                >
                  {inr(s.price)}
                </div>
              </div>
            );
          })}
        </div>

        {storeCount > 4 && (
          <button
            type="button"
            onClick={() => setShowAllStores((prev) => !prev)}
            style={{
              marginTop: 6,
              width: '100%',
              padding: '5px 8px',
              borderRadius: 8,
              border: '1px dashed var(--border-hover)',
              background: 'transparent',
              color: 'var(--violet)',
              fontSize: 11.5,
              fontWeight: 600,
              cursor: 'pointer'
            }}
          >
            {hiddenStoreCount > 0 ? `+${hiddenStoreCount} more stores` : 'Show fewer stores'}
          </button>
        )}
      </div>

      <OfferFreshness store={activeStore}/>
      {size.size_unit!=='unknown'&&<OfferSavings store={activeStore} stores={dynamicStores}/>} 
      <div style={{ display: 'flex', gap: 6, flexWrap:'wrap', marginTop: 'auto', paddingTop: 4 }}>
        <BasketControl item={basketItem}/>
        <BuyLink store={activeStore}/>
      </div>
    </article>
  );
}
function makeBasketItem(store:GroceryStore,groupKey:string,title:string,variant:GroceryVariant,size:GrocerySize):CartItem|null {
 if(store.catalogOffer){return currentOfferItem(store.catalogOffer,1);}
 if(store.importedOffer){const item=offerCartItem(store.importedOffer);return item?{...item,groupKey,productKey:groupKey}:null;}
 if(!uuid(store.id)||!priceFils(store.price))return null;
 return {id:store.id,productId:store.product_id,conceptId:store.concept_id,groupKey,productKey:variant.legacy_key||groupKey,title,variantLabel:variant.variant_label,sizeKey:size.size_unit==='unknown'?'unknown':size.sizeKey,sizeLabel:size.displayLabel||formatNormalizedUnit(size.size_value,size.size_unit),price:Number(store.price),storeName:store.name,storeUrl:safeUrl(store.url),listingTitle:store.listing_title,imageUrl:store.image_url||'',qty:1,inStock:store.inStock,recordedStock:store.reportedStock===undefined?store.inStock:store.reportedStock,lastSeenAt:store.last_seen_at};
}
function BasketControl({item}:{item:CartItem|null}) {
 const {items,addToCart,updateQty}=useCart();const qty=item?items.find(i=>i.id===item.id)?.qty||0:0;
 return qty>0&&item?<div className="row" style={{flex:1,justifyContent:'space-between',gap:3}}><button className="chip" aria-label="Remove one pack" onClick={()=>updateQty(item.id,-1)}>−</button><b aria-live="polite">{qty}</b><button className="chip" disabled={!item.storeUrl||qty>=1000} aria-label="Add one pack" onClick={()=>addToCart(item)}>+</button></div>:<button className="btn btn--secondary" disabled={!item||!item.storeUrl} onClick={()=>{if(item)addToCart(item);}} style={{flex:1,padding:'8px 0',fontSize:13}}>Add to Cart</button>;
}
function BuyLink({store}:{store:GroceryStore}){const url=safeUrl(store.url);return url?<a href={url} target="_blank" rel="noopener noreferrer" className="btn btn--primary" style={{flex:1,fontSize:13}}>{storeStockStatus(store).recentIn?'Buy Now':'View at retailer'}</a>:<button className="btn btn--secondary" disabled style={{flex:1,fontSize:12}}>{store.inStock!==true?'Unavailable':'No retailer link'}</button>;}
function storeStockStatus(store:GroceryStore){const o=store.importedOffer;return stockStatus({stock:o?o.source_stock:store.reportedStock===undefined?store.inStock:store.reportedStock,date:o?o.observed_date:store.observedDate,preorder:o?.flags.includes('preorder')});}
function QuantityConfidence({store}:{store:GroceryStore}){
 const o=store.catalogOffer||store.importedOffer;if(!o)return null;
 const evidence=quantityEvidence(o,store.catalogOffer?.exact_pack);
 if(evidence.status==='recorded')return null;
 return <div className="muted" style={{fontSize:11,overflowWrap:'anywhere'}} title={evidence.reason}>{evidence.reason}</div>;
}
function RecordedStockLabel({store}:{store:GroceryStore}){const status=storeStockStatus(store);return <div style={{fontSize:11,fontWeight:600,color:status.tone==='in'?'var(--green)':status.tone==='out'?'#B42318':'#787574'}}>{status.label}</div>;}
function OfferFreshness({store}:{store:GroceryStore}){const o=store.importedOffer;return <div className="muted" style={{fontSize:11}}>{o?.observed_date||store.observedDate?`Last recorded: ${o?.observed_date||store.observedDate}`:'Observation date unverified'}. Confirm current price and availability.{o?.shared_page&&<div>Choose the matching variant at the retailer.</div>}{store.id&&<PriceHistoryButton id={store.id}/>}</div>;}

function OfferSavings({store,stores}:{store:GroceryStore;stores:GroceryStore[]}){
 if(!store.product_id||store.inStock!==true||!priceFils(store.price))return null;
 const matches=stores.filter(o=>o.product_id===store.product_id&&o.inStock===true&&priceFils(o.price)&&o.origin===store.origin&&o.variety===store.variety&&o.is_organic===store.is_organic&&o.listing_title.trim().toLowerCase()===store.listing_title.trim().toLowerCase());
 if(new Set(matches.map(o=>o.name)).size<2)return null;
 const prices=matches.map(o=>Number(o.price));const diff=Math.max(...prices)-Math.min(...prices);if(diff<=0)return null;
 return <small style={{fontSize:11,color:'var(--green)'}}>Same listed pack: {inr(diff)} price spread</small>;
}
