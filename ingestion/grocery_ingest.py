"""Read-only upstream extraction and local staging for Bazariyaa. Python 3.10+."""
import argparse, collections, csv, datetime as dt, json, math, re, sys, hashlib, uuid, html
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit, parse_qsl, urlencode
from zoneinfo import ZoneInfo

ALIASES={ 'barakat':'barakatfresh.ae','barakatfresh':'barakatfresh.ae','barakatfresh.ae':'barakatfresh.ae','alnamoosfresh':'alnamoosfresh','alnamoosfresh.ae':'alnamoosfresh','bigfresh':'bigfresh','bigfresh.ae':'bigfresh','falconfresh':'falconfresh','razitrade':'razitrade','freshleafuae':'freshleafuae','freshleafuae.com':'freshleafuae','kibsons':'kibsons.com','kibsons.com':'kibsons.com','thefreshmarketdubai':'thefreshmarketdubai','thefreshmarketdubai.com':'thefreshmarketdubai','farzana':'farzana','farzana.ae':'farzana','sunberryfresh':'sunberryfresh.com','sunberryfresh.com':'sunberryfresh.com'}
DOMAINS={'barakatfresh.ae':{'barakatfresh.ae'},'alnamoosfresh':{'alnamoosfresh.ae'},'bigfresh':{'bigfresh.ae'},'falconfresh':{'falconfresh.ae','falconfresh.com'},'razitrade':{'razitrade.com','razitrade.ae'},'freshleafuae':{'freshleafuae.com'},'kibsons.com':{'kibsons.com'},'thefreshmarketdubai':{'thefreshmarketdubai.com'},'farzana':{'farzana.ae'},'sunberryfresh.com':{'sunberryfresh.com'}}
# Unknown domains are staged for review, never auto-matched.
UNITS={'g':('g',1),'grm':('g',1),'gm':('g',1),'gms':('g',1),'gram':('g',1),'grams':('g',1),'kg':('g',1000),'kgs':('g',1000),'kilogram':('g',1000),'kilograms':('g',1000),'ml':('ml',1),'l':('ml',1000),'ltr':('ml',1000),'litre':('ml',1000),'liter':('ml',1000),'litres':('ml',1000),'liters':('ml',1000),'pc':('pc',1),'pcs':('pc',1),'piece':('pc',1),'pieces':('pc',1),'dozen':('pc',12)}
U=r'(?:kilograms?|grams?|kgs?|grm|gms?|g|litres?|liters?|ltr|ml|l|pieces?|pcs?|dozen)'
N=r'\d+(?:\.\d+)?'
COUNTRY={'uae','holland','netherlands','india','china','thailand','ukraine','rwanda','france','spain','italy','australia','south africa','pakistan','egypt','kenya','morocco','turkey','iran','usa','united arab emirates','oman','jordan','brazil','new zealand','united states','united kingdom','saudi arabia'}
PROJECTION={k:1 for k in 'website raw_price_text special_price product_url url name title product_name sku product_id product_key brand country_of_origin origin currency current_price price regular_price msrp original_price in_stock stock_status main_image images image product_image weight weight_unit net_weight gross_weight size uom unit pack_size quantity_label selling_unit weight_text unit_text package_weight category categories category_url breadcrumbs attributes extra_attributes specifications variants parsed_products last_scraped_date crawl_date updated_at parsed_at scraped_at scraped_date short_description description barcode variant_count has_variants shelf_life storage_info ingredients nutritional rating review_count tags'.split()}
# Exclude raw_response, not needed. Nested parsed arrays are preserved for validation.

def txt(v):
    return str(v).strip() if v is not None and not isinstance(v,(dict,list,bool)) else ''
def first(*vs):
    return next((v for v in vs if v is not None and v!='' and v!=[] and v!={}),None)
def norm(v):return re.sub(r'[^a-z0-9]+',' ',txt(v).lower()).strip()
def retailer(v):return ALIASES.get(txt(v).lower().removeprefix('www.'))
def number(v):
    if isinstance(v,bool):return None
    if isinstance(v,str):
        v=re.sub(r'^(AED|DHS\.?)\s*|\s*(AED|DHS\.?)$','',v.strip(),flags=re.I).replace(',','')
        if not re.fullmatch(N,v):return None
    try:
        n=float(v)
        return round(n,2) if math.isfinite(n) and n>0 else None
    except (TypeError,ValueError,OverflowError):return None

