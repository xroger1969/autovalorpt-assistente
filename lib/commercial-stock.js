import {automaticLinks} from './commercial-matches.js';
import {stockOwnerIdentity,confirmedCataloguePair} from './catalogue-duplicates.js';
import {createHash} from 'node:crypto';
import {validateSamucarStock} from './samucar-stock.js';

// This production alias stays with the portal when Vercel promotes a deployment.
const endpoint='https://eletrigo-preview.vercel.app/api/sincronizar?mode=commercial';
const invalid=()=>{throw new Error('commercial_stock_unavailable')};

export function projectCommercial(saved,rows,data,standvirtualStates={},now=Date.now()) {
  const {vehicles,controls,links}=data;
  if (!vehicles?.length || !validateSamucarStock(vehicles) || !Array.isArray(controls) || !links) invalid();
  const states=new Map();
  for(const entry of controls){
    if (!['available','reserved','sold'].includes(entry.state) || typeof entry.archived!=='boolean' ||
        states.has(entry.id) || (entry.archived && entry.state!=='sold')) invalid();
    states.set(entry.id,entry);
  }
  // Compare only the selected source records, before owner edits. A decision
  // that two cars are distinct blocks automatic matching on a subsequent read.
  const inferred=automaticLinks(rows,vehicles,links,saved.distinctIds);
  const associations={...links,...inferred};
  const paired=new Set();
  const sources={};
  for(const car of rows){
    const id=car.id;
    const peer=associations[id];
    if(peer){
      paired.add(peer);
      const control=states.get(peer);
      if(control)states.set(id,{...control,id});
      if(inferred[id])sources[id]={samucar:peer};
    }
    const explicit=standvirtualStates[id];
    if(!explicit)continue;
    const {state,since}=explicit;
    if(!['available','sold','reserved'].includes(state)||!Number.isFinite(Date.parse(since)))invalid();
    const archived=state==='sold' && now-Date.parse(since)>=168*3600000;
    // A reviewed gallery may use a SAM identifier. Keep its approved photos.
    const canonical=confirmedCataloguePair(car)?.[0];
    for(const ref of new Set([id,canonical].filter(Boolean))){
      states.set(ref,{id:ref,state,archived,manual:false});
      sources[ref]={...sources[ref],standvirtual:{state,since}};
    }
  }
  const known=new Map(saved.items.map(v=>[v.id,v]));
  const held=new Set((saved.reviewHeld||[]).map(v=>v.id));
  const reviewHeld=[...(saved.reviewHeld || [])];
  const items=[];
  for(const car of vehicles){
    if(!states.has(car.id)) invalid();
    if(held.has(car.id))continue;
    if(paired.has(car.id)){
      // Preserve the approved SAM identity for when the preferred listing ends.
      reviewHeld.push({id:car.id,identityDigest:stockOwnerIdentity(car),sourceAvailable:true});
      continue;
    }
    const prev=known.get(car.id);
    items.push(prev && prev.title===car.title && prev.year===car.year && prev.fuel===car.fuel && prev.url===car.url
      ? {...prev,...car}:car);
  }
  const revision=createHash('sha256').update(JSON.stringify([saved.revision,items,sources,[...states].sort(([a],[b])=>a.localeCompare(b))])).digest('hex');
  return {...saved,items,revision,states,sources,reviewHeld};
}

// Only read the committed EletriGO snapshot. This endpoint never calls back into stock.
export async function commercialStock(saved,rows,standvirtualStates) {
  if(process.env.VERCEL_ENV!=='production'||process.env.NODE_TEST_CONTEXT)return saved;
  const secret=process.env.AUTOVALOR_SYNC_SECRET;
  if(!secret||secret.length<32)invalid();
  let response;
  try {
    response=await fetch(endpoint,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(9000),
      headers:{Authorization:'Bearer '+secret,Accept:'application/json'}});
  } catch (error) {
    console.error('commercial_stock_fetch', error.name === 'TimeoutError' ? 'timeout' : 'connection_failed');
    throw error;
  }
  if(!response.ok||!response.body){
    console.error('commercial_stock_http',response.status);
    invalid();
  }
  let length=0; const chunks=[];
  for await(const chunk of response.body){
    length+=chunk.length;
    if(length>8*1024*1024)invalid();
    chunks.push(chunk);
  }
  return projectCommercial(saved,rows,JSON.parse(Buffer.concat(chunks).toString()),standvirtualStates);
}
