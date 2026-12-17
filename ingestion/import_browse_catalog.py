"""One-time supplemental offer import. Preview rolls back; apply checks preview digest."""
import argparse, collections, datetime, getpass, hashlib, json, math
from pathlib import Path
from urllib.parse import urlsplit
FIELDS='retailer sku sku_key title brand category product_url image_url price observed_date source source_stock quantity_kind quantity_min quantity_max quantity_unit quantity_label shared_page external_id flags origin'.split()
DOMAINS={'barakatfresh.ae':{'barakatfresh.ae'},'alnamoosfresh':{'alnamoosfresh.ae'},'bigfresh':{'bigfresh.ae'},'falconfresh':{'falconfresh.ae','falconfresh.com'},'razitrade':{'razitrade.com','razitrade.ae'},'freshleafuae':{'freshleafuae.com'},'kibsons.com':{'kibsons.com'},'thefreshmarketdubai':{'thefreshmarketdubai.com'},'farzana':{'farzana.ae'},'sunberryfresh.com':{'sunberryfresh.com'}}
def validate(r):
    if set(r)==set(FIELDS)-{'origin'}:r['origin']=None # accept old bulk exports
    if set(r)!=set(FIELDS):raise ValueError('Unexpected row fields')
    if r['origin'] is not None and (not isinstance(r['origin'],str) or not r['origin'].strip() or len(r['origin'])>60 or any(c in r['origin'] for c in '{};<>\\=()')):raise ValueError('Invalid source origin')
    if r['retailer'] not in DOMAINS or not r['sku'].strip() or not r['title'].strip() or r['sku_key']!=r['sku'].strip().casefold():raise ValueError('Invalid identity')
    u=urlsplit(r['product_url']);host=(u.hostname or '').removeprefix('www.')
    if u.scheme not in ('http','https') or u.username or u.password or host not in DOMAINS[r['retailer']]:raise ValueError('Invalid retailer URL')
    if type(r['price']) not in (int,float) or not math.isfinite(r['price']) or not 0<r['price']<=1e7:raise ValueError('Invalid price')
    datetime.date.fromisoformat(r['observed_date'])
    if r['quantity_kind']=='unknown':
        if any(r[k] is not None for k in ('quantity_min','quantity_max','quantity_unit')):raise ValueError('Unknown quantity has numeric values')
    elif r['quantity_kind'] not in ('exact','range','approx') or r['quantity_unit'] not in ('g','ml','pc') or not 0<r['quantity_min']<=r['quantity_max']<=1e7:raise ValueError('Invalid quantity')
    if r['source_stock'] is not None and type(r['source_stock']) is not bool:raise ValueError('Invalid stock')
    if type(r['shared_page']) is not bool or not isinstance(r['flags'],list):raise ValueError('Invalid flags')
def load(path):
    rows=[json.loads(l) for l in path.read_text(encoding='utf-8').splitlines() if l.strip()]
    seen=set()
    for r in rows:
        validate(r);k=(r['retailer'],r['sku_key'])
        if k in seen:raise ValueError('Duplicate identity')
        seen.add(k)
    if not rows:raise ValueError('Empty input')
    return rows
# Metadata-only reconciliation uses an actual staged source observation at
# the same date/collection and same seller/SKU/URL/title/price. It never
# changes a known pack, price, stock, history, offer ID or raw brand.
def evidence_candidates(path):
    import grocery_ingest as g
    groups=collections.defaultdict(list)
    for line in path.read_text(encoding='utf-8').splitlines():
        if not line.strip():continue
        r=json.loads(line)
        if not g.eligible(r) or not r.get('source','').startswith('products_'):continue
        if r.get('retailer') not in DOMAINS or not r.get('sku') or not r.get('observed_date'):continue
        key=(r['retailer'],r['sku'].strip().casefold(),r['observed_date'],r['source'])
        groups[key].append(r)
    return groups

