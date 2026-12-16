/** Keep first and last dated observation of each consecutive equal-price run. */
export function compressPriceRuns<T extends {price:number; observed_date:string}>(rows: T[]): T[] {
 const out:T[]=[];
 for(let start=0;start<rows.length;){let end=start+1;while(end<rows.length&&Number(rows[end].price)===Number(rows[start].price))end++;
 out.push(rows[start]);if(end-start>1)out.push(rows[end-1]);start=end;}
 return out;
}
