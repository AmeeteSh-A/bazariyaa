import {NextResponse} from 'next/server';
import {getOfferHistory} from '@/offer-actions';

export async function GET(request:Request){
  const id=new URL(request.url).searchParams.get('id')||'';
  const result=await getOfferHistory(id);
  return NextResponse.json(result,{status:'error' in result?400:200,headers:{'Cache-Control':'no-store'}});
}