def metadata_plan(live,groups):
    import grocery_ingest as g
    from decimal import Decimal
    plan=[];stats=collections.Counter()
    for b in live:
        key=(b['retailer'],b['sku_key'],str(b['observed_date']),b['source'])
        rs=groups.get(key,[])
        if not rs:stats['no_same_observation']+=1;continue
        if any(r.get('title')!=b['title'] or r.get('product_url')!=b['product_url'] or r.get('currency')!='AED'
               or r.get('price') is None or Decimal(str(r['price']))!=Decimal(str(b['price']))
               or (r.get('brand') or '')!=(b.get('brand') or '') for r in rs):
            stats['identity_or_price_changed']+=1;continue
        if any(set(r.get('flags',[])) & {'quantity_conflict','multiple_quantity_dimensions','sku_quantity_disagreement','invalid_origin'} for r in rs):
            stats['conflicting_evidence']+=1;continue
        # Every copy of a same-day observation must agree on pack and origin.
        signatures={(json.dumps(r.get('quantity'),sort_keys=True),r.get('origin') or '') for r in rs}
        if len(signatures)!=1:stats['conflicting_evidence']+=1;continue
        r=rs[0];q=r.get('quantity');origin=r.get('origin') or None
        changes={}
        if not b.get('origin') and origin and len(origin)<=60 and not any(c in origin for c in '{};<>\\=()'):
            changes['origin']=origin
        if (b['quantity_kind']=='unknown' and b['quantity_min'] is None and b['quantity_max'] is None and b['quantity_unit'] is None
            and not set(b.get('flags') or []) & {'quantity_conflict','multiple_quantity_dimensions','sku_quantity_disagreement'}
            and q and q.get('kind') in ('exact','approx','range') and q.get('unit') in ('g','ml','pc') and q.get('label')
            and 0<q['min']<=q['max']<=100000 and (q['kind']!='exact' or q['min']==q['max'])):
            flags=set(b.get('flags') or [])-{'unknown_quantity','variable_or_approx_quantity'}
            if q['kind']!='exact':flags.add('variable_or_approx_quantity')
            changes.update(quantity_kind=q['kind'],quantity_min=q['min'],quantity_max=q['max'],quantity_unit=q['unit'],quantity_label=q['label'],flags=sorted(flags))
        if changes:
            plan.append({'retailer':b['retailer'],'sku_key':b['sku_key'],'observed_date':str(b['observed_date']),'source':b['source'],
                         'product_url':b['product_url'],'title':b['title'],'price':str(b['price']),
                         'before':{k:b[k] for k in changes},'changes':changes})
            stats['proposed']+=1
        else:stats['no_missing_evidence_to_fill']+=1
    return sorted(plan,key=lambda x:(x['retailer'],x['sku_key'])),dict(stats)

def refresh_evidence(a):
    import psycopg
    from psycopg.rows import dict_row
    from psycopg.types.json import Jsonb
    groups=evidence_candidates(a.input)
    input_hash=hashlib.sha256(a.input.read_bytes()).hexdigest()
    conn=psycopg.connect(getpass.getpass('Supabase PostgreSQL connection string (hidden): '),connect_timeout=30,row_factory=dict_row)
    try:
        with conn.cursor() as c:
            c.execute("set local statement_timeout='300s'")
            c.execute('select pg_advisory_xact_lock(872613041)')
            c.execute('select '+','.join(FIELDS)+' from public.grocery_browse_offers order by retailer,sku_key'+(' for update' if a.apply else ''))
            plan,stats=metadata_plan(c.fetchall(),groups)
            digest=hashlib.sha256(json.dumps(plan,sort_keys=True,default=str).encode()).hexdigest()
            summary=dict(mode='apply' if a.apply else 'preview',operation='refresh_evidence',input_sha256=input_hash,plan_sha256=digest,changes=len(plan),stats=stats)
            if a.apply:
                prev=json.loads(a.verified_preview.read_text())
                if prev.get('mode')!='preview' or prev.get('operation')!='refresh_evidence' or prev.get('input_sha256')!=input_hash or prev.get('plan_sha256')!=digest:
                    raise RuntimeError('Source or live metadata changed after preview; review a new preview')
                for p in plan:
                    keys=list(p['changes'])
                    c.execute('update public.grocery_browse_offers set '+','.join(k+'=%s' for k in keys)+' where retailer=%s and sku_key=%s',
                              tuple(Jsonb(p['changes'][k]) if k=='flags' else p['changes'][k] for k in keys)+(p['retailer'],p['sku_key']))
                    if c.rowcount!=1:raise RuntimeError('Evidence update did not affect exactly one row')
                if any('quantity_kind' in p['changes'] for p in plan):
                    c.execute('refresh materialized view concurrently public.grocery_grouped_metadata_cache')
                    c.execute('analyze public.grocery_grouped_metadata_cache')
        if a.apply:conn.commit()
        else:conn.rollback()
        a.out.mkdir();(a.out/'summary.json').write_text(json.dumps(summary,indent=2));(a.out/'evidence_plan.json').write_text(json.dumps(plan,indent=2,default=str));print(json.dumps(summary,indent=2))
    finally:conn.close()

