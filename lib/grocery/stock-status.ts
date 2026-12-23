// Presentation only. Never changes the basket's optimization eligibility.
export type RecordedStock = { stock: boolean | null | undefined; date: string | null | undefined; preorder?: boolean; preorderDelivery12?: boolean };
export function stockStatus(input: RecordedStock, now = new Date()) {
 const raw = input.date?.slice(0,10) || '';
 const observed = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? Date.parse(raw+'T00:00:00Z') : NaN;
 const today = Date.parse(now.toISOString().slice(0,10)+'T00:00:00Z');
 const age = (today-observed)/86400000;
 const dated = Number.isFinite(age) && age>=0 && new Date(observed).toISOString().slice(0,10)===raw;
 const recent = dated && age<=3;
 if(input.preorder) {
   if(input.stock===false)return {label:recent?'Preorder unavailable':'Last reported: preorder unavailable',tone:recent?'out':'unknown',recentOut:recent,recentIn:false};
   const label=recent?'Preorder':dated?'Last reported: preorder':'Preorder (date unverified)';
   return {label:label+(input.preorderDelivery12?' · Delivery may require 1–2 days':' · Check delivery at retailer'),tone:'preorder',recentOut:false,recentIn:false};
 }
 if(!dated) return {label:'Availability unverified', tone:'unknown', recentOut:false,recentIn:false};
 if(input.stock==null) return {label:'Availability not reported',tone:'unknown',recentOut:false,recentIn:false};
 if(input.stock===false) return {label:recent?'Reported out of stock':'Last reported out of stock',tone:recent?'out':'unknown',recentOut:recent,recentIn:false};
 return {label:recent?'Reported in stock':'Last reported in stock',tone:recent?'in':'unknown',recentOut:false,recentIn:recent};
}
