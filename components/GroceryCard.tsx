'use client';


import { useState, useEffect, useMemo, useRef } from 'react';
import { offerCartItem, type Offer } from '@/lib/grocery/offer-types';
import { PriceHistoryButton, OfferHistoryIcon } from './OfferHistory';
import { OfferReportButton } from './OfferReportButton';
import styles from './GroceryCard.module.css';
import { displayStock, definedAttributes, orderCardOffers, retailerLogoKey, visibleOfferRows, cardHighlights, type CardSort } from '@/lib/grocery/card-display';
import { stockStatus } from '@/lib/grocery/stock-status';
import { inr, formatNormalizedUnit } from '@/utils/format';
import { HeartIcon } from './Icons';
import { useCart, type CartItem } from './Cart';
import { safeUrl, uuid, priceFils } from '@/lib/grocery/basket';
import { VendorImage } from './VendorImage';
import { sortedOffers, type PreferredQuantity } from '@/lib/grocery/selection';
import { cardOffers, filterCardOffers, facetOptions, initialCardFilters, transitionCardFilters, facetLabel, matchPreferred, type CardFilters, type CardOffer, type Facet } from '@/lib/grocery/card-facets';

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

const fields:Facet[]=['brand','country','size'];
const fieldLabel:Record<Facet,string>={brand:'Brand',country:'Country of origin',size:'Size'};
const allLabel:Record<Facet,string>={brand:'All brands',country:'All countries',size:'All sizes'};
function listedUnitPrice(o:CardOffer){
  if(!o.pack.unit||o.pack.min==null||o.pack.max==null)return '—';
  const at=(qty:number)=>formatUnitPrice(o.offer.price,{...o.size,size_value:qty,size_unit:o.pack.unit!});
  if(o.pack.kind==='approx')return `Approx. ${at(o.pack.min)}`;
  if(o.pack.kind==='range')return `${at(o.pack.max)} – ${at(o.pack.min)}`;
  if(o.pack.kind!=='exact'||(!o.pack.explicit&&o.size.size_unit==='unknown'))return '—';
  return at(o.pack.min);
}

export function readableUnitPrice(o:CardOffer){
  const base=listedUnitPrice(o);
  const unit=o.pack.unit;
  if(base==='—'||(unit!=='g'&&unit!=='ml')||!o.pack.min||!o.pack.max)return base;
  const label=unit==='g'?'kg':'L';
  const rate=(q:number)=>'AED '+(o.offer.price*1000/q).toLocaleString('en-AE',{minimumFractionDigits:2,maximumFractionDigits:4})+'/'+label;
  const human=o.pack.kind==='approx'?'Approx. '+rate(o.pack.min):o.pack.kind==='range'?rate(o.pack.max)+' – '+rate(o.pack.min):rate(o.pack.min);
  return base+' · '+human;
}
export function RetailerLogo({name}:{name:string}){
  const key=retailerLogoKey(name);
  const [failed,setFailed]=useState(false);
  useEffect(()=>setFailed(false),[key]);
  return key&&!failed?<img src={'/img/retailers/'+key+'.png'} alt="" className={styles.retailerLogo} loading="lazy" onError={()=>setFailed(true)}/>:null;
}
export function CardStockLabel({store}:{store:GroceryStore}){
  const stock=displayStock(store);
  const offer=store.catalogOffer||store.importedOffer;
  if(offer?.flags.includes('preorder')){
    const status=stockStatus({stock,date:offer.observed_date,preorder:true,preorderDelivery12:offer.flags.includes('preorder_delivery_1_2_days')});
    return <span style={{fontSize:11,fontWeight:600,color:stock===false?'#777':'#946200'}}>{status.label}</span>;
  }
  return <span style={{fontSize:11,fontWeight:600,color:stock===true?'var(--green)':stock===false?'#777':'var(--faint)'}}>{stock===true?'In stock':stock===false?'Out of stock':'Stock unknown'}</span>;
}

