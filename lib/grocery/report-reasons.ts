export const reportReasons={
  image_not_loading:'Image not loading',
  wrong_image:'Wrong product image',
  incorrect_price:'Price incorrect',
  broken_product_link:'Product page link not working',
  wrong_product:'Wrong product or category',
  incorrect_brand:'Incorrect brand',
  incorrect_origin:'Incorrect country of origin',
  incorrect_quantity:'Incorrect size or quantity',
  incorrect_stock:'Incorrect stock status',
  duplicate_offer:'Duplicate retailer offer',
  other:'Other'
} as const;
export type ReportReason=keyof typeof reportReasons;