def http_url(v):
    s=txt(v)
    try:
        u=urlsplit(s)
        if u.scheme not in ('http','https') or not u.hostname or u.username or u.password or len(s)>2048 or re.search(r'\s',s) or len(re.findall(r'https?://',s,re.I))!=1:return None
        return s
    except ValueError:return None

def canonical_url(v):
    s=http_url(v)
    if not s:return ''
    u=urlsplit(s); q=[(k,v) for k,v in parse_qsl(u.query,keep_blank_values=True) if not k.lower().startswith('utm_') and k.lower() not in ('lang','fbclid','gclid')]
    return urlunsplit(('https',u.hostname.lower().removeprefix('www.'),u.path.rstrip('/') or '/',urlencode(sorted(q)),''))

def day(v):
    if isinstance(v,(dt.datetime,dt.date)):return v.date().isoformat() if isinstance(v,dt.datetime) else v.isoformat()
    s=txt(v).replace('_','-')
    for f in (s[:10],):
        try:return dt.date.fromisoformat(f).isoformat()
        except ValueError:pass
    try:return dt.datetime.strptime(s[:10],'%d-%m-%Y').date().isoformat()
    except ValueError:return None

def stock(d):
    a=d.get('in_stock'); b=txt(first(d.get('stock_status'),d.get('availability'))).lower()
    b=re.sub(r'^https?://schema.org/','',b)
    if isinstance(a,str):a={'true':True,'false':False,'=true()':True,'=false()':False}.get(a.lower())
    status=False if re.search(r'out\s*of\s*stock|unavailable|sold\s*out',b) else True if re.search(r'in\s*stock|instock|available in stock',b) else None
    return None if isinstance(a,bool) and status is not None and a!=status else a if isinstance(a,bool) else status

def qparse(v, unit=None):
    s=txt(v).lower().replace('–','-').replace('—','-').replace('×','x')
    s=re.sub(r'\d+(?:,\d+)+',lambda m:m.group(0).replace(',','') if re.fullmatch(r'\d{1,3}(?:,\d{3})+',m.group(0)) else m.group(0),s)
    if re.search(r'\d,\d',s):return None
    if not s:return None
    s=re.sub(r'\b(?:appr|approx)\.\s*(?=\d)','approx ',s)
    s=re.sub(rf'(?<=\d)\s*-\s*(?={U}\b)',' ',s)
    if re.fullmatch(N,s) and txt(unit).lower() in UNITS:s+=' '+txt(unit).lower()
    def make(a,b,u,typ):
        base,f=UNITS[u]; a=float(a)*f;b=float(b)*f
        if not 0<a<=b or b>100000 or base=='pc' and (a%1 or b%1):return None
        return {'min':a,'max':b,'unit':base,'kind':typ,'label':txt(v)}
    # The unit may appear on either side: 3 x 170g, 170g x 3 cans,
    # 237mlx24 Pieces. Keep the total selling-pack amount when explicit.
    m=re.search(rf'(?<![\d.])({N})\s*({U})\s*x\s*(\d+)(?![\d.])(?:\s*(?:pcs?|pieces?|cans?|bottles?|packs?))?\b',s)
    if m:return make(float(m[1])*float(m[3]),float(m[1])*float(m[3]),m[2],'approx' if re.search(r'\bapprox|\babout|\baverage',s) else 'exact')
    m=re.search(rf'(?<![\d.])({N})\s*x\s*({N})\s*({U})\b',s)
    if m:return make(float(m[1])*float(m[2]),float(m[1])*float(m[2]),m[3],'approx' if re.search(r'\bapprox|\babout|\baverage',s) else 'exact')
    m=re.search(rf'(?<![\d.])({N})\s*({U})?\s*(?:-|\bto\b)\s*({N})\s*({U})\b',s)
    if m:
        ua,ub=m[2] or m[4],m[4]
        if UNITS[ua][0]!=UNITS[ub][0]:return None
        low=float(m[1])*UNITS[ua][1]/UNITS[ub][1]
        return make(low,m[3],ub,'range')
    # Don't interpret a trailing piece count as fixed when the input is a malformed range.
    if re.search(r'\d\s*(?:-|to)\s*\d',s):return None
    m=re.search(rf'(?<![\d.])({N})\s*({U})\b',s)
    if m:
        typ='approx' if re.search(r'\bapprox|\babout|\baverage|\bvariable',s) else 'exact'
        return make(m[1],m[1],m[2],typ)
    return None

