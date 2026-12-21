'use client';

import { useCart } from './Cart';
import { HeartIcon } from './Icons';
import { VendorImage } from './VendorImage';
import { BasketControl, BuyLink, CardStockLabel, makeBasketItem, readableUnitPrice, RetailerLogo, type PostgresGroceryProduct } from './GroceryCard';
import { definedAttributes, displayStock } from '@/lib/grocery/card-display';
import { allFilters, type CardOffer } from '@/lib/grocery/card-facets';
import { inr } from '@/utils/format';
import { OfferHistoryIcon } from './OfferHistory';
import { OfferReportButton } from './OfferReportButton';
import styles from './GroceryOfferTile.module.css';

export function offerComparisonHref(group:string,id?:string){
  return '/grocery?'+new URLSearchParams({type:group,expand:group,stock:'0',...(id?{listing:id}:{})});
}

export function GroceryOfferTile({product, row, showOthers=false, cheapest=false, bestValue=false, savedKey, legacySave=false}:{
  product:PostgresGroceryProduct; row:CardOffer;showOthers?:boolean;cheapest?:boolean;bestValue?:boolean;savedKey?:string;legacySave?:boolean;
}){
  const {wishes,toggleWish,rememberProduct}=useCart();
  const store=row.offer, id=store.id, wishKey=savedKey||id;
  const saved=!!wishKey&&wishes.includes(wishKey);
  const matches=store.catalogOffer?.browse_filter_match===true;
  const out=displayStock(store)===false;
  const attrs=definedAttributes(row,allFilters);
  const item=makeBasketItem(store,product.key,product.title,row.variant,row.size);
  const href=offerComparisonHref(product.key,id);
  const unit=readableUnitPrice(row);
  return <article className={`card grocery-offer-tile ${styles.tile} ${out?styles.out:''} ${showOthers&&matches?styles.match:''}`}>
    <div className={styles.picture+" grocery-offer-picture"}>
      <a href={href} onClick={()=>rememberProduct(product.key)} aria-label={`Compare ${store.listing_title}`}>
        <VendorImage src={store.image_url} alt={store.listing_title||product.title} style={{width:'100%',height:'100%',objectFit:'contain'}}/>
      </a>
      <button type="button" className={'icon-btn '+styles.heart+(saved?' icon-btn--on':'')} disabled={!wishKey} aria-label={saved?'Remove from saved products':'Save product'} aria-pressed={saved} onClick={()=>{if(wishKey)toggleWish(wishKey);}}><HeartIcon size={18} filled={saved}/></button>
    </div>
    <div className={styles.badges}>
      {cheapest&&<small className={styles.cheapest}>Cheapest</small>}
      {bestValue&&<small className={styles.best}>Best value</small>}
      {legacySave&&<small className="muted">Saved comparison group</small>}
      {showOthers&&<small className={matches?styles.cheapest:'muted'}>{matches?'Matches filters':'Outside filters'}</small>}
    </div>
    <a className={styles.title} href={href} onClick={()=>rememberProduct(product.key)} title={store.listing_title||product.title}>{store.listing_title||product.title}</a>
    <div className={styles.retailer}><RetailerLogo name={store.name}/><span title={store.name}>{store.name}</span></div>
    <div className={styles.attributes}>{attrs.join(' · ')}</div>
    <strong className={styles.price}>{inr(store.price)}</strong>
    {unit!=='—'&&<small className={styles.unit}>{unit}</small>}
    <CardStockLabel store={store}/>
    <div className={styles.actions+" grocery-offer-actions"}>
      {id&&<div className={styles.icons+" grocery-offer-icons"}><OfferHistoryIcon id={id}/><OfferReportButton id={id} title={store.listing_title} retailer={store.name}/></div>}
      <BasketControl item={item}/>
      <BuyLink store={store}/>
    </div>
  </article>;
}
