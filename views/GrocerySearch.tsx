'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useNavigationLoading } from '@/components/NavigationLoading';
import { ResultsSkeleton, OfferTileSkeleton, PendingRows, SkeletonBlock, ProgressBar } from '@/components/LoadingUI';
import {filterOverrides,filterParamKeys,hasRelaxableFilters,type FilterParam} from '@/lib/grocery/filter-state';
import filterStyles from './GrocerySearch.module.css';
import {filterValues,isMultiFilterKey} from '@/lib/grocery/filter-values';
import MultiFacetSelect from '@/components/MultiFacetSelect';
import { GroceryCard, RetailerLogo, type PostgresGroceryProduct } from '@/components/GroceryCard';
import { OfferHistoryDialog } from '@/components/OfferHistory';
import { GroceryOfferTile, offerComparisonHref } from '@/components/GroceryOfferTile';
import { cardOffers } from '@/lib/grocery/card-facets';
import { cardHighlights, orderCardOffers } from '@/lib/grocery/card-display';
import { VendorImage } from '@/components/VendorImage';
import { Modal } from '@/components/Modal';
import { ChevronRight, ListIcon, PinIcon, UploadIcon, CheckIcon, CloseIcon } from '@/components/Icons';
import GroceryNavigation from '@/components/GroceryNavigation';
import GroceryRelatedProducts from '@/components/GroceryRelatedProducts';

import type {
  BrowseNode
} from '@/lib/grocery/navigation';

import { useCart } from '@/components/Cart';
import { processSmartList, extractTextFromImage, optimizeBasket } from '../actions';
import SearchBar from '@/components/SearchBar';
import { formatNormalizedUnit, inr } from '@/utils/format';
import { addItems, subtotal, cartUnitPrice, type CartItem, type Plan } from '@/lib/grocery/basket';
import type {ListMismatch} from '@/lib/grocery/list-fulfillment';
import { shoppingPlanSummary } from '@/lib/grocery/cart-plan';
import {PlanReview,planCaveat} from '@/components/PlanReview';
import { pageNumbers } from '@/lib/grocery/pagination';

type Sort = 'relevance' | 'price' | 'unit';