# Read explicitly labelled package metadata, including case variations and
# dictionary-shaped source fields. No number is inferred from barcodes/SKUs.
def structured_fields(d):
    pairs={}
    for name in ('attributes','extra_attributes','specifications'):
        obj=d.get(name)
        if isinstance(obj,str):
            try:obj=json.loads(obj)
            except (ValueError,TypeError):continue
        if isinstance(obj,dict):
            for k,v in obj.items():pairs.setdefault(norm(k),v)
        elif isinstance(obj,list):
            for x in obj:
                if isinstance(x,dict) and first(x.get('name'),x.get('key'),x.get('label')):
                    pairs.setdefault(norm(first(x.get('name'),x.get('key'),x.get('label'))),first(x.get('value'),x.get('text')))
    return pairs

def field_quantity(value, fallback_unit=None):
    if isinstance(value,dict):
        return qparse(first(value.get('value'),value.get('amount'),value.get('text'),value.get('label')),first(value.get('unit'),value.get('uom'),fallback_unit))
    return qparse(value,fallback_unit)

def description_quantities(value):
    """Only isolated or explicitly labelled selling-quantity lines.
    Never scan arbitrary recipes, nutrition statements or promotional prose."""
    if not isinstance(value,str) or len(value)>100000:return []
    text=html.unescape(value)
    text=re.sub(r'<(?:br\s*/?|/p|/div|/li|/tr|/h[1-6])\s*>','\n',text,flags=re.I)
    text=re.sub(r'<[^>]*>',' ',text)
    out=[]
    prefix=r'(?:approx(?:imately)?\.?\s+)?(?:net\s+weight|pack(?:age)?\s+size|pack(?:age)?\s+weight|weight|pack\s+contents?|selling\s+size|quantity)\s*[:=]\s*'
    amount=rf'(?:approx(?:imately)?\.?|appr\.?|about|average|~)?\s*{N}\s*(?:{U})?(?:\s*(?:x|×|-|–|—|to)\s*{N}\s*)?\s*(?:{U})\s*(?:\(?\s*(?:approx(?:imately)?\.?|about|average)\s*\)?)?(?:\s*(?:/|per)\s*(?:box|pack|tray|bag|carton|piece))?'
    for line in text.splitlines():
        line=' '.join(line.split()).strip(' .')
        if not line or len(line)>160:continue
        m=re.fullmatch(rf'(?P<prefix>{prefix})?(?P<quantity>{amount})',line,re.I)
        if not m:continue
        stated=m['quantity']
        if m['prefix'] and re.search(r'approx',m['prefix'],re.I):stated='Approx '+stated
        q=qparse(stated)
        if q:out.append(q)
    return out

def quantity(d,title):
    a=structured_fields(d)
    unit=first(d.get('weight_unit'),d.get('uom'),a.get('weight unit'),a.get('unit'))
    explicit=[field_quantity(x,unit) for x in (d.get('weight'),d.get('size'),d.get('net_weight'),d.get('package_weight'),d.get('pack_size'),d.get('quantity_label'),d.get('weight_text'),d.get('unit_text'),d.get('unit'),*(a.get(k) for k in ('weight','net weight','pack size','package size','package weight','selling size','quantity label')))]
    description=[q for v in (d.get('short_description'),d.get('description')) for q in description_quantities(v)]
    named=qparse(title); raw=qparse(re.split(r'/',txt(d.get('raw_price_text')),maxsplit=1)[-1]) if '/' in txt(d.get('raw_price_text')) else None
    # A price per kg is an explicit selling unit, not an inferred weight.
    if not raw and re.search(r'/\s*(kg|g|ml|l|pc)\s*$',txt(d.get('raw_price_text')),re.I):raw=qparse('1 '+txt(d['raw_price_text']).split('/')[-1].strip())
    candidates=[x for x in [named,raw,*explicit,*description] if x]
    if not candidates:return None,['unknown_quantity']
    # Prefer mass/volume over supplemental piece counts, but keep the conflict flagged.
    mass=[x for x in candidates if x['unit']!='pc']; use=mass or candidates
    chosen=next((x for x in use if x['kind']=='range'),next((x for x in use if x['kind']=='approx'),use[0]))
    flags=[]
    for x in candidates:
        if x['unit']!=chosen['unit']:
            flags.append('multiple_quantity_dimensions');continue
        if x['max']<chosen['min'] or x['min']>chosen['max']:flags.append('quantity_conflict')
    # SKU can be stale, so discrepancies are review-only, not quantity sources.
    sk=qparse(d.get('sku'))
    if sk and sk['unit']==chosen['unit'] and (sk['min'],sk['max'])!=(chosen['min'],chosen['max']):flags.append('sku_quantity_disagreement')
    if chosen['kind']!='exact':flags.append('variable_or_approx_quantity')
    return chosen,sorted(set(flags))

