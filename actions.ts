'use server';

import { serverSupabase } from '@/lib/supabaseServer';
import { formatNormalizedUnit } from '@/utils/format';
import { searchGroceries } from '@/lib/grocery/search';
import { parseGroceryQuery } from '@/lib/grocery/query';

export type CartOptimizationRequest = {
  key: string; 
  brand: string;
  sizeKey: string; 
  qty: number;
};

export async function optimizeBasket(
  items: CartOptimizationRequest[], 
  mode: 'cheapest_split' | 'single_vendor' = 'cheapest_split'
) {
  const supabase = serverSupabase();
  if (!supabase) return { error: 'No database connection' };

  const getDeliveryFee = (storeName: string) => {
    const fees: Record<string, number> = {
      'zepto': 15, 'blinkit': 12, 'instamart': 20, 'noon': 10
    };
    return fees[storeName.toLowerCase()] || 15;
  };

  const availableItems: Record<string, any[]> = {};
  
  for (const item of items) {
    const reqMatch = String(item.sizeKey).match(/^(\d+(?:\.\d+)?)\s*([a-zA-Z]+)$/);
    let reqSizeValue = 1;
    let reqSizeUnit = 'pc';
    if (reqMatch) {
      reqSizeValue = parseFloat(reqMatch[1]);
      reqSizeUnit = reqMatch[2].toLowerCase();
    }
    const totalReqQty = reqSizeValue * item.qty;

    const { data } = await supabase.rpc('search_grocery_legacy', { search_q: item.key });
    if (!data || !data.sections) continue;

    const product = data.sections.find((s: any) => s.key === item.key);
    if (!product) continue;

    const variant = product.variants.find((v: any) => v.brand === item.brand) || product.variants[0];
    if (!variant) continue;

    const storeBestCost: Record<string, any> = {};

    variant.sizes.forEach((size: any) => {
      if (size.size_unit.toLowerCase() !== reqSizeUnit) return;

      size.stores.forEach((store: any) => {
        const packsNeeded = Math.ceil(totalReqQty / size.size_value);
        const totalFulfillmentCost = packsNeeded * store.price;

        if (!storeBestCost[store.name] || totalFulfillmentCost < storeBestCost[store.name].totalFulfillmentCost) {
          storeBestCost[store.name] = {
            totalFulfillmentCost,
            packsNeeded,
            size,
            store
          };
        }
      });
    });

    const itemHash = `${item.key}-${item.brand}-${item.sizeKey}`;
    availableItems[itemHash] = [];

    Object.values(storeBestCost).forEach((best: any) => {
      availableItems[itemHash].push({
        id: `${product.key}-${variant.variant_label}-${best.size.sizeKey}-${best.store.name}-${best.store.price}`,
        productKey: product.key,
        title: product.title,
        brand: variant.brand,
        variantLabel: variant.variant_label,
        sizeKey: best.size.sizeKey,
        sizeLabel: formatNormalizedUnit(best.size.size_value, best.size.size_unit),
        price: best.store.price,
        storeName: best.store.name,
        storeUrl: best.store.url,
        listingTitle: best.store.listing_title,
        imageUrl: best.store.image_url || '',
        qty: best.packsNeeded 
      });
    });
  }

  const storeTotals: Record<string, any> = {};
  
  Object.keys(availableItems).forEach(itemHash => {
    const options = availableItems[itemHash];
    
    options.forEach(opt => {
      if (!storeTotals[opt.storeName]) {
        storeTotals[opt.storeName] = { totalItems: 0, itemTotal: 0, totalPrice: getDeliveryFee(opt.storeName), items: [] };
      }
      storeTotals[opt.storeName].totalItems += 1;
      storeTotals[opt.storeName].itemTotal += (opt.price * opt.qty);
      storeTotals[opt.storeName].totalPrice += (opt.price * opt.qty);
      storeTotals[opt.storeName].items.push(opt);
    });
  });

  let fulfillingStore: any = null;
  let maxItems = -1;
  let minPrice = Infinity;

  Object.values(storeTotals).forEach(store => {
    if (store.totalItems > maxItems || (store.totalItems === maxItems && store.totalPrice < minPrice)) {
      maxItems = store.totalItems;
      minPrice = store.totalPrice;
      fulfillingStore = store;
    }
  });

  const cheapestCart: any[] = [];
  const usedStores = new Set<string>();
  let itemTotal = 0;
  let cheapestTotalItems = 0;

  Object.keys(availableItems).forEach(itemHash => {
    const options = availableItems[itemHash];
    if (options.length === 0) return;
    
    options.sort((a, b) => (a.price * a.qty) - (b.price * b.qty));
    const bestOpt = options[0];
    
    cheapestCart.push(bestOpt);
    usedStores.add(bestOpt.storeName);
    itemTotal += (bestOpt.price * bestOpt.qty);
    cheapestTotalItems += 1;
  });

  let totalDeliveryFee = 0;
  usedStores.forEach(store => {
    totalDeliveryFee += getDeliveryFee(store);
  });
  const cheapestTotal = itemTotal + totalDeliveryFee;

  if (mode === 'single_vendor') {
    return {
      optimizedCart: fulfillingStore ? fulfillingStore.items : [],
      summary: fulfillingStore ? `Found ${fulfillingStore.totalItems}/${items.length} items from a single store.` : 'Could not optimize.',
      totalPrice: fulfillingStore ? fulfillingStore.totalPrice : 0,
      deliveryFees: fulfillingStore ? getDeliveryFee(fulfillingStore.items[0].storeName) : 0
    };
  }

  const results: any[] = [];
  
  if (fulfillingStore) {
    results.push({
      id: 'fulfilling',
      items: fulfillingStore.items,
      found: fulfillingStore.totalItems,
      totalRequested: items.length,
      price: fulfillingStore.totalPrice,
      itemTotal: fulfillingStore.itemTotal,
      deliveryFees: getDeliveryFee(fulfillingStore.items[0].storeName),
      stores: [fulfillingStore.items[0].storeName]
    });
  }

  if (cheapestTotalItems > 0 && (cheapestTotalItems / items.length) >= 0.8) {
    const isActuallyBetter = !fulfillingStore || (cheapestTotal < fulfillingStore.totalPrice) || (cheapestTotalItems > fulfillingStore.totalItems);
    
    if (isActuallyBetter) {
      results.push({
        id: 'cheapest',
        items: cheapestCart,
        found: cheapestTotalItems,
        totalRequested: items.length,
        price: cheapestTotal,
        itemTotal: itemTotal,
        deliveryFees: totalDeliveryFee,
        stores: Array.from(usedStores)
      });
    }
  }

  return { options: results };
}