function HighlightTile({kind,offer,selected,onSelect}:{kind:'cheapest'|'best';offer?:CardOffer;selected:boolean;onSelect:()=>void}){
  const best=kind==='best';
  const estimated=best&&offer&&offer.pack.kind!=='exact';
  const label=best?(estimated?'Best value (est.)':'Best value'):'Cheapest';
  const style=best?styles.bestValue:styles.cheapest;
  if(!offer)return <div className={`${styles.highlight} ${style}`}><b className={styles.highlightLabel}>{label}</b><small className="muted">{best?'No comparable quantities':'No available offers'}</small></div>;
  const seller=offer.offer;
  const quantity=offer.pack.min!=null&&offer.pack.max!=null?offer.pack.label:'Size not specified';
  return <button type="button" className={`${styles.highlight} ${style}`} aria-pressed={selected}
    onClick={onSelect} title={seller.name+' · '+seller.listing_title+' · '+quantity}
    aria-label={label+', '+seller.name+', '+quantity+', '+inr(seller.price)+(best?', '+readableUnitPrice(offer):'')+(displayStock(seller)===null?', stock unknown':'')}>
    <b className={styles.highlightLabel}>{label}</b>
    <VendorImage src={seller.image_url} alt={seller.listing_title} style={{width:46,height:46,objectFit:'contain',display:'block',maxWidth:'100%'}}/>
    <span className={styles.highlightQuantity}>{quantity}</span>
    <strong className={styles.highlightPrice}>{inr(seller.price)}</strong>
    {best&&<strong className={styles.highlightUnit}>{readableUnitPrice(offer)}</strong>}
    {(seller.catalogOffer||seller.importedOffer)?.flags.includes('preorder')?<CardStockLabel store={seller}/>:displayStock(seller)===null&&<small className="muted">Stock unknown</small>}
  </button>;
}

