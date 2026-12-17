import unittest
from grocery_ingest import qparse,quantity,description_quantities,mongo_rows
class EvidenceTests(unittest.TestCase):
    def test_standalone_approx(self):
        q,f=quantity({'short_description':'<p>Approx 8kg</p>','unit':'Box'},'Apple Red Box')
        self.assertEqual((q['kind'],q['min'],q['unit']),('approx',8000,'g'))
        self.assertIn('variable_or_approx_quantity',f)
    def test_weight_label(self):
        q,f=quantity({'description':'<p>Net Weight: 400–500 g</p>'},'Fresh product')
        self.assertEqual((q['kind'],q['min'],q['max']),('range',400,500))
    def test_reverse_multipack(self):
        self.assertEqual(qparse("237mlx24 Pieces")["min"],5688)
        self.assertEqual(qparse("170g x 3 Cans")["min"],510)
        self.assertEqual(qparse("400gx3")["min"],1200)
    def test_mixed_unit_range(self):
        self.assertEqual(qparse("500g to 1kg")["min"],500)
        self.assertEqual(qparse("500g to 1kg")["max"],1000)
        self.assertIsNone(qparse("500g-1L"))
        self.assertEqual(qparse("1,500g")["min"],1500)
        self.assertIsNone(qparse("1,5kg"))
    def test_no_recipe(self):
        self.assertFalse(description_quantities('Use 500g of flour in your recipe.\nProtein: 20g\nAdd 4L of water'))
        self.assertIsNone(quantity({'description':'High in protein: 10g per 100g'},'Milk')[0])
    def test_no_sku_guess(self):
        self.assertIsNone(quantity({'sku':'FAP-RED98-BX08'},'Apple Red Box')[0])
    def test_case_and_dict_fields(self):
        q,_=quantity({'extra_attributes':{'Net Weight':{'value':8,'unit':'kg'}}},'Box')
        self.assertEqual(q['min'],8000)
        q,_=quantity({'weight':8,'weight_unit':'kg'},'Box')
        self.assertEqual(q['min'],8000)
    def test_same_page_variant_isolation(self):
        p={'website':'farzana','product_url':'https://farzana.ae/red-apple-box','name':'Apple Red Box',
           'short_description':'Approx 8kg','currency':'AED','variants':[{'sku':'1','title':'Apple 1kg','price':10},{'sku':'2','title':'Apple box','price':45}]}
        rows=mongo_rows(p,'products')
        self.assertEqual(rows[0]['quantity']['min'],1000)
        self.assertIsNone(rows[1]['quantity'])
    def test_preserve_conflict(self):
        _,f=quantity({'weight':'1kg','short_description':'Approx 8kg'},'Apple box')
        self.assertIn('quantity_conflict',f)
if __name__=='__main__':unittest.main()
