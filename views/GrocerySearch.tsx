'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { GroceryCard, GroceryGridCard, type PostgresGroceryProduct } from '@/components/GroceryCard';
import { Modal } from '@/components/Modal';
import { ChevronRight, ListIcon, PinIcon, UploadIcon, CheckIcon } from '@/components/Icons';
import type { GroceryCategory } from '@/types';
import { useCart } from '@/components/Cart';
import { processSmartList, extractTextFromImage } from '../actions';
import SearchBar from '@/components/SearchBar';

type Sort = 'relevance' | 'price' | 'unit';

const SAMPLE_LIST = 'coconut 100g\napple 300g\nwatermelon 2kg\ncoriander 100g\n1 dozen eggs\nAmul butter 500g';
export default function GrocerySearch({
  categories,
  searchResults,
  searchError = ''
}: {
  categories: GroceryCategory[];
  searchResults?: { interpreted: any; sections: any[]; facets: any; total?: number; next_cursor?: number | null };
  searchError?: string;
}) {
  const params = useSearchParams();
  const router = useRouter();

  const { addToCart, setCartOpen } = useCart();

  const activeCatId = params.get('category');
  const activeCat = categories.find(c => c.id === activeCatId);
  const q = (params.get('q') ?? '').toLowerCase();
  const isExactSearch = params.get('exact') === '1';
  const expandKey = (params.get('expand') ?? '').toLowerCase();

  const [searchQuery, setSearchQuery] = useState(params.get('q') || '');
  const [activeBrand, setActiveBrand] = useState('All');
  const [activeForm, setActiveForm] = useState('All');
  const [activeType, setActiveType] = useState('All');
  const [sort, setSort] = useState<Sort>(q ? 'relevance' : 'price');
  const [modal, setModal] = useState<'list' | 'location' | 'summary' | null>(null);

  const [text, setText] = useState('');
  const [isProcessingList, setIsProcessingList] = useState(false);
  const [isExtractingText, setIsExtractingText] = useState(false);
  const [listSummary, setListSummary] = useState<any[]>([]);

  const [address, setAddress] = useState('South Asian University, New Delhi');
  const locInputRef = useRef<HTMLInputElement>(null);

  const subsRef = useRef<HTMLDivElement>(null);
  const gridTopRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSearchQuery(params.get('q') || '');
    setActiveBrand(params.get('brand') || 'All');
    setActiveForm(params.get('form') || 'All');
    setActiveType(params.get('type') || 'All');
    setSort((params.get('sort') as Sort) || (params.get('q') ? 'relevance' : 'price'));
    setModal(params.get('list') ? 'list' : null);
  }, [params]);

  const updateUrl = (updates: Record<string, string | null>, options?: { scroll?: boolean }) => {
    const p = new URLSearchParams(params.toString());
    if ('q' in updates && !('prefix' in updates)) p.delete('prefix');
    if (!('offset' in updates) && Object.keys(updates).some(k => k !== 'expand')) p.delete('offset');
    Object.entries(updates).forEach(([k, v]) => {
      if (v && v !== 'All') p.set(k, v);
      else p.delete(k);
    });
    router.push(`/grocery?${p.toString()}`, { scroll: options?.scroll ?? true });
  };

  const handleExpandProduct = (p: PostgresGroceryProduct) => {
    updateUrl({ expand: p.key }, { scroll: false });
  };

  const sections = searchResults?.sections || [];
  const facets = searchResults?.facets || {};
  const brands = facets.brand || [];
  const forms = facets.form || [];
  const types = facets.type || [];

  const activeCorrectedQuery = !isExactSearch ? searchResults?.interpreted?.corrected_query : null;
  const activeFuzzyFrom = activeCorrectedQuery ? q : null;
  const products = sections;
  const offset = Math.max(0, Number.parseInt(params.get('offset') || '0', 10) || 0);
  const total = searchResults?.total ?? products.length;
  const selectedUnit = params.get('unit') || '';

  const expandedSection = useMemo(() => {
    if (!expandKey) return null;
    return (
      sections.find((s: any) => String(s.key || '').toLowerCase() === expandKey) ||
      sections.find((s: any) => String(s.title || '').toLowerCase() === expandKey) ||
      null
    );
  }, [expandKey, sections]);

  const expandedCards = useMemo(() => {
    if (!expandedSection) return [];
    const items: Array<{
      id: string;
      variant: any;
      size: any;
      minPrice: number;
      minUnitPrice: number;
    }> = [];

    const variants = expandedSection.variants || [];

    for (const v of variants) {
      const sortedSizes = [...(v.sizes || [])].sort((a: any, b: any) => {
        const getNorm = (s: any) => {
          const u = String(s.size_unit || '').toLowerCase();
          if (['kg', 'kilo', 'l', 'liter', 'litre'].includes(u)) return s.size_value * 1000;
          if (u === 'dozen') return s.size_value * 12;
          return s.size_value;
        };
        return getNorm(a) - getNorm(b);
      });

      for (const s of sortedSizes) {
        const sortedStores = [...(s.stores || [])].sort((a: any, b: any) => Number(b.inStock === true) - Number(a.inStock === true) || a.price - b.price);
        if (sortedStores.length === 0) continue;
        const minPrice = sortedStores[0].inStock === true ? Number(sortedStores[0].price) : Infinity;
        const minUnitPrice = s.size_value > 0 ? minPrice / s.size_value : s.from_unit_price || 0;
        items.push({
          id: `${expandedSection.key}-${v.brand}-${v.form}-${v.is_organic}-${s.sizeKey}`,
          variant: v,
          size: { ...s, stores: sortedStores },
          minPrice,
          minUnitPrice
        });
      }
    }

    if (sort === 'price') {
      return items.sort((a, b) => a.minPrice - b.minPrice);
    }
    if (sort === 'unit' && selectedUnit) {
      return items.sort((a, b) => a.minUnitPrice - b.minUnitPrice);
    }
    return items;
  }, [expandedSection, activeBrand, activeForm, sort, selectedUnit]);

  const relatedProducts = useMemo(() => {
    if (!expandedSection) return products;
    return products.filter((p: any) => p.key !== expandedSection.key);
  }, [products, expandedSection]);

  const visibleProducts = expandedSection ? relatedProducts : products;

  const submitList = async (t: string) => {
    if (!t.trim()) return;
    setIsProcessingList(true);
    try {
    const res = await processSmartList(t);

    if (res?.items) {
      res.items.forEach((item: any) => addToCart(item));
      setListSummary(res.summary || []);
      setModal('summary');
    }
    else { setListSummary([{line: 'Shopping list', status:'miss', msg: res?.error || 'Unable to process list.'}]); setModal('summary'); }
    } catch { setListSummary([{line:'Shopping list', status:'miss',msg:'Unable to process list. Please retry.'}]); setModal('summary'); } finally { setIsProcessingList(false); }
  };

  const handleFetchLocation = () => {
    if (!navigator.geolocation) {
      alert("Geolocation is not supported by your browser");
      return;
    }

    setModal(null);
    setAddress('Locating...');

    navigator.geolocation.getCurrentPosition(async (position) => {
      try {
        const { latitude, longitude } = position.coords;
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}`);
        const data = await res.json();

        if (data && data.address) {
          const area = data.address.suburb || data.address.neighbourhood || data.address.city_district || "";
          const city = data.address.city || data.address.town || data.address.state || "";
          const shortAddr = [area, city].filter(Boolean).join(', ');

          setAddress(shortAddr || data.display_name.split(',').slice(0, 2).join(','));
        } else {
          setAddress('Location Found');
        }
      } catch (err) {
        console.error("Failed to reverse geocode:", err);
        alert("Network error: Failed to pinpoint location!");
        setAddress('South Asian University, New Delhi');
      }
    }, (err) => {
      console.error("Geolocation error:", err);
      alert("Access Denied: Please allow location access in your browser!");
      setAddress('South Asian University, New Delhi');
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      alert("File too large. Please upload an image or text file smaller than 5MB.");
      e.target.value = '';
      return;
    }

    if (file.type === "text/plain") {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const content = ev.target?.result as string;
        setText(prev => prev ? prev + '\n' + content : content);
      };
      reader.readAsText(file);
    } else if (file.type.startsWith("image/")) {
      setIsExtractingText(true);
      const reader = new FileReader();
      reader.onload = async (ev) => {
        const base64 = ev.target?.result as string;
        const res = await extractTextFromImage(base64);
        if (res.text) {
          setText(prev => prev ? prev + '\n' + res.text : res.text);
        } else {
          alert(res.error || "Failed to read the image.");
        }
        setIsExtractingText(false);
      };
      reader.readAsDataURL(file);
    } else {
      alert("Invalid file type. Please upload a .txt or an image.");
    }

    e.target.value = '';
  };

  return (
    <div className="container container--wide">
      <section className="gs-hero">
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <span className="deliver">
              <PinIcon size={15} color="var(--violet)" />
              <span className="muted">Deliver to</span>
              <b>{address}</b>
              <a href="#" onClick={(e) => { e.preventDefault(); setModal('location'); }}>Change</a>
            </span>
          </div>

          <div className="eyebrow" style={{ marginTop: 32 }}>Grocery price comparison</div>
          <h1 className="h1" style={{ fontSize: 'clamp(30px, 4vw, 40px)', marginTop: 10 }}>Find the best grocery prices without checking every store.</h1>
          <p className="lead" style={{ marginTop: 14, fontSize: 17 }}>Search an item, or drop your entire list — we compare it across multiple Indian retailers.</p>

          <div style={{ marginTop: 28, maxWidth: 760 }}>
            <SearchBar
              variant="grocery"
              size="md"
              initialValue={searchQuery}
              placeholder="Search groceries, brands or products…"
            />
          </div>

          <div className="row" style={{ marginTop: 16, fontSize: 20 }}>
            <span className="muted" style={{ fontWeight: 500 }}>Have a grocery list?</span>
            <button type="button" className="chip" onClick={() => setModal('list')}><ListIcon size={18} color="var(--violet)" />Add List</button>
          </div>
        </div>
        <div className="gs-hero__banner"><img src="/assets/grocery/hero-banner.png" alt="Happy shopper next to Bazariyaa review badges" /></div>
      </section>

      <div className="gs-layout">
        <aside className="gs-side" aria-label="Grocery categories">
          <div className="faint" style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', padding: '0 12px 10px' }}>Grocery</div>
          <button type="button" className="gs-cat" aria-current={!activeCatId} onClick={()=>updateUrl({category:null,q:null,brand:null,form:null,type:null,retailer:null,unit:null,origin:null,variety:null,min:null,max:null,organic:null,stock:null,expand:null,exact:null})}>All categories</button>
          {categories.map(c => (
            <button key={c.id} type="button" className="gs-cat" aria-current={c.id === activeCat?.id} onClick={() => updateUrl({ category: c.id, q: null, expand: null, brand:null,form:null,type:null,retailer:null,unit:null,origin:null,variety:null,min:null,max:null,organic:null,stock:null,exact:null })}>
              <span className="gs-cat__ic">{c.icon}</span>{c.name}<span className="gs-cat__n">{c.count}</span>
            </button>
          ))}

          {forms.length > 0 && (
            <>
              <div className="faint" style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', padding: '24px 12px 10px' }}>Form</div>
              <button type="button" className="gs-cat" aria-current={activeForm === 'All'} onClick={() => { setActiveForm('All'); updateUrl({ form: 'All', expand:null }); }}>
                <span className="gs-cat__ic">🍽️</span>All Forms
              </button>
              {forms.map((f: any) => (
                <button key={f.value} type="button" className="gs-cat" aria-current={activeForm === f.value} onClick={() => { setActiveForm(f.value); updateUrl({ form: f.value, expand:null }); }}>
                  <span className="gs-cat__ic">📦</span>{f.value} <span className="gs-cat__n">{f.count}</span>
                </button>
              ))}
            </>
          )}

          {types.length > 0 && (
            <>
              <div className="faint" style={{ fontSize: 12, fontWeight: 600, textTransform: 'uppercase', padding: '24px 12px 10px' }}>Types</div>
              <button type="button" className="gs-cat" aria-current={activeType === 'All'} onClick={() => { setActiveType('All'); updateUrl({ type: 'All', expand:null }, { scroll: false }); gridTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
                <span className="gs-cat__ic">🔍</span>All Types
              </button>
              {types.map((t: any, idx: number) => (
                <button
                  key={`${t.value}-${idx}`}
                  type="button"
                  className="gs-cat"
                  aria-current={activeType === t.value}
                  onClick={() => {
                    setActiveType(t.value);
                    updateUrl({ type: t.value, expand:null }, { scroll: false });
                    gridTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                >
                  <span className="gs-cat__ic" style={{ background: t.image_url ? 'none' : 'var(--canvas)' }}>
                    {'✨'}
                  </span>
                  {t.label || t.value} <span className="gs-cat__n">{t.count}</span>
                </button>
              ))}
            </>
          )}
        </aside>

        <div style={{ minWidth: 0 }}>
          <div style={{ position: 'relative', marginBottom: 20 }}>
            <div className="scroll-x" ref={subsRef} style={{ paddingRight: 44 }} role="group" aria-label="Brands">
              <button type="button" className="chip" aria-pressed={activeBrand === 'All'} onClick={() => { setActiveBrand('All'); updateUrl({ brand: 'All', expand:null }, { scroll: false }); }}>All Brands</button>
              {brands.map((b: any) => (
                <button key={b.value} type="button" className="chip" aria-pressed={b.value === activeBrand} onClick={() => { setActiveBrand(b.value); updateUrl({ brand: b.value, expand:null }, { scroll: false }); }}>
                  {b.value} ({b.count})
                </button>
              ))}
            </div>
            <button type="button" className="icon-btn" aria-label="Scroll brands" style={{ position: 'absolute', right: 0, top: '50%', transform: 'translateY(-50%)', width: 34, height: 34 }} onClick={() => subsRef.current?.scrollBy({ left: 260, behavior: 'smooth' })}><ChevronRight size={16} /></button>
          </div>

          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 18 }}>
            <div>
              <h2 className="h3" style={{ fontSize: 22 }}>
                {searchResults?.interpreted?.query ? `Results for “${searchResults.interpreted.query}”` : activeCat?.name || 'All groceries'}
                {activeType !== 'All' && <span style={{ color: 'var(--violet)' }}> · {types.find((t:any)=>t.value===activeType)?.label || activeType}</span>}
                {activeBrand !== 'All' && <span className="faint"> · {activeBrand}</span>}
              </h2>
              <div className="muted" style={{ fontSize: 13 }}>Showing {products.length ? offset+1 : 0}–{offset+products.length} of {total} product groups</div>
            </div>
            <label className="row" style={{ fontSize: 13 }}><span className="muted">Sort</span>
              <select className="chip" value={sort} onChange={e => { setSort(e.target.value as Sort); updateUrl({ sort: e.target.value }); }}>
                <option value="relevance">Relevance</option>
                <option value="price">Lowest price</option>
                <option value="unit">Lowest unit price</option>
              </select>
            </label>
          </div>

          <div className="row" style={{gap:8,flexWrap:'wrap',marginBottom:16}}>
            <label>Retailer <select className="chip" value={params.get('retailer')||''} onChange={e=>updateUrl({retailer:e.target.value||null,expand:null})}>
              <option value="">All retailers</option>{(facets.retailer||[]).map((r:any)=><option key={r.value} value={r.value}>{r.value} ({r.count})</option>)}
            </select></label>
            <label>Unit <select className="chip" value={selectedUnit} onChange={e=>updateUrl({unit:e.target.value||null,expand:null})}>
              <option value="">All units</option><option value="g">Weight</option><option value="ml">Volume</option><option value="pc">Count</option>
            </select></label>
            {['variety','origin'].map(key=>((facets[key]||[]).length>0||params.get(key))&&<label key={key}>{key==='variety'?'Variety':'Origin'} <select className="chip" value={params.get(key)||''} onChange={e=>updateUrl({[key]:e.target.value||null,expand:null})}>
              <option value="">All</option>{(facets[key]||[]).map((v:any)=><option key={v.value} value={v.value}>{v.value} ({v.count})</option>)}
            </select></label>)}
            <form key={`${params.get('min')||''}-${params.get('max')||''}`} className="row" style={{gap:4}} onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget);updateUrl({min:String(data.get('min')||'')||null,max:String(data.get('max')||'')||null,expand:null});}}>
              <label>Price AED <input name="min" type="number" min="0" step="0.01" placeholder="Min" defaultValue={params.get('min')||''} style={{width:70}}/></label>
              <input name="max" type="number" min="0" step="0.01" placeholder="Max" aria-label="Maximum price" defaultValue={params.get('max')||''} style={{width:70}}/>
              <button className="chip" type="submit">Apply</button>
            </form>
            <label><input type="checkbox" checked={params.get('organic')==='1'} onChange={e=>updateUrl({organic:e.target.checked?'1':null,expand:null})}/> Organic only</label>
            <label><input type="checkbox" checked={params.get('stock')==='1'} onChange={e=>updateUrl({stock:e.target.checked?'1':null,expand:null})}/> In stock only</label>
          </div>
          {sort==='unit'&&!selectedUnit&&<p className="muted">Choose weight, volume or count to compare unit prices. Until then results use relevance order.</p>}
          {searchError && <div role="alert" className="card" style={{padding:16}}>{searchError} <button className="chip" onClick={()=>router.refresh()}>Retry</button></div>}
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

          {expandedSection ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
              <div ref={gridTopRef} style={{ scrollMarginTop: '20px' }} />

              <div>
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 12, flexWrap: 'wrap' }}>
                  <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="chip"
                      onClick={() => updateUrl({ expand: null }, { scroll: false })}
                      style={{ padding: '6px 12px', fontSize: 12.5, cursor: 'pointer' }}
                    >
                      ← Grouped view
                    </button>
                    <h3 className="h3" style={{ fontSize: 18, margin: 0 }}>
                      All {expandedSection.title} options
                      <span className="muted" style={{ fontWeight: 500, fontSize: 14 }}> ({expandedCards.length})</span>
                    </h3>
                  </div>
                </div>

                {expandedCards.length > 0 ? (
                  <div className="ggrid">
                    {expandedCards.map((item) => (
                      <GroceryGridCard
                        key={item.id}
                        productKey={expandedSection.legacy_key || expandedSection.key}
                        title={expandedSection.title}
                        fallbackImage={expandedSection.image_url}
                        variant={item.variant}
                        size={item.size}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="card" style={{ padding: 32, textAlign: 'center' }}>
                    <b style={{ display: 'block' }}>No matching options for this filter</b>
                    <span className="muted" style={{ fontSize: 13 }}>Try clearing the brand or form filter above.</span>
                  </div>
                )}
              </div>

              {relatedProducts.length > 0 && (
                <div>
                  <div style={{ marginBottom: 12 }}>
                    <h3 className="h3" style={{ fontSize: 18, margin: 0 }}>
                      Related items
                      <span className="muted" style={{ fontWeight: 500, fontSize: 14 }}> ({relatedProducts.length})</span>
                    </h3>
                  </div>
                  <div style={{ display: 'grid', gap: 12 }}>
                    {visibleProducts.map((p: any, idx: number) => (
                      <GroceryCard
                        key={`${p.key}-${idx}`}
                        p={p}
                        preferredBrand={activeBrand === 'All' ? null : activeBrand}
                        sort={sort} unit={selectedUnit}
                        onExpand={handleExpandProduct}
                      />
                    ))}
                    
                  </div>
                </div>
              )}
            </div>
          ) : products.length ? (
            <div style={{ display: 'grid', gap: 12 }}>
              <div ref={gridTopRef} style={{ scrollMarginTop: '20px' }} />

              {visibleProducts.map((p: any, idx: number) => (
                <GroceryCard
                  key={`${p.key}-${idx}`}
                  p={p}
                  preferredBrand={activeBrand === 'All' ? null : activeBrand}
                        sort={sort} unit={selectedUnit}
                  onExpand={handleExpandProduct}
                />
              ))}

              
            </div>
          ) : !searchError ? (
            <div className="card" style={{ padding: 48, textAlign: 'center' }}>
              <div style={{ fontSize: 40 }}>🧺</div>
              <b style={{ display: 'block', marginTop: 12 }}>No products here yet</b>
              <span className="muted" style={{ fontSize: 13.5 }}>Try another brand or search for a specific item.</span>
            </div>
          ) : null}
          {!searchError && (offset>0 || searchResults?.next_cursor!=null) && <div className="row" style={{justifyContent:'center',gap:12,marginTop:20}}>
            <button className="chip" disabled={offset===0} onClick={()=>updateUrl({offset:String(Math.max(0,offset-50)),expand:null})}>Previous</button>
            <span>Page {Math.floor(offset/50)+1}</span>
            <button className="chip" disabled={searchResults?.next_cursor==null} onClick={()=>updateUrl({offset:String(searchResults?.next_cursor),expand:null})}>Next</button>
          </div>}
        </div>
      </div>

      {modal === 'location' && (
        <Modal title="Choose delivery location" subtitle="Prices and availability vary by area." onClose={() => setModal(null)}>
          <div style={{ display: 'grid', gap: 12 }}>
            <button onClick={handleFetchLocation} className="btn btn--primary" style={{ padding: '14px', borderRadius: 12, justifyContent: 'center' }}>
              <PinIcon size={18} /> Use Current Location
            </button>

            <div style={{ textAlign: 'center', margin: '8px 0', fontSize: 12, color: 'var(--faint)' }}>OR</div>

            <div style={{ display: 'flex', gap: 8 }}>
              <input
                ref={locInputRef}
                type="text"
                placeholder="Enter ZIP code or area"
                className="input"
                style={{ flex: 1, padding: '14px', borderRadius: 12, border: '1px solid var(--divider)' }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && e.currentTarget.value.trim() !== '') {
                    const val = e.currentTarget.value.trim();
                    setModal(null);
                    setAddress('Setting...');
                    setTimeout(() => setAddress(val), 400);
                  }
                }}
              />
              <button
                type="button"
                className="btn btn--secondary"
                style={{ padding: '0 24px', borderRadius: 12, fontWeight: 600, background: 'var(--canvas)', border: '1px solid var(--divider)' }}
                onClick={() => {
                  if (locInputRef.current && locInputRef.current.value.trim() !== '') {
                    const val = locInputRef.current.value.trim();
                    setModal(null);
                    setAddress('Setting...');
                    setTimeout(() => setAddress(val), 400);
                  }
                }}
              >
                Set
              </button>
            </div>
          </div>
        </Modal>
      )}

      {modal === 'list' && (
        <Modal title="Smart Grocery List" subtitle="Type, paste, upload a .txt, or upload a photo of your list." onClose={() => setModal(null)}>
          <label className="visually-hidden" htmlFor="glist">Grocery list</label>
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
              <input type="file" accept="image/*,.txt" onChange={handleFileUpload} style={{ display: 'none' }} disabled={isExtractingText || isProcessingList} />
            </label>
            <button type="button" className="chip chip--soft" onClick={() => setText(SAMPLE_LIST)} disabled={isExtractingText || isProcessingList}>
              Load Sample
            </button>
          </div>

          <p className="muted" style={{fontSize:12}}>Single-vendor basket optimization is separate from search. Confirm your requested products first.</p>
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
        <Modal title="List Processed" subtitle="Here is what we added to your basket." onClose={() => setModal(null)}>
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

                  {hasChoices && (
                    <div style={{ marginTop: 12, paddingTop: 12, borderTop: `1px dashed ${borderColor}`, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {item.choices.map((choice: any, cIdx: number) => (
                        <button
                          key={cIdx}
                          onClick={() => {
                            choice.items.forEach((i: any) => addToCart(i));
                            const newSummary = [...listSummary];
                            newSummary[idx] = { ...item, status: 'success', msg: `${choice.label} added.`, choices: null };
                            setListSummary(newSummary);
                          }}
                          style={{ flex: 1, padding: '8px 4px', background: 'var(--violet)', color: '#fff', border: 'none', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
                        >
                          {choice.label}
                        </button>
                      ))}
                      <button
                        onClick={() => {
                          const newSummary = [...listSummary];
                          newSummary[idx] = { ...item, status: 'miss', msg: 'Item discarded.', choices: null };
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
          <button onClick={() => { setModal(null); setCartOpen(true); }} className="btn btn--primary btn--block" style={{ marginTop: 16, padding: '12px', borderRadius: 12 }}>
            View Cart
          </button>
        </Modal>
      )}

      <CartButton />
    </div>
  );
}

function CartButton() {
  const { setCartOpen, totalItems } = useCart();
  return (
    <button
      onClick={() => setCartOpen(true)}
      aria-label="Open Cart"
      style={{
        position: 'fixed', bottom: 32, right: 32, width: 64, height: 64, borderRadius: '50%',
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