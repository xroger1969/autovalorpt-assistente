import { isVehicleId, cleanVehicleIds, normalizeTimestamp,SELLER_LABELS,isSellerFilter,TECHNICAL_FILTER_LABELS,isTechnicalFilter } from './catalogue.ts';
import {sanitizeSearch,savedSearchIntervalError,type SavedSearch} from './saved-searches.ts';
export const GUARDADOS_URL='https://eletrigo.pt/guardados';
const ENDPOINT='https://eletrigo.pt/api/guardados';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const tokenPattern=/^[a-f0-9-]{36}\.[A-Za-z0-9_-]{43}$/;
const record=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
const queryKeys=new Set(['q','motor','marca','modelo','precoAte','precoDesde','anoDesde','anoAte','kmAte','combustivel','local','vendedor','autonomiaDesde','bateriaDesde','dadosTecnicos']);
export const MAX_SHARED_SEARCHES=12;
export type SharedSearch={query:string;enabled:boolean;unread:string[]};
export type SharedSelection={version:number;favorites:string[];searches:SharedSearch[];account:{name:string;expiresAt?:string}};
export type Pairing={id:string;token:string;code:string;url:string;expiresIn:number};
export type SharedAction={action:'favorite';id:string;saved:boolean}|{action:'save'|'remove'|'enable'|'disable'|'read';query:string}|{action:'refresh'|'clear'}|{action:'import';favorites:string[];searches:string[]};
export class CloudError extends Error{status:number;constructor(status:number,message:string){super(message);this.status=status;}}
function validQuery(value:unknown,allowFavorites=false):value is string{
 if(typeof value!=='string'||value.length>1500||!value||/[\u0000-\u001f\u007f<>]/.test(value))return false;
 const p=new URLSearchParams(value);
 for(const [key,v] of p)if((!queryKeys.has(key)&&!(allowFavorites&&key==='favoritos'&&v==='1'))||p.getAll(key).length!==1||!v||v.length>200||/[\u0000-\u001f\u007f<>]/.test(v))return false;
 return true;
}
// PostgreSQL may send up to six fractional digits; truncate, never extend the expiry.
export function normalizeAccountExpiry(value:unknown):string{
 if(typeof value!=='string')throw Error('Não foi possível confirmar a validade da ligação à conta.');
 const m=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
 if(!m)throw Error('Não foi possível confirmar a validade da ligação à conta.');
 try{return normalizeTimestamp(m[1]+'.'+(m[2]||'').padEnd(3,'0').slice(0,3)+m[3]);}
 catch{throw Error('Não foi possível confirmar a validade da ligação à conta.');}
}
export function normalizeShared(value:unknown):SharedSelection{
 if(!record(value)||!Number.isSafeInteger(value.version)||Number(value.version)<0||!Array.isArray(value.favorites)||value.favorites.length>2000||!value.favorites.every(isVehicleId)||!Array.isArray(value.searches)||value.searches.length>MAX_SHARED_SEARCHES||!record(value.account)||typeof value.account.name!=='string'||value.account.name.length>100)throw Error('Seleção da conta inválida.');
 const searches:SharedSearch[]=value.searches.map(s=>{
  if(!record(s)||!validQuery(s.query)||typeof s.enabled!=='boolean'||!Array.isArray(s.unread)||s.unread.length>2000||!s.unread.every(isVehicleId))throw Error('Pesquisa da conta inválida.');
  return {query:s.query,enabled:s.enabled,unread:cleanVehicleIds(s.unread)};
 });
 if(new Set(searches.map(s=>s.query)).size!==searches.length)throw Error('Pesquisa repetida.');
 return {version:Number(value.version),favorites:cleanVehicleIds(value.favorites),searches,account:{name:value.account.name,...(value.account.expiresAt!==undefined?{expiresAt:normalizeAccountExpiry(value.account.expiresAt)}:{})}};
}
export function normalizePairing(value:unknown):Pairing{
 if(!record(value)||typeof value.id!=='string'||!uuid.test(value.id)||typeof value.token!=='string'||!tokenPattern.test(value.token)||!value.token.startsWith(value.id+'.')||typeof value.code!=='string'||!/^\d{8}$/.test(value.code)||value.expiresIn!==600||value.url!=='https://eletrigo.pt/ligar-app?pedido='+value.id)throw Error('Não foi possível confirmar o pedido de ligação.');
 return {id:value.id,token:value.token,code:value.code,url:value.url,expiresIn:600};
}
// Catalogue navigation can represent an empty interval and show zero results.
// Account writes use sharedQuery below, where those intervals are rejected.
export function catalogueQuery(search:SavedSearch):string{
 const clean=sanitizeSearch(search);if(!clean)return '';
 // Preserve the typed q and explicit fields. The website and account service
 // interpret the same literal query; serializing a rewritten query hides drift.
 const p=new URLSearchParams();
 if(clean.fuel&&clean.fuel!=='all')p.set('motor',clean.fuel);
 if(clean.brand&&clean.brand!=='all')p.set('marca',clean.brand);
 if(clean.seller&&clean.seller!=='all'&&isSellerFilter(clean.seller))p.set('vendedor',clean.seller);
 if(clean.query)p.set('q',clean.query);
 for(const [field,key] of [['model','modelo'],['fuelDetail','combustivel'],['location','local']] as const){
  const value=clean[field]?.trim();if(value)p.set(key,value);
 }
 for(const [field,key] of [['minPrice','precoDesde'],['maxPrice','precoAte'],['minYear','anoDesde'],['maxYear','anoAte'],
  ['maxMileage','kmAte'],['minRange','autonomiaDesde'],['minBattery','bateriaDesde']] as const){
  const value=clean[field];if(typeof value==='number'&&Number.isFinite(value))p.set(key,String(value));
 }
 if(clean.technical&&clean.technical!=='all'&&isTechnicalFilter(clean.technical))p.set('dadosTecnicos',clean.technical);
 if(clean.favoritesOnly)p.set('favoritos','1');
 p.sort();const q=p.toString();return validQuery(q,true)?q:'';
}
export function sharedQuery(search:SavedSearch):string{
 const clean=sanitizeSearch(search);
 // The account has its own favorites. Never reinterpret a local favorite-only
 // search as a wider catalogue query or copy a device-specific list of IDs.
 return !clean||clean.favoritesOnly||savedSearchIntervalError(clean)?'':catalogueQuery(clean);
}
export function prepareSharedSearchImport(searches:readonly SavedSearch[],existingQueries:readonly string[]=[]):{queries:string[];skipped:number}{
 const existing=new Set(existingQueries.filter(query=>validQuery(query)));
 const queries=new Set<string>();let skipped=0;
 for(const search of searches){
  const query=sharedQuery(search);
  if(!query){skipped++;continue;}
  if(existing.has(query)||queries.has(query))continue;
  if(existing.size+queries.size>=MAX_SHARED_SEARCHES){skipped++;continue;}
  queries.add(query);
 }
 return {queries:[...queries],skipped};
}
export function sharedSearchUrl(query:string):string{
 if(!validQuery(query))throw Error('Pesquisa inválida.');
 return 'https://eletrigo.pt/?'+new URLSearchParams(query)+'#catalogo';
}
export function sharedSearchLabel(query:string):string{
 if(!validQuery(query))return 'Pesquisa guardada';
 return [...new URLSearchParams(query)].map(([k,v])=>(({vendedor:isSellerFilter(v)?SELLER_LABELS[v]:v,q:v,marca:v,modelo:v,
  combustivel:v,local:v,motor:v==='electric'?'Elétricos':'Híbridos',precoDesde:'Desde '+v+' €',precoAte:'Até '+v+' €',
  kmAte:'Até '+v+' km',anoDesde:'Ano desde '+v,anoAte:'Ano até '+v,autonomiaDesde:'Autonomia desde '+v+' km',
  bateriaDesde:'Bateria desde '+v+' kWh',dadosTecnicos:isTechnicalFilter(v)?TECHNICAL_FILTER_LABELS[v]:v} as Record<string,string>)[k]||k+': '+v)).join(' · ');
}
export async function cloudRequest({mode='',token,body,request=fetch}: {mode?:''|'start'|'disconnect';token?:string;body?:object;request?:typeof fetch}={}):Promise<unknown>{
 if(!['','start','disconnect'].includes(mode)||token!==undefined&&!tokenPattern.test(token))throw Error('Ligação inválida.');
 const url=ENDPOINT+(mode?'?modo='+mode:''),controller=new AbortController();
 const timeout=setTimeout(()=>controller.abort(),15000);
 try{
  const response=await request(url,{method:body===undefined?'GET':'POST',credentials:'omit',redirect:'error',cache:'no-store',signal:controller.signal,headers:{Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'}),...(token?{Authorization:'Bearer '+token}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new CloudError(response.status,record(data)&&typeof data.error==='string'?data.error:'Não foi possível consultar a conta.');
  return data;
 }finally{clearTimeout(timeout);}
}