def main():
    p=argparse.ArgumentParser();p.add_argument('--input',type=Path,default=Path('bulk_catalog.jsonl'));p.add_argument('--out',type=Path,required=True);p.add_argument('--apply',action='store_true');p.add_argument('--refresh-evidence',action='store_true',help='Preview/apply metadata-only reconciliation from normalized_observations.jsonl');p.add_argument('--verified-preview',type=Path);a=p.parse_args()
    if a.out.exists():raise SystemExit('Use a fresh output directory')
    if a.apply!=bool(a.verified_preview):raise SystemExit('Apply requires --verified-preview, preview does not')
    if a.refresh_evidence:
        refresh_evidence(a);return
    rows=load(a.input);digest=hashlib.sha256(a.input.read_bytes()).hexdigest()
    print('Validated',len(rows),'local offers',flush=True)
    import psycopg
    from psycopg.types.json import Jsonb
    conn=psycopg.connect(getpass.getpass('Supabase PostgreSQL connection string (hidden): '),connect_timeout=30)
    try:
        with conn.cursor() as c:
            c.execute('select pg_advisory_xact_lock(872613041)');c.execute("set local statement_timeout='180s'")
            c.execute('create temporary table incoming (like public.grocery_browse_offers including constraints) on commit drop')
            cols=','.join(FIELDS)
            with c.copy(f'copy incoming ({cols}) from stdin') as cp:
                for r in rows:cp.write_row([Jsonb(r[k]) if k=='flags' else r[k] for k in FIELDS])
            c.execute('select count(*) from incoming i join public.grocery_listings l on lower(trim(l.retailer))=i.retailer and lower(trim(l.sku))=i.sku_key');live_overlap=c.fetchone()[0]
            if live_overlap:raise RuntimeError(f'{live_overlap} input keys already live; regenerate manifest instead of duplicating')
            c.execute('select count(*) from incoming i join public.grocery_browse_offers b using(retailer,sku_key) where to_jsonb(i)<>to_jsonb(b)');conflicts=c.fetchone()[0]
            if conflicts:raise RuntimeError(f'{conflicts} existing supplemental rows differ; refusing overwrite')
            c.execute('select count(*) from incoming i join public.grocery_browse_offers b using(retailer,sku_key)');existing=c.fetchone()[0]
            c.execute('select count(*) from public.grocery_listings');live=c.fetchone()[0]
            c.execute('select count(*) from public.grocery_visible_browse_offers');before=c.fetchone()[0]
            summary=dict(input_sha256=digest,input_rows=len(rows),already_imported=existing,new_rows=len(rows)-existing,existing_live_listings=live,visible_before=before,retailers=dict(collections.Counter(r['retailer'] for r in rows)))
            if a.apply:
                prev=json.loads(a.verified_preview.read_text());
                if prev.get('mode')!='preview' or not prev.get('rollback_verified') or any(prev.get(k)!=v for k,v in summary.items()):raise RuntimeError('Preview differs; run a fresh preview')
            c.execute(f'insert into public.grocery_browse_offers ({cols}) select {cols} from incoming on conflict(retailer,sku_key) do nothing');inserted=c.rowcount
            if inserted!=summary['new_rows']:raise RuntimeError('Unexpected inserted count')
            c.execute('select count(*) from public.grocery_visible_browse_offers');after=c.fetchone()[0]
            if after!=before+inserted:raise RuntimeError('Visibility count mismatch')
            c.execute("select public.search_grocery_browse_offers('', '', 0, 1)");result=c.fetchone()[0]
            if result['total']!=after or len(result['items'])!=min(after,1):raise RuntimeError('Search smoke test failed')
            summary.update(visible_after=after,mode='apply' if a.apply else 'preview',applied=inserted if a.apply else 0,tested_inserts=inserted)
        if a.apply:conn.commit()
        else:
            conn.rollback()
            with conn.cursor() as c:
                c.execute('select count(*) from public.grocery_visible_browse_offers');summary['rollback_verified']=c.fetchone()[0]==before
            if not summary['rollback_verified']:raise RuntimeError('Rollback count mismatch')
        a.out.mkdir();(a.out/'summary.json').write_text(json.dumps(summary,indent=2));print(json.dumps(summary,indent=2))
    finally:conn.close()
if __name__=='__main__':main()