def merge_single(parent,child):
    out={**parent}
    for k,v in child.items():
        if v is not None and v!='' and v!=[] and v!={}:out[k]=v
    if not child.get('name') and (not child.get('title') or norm(child.get('title'))=='default title'):out['name']=first(parent.get('name'),parent.get('title'))
    if 'price' in child and child['price'] is not None and child.get('current_price') is None:out['current_price']=child['price']
    if 'in_stock' in child and child['in_stock'] is not None and not child.get('stock_status'):out.pop('stock_status',None)
    return out

def variants(p):
    arrays=[a for a in (p.get('parsed_products'),p.get('variants')) if isinstance(a,list) and a]
    if not arrays:
        a=p.get('attributes'); nested=a.get('variants') if isinstance(a,dict) else None
        if isinstance(nested,list) and nested:
            # Shopify nested variants can have no separate image; do not reuse another variant's photo.
            arrays=[nested]
    if not arrays:return [(p,[])]
    def array_map(a):
        return {txt(first(v.get('sku'),v.get('product_id'),v.get('id'))): number(first(v.get('current_price'),v.get('price'))) for v in a if isinstance(v,dict) and first(v.get('sku'),v.get('product_id'),v.get('id'))}
    array_flags=[]
    if len(arrays)>1:
        maps=[array_map(a) for a in arrays]
        if set(maps[0])!=set(maps[1]) or any(maps[0][k] is not None and maps[1][k] is not None and maps[0][k]!=maps[1][k] for k in maps[0].keys() & maps[1].keys()):array_flags=['variant_array_conflict']
    a=max(arrays,key=lambda x:(len(x),sum(bool(isinstance(v,dict) and (v.get('current_price') is not None or v.get('price') is not None)) for v in x)))
    if len(a)==1 and isinstance(a[0],dict) and (not a[0].get('sku') or not p.get('sku') or txt(a[0].get('sku'))==txt(p.get('sku'))):return [(merge_single(p,a[0]),array_flags)]
    out=[]
    for v in a:
        if not isinstance(v,dict):continue
        # inherit only shared page metadata, never parent offer price/stock/quantity/image/sku.
        d={k:p.get(k) for k in ('website','product_url','currency','category','categories','category_url','breadcrumbs','last_scraped_date','crawl_date','updated_at','parsed_at','scraped_at','scraped_date','brand','country_of_origin','origin')}
        d.update(v)
        if not d.get('currency'):d['currency']=p.get('currency')
        d['product_url']=first(v.get('product_url'),v.get('url'),p.get('product_url'))
        d['name']=first(v.get('name'),v.get('title'))
        if v.get('title') and not v.get('name') and p.get('name') and qparse(v['title']):d['name']=txt(p['name'])+' '+txt(v['title'])
        out.append((d,array_flags+([] if d.get('name') else ['missing_variant_title'])))
    return out

