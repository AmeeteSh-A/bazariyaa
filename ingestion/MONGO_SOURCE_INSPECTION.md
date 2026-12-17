# Read-only source inspection

In the existing SSH session where `mongosh` is installed, open the grocery database. No credentials, full dumps, or raw_response are needed.

```javascript
const g = db.getSiblingDB("grocery_db");
const snapshots = g.getCollectionNames().filter(n => /^products_\d{4}_\d{2}_\d{2}$/.test(n)).sort();
printjson({count:snapshots.length, latest:snapshots.slice(-5)});
const names = [...new Set(["products", "products_2026_12_14", ...snapshots.slice(-2)])];
for (const n of names) {
  if (!g.getCollectionNames().includes(n)) continue;
  print(n);
  printjson(g.getCollection(n).find({
    $or: [
      {sku:"FAP-RED98-BX08"},
      {"variants.sku":"FAP-RED98-BX08"},
      {"parsed_products.sku":"FAP-RED98-BX08"},
      {product_url:"https://farzana.ae/red-apple-box"},
      {url:"https://farzana.ae/red-apple-box"}
    ]
  }, {
    _id:0,website:1,sku:1,name:1,title:1,product_url:1,url:1,brand:1,origin:1,country_of_origin:1,
    raw_price_text:1,price:1,current_price:1,weight:1,weight_unit:1,net_weight:1,size:1,uom:1,unit:1,
    pack_size:1,quantity_label:1,selling_unit:1,weight_text:1,unit_text:1,package_weight:1,
    attributes:1,extra_attributes:1,specifications:1,short_description:1,description:1,
    "variants.sku":1,"variants.name":1,"variants.title":1,"variants.weight":1,"variants.size":1,
    "variants.quantity_label":1,"variants.short_description":1,
    "parsed_products.sku":1,"parsed_products.name":1,"parsed_products.title":1,
    "parsed_products.weight":1,"parsed_products.size":1,"parsed_products.quantity_label":1,
    updated_at:1,last_scraped_date:1,crawl_date:1
  }).limit(3).toArray());
}
```

Send the printed output. This identifies whether Approx 8kg is in a projected source field, buried in a different field, or missing in the scrape entirely. If there is no quantity field, a scraper correction is needed; parsing alone cannot recover missing bytes.

## Optional: inspect three raw source shapes

```javascript
for (const n of ["products", ...snapshots.slice(-2)]) {
  print(n);
  printjson(g.getCollection(n).find({}, {_id:0, website:1, sku:1, name:1, title:1, brand:1, origin:1, country_of_origin:1, category:1, weight:1, weight_unit:1, unit:1, size:1, raw_price_text:1, attributes:1, updated_at:1}).limit(3).toArray());
}
```

For a newer separately delivered dataset, tell me whether it is XLSX, CSV, JSONL, JSON, or MongoDB. A header/field inventory and three representative records are enough initially; no full dataset is required yet.