export async function processSmartList(listText: string) {
  if (typeof listText !== 'string' || listText.length > 10000) return {error:'List is too long.'};
  const lines = listText.split(/\n|;|,\s+/).map(l=>l.trim()).filter(Boolean);
  if (lines.length>50) return {error:'Please use at most 50 list lines.'};
  const items:any[]=[];
  const summary:any[]=[];
  // Bounded concurrency. Search interpretation is shared with browsing and autocomplete.
  const resolve=async (line:string)=>{
    const parsed=parseGroceryQuery(line,'list');
    const miss=(msg:string)=>({items:[],summaryItem:{line,status:'miss',msg}});
    if(parsed.error) return miss(parsed.error);
    if(!parsed.text) return miss('Specify a product name.');
    try {
      const data=await searchGroceries(line,{mode:'list',limit:100});
      const candidates:any[]=[];
      for(const section of data.sections) {
        for(const variant of section.variants||[]) {
          let best:any=null;
          for(const size of variant.sizes||[]) {
            const pack=Number(size.size_value);
            if(!Number.isFinite(pack)||pack<=0) continue;
            if(parsed.quantity&&size.size_unit!==parsed.quantity.unit) continue;
            if(parsed.packQuantity&&(size.size_unit!==parsed.packQuantity.unit||pack!==parsed.packQuantity.value)) continue;
            const qty=parsed.packCount??(parsed.quantity?Math.ceil(parsed.quantity.value/pack):1);
            if(!Number.isSafeInteger(qty)||qty<1||qty>10000) continue;
            for(const store of size.stores||[]) {
              const price=Number(store.price);
              if(store.inStock!==true||!Number.isFinite(price)||price<=0) continue;
              const cost=Math.round(price*100)*qty;
              const excess=parsed.quantity?qty*pack-parsed.quantity.value:0;
              if(parsed.filters.max_price&&cost>Number(parsed.filters.max_price)*100) continue;
              if(!best||cost<best.cost||(cost===best.cost&&excess<best.excess)) {
                best={cost,excess,qty,section,variant,size,store,price};
              }
            }
          }
          if(best) candidates.push(best);
        }
      }
      candidates.sort((a,b)=>b.section.relevance-a.section.relevance||a.cost-b.cost||a.excess-b.excess);
      if(!candidates.length) return miss('No available compatible product or pack was found.');
      const makeItem=(c:any)=>({
        id:c.store.id || `${c.section.key}-${c.variant.variant_label}-${c.size.sizeKey}-${c.store.name}-${c.price}`,
        productKey:c.section.legacy_key||c.section.key,title:c.section.title,variantLabel:c.variant.variant_label,
        sizeKey:c.size.sizeKey,sizeLabel:formatNormalizedUnit(c.size.size_value,c.size.size_unit),
        price:c.price,storeName:c.store.name,storeUrl:c.store.url,listingTitle:c.store.listing_title,
        imageUrl:c.store.image_url||'',qty:c.qty,
      });
      const first=candidates[0];
      const corrected=data.interpreted?.corrected_query;
      const label=(c:any)=>`${c.store.listing_title||c.section.title} · ${c.store.name} · ${c.qty} × ${formatNormalizedUnit(c.size.size_value,c.size.size_unit)} · AED ${(c.cost/100).toFixed(2)}`;
      // Only auto add when there is one unambiguous variant, no correction and no excess quantity.
      if(candidates.length===1 && data.total===1 && !corrected && !!(parsed.quantity||parsed.packCount) && first.excess===0 && first.section.relevance>=51000) {
        return {items:[makeItem(first)],summaryItem:{line,status:'success',msg:`Added ${label(first)}`}};
      }
      const choices=candidates.slice(0,5).map(c=>({label:label(c),items:[makeItem(c)]}));
      return {items:[],summaryItem:{line,status:'suggestion',msg:corrected?`Did you mean ${corrected}? Choose an available product.`:'Confirm the product, brand and pack before adding.',choices}};
    } catch(error) { console.error('Smart grocery search:',error); return miss('Search failed. Please retry this item.'); }
  };
  for(let i=0;i<lines.length;i+=5) {
    const batch=await Promise.all(lines.slice(i,i+5).map(resolve));
    for(const result of batch) {items.push(...result.items);summary.push(result.summaryItem);}
  }
  return {items,summary};
}

export async function extractTextFromImage(base64Image: string) {
  try {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) return { error: "Missing GROQ_API_KEY in environment." };

    const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "llama-3.2-11b-vision-preview",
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
    return { text: data.choices[0].message.content.trim() };
    
  } catch (error: any) {
    console.error("OCR Exception:", error);
    return { error: "Network error while reading the image." };
  }
}