def offer(p,d,flags,source,snapshot=None):
    flags=list(flags); store=retailer(first(d.get('website'),p.get('website'))); raw_store=txt(first(d.get('website'),p.get('website')))
    url=http_url(first(d.get('url'),d.get('product_url'))); parent_url=http_url(p.get('product_url')) or url
    name=txt(first(d.get('name'),d.get('title'),d.get('product_name'))); sku=txt(d.get('sku')); ext=txt(first(d.get('product_id'),d.get('id')))
    if not store:flags.append('unknown_retailer')
    if not url:flags.append('invalid_url')
    elif store and urlsplit(url).hostname.lower().removeprefix('www.') not in DOMAINS.get(store,set()):flags.append('unverified_retailer_domain')
    if not name:flags.append('missing_title')
    if not sku:flags.append('missing_sku')
    a=structured_fields(d)
    price=number(first(d.get('current_price'),d.get('price'),d.get('special_price')))
    if d.get('special_price') is not None and d.get('current_price') is None:price=number(d['special_price']) or price
    regular=number(first(d.get('regular_price'),d.get('original_price'),d.get('msrp'),d.get('msrp_price')))
    if regular is None and d.get('special_price') is not None:regular=number(d.get('price'))
    currency=txt(first(d.get('currency'),p.get('currency'))).upper()
    if price is None:flags.append('invalid_price')
    if currency!='AED':flags.append('currency_not_confirmed_aed')
    if regular is not None and price is not None and regular<price:flags.append('regular_price_below_current');regular=None
    st=stock(d)
    if st is None:flags.append('unknown_or_conflicting_stock')
    q,qflags=quantity(d,name);flags.extend(qflags)
    brand=txt(d.get('brand')); origin=txt(first(d.get('country_of_origin'),d.get('origin'),a.get('origin'),a.get('country of origin'),a.get('country')))
    if brand.lower() in COUNTRY or brand and norm(brand)==norm(origin):
        if not origin and brand.lower() in COUNTRY:origin=brand
        brand='';flags.append('country_in_brand')
    if origin and (len(origin)>60 or re.search(r'[{};<>\\=()]',origin)):origin='';flags.append('invalid_origin')
    category=txt(d.get('category'))
    if not category or category.startswith('http'):
        cats=d.get('categories'); category=' > '.join(txt(x) for x in cats if txt(x)) if isinstance(cats,list) else ''
        if not category:category=txt(d.get('category_url')).rstrip('/').split('/')[-1].replace('-',' ')
    # Exact selected variant image only; no fallback to sibling or different vendor.
    img=next((http_url(x) for x in [d.get('main_image'),d.get('image'),d.get('product_image'),*((d.get('images') or []) if isinstance(d.get('images'),list) else [])] if http_url(x)),None)
    if not img:flags.append('missing_valid_variant_image')
    stamp=first(d.get('parsed_at'),d.get('updated_at'),d.get('scraped_at'),p.get('parsed_at'),p.get('updated_at'),p.get('scraped_at'))
    observed=day(stamp) or day(first(d.get('last_scraped_date'),d.get('crawl_date'),d.get('scraped_date')))
    if not observed and snapshot:
        observed=snapshot;flags.append('snapshot_date_only_unverified')
    if not observed:flags.append('unknown_observation_date')
    if snapshot and observed and observed!=snapshot:flags.append('snapshot_date_mismatch')
    if re.search(r'pre[- ]?order',txt(d.get('short_description')),re.I):flags.append('preorder')
    return dict(retailer=store,raw_retailer=raw_store,sku=sku,external_id=ext,title=name,product_url=url,parent_url=parent_url,price=price,regular_price=regular,currency=currency,in_stock=st,quantity=q,brand=brand,origin=origin,category=category,image_url=img,barcode=txt(d.get('barcode')),observed_date=observed,observed_at_raw=stamp,source=source,source_id=txt(p.get('_id')),details={k:d.get(k) for k in ('short_description','description','ingredients','nutritional','shelf_life','storage_info','rating','review_count','tags','attributes') if d.get(k) is not None},flags=sorted(set(flags)))

def mongo_rows(p,source,snapshot=None):return [offer(p,d,f,source,snapshot) for d,f in variants(p)]