export function GroceryCard({
  p,
  preferredBrand,
  preferredOrigin,
  sort,
  unit,
  preferredQuantity,
  packPattern,
  expanded,
  onExpand,
  selectedListing,
  categoryBreadcrumbs,
  onNavigateCategory,
  showCheapest=false,
  showBestValue=false,
  showOthers=false
}: {
  p: PostgresGroceryProduct;
  preferredBrand?: string | null;
  preferredOrigin?: string | null;
  sort?: string;
  unit?: string;
  preferredQuantity?: PreferredQuantity|null;
  packPattern?: string|null;
  expanded?: boolean;
  onExpand?: (p: PostgresGroceryProduct) => void;
  selectedListing?:string;
  categoryBreadcrumbs?:{path:string;label:string}[];
  onNavigateCategory?:(path:string)=>void;
  showCheapest?:boolean;
  showBestValue?:boolean;
  showOthers?:boolean;
}) {
  const { wishes, toggleWish } = useCart();
  const offers=useMemo(()=>cardOffers(p.variants),[p.variants]);
  const initial=useMemo(()=>initialCardFilters(offers,showOthers?null:preferredBrand,showOthers?null:preferredQuantity,showOthers?null:packPattern,selectedListing,showOthers?null:preferredOrigin),
    [offers,preferredBrand,preferredQuantity?.value,preferredQuantity?.unit,packPattern,selectedListing,preferredOrigin,showOthers]);
  const [filters,setFilters]=useState(initial);
  const [filterPriority,setFilterPriority]=useState<Facet[]>(fields);
  const [filterNotice,setFilterNotice]=useState('');
  const [selectedKey,setSelectedKey]=useState(selectedListing||'');
  const [hoveredKey,setHoveredKey]=useState<string|null>(null);
  const [cardSort,setCardSort]=useState<CardSort>('relevance');
  const [showMore,setShowMore]=useState(false);
  const [storeCols,setStoreCols]=useState(2);
  const [storeRows,setStoreRows]=useState(2);
  const [rowPixels,setRowPixels]=useState(120);
  const retailerGrid=useRef<HTMLDivElement>(null);
  const retailerHeader=useRef<HTMLDivElement>(null);
  const productColumn=useRef<HTMLDivElement>(null);
  const priceColumn=useRef<HTMLDivElement>(null);
  const actionColumn=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const grid=retailerGrid.current;
    if(!grid)return;
    const measure=()=>{
      const cols=Math.min(3,Math.max(1,Math.floor((grid.clientWidth+6)/145)));
      const action=actionColumn.current;
      const expansion=action?.querySelector('[data-offer-expand]');
      const actionHeight=(action?.getBoundingClientRect().height||0)-(expansion?expansion.getBoundingClientRect().height+6:0);
      const height=Math.max(productColumn.current?.getBoundingClientRect().height||0,priceColumn.current?.getBoundingClientRect().height||0,actionHeight);
      const header=retailerHeader.current;
      const headerHeight=header?header.getBoundingClientRect().height+parseFloat(getComputedStyle(header).marginBottom||'0'):0;
      const computed=getComputedStyle(grid);
      const rowHeight=(parseFloat(computed.getPropertyValue('--offer-row-height'))||120)+(showOthers?15:0);
      const gap=parseFloat(computed.rowGap)||6;
      const stacked=window.matchMedia('(max-width: 1180px)').matches;
      const rows=visibleOfferRows(height,headerHeight,rowHeight,gap,cols,stacked);
      setStoreCols(cols);
      setStoreRows(rows);
      // Share the leftover space between the visible rows when collapsed.
      setRowPixels(stacked?rowHeight:Math.max(rowHeight,Math.floor((height-headerHeight-gap*(rows-1))/rows)));
    };
    // Observe natural heights of the three independent columns, not the card's
    // overall height: expanding the retailer grid must never increase its own capacity.
    measure();
    window.addEventListener('resize',measure);
    if(typeof ResizeObserver==='undefined')return ()=>window.removeEventListener('resize',measure);
    const observer=new ResizeObserver(measure);
    for(const el of [grid,retailerHeader.current,productColumn.current,priceColumn.current,actionColumn.current])if(el)observer.observe(el);
    return ()=>{observer.disconnect();window.removeEventListener('resize',measure);};
  },[p.key,offers.length,showOthers]);
  useEffect(()=>{
    setFilters(initial);setFilterPriority(fields);setFilterNotice('');setSelectedKey(selectedListing||'');setHoveredKey(null);
  },[p.key,initial,selectedListing]);
  const visibleOffers=useMemo(()=>orderCardOffers(filterCardOffers(offers,filters),cardSort,sort,unit,showOthers),[offers,filters,cardSort,sort,unit,showOthers]);
  const active=visibleOffers.find(o=>o.key===selectedKey)||(showOthers&&preferredQuantity?visibleOffers.find(o=>o.offer.catalogOffer?.browse_filter_match===true&&matchPreferred(o,preferredQuantity,packPattern)):undefined)||visibleOffers[0];
  // A new search may change the offered values before the reset effect runs.
  // Keep the card visible and let the effect reset its invalid filters.
  const actualFilters=active?filters:initial;
  const current=active||orderCardOffers(filterCardOffers(offers,initial),cardSort,sort,unit,showOthers)[0];
  if(!current)return null;
  const shown=active?visibleOffers:orderCardOffers(filterCardOffers(offers,initial),cardSort,sort,unit,showOthers);
  const activeStore=current.offer,currentVariant=current.variant,currentSize=current.size;
  const groupMatches=offers.some(o=>o.offer.catalogOffer?.browse_filter_match===true);
  const highlights=cardHighlights(showOthers?shown.filter(o=>o.offer.catalogOffer?.browse_filter_match===true):shown);
  const department=activeStore.catalogOffer?.department;
  const family=activeStore.catalogOffer?.family;
  const categoryLabel=(value:string)=>value.replace(/(^|[ -])\p{L}/gu,c=>c.toUpperCase());
  const breadcrumbs=categoryBreadcrumbs?.length?categoryBreadcrumbs:[
    ...(department?[{path:department,label:categoryLabel(department)}]:[]),
    ...(family?[{path:department?department+'|'+family:'',label:categoryLabel(family)}]:[]),
  ];
  const selectHighlight=(o:CardOffer)=>{setSelectedKey(o.key);if(onExpand&&!expanded)onExpand(p);};
  const dynamicStores=sortedOffers(currentSize.stores);
  const chooseFilter=(field:Facet,value:string)=>{
    const transition=transitionCardFilters(offers,actualFilters,field,value,filterPriority);
    const matches=orderCardOffers(filterCardOffers(offers,transition.filters),cardSort,sort,unit,showOthers);
    if(!matches.length)return;
    const labels=(f:CardFilters)=>fields.filter(k=>f[k]).map(k=>fieldLabel[k]+': '+facetLabel(offers,k,f[k])).join(' · ');
    const cleared=transition.cleared.map(k=>fieldLabel[k]+' ('+facetLabel(offers,k,transition.requested[k])+')').join(', ');
    setFilterNotice(transition.cleared.length?`No offers match ${labels(transition.requested)}. Cleared ${cleared}. Showing ${labels(transition.filters)||'all offers'} instead.`:'');
    setFilters(transition.filters);setFilterPriority([field,...filterPriority.filter(k=>k!==field)]);setHoveredKey(null);
    if(onExpand&&!expanded)onExpand(p);
    if(!matches.some(o=>o.key===current.key))setSelectedKey(matches[0].key);else setSelectedKey(current.key);
  };
  const displayImage=activeStore.image_url||'';
  const storeCount=shown.length;
  const canExpand=shown.length>storeCols*storeRows;
  const scrollHeight=storeRows*rowPixels+Math.max(0,storeRows-1)*6;
  const isDense=storeCount>3||offers.length>4;
  const sameMerchant=new Map<string,number>();
  const merchantChoice=(o:CardOffer)=>JSON.stringify([o.offer.name.toLowerCase(),o.values.brand,o.values.country,o.values.size]);
  for(const o of shown){const key=merchantChoice(o);sameMerchant.set(key,(sameMerchant.get(key)||0)+1);}
  const recentVisibleOffers=shown.filter(s=>storeStockStatus(s.offer).recentIn);
  const isLowestSelected=current.pack.kind==='exact'&&shown.every(s=>s.pack.key===current.pack.key)&&storeStockStatus(activeStore).recentIn&&recentVisibleOffers.length>1&&recentVisibleOffers.every(s=>s.offer.price>=activeStore.price);
  const hasPreferred=offers.some(o=>matchPreferred(o,preferredQuantity,packPattern)&&o.offer.inStock!==false);

  const wishKey = activeStore.id;
  const wished = !!wishKey && wishes.includes(wishKey);
  const setWished = () => { if(wishKey)toggleWish(wishKey); };
  const basketItem = makeBasketItem(activeStore,p.key,p.title,currentVariant,currentSize);

  return (
    <article
      className={`card card--hover gcard ${styles.cardLayout}`}
      style={{
        alignItems: isDense ? 'start' : 'center',
        overflow: 'visible',
        ...(showOthers&&groupMatches?{borderColor:'#86bca5'}:{})
      }}
    >
      <div ref={productColumn} className="gcard__product" style={{ alignItems: isDense ? 'flex-start' : 'center' }}>
        <div className="gcard__media" style={{ display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0, alignItems: 'stretch' }}>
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
            <button type="button" className={'icon-btn gcard__heart' + (wished ? ' icon-btn--on' : '')} aria-label={wished?"Remove from wishlist":"Save to wishlist"} aria-pressed={wished} disabled={!wishKey} onClick={setWished}>
              <HeartIcon size={16} filled={wished} />
            </button>
          </div>
          {breadcrumbs.length>0&&<nav className={styles.categoryPath} aria-label="Product category">
            {breadcrumbs.map((crumb,i)=><span key={i}>
              {i>0&&<span aria-hidden="true">{' > '}</span>}
              {crumb.path?<a href={'/grocery?'+new URLSearchParams({nav:crumb.path}).toString()} onClick={e=>{
                if(!onNavigateCategory||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
                e.preventDefault();
                onNavigateCategory(crumb.path);
              }}>{crumb.label}</a>:crumb.label}
            </span>)}
          </nav>}
        </div>

        <div className="gcard__copy" style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column' }}>
          <div className="row gcard__heading" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <h3 className="gcard__title" style={{ margin: 0 }}>{onExpand?<button type="button" onClick={()=>{if(!expanded)onExpand(p);}} style={{font:"inherit",color:"inherit",background:"none",border:0,padding:0,cursor:"pointer",textAlign:"left"}}>{p.title}</button>:p.title}</h3>
          </div>
          {showOthers&&<span style={{fontSize:11,fontWeight:600,color:groupMatches?'#197451':'var(--faint)',marginTop:5}}>{groupMatches?'Matches filters':'Other result · outside filters'}</span>}
          <div className="gcard__facets" aria-label="Filter retailer offers" style={{display:'grid',gap:9,marginTop:10,minWidth:0}}>
            {fields.map(field=><div key={field} role="group" aria-label={fieldLabel[field]} style={{display:'grid',gap:4,minWidth:0}}>
              <span style={{fontSize:11,fontWeight:600,color:'var(--faint)'}}>{fieldLabel[field]}</span>
              <div className="row" style={{gap:5,flexWrap:'wrap'}}>
                <button type="button" className="variant" aria-pressed={!actualFilters[field]} onClick={()=>chooseFilter(field,'')} style={{fontSize:11,padding:'5px 8px'}}>{allLabel[field]}</button>
                {facetOptions(offers,actualFilters,field).map(o=>{
                  const selected=actualFilters[field]===o.value;
                  const compatible=o.count>0;
                  return <button key={o.value} type="button" className="variant" aria-pressed={selected}
                    aria-label={`${o.label}${compatible?'':' — unavailable with current filters; choose to view alternatives'}`}
                    title={compatible?`${o.count} matching offers`:'No matching offers with the current filters; click to view this option'}
                    onClick={()=>chooseFilter(field,o.value)}
                    style={{fontSize:11,padding:'5px 8px',cursor:'pointer',maxWidth:'100%',whiteSpace:'normal',overflowWrap:'anywhere',
                      ...(!compatible&&!selected?{background:'#F7F1EB',borderColor:'#D7BB9D',color:'#89623E'}:{})}}>
                    {o.label}
                  </button>;
                })}
              </div>
            </div>)}
            {filterNotice&&<div role="status" style={{fontSize:11,color:'#89623E',lineHeight:1.4}}>{filterNotice}</div>}
          </div>

          {preferredQuantity && <div className="muted" style={{fontSize:12,marginTop:6}}>
            {!hasPreferred ? (current.pack.kind==='approx'&&current.pack.min===preferredQuantity.value&&current.pack.unit===preferredQuantity.unit ? `Requested size is available as ${current.pack.label}; actual weight may vary.` : `Requested exact ${formatNormalizedUnit(preferredQuantity.value,preferredQuantity.unit)} is not available in these offers.`) :
            matchPreferred(current,preferredQuantity,packPattern) ? 'Requested pack selected' : `Requested ${formatNormalizedUnit(preferredQuantity.value,preferredQuantity.unit)} · viewing another pack`}
          </div>}
          <div className="row gcard__unit" style={{ marginTop: isDense ? 10 : 12 }}>
            <div className={`info info--violet tip ${styles.unitPrice}`} tabIndex={0}>
              <b style={{ fontVariantNumeric: 'tabular-nums' }}>{readableUnitPrice(current)}</b>
              <span>Unit price</span>
            </div>
          </div>
        </div>
      </div>

      <div ref={priceColumn} className="gcard__price-column" style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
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
        <div style={{fontSize:11,color:"var(--faint)",overflowWrap:"anywhere"}}>{definedAttributes(current,{brand:"",country:"",size:""}).join(" · ")}</div><CardStockLabel store={activeStore}/>
        {(showCheapest||showBestValue)&&<div className={styles.highlights}>
          {showCheapest&&<HighlightTile kind="cheapest" offer={highlights.cheapest} selected={highlights.cheapest?.key===current.key} onSelect={()=>{if(highlights.cheapest)selectHighlight(highlights.cheapest);}}/>}
          {showBestValue&&<HighlightTile kind="best" offer={highlights.best} selected={highlights.best?.key===current.key} onSelect={()=>{if(highlights.best)selectHighlight(highlights.best);}}/>}
        </div>}
      </div>

      <div className={styles.retailers+" gcard__retailers"} style={{minWidth:0,width:'100%'}}>
        <div ref={retailerHeader} className="row" style={{justifyContent:'space-between',gap:5,flexWrap:'wrap',marginBottom:8}}>
          <span style={{fontSize:10,fontWeight:700,letterSpacing:'0.04em',color:'var(--green)'}}>{storeCount===1?'RETAILER OFFER':storeCount+' RETAILER OFFERS'}</span>
          <label className={styles.sort}>Sort by: <select value={cardSort} onChange={e=>{setSelectedKey(current.key);setCardSort(e.target.value as CardSort);setHoveredKey(null);}}>
            <option value="relevance">Relevance</option><option value="brand">Brand</option>
            <option value="price-asc">Price (low to high)</option><option value="price-desc">Price (high to low)</option>
            <option value="unit">Unit price (low to high)</option><option value="country">Country of origin</option>
            <option value="size">Size</option><option value="retailer">Retailer</option>
          </select></label>
        </div>
        <div ref={retailerGrid} className={`gcard__retailer-grid ${styles.retailerGrid} ${!showMore?styles.scrollOffers:''}`} style={{gridTemplateColumns:`repeat(${storeCols}, minmax(0, 1fr))`,gridAutoRows:canExpand&&!showMore?rowPixels:undefined,maxHeight:showMore?undefined:scrollHeight}} aria-label="Retailer offers" tabIndex={canExpand&&!showMore?0:undefined} onScroll={()=>setHoveredKey(null)}>
          {shown.map(o=>{
            const s=o.offer,selected=o.key===current.key,hovered=hoveredKey===o.key,isOut=displayStock(s)===false;
            const matchesFilters=o.offer.catalogOffer?.browse_filter_match===true;
            const attrs=definedAttributes(o,actualFilters);
            const unitPrice=readableUnitPrice(o);
            return <button type="button" key={o.key} className={`store ${selected?'store--selected':''}`}
              aria-pressed={selected} aria-label={[s.name,...attrs,inr(s.price),unitPrice==='—'?'Unit price unavailable':unitPrice,(s.catalogOffer||s.importedOffer)?.flags.includes('preorder')?storeStockStatus(s).label:isOut?'Out of stock':displayStock(s)===true?'In stock':'Stock unknown'].join(', ')}
              title={[s.name,s.listing_title,...attrs,unitPrice==='—'?'Unit price unavailable':unitPrice].join(' · ')} onClick={()=>{setSelectedKey(o.key);if(onExpand&&!expanded)onExpand(p);}}
              onFocus={()=>setHoveredKey(o.key)} onBlur={()=>setHoveredKey(null)}
              onMouseEnter={()=>setHoveredKey(o.key)} onMouseLeave={()=>setHoveredKey(null)}
              style={{position:'relative',minWidth:0,width:'100%',boxSizing:'border-box',overflow:'visible',cursor:'pointer',
                borderRadius:10,padding:'9px 6px',display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:4,
                border:selected?'2px solid var(--violet)':showOthers&&matchesFilters?'1px solid #86bca5':'1px solid var(--divider)',background:isOut?'#f0f0f0':selected?'var(--violet-light, var(--violet-wash))':'#fff',
                opacity:isOut ? .72 : 1,boxShadow:hovered&&!selected?'0 2px 8px rgba(0,0,0,0.06)':undefined}}>
              {hovered&&<span style={{position:'absolute',...(showMore?{bottom:'calc(100% + 6px)'}:{top:2}),left:'50%',transform:'translateX(-50%)',
                background:'#1F1D1A',color:'#fff',fontSize:11,fontWeight:600,padding:'4px 8px',borderRadius:6,
                width:'max-content',maxWidth:'min(260px,70vw)',whiteSpace:'normal',pointerEvents:'none',zIndex:30}}>{unitPrice==='—'?'Unit price unavailable':unitPrice}</span>}
              <span className={styles.retailerName}>
                <RetailerLogo name={s.name}/><span className={styles.retailerNameText}>{s.name}</span>
              </span>
              {attrs.length>0&&<span className={styles.retailerAttr} title={attrs.join(' · ')}>{attrs.join(' · ')}</span>}
              {(sameMerchant.get(merchantChoice(o))||0)>1&&<span className={styles.retailerAttr} title={s.listing_title}>{s.listing_title}</span>}
              <span className="store__price" style={{fontVariantNumeric:'tabular-nums',...(isOut?{textDecoration:'line-through',color:'var(--faint)'}:{})}}>{inr(s.price)}</span>
              <CardStockLabel store={s}/>
              {showOthers&&<span style={{fontSize:10,fontWeight:600,color:matchesFilters?'#197451':'var(--faint)'}}>{matchesFilters?'Matches filters':'Outside filters'}</span>}
            </button>;
          })}

        </div>
      </div>

      <div ref={actionColumn} className="gcard__actions" style={{display:'grid',gap:6,minWidth:0,width:'100%'}}>
        {activeStore.importedOffer?.shared_page&&<small className="muted">Choose the matching variant at the retailer.</small>}
        <div className="row" style={{gap:6,justifyContent:'center',flexWrap:'wrap'}}>
          {activeStore.id&&<OfferHistoryIcon key={`history:${activeStore.id}`} id={activeStore.id}/>}
          <button type="button" className={'icon-btn'+(wished?' icon-btn--on':'')} aria-label={wished?'Remove from saved products':'Save product'} aria-pressed={wished} disabled={!wishKey} title={wished?'Remove from saved products':'Save product'} onClick={setWished}><HeartIcon size={18} filled={wished}/></button>
          {activeStore.id&&<OfferReportButton key={`report:${activeStore.id}`} id={activeStore.id} title={activeStore.listing_title} retailer={activeStore.name}/>}
        </div>
        {currentSize.size_unit!=='unknown'&&<OfferSavings store={activeStore} stores={dynamicStores}/>} 
        <div style={{ display: 'flex', gap: 8, flexWrap:'wrap', marginTop: isDense ? 10 : 12, width: '100%' }}>
          <BasketControl item={basketItem}/><BuyLink store={activeStore}/>
        </div>
        {(canExpand||showMore)&&<button type="button" className={styles.expandOffers} data-offer-expand aria-expanded={showMore} onClick={()=>{setShowMore(v=>!v);setHoveredKey(null);if(showMore&&retailerGrid.current)retailerGrid.current.scrollTop=0;}}>{showMore?'Collapse offers':'Expand offers'} <span aria-hidden="true">{showMore?'⌃':'⌄'}</span></button>}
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

  const wishKey=activeStore.id;
  const wished=!!wishKey&&wishes.includes(wishKey);
  const setWished=()=>{if(wishKey)toggleWish(wishKey);};
  const basketItem=makeBasketItem(activeStore,groupKey||productKey,title,variant,size);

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
          <button type="button" className={'icon-btn gcard__heart' + (wished ? ' icon-btn--on' : '')} aria-label={wished?"Remove from wishlist":"Save to wishlist"} aria-pressed={wished} disabled={!wishKey} onClick={setWished}>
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
          <RecordedStockLabel store={activeStore}/>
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
export function makeBasketItem(store:GroceryStore,groupKey:string,title:string,variant:GroceryVariant,size:GrocerySize):CartItem|null {
 if((store.catalogOffer||store.importedOffer)?.flags.includes('preorder')&&displayStock(store)===false)return null;
 if(store.catalogOffer){return currentOfferItem(store.catalogOffer,1);}
 if(store.importedOffer){const item=offerCartItem(store.importedOffer);return item?{...item,groupKey,productKey:groupKey}:null;}
 if(!uuid(store.id)||!priceFils(store.price))return null;
 return {id:store.id,productId:store.product_id,conceptId:store.concept_id,groupKey,productKey:variant.legacy_key||groupKey,title,variantLabel:variant.variant_label,sizeKey:size.size_unit==='unknown'?'unknown':size.sizeKey,sizeLabel:size.displayLabel||formatNormalizedUnit(size.size_value,size.size_unit),price:Number(store.price),storeName:store.name,storeUrl:safeUrl(store.url),listingTitle:store.listing_title,imageUrl:store.image_url||'',qty:1,inStock:store.inStock,recordedStock:store.reportedStock===undefined?store.inStock:store.reportedStock,lastSeenAt:store.last_seen_at};
}
export function BasketControl({item}:{item:CartItem|null}) {
 const {items,addToCart,updateQty}=useCart();const qty=item?items.find(i=>i.id===item.id)?.qty||0:0;
 return qty>0&&item?<div className="row grocery-quantity-control" style={{flex:1,justifyContent:'space-between',gap:3}}><button className="chip" aria-label="Remove one pack" onClick={()=>updateQty(item.id,-1)}>−</button><b aria-live="polite">{qty}</b><button className="chip" disabled={!item.storeUrl||qty>=1000} aria-label="Add one pack" onClick={()=>addToCart(item)}>+</button></div>:<button className="btn btn--secondary" disabled={!item||!item.storeUrl} onClick={()=>{if(item)addToCart(item);}} style={{flex:1,padding:'8px 0',fontSize:13}}>Add to Cart</button>;
}
export function BuyLink({store}:{store:GroceryStore}){const url=safeUrl(store.url);return url?<a href={url} target="_blank" rel="noopener noreferrer" className="btn btn--primary" style={{flex:1,fontSize:13}}>{(store.catalogOffer||store.importedOffer)?.flags.includes('preorder')&&displayStock(store)!==false?'Preorder':storeStockStatus(store).recentIn?'Buy Now':'View at retailer'}</a>:<button className="btn btn--secondary" disabled style={{flex:1,fontSize:12}}>{store.inStock!==true?'Unavailable':'No retailer link'}</button>;}
function storeStockStatus(store:GroceryStore){const o=store.catalogOffer||store.importedOffer;return stockStatus({stock:o?o.source_stock:store.reportedStock===undefined?store.inStock:store.reportedStock,date:o?o.observed_date:store.observedDate,preorder:o?.flags.includes('preorder'),preorderDelivery12:o?.flags.includes('preorder_delivery_1_2_days')});}
function RecordedStockLabel({store}:{store:GroceryStore}){const status=storeStockStatus(store);return <div style={{fontSize:11,fontWeight:600,color:status.tone==='in'?'var(--green)':status.tone==='out'?'#B42318':'#787574'}}>{status.label}</div>;}
function OfferFreshness({store}:{store:GroceryStore}){const o=store.importedOffer;return <div className="muted" style={{fontSize:11}}>{o?.observed_date||store.observedDate?`Last recorded: ${o?.observed_date||store.observedDate}`:'Observation date unverified'}. Confirm current price and availability.{o?.shared_page&&<div>Choose the matching variant at the retailer.</div>}{store.id&&<PriceHistoryButton id={store.id}/>}</div>;}

function OfferSavings({store,stores}:{store:GroceryStore;stores:GroceryStore[]}){
 if(!store.product_id||store.inStock!==true||!priceFils(store.price))return null;
 const matches=stores.filter(o=>o.product_id===store.product_id&&o.inStock===true&&priceFils(o.price)&&o.origin===store.origin&&o.variety===store.variety&&o.is_organic===store.is_organic&&o.listing_title.trim().toLowerCase()===store.listing_title.trim().toLowerCase());
 if(new Set(matches.map(o=>o.name)).size<2)return null;
 const prices=matches.map(o=>Number(o.price));const diff=Math.max(...prices)-Math.min(...prices);if(diff<=0)return null;
 return <small style={{fontSize:11,color:'var(--green)'}}>Same listed pack: {inr(diff)} price spread</small>;
}
