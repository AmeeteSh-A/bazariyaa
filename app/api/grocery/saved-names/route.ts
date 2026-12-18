import {NextResponse} from 'next/server';
import {getSavedOfferNames} from '@/offer-actions';

export async function POST(request:Request){
  try{
    const body=await request.json();
    if(!Array.isArray(body.ids)||body.ids.length>500||body.ids.some((id:unknown)=>typeof id!=='string'||id.length>300))
      return NextResponse.json({error:'Invalid saved product IDs'},{status:400});
    return NextResponse.json(await getSavedOfferNames(body.ids),{headers:{'Cache-Control':'no-store'}});
  }catch{return NextResponse.json({error:'Invalid request'},{status:400});}
}