def excel_rows(path):
    import openpyxl
    w=openpyxl.load_workbook(path,read_only=True,data_only=True); it=w['Full_PDP'].values; headers=next(it)
    for row in it:
        r=dict(zip(headers,row)); d={**r,'product_url':r.get('url'),'main_image':r.get('image'),'regular_price':r.get('original_price'),'category':r.get('primary_category'),'weight':r.get('unit'),'country_of_origin':r.get('origin'),'updated_at':r.get('updated_at')}
        try:a=json.loads(r.get('variants') or '[]')
        except (ValueError,TypeError):a=[]
        if isinstance(a,list) and a:
            vv=[]
            for v in a:
                if not isinstance(v,dict):continue
                v=dict(v)
                if v.get('title') and not v.get('name'):v['name']=txt(d.get('name'))+' '+txt(v['title'])
                if v.get('size') and not v.get('name'):v['name']=txt(d.get('name'))+' '+txt(v['size'])
                if v.get('weight_unit'):v['uom']=v['weight_unit']
                if v.get('special_price') is not None:v['current_price']=v['special_price'];v['regular_price']=v.get('price')
                if not v.get('sku') and len(a)==1:v['sku']=d.get('sku')
                vv.append(v)
            d['variants']=vv
        else:d['variants']=[]
        yield from mongo_rows(d,'excel')
    w.close()

HARD={'snapshot_date_only_unverified','variant_array_conflict','unknown_retailer','invalid_url','unverified_retailer_domain','missing_title','missing_sku','invalid_price','currency_not_confirmed_aed','unknown_observation_date','snapshot_date_mismatch'}
QWARN={'unknown_quantity','quantity_conflict','multiple_quantity_dimensions','sku_quantity_disagreement','variable_or_approx_quantity'}
def ident(r):return (r['retailer'],r['sku'])
def signature(r):return (canonical_url(r['parent_url']),norm(r['title']),r['quantity'] and tuple(r['quantity'][k] for k in ('unit','min','max','kind')))
def eligible(r):return not set(r['flags']) & HARD

def existing_csv(path):
    if not path:return []
    with open(path,encoding='utf-8-sig',newline='') as f:
        r=csv.DictReader(f); required={'id','retailer','sku','product_url','title','brand','base_qty','base_unit','currency','price'}
        if not required.issubset(r.fieldnames or []):raise ValueError('Existing listing CSV missing columns: '+', '.join(sorted(required-set(r.fieldnames or []))))
        rows=list(r)
        if not rows:raise ValueError('Existing listing CSV is empty')
        return rows

def match(row, old):
    if canonical_url(row['parent_url'])!=canonical_url(old.get('product_url')):return 'url_changed_or_shared_sku'
    if norm(row['title'])!=norm(old.get('title')):return 'title_changed'
    if not eligible(row):return 'invalid_source'
    if set(row['flags']) & QWARN:return 'quantity_needs_review'
    if 'regular_price_below_current' in row['flags']:return 'price_needs_review'
    q=row['quantity']; oldq=qparse(old.get('base_qty'),old.get('base_unit'))
    if not q or not oldq or q['kind']!='exact' or (q['min'],q['unit'])!=(oldq['min'],oldq['unit']):return 'quantity_changed_or_unknown'
    if norm(row['brand'])!=norm(old.get('brand')):return 'brand_changed'
    if txt(old.get('currency')).upper()!='AED':return 'currency_changed'
    return 'exact_match'

def jsondefault(x):return x.isoformat() if isinstance(x,(dt.datetime,dt.date)) else str(x)
def write_jsonl(path,rows):
    with path.open('w',encoding='utf-8') as f:
        for r in rows:f.write(json.dumps(r,default=jsondefault,ensure_ascii=False)+'\n')
def sql_literal(s):return "'"+s.replace("'","''")+"'"

