import {createHash} from 'node:crypto';
import {validateSamucarStock} from './samucar-stock.js';

const endpoint='https://eletrigo.pt/api/sincronizar?mode=commercial';
const invalid=()=>{throw new Error('commercial_stock_unavailable')};

export function projectCommercial(saved,rows,data) {
  const {vehicles,controls,links}=data;
  if (!vehicles?.length || !validateSamucarStock(vehicles) || !Array.isArray(controls) || !links) invalid();
  const states=new Map();
  for(const entry of controls){
    if (!['available','reserved','sold'].includes(entry.state) || typeof entry.archived!=='boolean' ||
        states.has(entry.id) || (entry.archived && entry.state!=='sold')) invalid();
    states.set(entry.id,entry);
  }
  const primary=new Set(rows.map(v=>v.id));
  const paired=new Set(Object.entries(links).filter(([id])=>primary.has(id)).map(([,id])=>id));
  const known=new Map(saved.items.map(v=>[v.id,v]));
  const held=new Set((saved.reviewHeld||[]).map(v=>v.id));
  const items=[];
  for(const car of vehicles){
    if(!states.has(car.id)) invalid();
    if(held.has(car.id)||paired.has(car.id))continue;
    const prev=known.get(car.id);
    items.push(prev && prev.title===car.title && prev.year===car.year && prev.fuel===car.fuel && prev.url===car.url
      ? {...prev,...car}:car);
  }
  const revision=createHash('sha256').update(JSON.stringify([saved.revision,items,[...states].sort(([a],[b])=>a.localeCompare(b))])).digest('hex');
  return {...saved,items,revision,states};
}

// Only read the committed EletriGO snapshot. This endpoint never calls back into stock.
export async function commercialStock(saved,rows) {
  if(process.env.VERCEL_ENV!=='production'||process.env.NODE_TEST_CONTEXT)return saved;
  const secret=process.env.AUTOVALOR_SYNC_SECRET;
  if(!secret||secret.length<32)invalid();
  const response=await fetch(endpoint,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(9000),
    headers:{Authorization:'Bearer '+secret,Accept:'application/json'}});
  if(!response.ok||!response.body)invalid();
  let length=0; const chunks=[];
  for await(const chunk of response.body){
    length+=chunk.length;
    if(length>8*1024*1024)invalid();
    chunks.push(chunk);
  }
  return projectCommercial(saved,rows,JSON.parse(Buffer.concat(chunks).toString()));
}
