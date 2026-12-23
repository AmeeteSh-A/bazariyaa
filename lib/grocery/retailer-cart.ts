export const SHOPIFY_HOSTS = {
  razitrade: 'www.razitrade.com',
  'sunberryfresh.com': 'www.sunberryfresh.com',
  thefreshmarketdubai: 'www.thefreshmarketdubai.com',
} as const;
export type ShopifyRetailer = keyof typeof SHOPIFY_HOSTS;
export function shopifyProduct(url: string, retailer?: string) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    const store = (Object.keys(SHOPIFY_HOSTS) as ShopifyRetailer[]).find(k =>
      u.hostname.replace(/^www\./,'') === SHOPIFY_HOSTS[k].replace(/^www\./,''));
    if (!store || (retailer && retailer !== store)) return null;
    const handle = /^\/products\/([a-zA-Z0-9_-]+)\/?$/.exec(u.pathname)?.[1];
    if (!handle) return null;
    const variants=u.searchParams.getAll('variant');
    if (variants.length>1 || (variants.length===1 && !validVariant(variants[0]))) return null;
    return {store, handle, host: SHOPIFY_HOSTS[store], variant: variants[0] || null};
  } catch { return null; }
}
export const validVariant=(id:unknown):id is string=>typeof id==='string'&&/^[1-9]\d{0,19}$/.test(id);
export type Pack={value:number;unit:'g'|'ml'|'pc'};
const unit='kg|kgs|kilograms?|gm|gms|grams?|g|ml|millilit(?:er|re)s?|lit(?:er|re)s?|ltr|l|pcs?|pieces?';
const measure = new RegExp('(?<![\\w.])(\\d+(?:\\.\\d+)?)\\s*('+unit+')\\b','gi');
export function simplePack(text: string): Pack|null {
  
  if (/\d,\d|\d\s*(?:kg|g|gm|ml|l|pc|pcs)\s*[-–—/~x×*+]\s*\d|\b\d+\s*(?:packs?|boxes|bags|bottles|cartons|sets)\b|\b(?:approx\w*|around|about|assorted|mixed sizes|pack\s+of|set\s+of|dozen|between|up to|per)\b|\d\s*[-–—/~]\s*\d|\d\s*[x×*]\s*\d|\d\s*\+/i.test(text)) return null;
  const matches=[...text.matchAll(measure)];
  if(matches.length!==1) return null;
  const m=matches[0],u=m[2].toLowerCase();
  let value=Number(m[1]),base:Pack['unit'];
  if(/^(kg|kgs|kilogram)/.test(u)){value*=1000;base='g';}
  else if(/^(l|ltr|lit)/.test(u)){value*=1000;base='ml';}
  else if(/^(ml|millilit)/.test(u))base='ml';
  else if(/^(pc|piece)/.test(u))base='pc';
  else base='g';
  if(!Number.isFinite(value)||value<=0||(base==='pc'&&!Number.isInteger(value)))return null;
  return {value,unit:base};
}
export function selectedPack(productTitle:string,variantTitle:string,variantCount:number):Pack|null {
  
  const v=variantTitle.trim();
  if(v && !/^default title$/i.test(v)){
    const innerPacks=/^box\s*\(\s*([1-9]\d*)\s+(?:packed|packs?)\s+in\s+(?:one|1)\s+box\s*\)$/i.exec(v);
    if(innerPacks){
      const value=Number(innerPacks[1]);
      return Number.isSafeInteger(value)?{value,unit:'pc'}:null;
    }
    const explicit=new RegExp('^\\d+(?:\\.\\d+)?\\s*(?:'+unit+')(?:\\s+(?:pack|packed|box|bag|carton|bottle))?$','i');
    return explicit.test(v)?simplePack(v):null;
  }
  return variantCount===1?simplePack(productTitle):null;
}
export function linkForCart(store:ShopifyRetailer, lines:{variant:string;qty:number}[]):string|null {
  if (!Object.hasOwn(SHOPIFY_HOSTS,store)||!lines.length||lines.length>50)return null;
  const ids=new Set<string>();
  for(const x of lines){
    if(!validVariant(x.variant)||!Number.isSafeInteger(x.qty)||x.qty<1||x.qty>1000||ids.has(x.variant))return null;
    ids.add(x.variant);
  }
  const url='https://'+SHOPIFY_HOSTS[store]+'/cart/'+lines.map(x=>x.variant+':'+x.qty).join(',')+'?storefront=true';
  return url.length<=2048?url:null;
}