const SAMPLE_LIST = 'coconut 100g\napple 300g\nwatermelon 2kg\ncoriander 100g\n1 dozen eggs\nAmul butter 500g';
export default function GrocerySearch({
  navigation,
  activeNavigation: initialNavigation,
  groupPaths = {},
  navigationError = '',
  searchResults,
  searchError = '',
  relatedFamily = ''
}: {
  navigation: BrowseNode[];
  activeNavigation: string;
  groupPaths?: Record<string,string>;
  navigationError?: string;

  searchResults?: {
    interpreted: any;
    sections: any[];
    facets: any;
    navigation_matches?: unknown;
    total?: number;
    offer_total?: number;
    next_cursor?: number | null;
  };

  searchError?: string;
  relatedFamily?: string;
}) {
  const params = useSearchParams();
  const router = useNavigationLoading();

  const { items:cartItems,addMany, setCartOpen, wishes,toggleWish,recent,rememberProduct } = useCart();

  const q = (params.get('q') ?? '').toLowerCase();
  const isExactSearch = params.get('exact') === '1';
  const [expandKey,setExpandKey] = useState((params.get('expand') ?? '').toLowerCase());
  useEffect(()=>setExpandKey((params.get('expand')??'').toLowerCase()),[params]);

  const activeNavigation=initialNavigation;
  const sidebarPath=(expandKey&&groupPaths[expandKey])||initialNavigation;
  const activeNavLabel=navigation.find(node=>node.id===activeNavigation)?.label;

  const [searchQuery, setSearchQuery] = useState(params.get('q') || '');
  const [activeBrand, setActiveBrand] = useState('All');
  const [showCheapest,setShowCheapest]=useState(false);
  const [showBestValue,setShowBestValue]=useState(false);
  const [activeType, setActiveType] = useState('All');
  const [sort, setSort] = useState<Sort>(q ? 'relevance' : 'price');
  const [modal, setModal] = useState<'list' | 'location' | 'summary' | null>(null);

  const [text, setText] = useState('');
  const [isProcessingList, setIsProcessingList] = useState(false);
  const [isExtractingText, setIsExtractingText] = useState(false);
  const [listSummary, setListSummary] = useState<any[]>([]);
  const [listFlex,setListFlex]=useState(true),[listExcess,setListExcess]=useState(false),[listSingle,setListSingle]=useState(false),[listSplit,setListSplit]=useState(false),[listBrandSub,setListBrandSub]=useState(true),[listUnconfirmed,setListUnconfirmed]=useState(true),[listMilkFallback,setListMilkFallback]=useState(false),[listPreorders,setListPreorders]=useState(false),[listFee,setListFee]=useState('');
  const [listPlans,setListPlans]=useState<Plan[]>([]),[listPlan,setListPlan]=useState<Plan|null>(null),[listOptimizing,setListOptimizing]=useState(false);
  const listOptRevision=useRef(0);
  const resetListOptimization=()=>{listOptRevision.current++;setListMilkFallback(false);setListPlans([]);setListPlan(null);setListOptimizing(false);};
  useEffect(()=>{resetListOptimization();},[listSummary,listFlex,listExcess,listSingle,listSplit,listBrandSub,listUnconfirmed,listPreorders,listFee]);

  const [mobileCategoriesOpen,setMobileCategoriesOpen]=useState(false);
  const mobileFilterButtonRef=useRef<HTMLButtonElement>(null);
  const [filterError,setFilterError]=useState('');
  const [filtersPastViewport,setFiltersPastViewport]=useState(false);
  const [filterDrawerOpen,setFilterDrawerOpen]=useState(false);
  const [filterExpanded,setFilterExpanded]=useState(false);
  const inlineFiltersRef=useRef<HTMLDivElement>(null);
  const drawerRef=useRef<HTMLDialogElement>(null);
  const filterButtonRef=useRef<HTMLButtonElement>(null);

  useEffect(()=>{
    const section=inlineFiltersRef.current;
    if(!section)return;
    const measure=()=>{
      const headerBottom=document.querySelector('header.header')?.getBoundingClientRect().bottom??68;
      setFiltersPastViewport(section.getBoundingClientRect().bottom<=Math.max(0,headerBottom));
    };
    measure();
    window.addEventListener('scroll',measure,{passive:true});
    window.addEventListener('resize',measure);
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(measure):null;
    observer?.observe(section);
    return ()=>{window.removeEventListener('scroll',measure);window.removeEventListener('resize',measure);observer?.disconnect();};
  },[searchResults]);
  useEffect(()=>{
    if(!filterDrawerOpen)return;
    const dialog=drawerRef.current;
    if(!dialog)return;
    const overflow=document.body.style.overflow;
    if(!dialog.open)dialog.showModal();
    document.body.style.overflow='hidden';
    return ()=>{
      if(dialog.open)dialog.close();
      document.body.style.overflow=overflow;
      const button=filterButtonRef.current;
      if(button?.isConnected)button.focus({preventScroll:true});
      else if(mobileFilterButtonRef.current?.getClientRects().length)mobileFilterButtonRef.current.focus({preventScroll:true});
      else inlineFiltersRef.current?.focus({preventScroll:true});
    };
  },[filterDrawerOpen]);
  const [listError,setListError]=useState('');
  const [showWishlist,setShowWishlist]=useState(false);
  const [gridView,setGridView]=useState(false);
  const {setGroceryGrid}=router;
  useEffect(()=>{setGroceryGrid(gridView);},[gridView,setGroceryGrid]);
  const [savedCards,setSavedCards]=useState<Record<string,{product:PostgresGroceryProduct;legacy:boolean}|null>>({});
  const [savedLoading,setSavedLoading]=useState(false);
  const [savedError,setSavedError]=useState(false);
  const [savedRetry,setSavedRetry]=useState(0);
  const home=!q&&!activeNavigation;
  const savedIds=JSON.stringify([...new Set([...(showWishlist?wishes:[]),...(home?recent:[])])]);
  useEffect(()=>{
    const ids=JSON.parse(savedIds) as string[];
    if(!ids.length){setSavedLoading(false);setSavedError(false);return;}
    const controller=new AbortController();
    setSavedLoading(true);setSavedError(false);
    const load=async()=>{
      try{
        for(let i=0;i<ids.length;i+=40){
          const r=await fetch('/api/grocery/saved-products',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids:ids.slice(i,i+40)}),signal:controller.signal});
          if(!r.ok)throw Error('Saved products unavailable');
          const data=await r.json();
          if(!controller.signal.aborted)setSavedCards(prev=>({...prev,...data}));
        }
      }catch{if(!controller.signal.aborted)setSavedError(true);}
      finally{if(!controller.signal.aborted)setSavedLoading(false);}
    };
    void load();
    return ()=>controller.abort();
  },[savedIds,savedRetry]);
  const renderViewToggle=()=> <button type="button" className={filterStyles.viewToggle} aria-pressed={gridView} aria-label={gridView?'Grid view active. Switch to card view':'Card view active. Switch to grid view'} title={gridView?'Switch to card view':'Switch to grid view'} onClick={()=>setGridView(v=>!v)}>
    {gridView?<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>:<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/></svg>}
    <span>{gridView?'Grid':'Cards'}</span>
  </button>;
  const directOffer=params.get('offer');
  const listRequest=useRef(0);
  const closeList=()=>{resetListOptimization();listRequest.current++;setIsProcessingList(false);setIsExtractingText(false);setModal(null);};

  const [address, setAddress] = useState('Abu Dhabi');
  useEffect(()=>{try{const saved=localStorage.getItem('bazariyaa_emirate');if(saved&&['Abu Dhabi','Dubai','Sharjah','Ajman','Ras Al Khaimah','Fujairah','Umm Al Quwain'].includes(saved))setAddress(saved);}catch{}},[]);

  const gridTopRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSearchQuery(params.get('q') || '');
    setActiveBrand(filterValues(searchResults?.interpreted?.filters?.brand).join(' / ')||'All');
    setActiveType(String(searchResults?.interpreted?.filters?.type||'All'));
    setSort((searchResults?.interpreted?.filters?.sort as Sort) || (params.get('sort') as Sort) || (params.get('q') ? 'relevance' : 'price'));
    listRequest.current++;setIsProcessingList(false);setIsExtractingText(false);setModal(params.get('list') ? 'list' : null);
  }, [params]);

  const updateUrl = (updates: Record<string, string | string[] | null>, options?: { scroll?: boolean }) => {
    const p = new URLSearchParams(params.toString());
    if ('q' in updates && !('prefix' in updates)) p.delete('prefix');
    if (!('offset' in updates) && Object.keys(updates).some(k => k !== 'expand')) p.delete('offset');
    const overrides=new Set(filterOverrides(p.get('overrides')||''));
    Object.keys(updates).forEach(k=>{if(Object.hasOwn(filterParamKeys,k))overrides.add(k as FilterParam);});
    if(overrides.size)p.set('overrides',[...overrides].join(','));
    Object.entries(updates).forEach(([k, v]) => {
      p.delete(k);
      if(Array.isArray(v)){for(const item of filterValues(v))p.append(k,item);}
      else if(v&&v!=='All')p.set(k,v);
    });
    router.push(`/grocery?${p.toString()}`, { scroll: options?.scroll ?? !Object.keys(updates).some(k=>Object.hasOwn(filterParamKeys,k)) });
  };

  const navigateCategory = (path: string) => {
  setExpandKey('');
  setMobileCategoriesOpen(false);

  if (!path) {
    router.push('/grocery', {
      scroll: false
    });

    return;
  }

  const next = new URLSearchParams();

  next.set('nav', path);

  router.push(
    `/grocery?${next.toString()}`,
    {
      scroll: false
    }
  );
};

  const handleExpandProduct = (p: PostgresGroceryProduct) => {
    rememberProduct(p.key);
    setExpandKey(prev=>prev===p.key.toLowerCase()?'':p.key.toLowerCase());
  };

  const sections = searchResults?.sections || [];
  const requestedListing=params.get('listing');
  useEffect(()=>{if(requestedListing){const match=sections.find((s:any)=>s.variants?.some((v:any)=>v.sizes?.some((z:any)=>z.stores?.some((o:any)=>o.id===requestedListing))));if(match)rememberProduct(match.key);}},[requestedListing,searchResults]);
  const facets = searchResults?.facets || {};
  const types = facets.type || [];

  const activeCorrectedQuery = !isExactSearch ? searchResults?.interpreted?.corrected_query : null;
  const activeFuzzyFrom = activeCorrectedQuery ? q : null;
  const products = sections;
  const offset = Math.floor(Math.min(100000,Math.max(0, Number.parseInt(params.get('offset') || '0', 10) || 0))/50)*50;
  const total = searchResults?.total ?? products.length;
  const effective=searchResults?.interpreted?.filters||{};
  const selectedUnit=String(effective.unit||'');
  const filterValue=(key:string)=>String(effective[key]??'');
  const organic=effective.organic===true||effective.organic_required===true;
  const stock=effective.available_only!==false;
  const selectedForm=String(effective.form||effective.required_form||'');
  const preferredQuantity=searchResults?.interpreted?.quantity;
  const packPattern=searchResults?.interpreted?.pack_pattern;
  const canShowOthers=hasRelaxableFilters(effective);
  const showOthers=canShowOthers&&effective.show_others===true;
  const currentPage=Math.floor(offset/50)+1;
  const pageCount=Math.max(1,Math.ceil(total/50));
  const [pageEntry,setPageEntry]=useState(String(currentPage));
  useEffect(()=>setPageEntry(String(currentPage)),[currentPage]);
  const goToPage=(n:number)=>{if(Number.isInteger(n)&&n>=1&&n<=pageCount&&n!==currentPage)updateUrl({offset:String((n-1)*50),expand:null});};

  const expandedSection = useMemo(() => {
    if (!expandKey) return null;
    return (
      sections.find((s: any) => String(s.key || '').toLowerCase() === expandKey) ||
      sections.find((s: any) => String(s.title || '').toLowerCase() === expandKey) ||
      null
    );
  }, [expandKey, sections]);

  const submitList = async (t: string) => {
    if (!t.trim()||isProcessingList) return;
    const token=++listRequest.current;committed.current=false;setIsProcessingList(true);setListError('');setListSummary([]);
    try {
      const res = await processSmartList(t);
      if(token!==listRequest.current)return;
      if(res.summary){setListSummary(res.summary);setModal('summary');}
      else setListError(res.error||'Unable to process list.');
    } catch {if(token===listRequest.current)setListError('Unable to process list. Please retry.');}
    finally {if(token===listRequest.current)setIsProcessingList(false);}
  };
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file=e.target.files?.[0];e.target.value='';if(!file||isExtractingText||isProcessingList)return;
    const token=++listRequest.current;setListError('');setIsExtractingText(true);
    try {
      if(file.size>2*1024*1024)throw new Error('Upload a file no larger than 2 MB.');
      let extracted='';
      if(file.type==='text/plain'||file.name.toLowerCase().endsWith('.txt'))extracted=await file.text();
      else if(['image/jpeg','image/png','image/webp'].includes(file.type)){
        const base64=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('Unable to read image.'));reader.readAsDataURL(file);});
        const res=await extractTextFromImage(base64);if(!res.text)throw new Error(res.error||'Unable to read image.');extracted=res.text;
      } else throw new Error('Choose a text, JPEG, PNG or WebP file.');
      if(token===listRequest.current)setText(prev=>(prev?prev+'\n'+extracted:extracted).slice(0,10000));
    }catch(err){if(token===listRequest.current)setListError(err instanceof Error?err.message:'Upload failed.');}
    finally{if(token===listRequest.current)setIsExtractingText(false);}
  };
  const originalListItems:CartItem[]=listSummary.flatMap(item=>item.items||[]);
  const normalizedListItems=addItems([],originalListItems);
  const validListTotals=normalizedListItems.reduce((n,i)=>n+i.qty,0)===originalListItems.reduce((n,i)=>n+i.qty,0);
  const listEstimate=listFee.trim()===''?null:Number(listFee);
  const selectedListSummary=listPlan&&validListTotals?shoppingPlanSummary(listPlan,normalizedListItems,listEstimate):null;
  const stagedItems:CartItem[]=selectedListSummary?.rows||originalListItems;
  async function optimizeList(fatOverride=false){
    if(!validListTotals){setListError('List exceeds basket limits.');return;}
    if(listEstimate!==null&&(!Number.isFinite(listEstimate)||listEstimate<0||listEstimate>1000)){setListError('Enter a delivery estimate from AED 0 to 1,000.');return;}
    const token=++listOptRevision.current;setListOptimizing(true);setListMilkFallback(false);setListError('');setListPlans([]);setListPlan(null);
    try{const r=await optimizeBasket(normalizedListItems,{flexiblePacks:listFlex,allowExcess:listFlex&&listExcess,singleRetailer:listSingle,splitRequirement:!listSingle&&listSplit,allowBrandSubstitution:listBrandSub,shoppingIntent:true,allowUnconfirmed:listUnconfirmed,allowPreorders:listPreorders,allowFatChange:fatOverride,deliveryEstimate:listEstimate});if(token!==listOptRevision.current)return;setListMilkFallback(r.diagnostics?.canTryFatChange===true);if(r.error||!r.options?.length){setListError(r.error||'No verified plan satisfies these preferences.');return;}setListPlans(r.options);}
    catch{if(token===listOptRevision.current)setListError('Unable to optimize list. Your choices are unchanged.');}
    finally{if(token===listOptRevision.current)setListOptimizing(false);}
  }

  const unresolved=listSummary.filter(item=>item.choices?.length).length;
  const committed=useRef(false);
  const commitList=()=>{if(committed.current||!stagedItems.length||unresolved)return;if(listPlan&&planCaveat(listPlan)&&!window.confirm('Accept the reviewed substitutions and unconfirmed offers? Confirm price, stock and quantity at the retailer.'))return;const next=addItems(cartItems,stagedItems);if(next.reduce((n,i)=>n+i.qty,0)!==cartItems.concat(stagedItems).reduce((n,i)=>n+i.qty,0)){setListError('Basket limit reached. Reduce quantities or split the list. Nothing was added.');return;}committed.current=true;addMany(stagedItems);setListSummary([]);setText('');setModal(null);setCartOpen(true);};


  const renderSort=()=> (<label className="row" style={{ fontSize: 13 }}><span className="muted">Sort</span>
              <select className="chip" value={sort} onChange={e => { setSort(e.target.value as Sort); updateUrl({ sort: e.target.value }); }}>
                <option value="relevance">Relevance</option>
                <option value="price">Lowest price</option>
                <option value="unit">Lowest unit price</option>
              </select>
            </label>);
  const renderFilterControls=(inDrawer=false)=> (<div className={`${filterStyles.controls} ${inDrawer?filterStyles.drawerControls:''}`}>
            {([
              ['brand','Brand'],['retailer','Retailer'],['category','Category'],
              ['form','Form'],['origin','Origin']
            ] as const).map(([key,label])=>{
              const options=facets[key]||[];
              const selected=key==='form'?selectedForm:key==='category'?filterValue(key).toLowerCase():filterValue(key);
              const optionLabel=(v:any)=>key==='category'?(navigation.find(n=>!n.parent&&n.id.toLowerCase()===String(v.value).toLowerCase())?.label||String(v.label||v.value).replace(/(^|[ -])\p{L}/gu,c=>c.toUpperCase())):v.label||v.value;
              if(isMultiFilterKey(key))return <div className={filterStyles.facet} key={key}>
                <span>{label}</span><MultiFacetSelect key={key} label={label} selected={filterValues(effective[key])} options={options.map((v:any)=>({value:String(v.value),label:String(optionLabel(v)),count:Number(v.count)}))} onApply={values=>updateUrl({[key]:values,expand:null})}/>
              </div>;
              return <label className={filterStyles.facet} key={key}><span>{label}</span><select className="chip" value={selected} onChange={e=>updateUrl({[key]:e.target.value||null,expand:null})}>
                <option value="">All</option>
                {selected&&!options.some((v:any)=>v.value===selected)&&<option value={selected}>{selected} (0)</option>}
                {options.map((v:any)=><option key={v.value} value={v.value}>{optionLabel(v)} ({v.count})</option>)}
              </select></label>;
            })}
            <form key={`price-range:${filterValue('min_price')}:${filterValue('max_price')}`} className={`row ${filterStyles.rangeForm}`} style={{gap:4}} onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget);const min=String(data.get('min')||''),max=String(data.get('max')||'');if(min&&max&&Number(min)>Number(max)){setFilterError('Minimum price must not exceed maximum price.');return;}setFilterError('');updateUrl({min:min||null,max:max||null,expand:null});}}>
              <label>Price AED <input name="min" type="number" min="0" step="0.01" placeholder="Min" defaultValue={filterValue('min_price')} style={{width:70}}/></label>
              <input name="max" type="number" min="0" step="0.01" placeholder="Max" aria-label="Maximum price" defaultValue={filterValue('max_price')} style={{width:70}}/>
              <button className="chip" type="submit">Apply</button>
            </form>
            <label className={filterStyles.check}><input type="checkbox" checked={organic} onChange={e=>updateUrl({organic:e.target.checked?'1':'0',expand:null})}/> Organic only</label>
            <label className={filterStyles.check} title="Includes reported in-stock offers and offers with unknown stock; excludes reported out of stock"><input type="checkbox" checked={stock} onChange={e=>updateUrl({stock:e.target.checked?'1':'0',expand:null})}/> In stock only</label>
            <label className={filterStyles.check}><input type="checkbox" checked={showCheapest} onChange={e=>setShowCheapest(e.target.checked)}/> Show cheapest</label>
            <label className={filterStyles.check}><input type="checkbox" checked={showBestValue} onChange={e=>setShowBestValue(e.target.checked)}/> Show best value</label>
            {canShowOthers&&<label className={filterStyles.check}><input type="checkbox" checked={showOthers} onChange={e=>updateUrl({others:e.target.checked?'1':null,expand:null})}/> Show others</label>}
            <button className="chip" onClick={()=>{setFilterError('');updateUrl({brand:null,form:null,type:null,retailer:null,origin:null,variety:null,unit:null,min:null,max:null,organic:null,stock:'1',category:null,qmin:null,qmax:null,qunit:null,preferred:null,punit:null,phrase:null,others:null,expand:null,listing:null});}}>Reset filters</button>
            {filterError&&<span role="alert" style={{color:'var(--red)'}}>{filterError}</span>}
          </div>);


  return (
    <div className="container container--wide grocery-page">
      <section className="gs-hero">
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span className="deliver">
              <PinIcon size={15} color="var(--violet)" />
              <span className="muted">Shopping in</span>
              <b>{address}</b>
              <a href="#" onClick={(e) => { e.preventDefault(); setModal('location'); }}>Change</a>
            </span>
          </div>

          <div className="eyebrow" style={{ marginTop: 32 }}>Grocery price comparison</div>
          <h1 className="h1" style={{ fontSize: 'clamp(30px, 4vw, 40px)', marginTop: 10 }}>Find the best grocery prices without checking every store.</h1>
          <p className="lead" style={{ marginTop: 14, fontSize: 17 }}>Search an item, or drop your entire list — we compare it across multiple UAE retailers. Prices are last recorded; confirm current price, stock and delivery at each retailer.</p>

          <div style={{ marginTop: 28, maxWidth: 760 }}>
            <SearchBar
              variant="grocery"
              size="md"
              initialValue={searchQuery}
              placeholder="Search groceries, brands or products…"
            />
          </div>

          <div className="row grocery-list-shortcut" style={{ marginTop: 16, fontSize: 20 }}>
            <span className="muted" style={{ fontWeight: 500 }}>Have a grocery list?</span>
            <button type="button" className="chip" onClick={() => setModal('list')}><ListIcon size={18} color="var(--violet)" />Add List</button>
          </div>
        </div>
        <div className="gs-hero__banner"><img src="/assets/grocery/hero-banner.png" alt="Happy shopper next to Bazariyaa review badges" /></div>
      </section>

      <div className={filterStyles.homeLinks+" grocery-home-links"}>
        <button className={filterStyles.savedButton} type="button" aria-expanded={showWishlist} onClick={()=>setShowWishlist(v=>!v)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/></svg>
          Saved products <b>{wishes.length}</b>
        </button>
        {home&&navigation.filter(n=>!n.parent&&n.count>0).map(n=><button key={n.id} className="chip" onClick={()=>navigateCategory(n.id)}>{n.icon} {n.label}</button>)}
      </div>
      {showWishlist&&<section className={`card ${filterStyles.savedSection}`}>
        <b>Saved products</b>
        {!wishes.length&&<p className="muted">Tap a heart on any grocery card to save it.</p>}
        {savedLoading&&<><ProgressBar/><span role="status" className="muted">Loading saved products…</span></>}
        {savedError&&<p role="alert">Could not load all saved products. <button className="chip" onClick={()=>setSavedRetry(v=>v+1)}>Retry</button></p>}
        <div className={filterStyles.offerGrid}>{wishes.map(key=>{
          const entry=savedCards[key];
          const row=entry&&cardOffers(entry.product.variants)[0];
          return entry&&row?<GroceryOfferTile key={key} product={entry.product} row={row} savedKey={key} legacySave={entry.legacy}/>:savedLoading&&entry===undefined?<OfferTileSkeleton key={key}/>:<div key={key} className="card" style={{padding:12}}><p className="muted">{entry===null?'Saved offer no longer listed':savedLoading?'Loading…':'Saved offer not loaded'}</p><button className="chip" onClick={()=>toggleWish(key)}>Remove</button></div>;
        })}</div>
      </section>}
      {home&&recent.length>0&&<section aria-label="Recently viewed" className={filterStyles.homeSection}>
        <b>Recently compared</b>
        <div className={`scroll-x ${filterStyles.recentRow}`}>{recent.map(key=>{
          const entry=savedCards[key],row=entry&&cardOffers(entry.product.variants)[0];
          return entry&&row?<a key={key} className={filterStyles.recentTile} href={offerComparisonHref(entry.product.key,row.offer.id)}>
            <VendorImage src={row.offer.image_url} alt={entry.product.title} style={{width:38,height:38,objectFit:'contain',flexShrink:0}}/><span>{entry.product.title}</span>
          </a>:savedLoading&&entry===undefined?<div key={key} className={filterStyles.recentTile}><SkeletonBlock width={38} height={38}/><SkeletonBlock width={90}/></div>:<span key={key} className="chip">{entry===null?'No longer listed':savedLoading?'Loading…':'Recently compared product'}</span>;
        })}</div>
        {savedError&&!showWishlist&&<button className="chip" onClick={()=>setSavedRetry(v=>v+1)}>Retry loading recently compared</button>}
      </section>}
      {home&&(facets.retailer||[]).length>0&&<section aria-label="Browse retailers" className={filterStyles.homeSection}><b>Browse by retailer</b><div className={`scroll-x ${filterStyles.recentRow}`}>{facets.retailer.map((r:any)=><button key={r.value} className={`chip ${filterStyles.retailerChip}`} onClick={()=>updateUrl({retailer:r.value,expand:null,listing:null})}><RetailerLogo name={String(r.value)}/>{r.label||r.value}</button>)}</div></section>}
      <div className="gs-layout">
        <div className="grocery-category-shell">
          <button type="button" className="grocery-mobile-category-trigger" aria-expanded={mobileCategoriesOpen} aria-controls="grocery-category-panel" onClick={()=>setMobileCategoriesOpen(v=>!v)}>
            <span><b>Categories</b><small>{navigation.find(node=>node.id===sidebarPath)?.label||activeNavLabel||'All groceries'}</small></span>
            <span className="grocery-mobile-chevron"><ChevronRight size={18}/></span>
          </button>
          <div id="grocery-category-panel" className="grocery-category-panel" data-mobile-open={mobileCategoriesOpen}>
        {navigationError ? (
  <aside className="gs-side">
    <p className="muted">
      {navigationError}
    </p>

    <button
      type="button"
      className="chip"
      onClick={() => router.refresh()}
    >
      Retry
    </button>
  </aside>
) : (
  <GroceryNavigation
    nodes={navigation}
    activePath={sidebarPath}
    matchedPaths={searchResults?.navigation_matches}
    onNavigate={navigateCategory}
  />
)}
          </div>
        </div>

        <div className="grocery-results" style={{ minWidth: 0 }}>
          <div ref={inlineFiltersRef} tabIndex={-1} className={filterStyles.inlineFilters}>

          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 18 }}>
            <div>
              <h2 className="h3" style={{ fontSize: 22 }}>
                {searchResults?.interpreted?.query
  ? `Results for “${searchResults.interpreted.query}”`
  : activeNavLabel ||
    params.get('category') ||
    'All groceries'}
                {activeType !== 'All' && <span style={{ color: 'var(--violet)' }}> · {types.find((t:any)=>t.value===activeType)?.label || activeType}</span>}
                {activeBrand !== 'All' && <span className="faint"> · {activeBrand}</span>}
              </h2>
              <div className="muted" style={{ fontSize: 13 }}>Showing {products.length ? offset+1 : 0}–{offset+products.length} of {total} {gridView?'product groups':'results'}</div>
            </div>
            {renderSort()}
          </div>

          <p className="muted" style={{fontSize:12}}>{total.toLocaleString()} product groups · {(searchResults?.offer_total??total).toLocaleString()} retailer offers. Choose a pack and retailer to compare recorded prices.</p>
          <div className={filterStyles.filterAndView}>
          <button type="button" ref={mobileFilterButtonRef} className="grocery-mobile-filter-trigger" aria-haspopup="dialog" aria-expanded={filterDrawerOpen} onClick={()=>setFilterDrawerOpen(true)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2" fill="white"/><circle cx="15" cy="12" r="2" fill="white"/><circle cx="10" cy="18" r="2" fill="white"/></svg>
            <span>Filters{canShowOthers&&<small> · Applied</small>}</span>
          </button>
          <div className={filterStyles.inlineCard+" grocery-desktop-filters"}>
            <button type="button" className={filterStyles.filterToggle} aria-expanded={filterExpanded} aria-controls="grocery-inline-filter-controls" onClick={()=>setFilterExpanded(v=>!v)}>
              <span>Filters{canShowOthers&&<small className={filterStyles.appliedMark}> · Applied</small>}</span>
              <span className={filterStyles.filterArrow} data-open={filterExpanded}><ChevronRight size={18}/></span>
            </button>
            <div id="grocery-inline-filter-controls" hidden={!filterExpanded}>{filterExpanded&&renderFilterControls()}</div>
          </div>
          {renderViewToggle()}
          </div>
          </div>
          {sort==='unit' &&!selectedUnit&&<p className="muted">Search with a unit such as “per kg”, “per litre” or “per piece” to compare like unit prices. Until then results use relevance order.</p>}
          {searchError && <div role="alert" className="card" style={{padding:16}}>{searchError} <button className="chip" onClick={()=>router.refresh()}>Retry</button></div>}
          {searchResults?.interpreted?.partial_match && <p className="muted" style={{fontSize:13,marginBottom:12}}>
            No full match. Showing the closest products matching {searchResults.interpreted.partial_match.matched} of {searchResults.interpreted.partial_match.total} search words.
          </p>}
          {activeCorrectedQuery && activeFuzzyFrom && (
            <div style={{ marginBottom: 16, fontSize: 13.5, lineHeight: 1.6 }}>
              <div>
                <span className="muted">Showing results for </span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery(activeCorrectedQuery);
                    updateUrl({ q: activeCorrectedQuery, expand: null, exact: null, sort: 'relevance' });
                  }}
                  style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--violet)', fontWeight: 700, fontSize: 'inherit' }}
                >
                  {activeCorrectedQuery}
                </button>
              </div>
              <div style={{ fontSize: 12.5 }}>
                <span className="muted">Search instead for </span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery(activeFuzzyFrom);
                    updateUrl({ q: activeFuzzyFrom, expand: null, exact: '1', sort: 'relevance' });
                  }}
                  style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--violet)', textDecoration: 'underline', fontSize: 'inherit' }}
                >
                  {activeFuzzyFrom}
                </button>
              </div>
            </div>
          )}

          {relatedFamily&&currentPage<pageCount&&<button className="chip" style={{marginBottom:12}} onClick={()=>goToPage(pageCount)}>Related products after primary results →</button>}
          {router.pending&&<ResultsSkeleton grid={gridView}/>}
          <div hidden={router.pending} style={router.pending?{display:'none'}:undefined}>
          {products.length ? (
            <div className={gridView?filterStyles.offerGrid:undefined} style={gridView?undefined:{display:'grid',gap:12}}>
              <div ref={gridTopRef} style={{scrollMarginTop:'20px',gridColumn:'1/-1',height:0}}/>
              {gridView?products.flatMap((p:PostgresGroceryProduct)=>{
                const rows=orderCardOffers(cardOffers(p.variants),'relevance',sort,selectedUnit,showOthers);
                const h=cardHighlights(showOthers?rows.filter(o=>o.offer.catalogOffer?.browse_filter_match===true):rows);
                return rows.map(o=><GroceryOfferTile key={p.key+':'+o.key} product={p} row={o} showOthers={showOthers} cheapest={showCheapest&&h.cheapest?.key===o.key} bestValue={showBestValue&&h.best?.key===o.key}/>);
              }):products.map((p:any)=>{
                const open=expandedSection?.key===p.key;
                // Use the same reviewed taxonomy as the sidebar, not title matching.
                const path=(groupPaths[String(p.key).toLowerCase()]||'').split('|').filter(Boolean).slice(0,2);
                const categoryBreadcrumbs=path.map((part,i)=>{
                  const id=path.slice(0,i+1).join('|');
                  return {path:id,label:navigation.find(n=>n.id===id)?.label||part};
                });
                return <div key={p.key} style={{display:'grid',gap:12,minWidth:0}}>
                  <GroceryCard p={p} categoryBreadcrumbs={categoryBreadcrumbs} onNavigateCategory={navigateCategory} showCheapest={showCheapest} showBestValue={showBestValue} showOthers={showOthers} preferredBrand={filterValues(effective.brand).length===1?filterValues(effective.brand)[0]:null} preferredOrigin={filterValues(effective.origin).length===1?filterValues(effective.origin)[0]:null} sort={sort} unit={selectedUnit}
                    preferredQuantity={preferredQuantity} packPattern={packPattern} selectedListing={params.get('listing')||undefined} expanded={open} onExpand={handleExpandProduct}/>
                </div>;
              })}
            </div>
          ) : !searchError ? (
            <div className="card" style={{ padding: 48, textAlign: 'center' }}>
              <div style={{ fontSize: 40 }}>🧺</div>
              <b style={{ display: 'block', marginTop: 12 }}>No products here yet</b>
              <span className="muted" style={{ fontSize: 13.5 }}>Try another brand or search for a specific item.</span>
            </div>
          ) : null}
          {!searchError && total>0 && <nav aria-label="Grocery result pages" style={{display:'grid',justifyItems:'center',gap:12,marginTop:24}}>
            <span className="muted">Page {currentPage} of {pageCount}</span>
            <div className="row" style={{justifyContent:'center',gap:6,flexWrap:'wrap'}}>
              <button className="chip" disabled={currentPage<=1} onClick={()=>goToPage(currentPage-1)}>Previous</button>
              {pageNumbers(currentPage,pageCount).map((n,i)=>n===null?<span key={`gap-${i}`} aria-hidden="true">…</span>:<button className="chip" key={n} aria-current={n===currentPage?'page':undefined} aria-pressed={n===currentPage} disabled={n===currentPage} onClick={()=>goToPage(n)}>{n}</button>)}
              <button className="chip" disabled={currentPage>=pageCount} onClick={()=>goToPage(currentPage+1)}>Next</button>
            </div>
            <form className="row" style={{gap:8}} onSubmit={e=>{e.preventDefault();goToPage(Number(pageEntry));}}>
              <label>Go to page <input type="number" min={1} max={pageCount} step={1} required value={pageEntry} onChange={e=>setPageEntry(e.target.value)} style={{width:85}}/></label>
              <button type="submit" className="chip">Go</button>
            </form>
          </nav>}
          {!searchError && relatedFamily && currentPage === pageCount && (
            <div id="grocery-related"><GroceryRelatedProducts source={relatedFamily}/></div>
          )}
          </div>

        </div>
      </div>

      {filtersPastViewport&&<button
        ref={filterButtonRef} type="button" className={filterStyles.floatingFilters+" grocery-mobile-floating-filters"}
        aria-label="Open filters" title="Filters" aria-haspopup="dialog" aria-expanded={filterDrawerOpen}
        onClick={()=>setFilterDrawerOpen(true)}>
        <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2" fill="var(--surface,#fff)"/><circle cx="15" cy="12" r="2" fill="var(--surface,#fff)"/><circle cx="10" cy="18" r="2" fill="var(--surface,#fff)"/>
        </svg>
      </button>}
      {filterDrawerOpen&&<dialog ref={drawerRef} className={filterStyles.drawer+" grocery-filter-sheet"} aria-labelledby="grocery-filter-title"
        onCancel={e=>{e.preventDefault();setFilterDrawerOpen(false);}}
        onClick={e=>{if(e.target===e.currentTarget)setFilterDrawerOpen(false);}}>
        <div className={filterStyles.drawerInner}>
          <div className={filterStyles.drawerHeader}>
            <h2 className="h3" id="grocery-filter-title">Filters</h2>
            <button className="icon-btn" type="button" aria-label="Close filters" onClick={()=>setFilterDrawerOpen(false)}><CloseIcon size={20}/></button>
          </div>
          <div className={filterStyles.drawerBody+" grocery-filter-sheet-body"}>
            <div className={filterStyles.drawerGroup}>
              {renderSort()}
            </div>
            {renderFilterControls(true)}
          </div>
          <div className={filterStyles.drawerFooter+" grocery-filter-sheet-footer"}>
            <button type="button" className="btn btn--primary btn--block" onClick={()=>setFilterDrawerOpen(false)}>View {total.toLocaleString()} results</button>
          </div>
        </div>
      </dialog>}

      {modal === 'location' && (
        <Modal title="Shopping location" subtitle="This preference does not yet filter retailer coverage. Confirm delivery and final charges with each retailer." onClose={() => setModal(null)}>
          <div style={{display:'grid',gap:10}}>{['Abu Dhabi','Dubai','Sharjah','Ajman','Ras Al Khaimah','Fujairah','Umm Al Quwain'].map(city=><button key={city} className="chip" aria-pressed={address===city} onClick={()=>{setAddress(city);try{localStorage.setItem('bazariyaa_emirate',city);}catch{}setModal(null);}}>{city}</button>)}</div>
        </Modal>
      )}

      {modal === 'list' && (
        <Modal title="Smart Grocery List" subtitle="Type, paste, upload a .txt, or upload a photo of your list." onClose={closeList}>
          <label className="visually-hidden" htmlFor="glist">Grocery list</label>
          {(isProcessingList||isExtractingText)&&<PendingRows label={isExtractingText?'Reading list image':'Finding list products'} count={2}/>}
          <textarea
            id="glist"
            value={text}
            onChange={e => setText(e.target.value)}
            disabled={isProcessingList || isExtractingText}
            placeholder={isExtractingText ? 'Scanning image...' : SAMPLE_LIST}
            style={{
              width: '100%', height: '40vh', minHeight: 150, padding: 16,
              borderRadius: 12, border: '1px solid var(--divider)',
              resize: 'none', fontSize: 14, fontFamily: 'inherit',
              background: isExtractingText ? '#F9F9F9' : '#fff',
              color: isExtractingText ? 'var(--faint)' : 'inherit'
            }}
          />

          <div className="row" style={{ marginTop: 12, gap: 8, flexWrap: 'wrap' }}>
            <label className="chip chip--dashed" style={{ cursor: 'pointer', margin: 0 }}>
              <UploadIcon size={14} />
              {isExtractingText ? 'Reading...' : 'Upload Image / .txt'}
              <input type="file" accept="image/jpeg,image/png,image/webp,.txt" onChange={handleFileUpload} style={{ display: 'none' }} disabled={isExtractingText || isProcessingList} />
            </label>
            <button type="button" className="chip chip--soft" onClick={() => setText(SAMPLE_LIST)} disabled={isExtractingText || isProcessingList}>
              Load Sample
            </button>
          </div>

          <p className="muted" style={{fontSize:12}}>Images are sent to our external OCR provider (Groq) for text extraction. Upload only grocery lists, not personal documents. You can edit extracted text before searching. Maximum file size 2 MB.</p>{listError&&<p role="alert" style={{color:'var(--red)'}}>{listError}</p>}
          <div style={{ marginTop: 16 }}>
            <button
              type="button"
              className="btn btn--primary btn--block"
              onClick={() => submitList(text)}
              disabled={isProcessingList || isExtractingText || !text.trim()}
              style={{ borderRadius: 12, padding: '14px' }}
            >
              {isProcessingList ? 'Calculating math & best prices...' : 'Find best prices →'}
            </button>
          </div>
        </Modal>
      )}

      {modal === 'summary' && (
        <Modal title="Review shopping list" subtitle="Confirm your items before adding anything to your basket." onClose={closeList}>
          <div style={{ display: 'grid', gap: 10, maxHeight: '50vh', overflowY: 'auto', paddingRight: 8 }}>
            {listSummary.map((item, idx) => {
              let bg = '#fff';
              let borderColor = 'var(--divider)';
              let icon = <CheckIcon size={18} color="var(--green)" />;
              let msgColor = 'var(--faint)';

              const hasChoices = item.choices && item.choices.length > 0;

              if (hasChoices) {
                bg = '#FFF8EB'; borderColor = '#F6AD55'; icon = <span style={{ fontSize: 16 }}>🤔</span>; msgColor = '#DD6B20';
              } else if (item.status === 'miss') {
                bg = '#FFF5F5'; borderColor = '#FEB2B2'; icon = <span style={{ fontSize: 16 }}>❌</span>; msgColor = 'var(--red)';
              } else if (item.status === 'auto-adjusted') {
                bg = '#FFFAF0'; borderColor = '#FBD38D'; icon = <span style={{ fontSize: 16 }}>⚠️</span>; msgColor = '#DD6B20';
              }

              return (
                <div key={idx} style={{ padding: 12, border: `1px solid ${borderColor}`, borderRadius: 8, background: bg, transition: 'all 0.2s ease' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13.5 }}>{item.line}</div>
                      <div style={{ fontSize: 12, color: msgColor, marginTop: 4 }}>{item.msg}</div>
                    </div>
                    <div style={{ paddingLeft: 12 }}>{icon}</div>
                  </div>

                  {!hasChoices&&item.items?.length>0&&<div className="row" style={{marginTop:8,gap:8}}><VendorImage src={item.items[0].imageUrl} alt={item.items[0].listingTitle} style={{width:40,height:40,objectFit:'contain'}}/><span style={{fontSize:12}}>{item.items[0].listingTitle} | {item.items[0].variantLabel||'Brand unknown'} · {inr(subtotal(item.items))}</span></div>}
                  {!hasChoices&&item.items?.length>0&&<button className="chip" onClick={()=>setListSummary(prev=>prev.map((row,i)=>i===idx?{...row,items:[],status:'miss',msg:'Item skipped.'}:row))}>Skip item</button>}
                  {hasChoices && (
                    <div style={{ marginTop: 12, paddingTop: 12, borderTop: `1px dashed ${borderColor}`, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {item.choices.map((choice: {label:string;items:CartItem[];mismatches?:ListMismatch[]}, cIdx: number) => {
                        const offer=choice.items[0]; if(!offer)return null;
                        const price=`${inr(subtotal(choice.items))} total · ${offer.qty} × ${inr(offer.price)} · ${cartUnitPrice(offer)}`;
                        return <button key={offer.id+':'+cIdx} type="button" className="smart-list-choice" aria-label={`${offer.listingTitle} | ${offer.variantLabel||'Brand unknown'} · ${offer.storeName} · ${price}`} onClick={()=>setListSummary(prev=>prev.map((row,i)=>i===idx?{...row,items:choice.items,status:'success',msg:choice.mismatches?.length?'Selected with changes: '+choice.mismatches.map(m=>m.field+': '+m.actual+(m.detail?' ('+m.detail+')':'')).join('; '):'Product selected.',choices:null}:row))}>
                          <VendorImage src={offer.imageUrl} alt={offer.listingTitle} style={{width:64,height:64,objectFit:'contain'}}/>
                          <span className="smart-list-name">{offer.listingTitle} | {offer.variantLabel||'Brand unknown'}</span>
                          <small>{offer.storeName} · {offer.qty} × {offer.sizeLabel}{offer.preorder?(offer.preorderDelivery12?' · Preorder (delivery may require 1–2 days)':' · Preorder (check delivery)'):offer.inStock!==true?' · stock unconfirmed':''}</small>
                          {choice.mismatches?.map(m=><span key={m.field} style={{color:'var(--red, #E22028)',fontSize:11,whiteSpace:'normal',lineHeight:1.3}}>{m.field}: {m.actual}{m.detail?` (${m.detail})`:''} · requested {m.requested}</span>)}
                          <span className="smart-list-price">{price}</span>
                        </button>;
                      })}
                      <button
                        onClick={() => {
                          const newSummary = [...listSummary];
                          newSummary[idx] = { ...item, items:[], status: 'miss', msg: 'Item skipped.', choices: null };
                          setListSummary(newSummary);
                        }}
                        style={{ padding: '8px 12px', background: 'transparent', color: 'var(--red, #E22028)', border: '1px solid var(--red, #E22028)', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                      >
                        Discard
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {!unresolved&&originalListItems.length>0&&<section className="card" style={{padding:12,display:'grid',gap:8,marginTop:12}}><b>Compare selected list</b><p className="muted" style={{fontSize:12}}>Find equivalent shopping requirements across retailers. Review changes before adding. Skipped list entries stay skipped.</p>
            <label><input type="checkbox" checked={listSingle} onChange={e=>setListSingle(e.target.checked)}/> Only one retailer</label>
            {!listSingle&&<label><input type="checkbox" checked={listSplit} onChange={e=>setListSplit(e.target.checked)}/> Allow splitting a product across retailers</label>}
            <label><input type="checkbox" checked={listFlex} onChange={e=>setListFlex(e.target.checked)}/> Allow different pack sizes</label>
            <label><input type="checkbox" checked={listBrandSub} onChange={e=>setListBrandSub(e.target.checked)}/> Allow other brands of the same product type</label><label><input type="checkbox" checked={listUnconfirmed} onChange={e=>setListUnconfirmed(e.target.checked)}/> Include recorded offers with unconfirmed stock or listed fruit counts</label><label><input type="checkbox" checked={listPreorders} onChange={e=>setListPreorders(e.target.checked)}/> Include preorder offers (delivery may take longer)</label>
            {listFlex&&<label><input type="checkbox" checked={listExcess} onChange={e=>setListExcess(e.target.checked)}/> Allow extra quantity</label>}
            <label>Estimated delivery per retailer (AED, optional)<input type="number" min={0} max={1000} step="0.01" value={listFee} onChange={e=>setListFee(e.target.value)} placeholder="Unknown"/></label>
            <button className="chip" disabled={listOptimizing} onClick={()=>void optimizeList()}>{listOptimizing?'Checking catalog…':'Compare list options'}</button>
            {listOptimizing&&<PendingRows label="Comparing list options" count={2}/>}
            {listMilkFallback&&<button className="chip" disabled={listOptimizing} onClick={()=>void optimizeList(true)}>Try full-cream milk to improve fulfillment (review required)</button>}{listPlans.map(p=>{const summary=shoppingPlanSummary(p,normalizedListItems,listEstimate);return summary?<button key={p.id} className="chip" aria-pressed={listPlan?.id===p.id} style={{whiteSpace:'normal',textAlign:'left'}} onClick={()=>setListPlan(p)}>{p.label} · {inr(summary.products)} products · {summary.stores} retailers · {p.missing.length} kept{planCaveat(p)?' · '+planCaveat(p):''}{summary.total!==null?' · '+inr(summary.total)+' estimated total':''}<br/><small>{summary.products<subtotal(normalizedListItems)?`${inr(subtotal(normalizedListItems)-summary.products)} below original recorded product total`:summary.products===subtotal(normalizedListItems)?'Same recorded product total':`${inr(summary.products-subtotal(normalizedListItems))} above original recorded product total`}</small></button>:null;})}
            {selectedListSummary&&<><b>Selected plan (review)</b>{listPlan&&<PlanReview plan={listPlan} original={normalizedListItems}/>} {selectedListSummary.rows.map(i=><p key={i.id} style={{fontSize:12}}>{i.listingTitle} · {i.storeName} · {i.qty} × {i.sizeLabel} · {inr(i.price*i.qty)}</p>)}<button className="chip" onClick={()=>setListPlan(null)}>Keep original selections</button></>}
          </section>}
          <p style={{marginTop:12}}>{stagedItems.length} selected · {inr(subtotal(stagedItems))} (products only)</p>
          <p className="muted">{unresolved?`Choose or skip ${unresolved} unresolved entries.`:'Unavailable or skipped items will not be added.'}</p>
          {listError&&<p role="alert" style={{color:'var(--red)'}}>{listError}</p>}<button className="chip" onClick={()=>setModal('list')}>Edit list</button>
          <button disabled={!!unresolved||!stagedItems.length} onClick={commitList} className="btn btn--primary btn--block" style={{ marginTop:16,padding:'12px',borderRadius:12 }}>Add selected items to basket</button>
        </Modal>
      )}

      {directOffer && <OfferHistoryDialog id={directOffer} onClose={()=>updateUrl({offer:null},{scroll:false})}/>}
      <CartButton />
    </div>
  );
}

function CartButton() {
  const { setCartOpen, totalItems,totalPrice } = useCart();
  return (
    <button
      className="grocery-cart-fab"
      onClick={() => setCartOpen(true)}
      aria-label={`Open basket, ${totalItems} packs, ${inr(totalPrice)}`} title={`${totalItems} packs · ${inr(totalPrice)} (products)`}
      style={{
        position: 'fixed', bottom: 32, right: 24, minWidth: 64, padding: totalItems?'0 18px':'0 16px', height: 64, borderRadius: '32px',
        background: 'var(--violet, #5E35B1)', color: 'white', border: 'none', cursor: 'pointer',
        zIndex: 9900, boxShadow: '0 8px 24px rgba(0,0,0,0.2)', display: 'flex', alignItems: 'center',
        justifyContent: 'center', transition: 'transform 0.2s ease'
      }}
      onMouseOver={(e) => e.currentTarget.style.transform = 'scale(1.05)'}
      onMouseOut={(e) => e.currentTarget.style.transform = 'scale(1)'}
    >
      <svg width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
        <circle cx="9" cy="21" r="1"></circle>
        <circle cx="20" cy="21" r="1"></circle>
        <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path>
      </svg>
      {totalItems>0&&<b style={{marginLeft:8,fontSize:13}}>{inr(totalPrice)}</b>}
      {totalItems > 0 && (
        <span style={{
          position: 'absolute', top: -2, right: -2, background: 'var(--red, #E22028)', color: 'white',
          fontSize: 13, fontWeight: 800, width: 24, height: 24, display: 'flex', alignItems: 'center',
          justifyContent: 'center', borderRadius: '50%', border: '2px solid #fff'
        }}>
          {totalItems}
        </span>
      )}
    </button>
  );
}