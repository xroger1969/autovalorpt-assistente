import {useCallback,useEffect,useRef,useState} from 'react';
import {AppState} from 'react-native';
import {CloudError,cloudRequest,normalizePairing,normalizeShared,type Pairing,type SharedSelection,type SharedAction} from './cloud-guardados';
export function useCloudGuardados(){
 const [pairing,setPairing]=useState<Pick<Pairing,'id'|'url'|'code'|'expiresIn'>|null>(null),[selection,setSelection]=useState<SharedSelection|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState<string|null>(null);
 // Scope-limited bearer never enters AsyncStorage, a URL, or React state.
 const token=useRef<string|null>(null),current=useRef<SharedSelection|null>(null),lock=useRef(false),generation=useRef(0),mounted=useRef(true);
 function apply(value:SharedSelection|null){if(value&&(!value.account.expiresAt||Date.parse(value.account.expiresAt)<=Date.now()))throw new CloudError(401,'A ligação à conta expirou.');current.current=value;if(mounted.current)setSelection(value);}
 function clear(){generation.current++;token.current=null;apply(null);if(mounted.current)setPairing(null);}
 function failure(e:unknown){if(e instanceof CloudError&&e.status===401)clear();if(mounted.current)setError(e instanceof Error?e.message:'A ligação à conta falhou.');}
 const perform=async(fn:(g:number)=>Promise<void>)=>{
  if(lock.current)return false;lock.current=true;const g=generation.current;if(mounted.current){setBusy(true);setError(null);}
  try{await fn(g);return true;}catch(e){if(g===generation.current)failure(e);return false;}finally{lock.current=false;if(mounted.current)setBusy(false);}
 };
 async function begin(){
  if(token.current)return false;
  return perform(async g=>{const p=normalizePairing(await cloudRequest({mode:'start',body:{}}));if(g!==generation.current)return;token.current=p.token;setPairing({id:p.id,url:p.url,code:p.code,expiresIn:p.expiresIn});});
 }
 async function refresh(){
  if(!token.current)return false;
  return perform(async g=>{
   const t=token.current!;
   let value=normalizeShared(await cloudRequest({token:t}));
   if(g!==generation.current)return;apply(value);setPairing(null);
   if(value.searches.some(s=>s.enabled)){
    try{value=normalizeShared(await cloudRequest({token:t,body:{version:value.version,action:'refresh'}}));if(g===generation.current)apply(value);}
    catch(e){if(g===generation.current){if(e instanceof CloudError&&e.status===409){const next=normalizeShared(await cloudRequest({token:t}));if(g===generation.current)apply(next);}else throw e;}}
   }
  });
 }
 async function change(action:SharedAction){
  if(!token.current||!current.current)return false;
  return perform(async g=>{
   const t=token.current!,version=current.current!.version;
   try{const value=normalizeShared(await cloudRequest({token:t,body:{version,...action}}));if(g===generation.current)apply(value);}
   catch(e){if(g===generation.current&&e instanceof CloudError&&e.status===409){const next=normalizeShared(await cloudRequest({token:t}));if(g===generation.current)apply(next);}throw e;}
  });
 }
 async function disconnect(){
  const t=token.current;clear();setError(null);
  if(!t)return;
  try{await cloudRequest({mode:'disconnect',token:t,body:{}});}
  catch{if(mounted.current)setError('A ligação local foi encerrada. Podes revogar as ligações remanescentes na conta do portal.');}
 }
 const refreshRef=useRef(refresh);refreshRef.current=refresh;
 useEffect(()=>{const expires=selection?.account.expiresAt;if(!expires)return;const timeout=setTimeout(()=>{clear();setError('A ligação à conta expirou. Podes voltar a ligá-la.');},Math.max(0,Date.parse(expires)-Date.now()));return()=>clearTimeout(timeout);},[selection?.account.expiresAt]);
 useEffect(()=>{
  mounted.current=true;
  const sub=AppState.addEventListener('change',state=>{if(state==='active'&&current.current&&token.current)void refreshRef.current();});
  return()=>{mounted.current=false;generation.current++;token.current=null;current.current=null;sub.remove();};
 },[]);
 return {pairing,selection,busy,error,begin,refresh,change,disconnect};
}
export type CloudGuardados=ReturnType<typeof useCloudGuardados>;
