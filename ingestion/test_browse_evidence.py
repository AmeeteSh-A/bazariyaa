import unittest
from decimal import Decimal
from import_browse_catalog import metadata_plan
class MetadataPlan(unittest.TestCase):
    def setUp(self):
        self.live=dict(retailer='farzana',sku_key='x',observed_date='2026-12-14',source='products_2026_12_14',title='Apple Box',product_url='https://farzana.ae/x',price=Decimal('45.00'),brand='Farzana',origin=None,quantity_kind='unknown',quantity_min=None,quantity_max=None,quantity_unit=None,quantity_label=None,flags=['unknown_quantity'])
        self.src=dict(retailer='farzana',sku='x',observed_date='2026-12-14',source='products_2026_12_14',title='Apple Box',product_url='https://farzana.ae/x',price=45,currency='AED',brand='Farzana',origin='Italy',quantity={'kind':'approx','min':8000,'max':8000,'unit':'g','label':'Approx 8kg'},flags=['variable_or_approx_quantity'])
        self.key=('farzana','x','2026-12-14','products_2026_12_14')
    def plan(self,rs):return metadata_plan([self.live],{self.key:rs})[0]
    def test_only_evidence(self):
        p=self.plan([self.src])[0]['changes']
        self.assertEqual(p['quantity_kind'],'approx');self.assertEqual(p['quantity_min'],8000);self.assertEqual(p['origin'],'Italy')
        self.assertNotIn('price',p);self.assertNotIn('brand',p);self.assertNotIn('observed_date',p)
    def test_mismatch(self):
        self.assertEqual(self.plan([{**self.src,'price':44}]),[])
        self.assertEqual(self.plan([{**self.src,'title':'Different Apple Box'}]),[])
    def test_conflict(self):
        self.assertEqual(self.plan([self.src,{**self.src,'origin':'France'}]),[])
        self.assertEqual(self.plan([{**self.src,'flags':['quantity_conflict']}]),[])
    def test_never_replace_known(self):
        self.live.update(quantity_kind='exact',quantity_min=500,quantity_max=500,quantity_unit='g',origin='France')
        self.assertEqual(self.plan([self.src]),[])
if __name__=='__main__':unittest.main()
