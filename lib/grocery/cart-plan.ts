import {addItems,subtotal,MAX_LINES,MAX_PACKS,type CartItem,type Plan} from './basket';
/** A partial recommendation never removes an item from the customer's shopping list. */
export function shoppingPlanItems(plan:Plan,original:CartItem[]):CartItem[]|null{
 const ids=new Set(original.map(i=>i.id));const used=new Set(plan.lines.map(l=>l.requirementId));const missing=new Set(plan.missing.map(m=>m.id));
 if([...used].some(id=>!ids.has(id)||missing.has(id))||[...missing].some(id=>!ids.has(id))||original.some(i=>!used.has(i.id)&&!missing.has(i.id)))return null;
 const all=[...plan.items,...original.filter(i=>missing.has(i.id))];
 if(all.some(i=>!Number.isSafeInteger(i.qty)||i.qty<1||i.qty>MAX_PACKS))return null;
 const result=addItems([],all);if(result.length>MAX_LINES||result.reduce((n,i)=>n+i.qty,0)!==all.reduce((n,i)=>n+i.qty,0))return null;return result;
}
export function shoppingPlanSummary(plan:Plan,original:CartItem[],deliveryEstimate:number|null){
 const rows=shoppingPlanItems(plan,original);if(!rows)return null;
 const products=subtotal(rows),stores=new Set(rows.map(i=>i.storeName)).size;
 return {rows,products,stores,total:deliveryEstimate===null?null:Math.round((products+deliveryEstimate*stores)*100)/100};
}
