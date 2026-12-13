// The historical retailer-row importer targeted grocery_products and grocery_categories.
// Those writes are incompatible with the current concepts/products/listings schema.
// Keep this entry point fail-closed until the real ingestion pipeline is connected.
console.error('Legacy grocery seed disabled: use the current ingestion pipeline for grocery_concepts, grocery_products and grocery_listings. Refresh the navigation cache after a successful import.');
process.exitCode=1;
export {};