def sql_history(path,rows):
    # Date-level observations are intentionally separate from timestamptz history.
    # No guessed timezone; existing chart API will need to read this table explicitly.
    with path.open('w',encoding='utf-8') as f:
        f.write('BEGIN;\nSET LOCAL standard_conforming_strings = on;\nSET LOCAL statement_timeout = \'120s\';\n')
        f.write('''CREATE TABLE IF NOT EXISTS public.grocery_daily_price_observations (
  listing_id uuid NOT NULL REFERENCES public.grocery_listings(id) ON DELETE CASCADE,
  observed_date date NOT NULL,
  price numeric NOT NULL CHECK (price > 0),
  in_stock boolean,
  source text NOT NULL,
  PRIMARY KEY (listing_id, observed_date)
);
ALTER TABLE public.grocery_daily_price_observations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.grocery_daily_price_observations FROM anon, authenticated;
GRANT SELECT ON public.grocery_daily_price_observations TO service_role;
''')
        for i in range(0,len(rows),500):
            batch=rows[i:i+500]; data=sql_literal(json.dumps(batch,ensure_ascii=True,default=jsondefault,separators=(',',':')))
            f.write(f'''INSERT INTO public.grocery_daily_price_observations(listing_id,observed_date,price,in_stock,source)
SELECT l.id, x.observed_date, x.price, x.in_stock, x.source
FROM jsonb_to_recordset({data}::jsonb) AS x(id uuid, retailer text, sku text, product_url text, title text, brand text, base_qty numeric, base_unit text, observed_date date, price numeric, in_stock boolean, source text)
JOIN public.grocery_listings l ON l.id=x.id AND l.retailer=x.retailer AND l.sku=x.sku AND l.product_url=x.product_url AND l.title=x.title AND l.brand IS NOT DISTINCT FROM x.brand AND l.base_qty=x.base_qty AND l.base_unit=x.base_unit AND l.currency='AED'
ON CONFLICT (listing_id,observed_date) DO NOTHING;\n''')
        f.write('COMMIT;\n')

