import tempfile, unittest, json
from pathlib import Path
from grocery_ingest import *

def parent(**kw):
    return dict(website='barakatfresh.ae',product_url='https://barakatfresh.ae/apple-reds.html',name='Apple 500g',sku='a',currency='AED',current_price=5.5,regular_price=7,in_stock=True,weight='500g',brand='Barakat',main_image='https://media.barakatfresh.ae/a.jpg',updated_at='2026-12-13 06:48:00',**kw)

def old():return {'id':'0d21d94b-adae-4cc8-b20e-b33234bc6d3d','retailer':'barakatfresh.ae','sku':'a','title':'Apple 500g','brand':'Barakat','product_url':'https://barakatfresh.ae/apple-reds.html','base_qty':'500','base_unit':'g','currency':'AED','price':'7'}
class TestIngest(unittest.TestCase):
    def test_variant_price_stock_image_isolation(self):
        p=parent(variants=[{'sku':'a','name':'Apple 500g','current_price':5.5,'in_stock':True,'main_image':'https://media.barakatfresh.ae/a.jpg','weight':'500g'},{'sku':'b','name':'Apple 5kg','current_price':64.75,'in_stock':False,'weight':'5kg'}]);p['parsed_products']=p['variants'][:]
        rows=mongo_rows(p,'products_2026_12_13','2026-12-13');self.assertEqual(len(rows),2);self.assertEqual(rows[1]['price'],64.75);self.assertFalse(rows[1]['in_stock']);self.assertIsNone(rows[1]['image_url'])
    def test_multi_missing_fields_never_inherit(self):
        rows=mongo_rows(parent(variants=[{'sku':'a','name':'Apple 500g'},{'sku':'b','name':'Apple 5kg'}]),'products')
        self.assertIsNone(rows[1]['price']);self.assertIsNone(rows[1]['in_stock']);self.assertFalse(eligible(rows[1]))
    def test_single_stub_inherits(self):
        p=parent(variants=[{'sku':'a','price':6,'in_stock':False,'name':None,'weight':None}]);r=mongo_rows(p,'products')[0];self.assertEqual(r['price'],6);self.assertFalse(r['in_stock']);self.assertEqual(r['quantity']['min'],500)
    def test_range(self):
        self.assertEqual(qparse('Red apples 0.9-1Kg')['min'],900);self.assertEqual(qparse('400-500g')['max'],500)
    def test_abbreviated_range(self):self.assertEqual(qparse("Appr.250-300gm/Pkt")["min"],250);self.assertEqual(qparse("Apple-Red-Box-18Kg")["min"],18000)
    def test_multipack(self): self.assertEqual(qparse('6 x 200ml')['min'],1200)
    def test_conflict(self):
        q,f=quantity({'weight':'2-3pc','sku':'Pomegranate-500-650g'},'Pomegranate 450-550g');self.assertEqual(q['min'],450);self.assertIn('multiple_quantity_dimensions',f);self.assertIn('sku_quantity_disagreement',f)
    def test_unknown_not_pc(self):self.assertIsNone(qparse('1 box'));self.assertIsNone(qparse('1 punnet'))
    def test_origin(self):
        p=parent();p.update(website='alnamoosfresh',product_url='https://alnamoosfresh.ae/product/apple',brand='Holland',country_of_origin='Holland');r=mongo_rows(p,'products')[0];self.assertEqual(r['brand'],'');self.assertEqual(r['origin'],'Holland')
        p['country_of_origin']='Sn(n),protocol:bn(n)}}catch{return}}';self.assertIn('invalid_origin',mongo_rows(p,'products')[0]['flags'])
    def test_bad_image(self):self.assertIsNone(http_url('https://a.com/pathhttps://b.com/img'))
    def test_exact_identity(self):
        r=mongo_rows(parent(),'products_2026_12_13','2026-12-13')[0];self.assertEqual(match(r,old()),'exact_match');o=old();o['base_qty']='400';self.assertEqual(match(r,o),'quantity_changed_or_unknown')
    def test_variant_query_preserved(self):self.assertNotEqual(canonical_url('https://a.com/p?variant=1'),canonical_url('https://a.com/p?variant=2'))
    def test_date_mismatch(self):self.assertIn('snapshot_date_mismatch',mongo_rows(parent(),'products_2026_12_12','2026-12-12')[0]['flags'])
    def test_history_and_retention(self):
        p=parent();r=mongo_rows(p,'products_2026_12_13','2026-12-13')[0];other=old();other.update(sku='missing',id='1b14b698-f865-44b4-88df-98c18ad9944a')
        with tempfile.TemporaryDirectory() as t:
            summary=reconcile([r],[old(),other],Path(t));self.assertEqual(summary['daily_history_candidates'],1);self.assertEqual(summary['existing_not_observed'],1);self.assertIn('ON CONFLICT (listing_id,observed_date) DO NOTHING',(Path(t)/'history_batches/0001.sql').read_text())
    def test_duplicate_conflict(self):
        p=parent();r=mongo_rows(p,'products_2026_12_13','2026-12-13')[0];r2={**r,'price':99}
        with tempfile.TemporaryDirectory() as t:
            s=reconcile([r,r2],[old()],Path(t));self.assertEqual(s['daily_history_candidates'],0);self.assertEqual(s['reconciliation']['source_identity_or_observation_conflict'],1)
    def test_history_not_parent_price(self):
        p=parent(variants=[{'sku':'a','name':'Apple 500g','current_price':9.5,'weight':'500g','in_stock':True},{'sku':'b','name':'Apple Box 2kg','current_price':37.98,'weight':'2kg','in_stock':True}]);r=mongo_rows(p,'products_2026_12_13','2026-12-13');self.assertEqual(r[1]['price'],37.98)
if __name__=='__main__':unittest.main()
