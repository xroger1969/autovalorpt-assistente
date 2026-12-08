import type { Vehicle } from './catalogue';

export const QUICK_TERMS=[60,72,84,120] as const;
export type QuickTerm=(typeof QUICK_TERMS)[number];

export function monthlySavings(price:number,saved:number,months:number):number|null{
  if(!Number.isFinite(price)||price<=0||!Number.isFinite(saved)||saved<0||saved>price||!QUICK_TERMS.some(term=>term===months))return null;
  const priceCents=Math.round(price*100),savedCents=Math.round(saved*100);
  if(!Number.isSafeInteger(priceCents)||!Number.isSafeInteger(savedCents))return null;
  return Math.ceil((priceCents-savedCents)/months)/100;
}

export function fullSimulatorUrl(price:number,term:QuickTerm,_year:number|null,
  _vehicle?:Pick<Vehicle,'id'|'title'|'brand'|'mileage'|'fuel'|'url'>):string{
  const url=new URL('https://eletrigo.pt/orcamento.html');
  if(Number.isFinite(price)&&price>0)url.searchParams.set('pvp',String(Math.round(price*100)/100));
  url.searchParams.set('prazo',String(QUICK_TERMS.some(t=>t===term)?term:84));
  return url.href;
}

function validId(id:unknown):id is string{
  return typeof id==='string'&&/^(?:ID[A-Za-z0-9]{5,30}|SAM[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(id);
}
export function listingContactUrl(id:unknown):string{
  return validId(id)?'https://eletrigo.pt/?viatura='+encodeURIComponent(id):'https://eletrigo.pt/anuncios';
}
export function financeListingUrl(id:unknown,term:number):string{
  if(!validId(id))return 'https://eletrigo.pt/anuncios';
  const months=QUICK_TERMS.some(t=>t===term)?term:84;
  return listingContactUrl(id)+'&prazo='+months+'#financiamento';
}