def reconcile(rows,old,out):
    grouped=collections.defaultdict(list); invalid=[]
    for r in rows:
        if eligible(r):grouped[ident(r)].append(r)
        else:invalid.append(r)
    existing=collections.defaultdict(list)
    for x in old:existing[(retailer(x.get('retailer')),txt(x.get('sku')))].append(x)
    plan=[]; history=[]; collisions=[]; chosen=[]; counts=collections.Counter()
    for k,rs in sorted(grouped.items()):
        # Prefer observed dates, then dated snapshots over consolidated/Excel on ties.
        latest=max(r['observed_date'] for r in rs); candidates=[r for r in rs if r['observed_date']==latest]
        priority=lambda r: 2 if r['source'].startswith('products_') else 1 if r['source']=='products' else 0
        best=max(map(priority,candidates)); candidates=[r for r in candidates if priority(r)==best]
        # SKU collision across URLs or same-day conflicting price/stock/quantity must not be silently resolved.
        if len({canonical_url(r['parent_url']) for r in rs})>1 or len({signature(r) for r in candidates})>1:
            # Across historical days, title edits/pack changes can occur. Keep latest for review, no history.
            identity_conflict=True
        else:identity_conflict=False
        row=candidates[0]; chosen.append(row)
        current_conflict=len({(signature(r),r['price'],r['in_stock']) for r in candidates})>1
        if current_conflict or identity_conflict:
            reason='source_identity_or_observation_conflict';collisions.extend(candidates)
        elif len(existing[k])>1:reason='existing_identity_conflict'
        elif not existing[k]:reason='new_candidate' if old else 'unreconciled_candidate'
        else:reason=match(row,existing[k][0])
        oldrow=existing[k][0] if len(existing[k])==1 else None
        counts[reason]+=1
        plan.append(dict(status=reason,listing_id=oldrow.get('id') if oldrow else None,old_price=oldrow.get('price') if oldrow else None,**row))
        if reason!='exact_match':continue
        try: oid=str(uuid.UUID(oldrow['id']))
        except (ValueError,KeyError):continue
        byday=collections.defaultdict(list)
        for r in rs:
            if r['source'].startswith('products_') and match(r,oldrow)=='exact_match':byday[r['observed_date']].append(r)
        for date,dayrows in sorted(byday.items()):
            if len({(r['price'],r['in_stock']) for r in dayrows})!=1:continue
            r=dayrows[0]
            history.append(dict(id=oid,retailer=oldrow['retailer'],sku=oldrow['sku'],product_url=oldrow['product_url'],title=oldrow['title'],brand=oldrow.get('brand') or None,base_qty=oldrow['base_qty'],base_unit=oldrow['base_unit'],observed_date=date,price=r['price'],in_stock=r['in_stock'],source=r['source']))
    missing=[x for k,xs in existing.items() if k not in grouped for x in xs]
    write_jsonl(out/'catalog_candidates.jsonl',chosen);write_jsonl(out/'reconciliation.jsonl',plan);write_jsonl(out/'rejected.jsonl',invalid);write_jsonl(out/'conflicts.jsonl',collisions);write_jsonl(out/'existing_not_observed.jsonl',missing);write_jsonl(out/'daily_history_candidates.jsonl',history)
    fields=['status','listing_id','retailer','sku','title','price','old_price','currency','in_stock','observed_date','source','brand','origin','category','product_url','image_url','quantity','flags']
    with (out/'reconciliation.csv').open('w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=fields,extrasaction='ignore');w.writeheader()
        for r in plan:
            r={k:(json.dumps(v,ensure_ascii=False) if isinstance(v,(list,dict)) else v) for k,v in r.items()}
            # Prevent spreadsheet formula injection in externally sourced cells.
            w.writerow({k:("'"+v if isinstance(v,str) and v.startswith(('=','+','-','@','\t','\r')) else v) for k,v in r.items()})
    summary=dict(raw_observations=len(rows),valid_identity_candidates=len(grouped),rejected_observations=len(invalid),reconciliation=dict(counts),existing_not_observed=len(missing),daily_history_candidates=len(history),retailers=dict(collections.Counter(r['retailer'] for r in chosen)),flags=dict(collections.Counter(f for r in chosen for f in r['flags'])))
    coverage=collections.Counter((r['source'],r['retailer']) for r in rows if r['retailer'])
    summary['latest_observed_date']=max((r['observed_date'] for r in chosen),default=None)
    summary['latest_dated_collection']=max((r['source'] for r in rows if r['source'].startswith('products_')),default=None)
    latest_keys={ident(r) for r in rows if eligible(r) and r['source']==summary['latest_dated_collection']}
    summary['existing_absent_from_latest_snapshot']=sum(len(xs) for k,xs in existing.items() if k not in latest_keys) if summary['latest_dated_collection'] else None
    if summary['latest_dated_collection']:
        write_jsonl(out/'existing_absent_from_latest_snapshot.jsonl',[x for k,xs in existing.items() if k not in latest_keys for x in xs])
    summary['source_coverage']={source:{ret:n for (s,ret),n in coverage.items() if s==source} for source in sorted({s for s,_ in coverage})}
    if old and history:
        sql_history(out/'create_daily_history.sql',[])
        batches=out/'history_batches';batches.mkdir()
        for start in range(0,len(history),1000):sql_history(batches/f'{start//1000+1:04d}.sql',history[start:start+1000])
    (out/'summary.json').write_text(json.dumps(summary,indent=2),encoding='utf-8');print(json.dumps(summary,indent=2))
    return summary

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--mongo',action='store_true');p.add_argument('--uri',default='mongodb://127.0.0.1:27018/?directConnection=true');p.add_argument('--excel');p.add_argument('--existing');p.add_argument('--history',action='store_true');p.add_argument('--days',type=int,default=2);p.add_argument('--out',required=True);a=p.parse_args()
    if not a.mongo and not a.excel:p.error('choose --mongo and/or --excel')
    if a.days<1:p.error('--days must be positive')
    out=Path(a.out);out.mkdir(parents=True,exist_ok=False);rows=[]
    if a.mongo:
        from pymongo import MongoClient
        with MongoClient(
            a.uri,
            serverSelectionTimeoutMS=30000,
            connectTimeoutMS=20000,
            socketTimeoutMS=120000,
            appname='bazariyaa-readonly-staging'
) as client:
            db=client['grocery_db']; names=sorted(n for n in db.list_collection_names() if re.fullmatch(r'products_\d{4}_\d{2}_\d{2}',n)); selected=names if a.history else names[-a.days:]
            for n in ['products',*selected]:
                print('Reading',n,flush=True); snapshot=day(n.removeprefix('products_')) if n!='products' else None
                with db[n].find({},PROJECTION,batch_size=20,max_time_ms=120000) as cursor:
                    for doc in cursor:rows.extend(mongo_rows(doc,n,snapshot))
    if a.excel:rows.extend(excel_rows(a.excel))
    write_jsonl(out/'normalized_observations.jsonl',rows);reconcile(rows,existing_csv(a.existing),out)
if __name__=='__main__':main()
