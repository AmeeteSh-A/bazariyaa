export function pageNumbers(current:number,total:number):(number|null)[] {
  const selected=new Set([1,2,total-1,total,current-2,current-1,current,current+1,current+2].filter(n=>n>=1&&n<=total));
  const numbers=[...selected].sort((a,b)=>a-b);const out:(number|null)[]=[];
  for(const n of numbers){const prev=out[out.length-1];if(typeof prev==='number'&&n-prev>1){if(n-prev===2)out.push(prev+1);else out.push(null);}out.push(n);}
  return out;
}
