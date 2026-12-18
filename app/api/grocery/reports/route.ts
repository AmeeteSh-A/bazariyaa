import {NextResponse} from 'next/server';
import {serverSupabase} from '@/lib/supabaseServer';
import {lookupOffers} from '@/lib/grocery/unified-offers';
import {uuid} from '@/lib/grocery/basket';
import {isBrowseId} from '@/lib/grocery/offer-types';
import {admit} from '@/lib/grocery/limits';
import {reportReasons} from '@/lib/grocery/report-reasons';

const reply=(error:string,status:number)=>NextResponse.json({error},{status});
export async function POST(request:Request){

  if(request.headers.get('sec-fetch-site')==='cross-site')return reply('Invalid request origin.',403);
  if(!request.headers.get('content-type')?.includes('application/json'))return reply('Invalid request.',415);
  const release=admit('grocery-offer-reports',30,4);
  if(!release)return reply('Reporting is busy. Please try again shortly.',429);
  try{
    const raw=await request.text();
    if(raw.length>6000)return reply('Report is too long.',413);
    let body;
    try{body=JSON.parse(raw);}catch{return reply('Invalid report.',400);}
    if(!body||typeof body!=='object')return reply('Invalid report.',400);
    const {offerId,reason,details}=body;
    if(typeof offerId!=='string'||(!uuid(offerId)&&!isBrowseId(offerId))||typeof reason!=='string'||!Object.prototype.hasOwnProperty.call(reportReasons,reason)||typeof details!=='string'||details.length>1000||(reason==='other'&&!details.trim()))
      return reply('Choose a valid reason and specify the issue when required.',400);
    const db=serverSupabase();
    if(!db)return reply('Reporting is temporarily unavailable.',503);
    const [offer]=await lookupOffers([offerId]);
    if(!offer)return reply('This offer could not be found. Refresh the catalogue and try again.',404);

    const {error}=await db.from('grocery_offer_reports').insert({
      offer_id:offer.offer_id,retailer:offer.retailer,sku_key:offer.sku_key,listing_title:offer.title,
      product_url:offer.product_url,recorded_price:offer.price,reason,details:details.trim()
    });
    if(error){console.error('Grocery report insert',error.code);return reply('Could not save the report. Please try again.',503);}
    return NextResponse.json({ok:true},{status:201});
  }catch(e){console.error('Grocery report submission',e);return reply('Could not submit the report. Please try again.',503);}
  finally{release();}
}
