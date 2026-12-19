import test from 'node:test';
import assert from 'node:assert/strict';
import {projectCommercial} from '../lib/commercial-stock.js';
import {whatsappPhotoKey} from '../lib/whatsapp-catalog-photo-url.js';
const image='https://www.samucar.pt/api/images/migrated/123456/1.jpg';
const vehicles=['Elétrico','Híbrido-Gasolina','Híbrido-Diesel'].map((fuel,i)=>({
  id:'SAM'+String(123456+i).padStart(32,'0'), title:'Exemplo E',brand:'Exemplo',year:2022,price:20000,mileage:30000,
  image,images:[image],fuel,url:'https://www.samucar.pt/viaturas/exemplo-e-'+(123456+i)
}));
const controls=vehicles.map(({id},i)=>({id,state:['available','reserved','sold'][i],archived:false}));
const saved={items:[],revision:'base'};
const data={vehicles,controls,links:{ID12345:vehicles[0].id}};
test('Montra conserva eletrificados nos três estados, sem duplicar referências ativas',()=>{
 const all=projectCommercial(saved,[],data);
 assert.equal(all.items.length,3);
 assert.deepEqual(projectCommercial(saved,[{id:'ID12345'}],data).items,vehicles.slice(1));
 assert.equal(projectCommercial({...saved,reviewHeld:[vehicles[1]]},[],data).items.length,2);
 assert.throws(()=>projectCommercial(saved,[],{...data,controls:controls.slice(1)}));
 assert.throws(()=>projectCommercial(saved,[],{...data,vehicles:[{...vehicles[0],fuel:'Gasolina'}]}));
 assert.equal(whatsappPhotoKey(image),whatsappPhotoKey(image,'available'));
 assert.notEqual(whatsappPhotoKey(image,'reserved'),whatsappPhotoKey(image,'sold'));
});

test('O par ativo usa o ID Standvirtual, guarda a referência SAM e aceita a sua reentrada',()=>{
 const primary={...vehicles[0],id:'ID54321',title:'Exemplo E RWD'};
 const feed={...data,links:{},controls:[{...controls[0],state:'sold',archived:true},...controls.slice(1)]};
 const result=projectCommercial(saved,[primary],feed);
 assert.deepEqual(result.items,vehicles.slice(1));
 assert.equal(result.reviewHeld[0].id,vehicles[0].id);
 assert.equal(result.sources[primary.id].samucar,vehicles[0].id);
 assert.equal(result.states.get(primary.id).archived,true);
 assert.equal(projectCommercial(saved,[],feed).items.length,3);
 assert.equal(projectCommercial({...saved,distinctIds:[vehicles[0].id]},[primary],feed).items.length,3);
 const now=Date.parse('2026-12-19T10:00:00Z');
 for(const state of ['available','reserved','sold']){
   const signal={state,since:new Date(now-1000).toISOString()};
   const next=projectCommercial(saved,[primary],feed,{[primary.id]:signal},now);
   assert.equal(next.states.get(primary.id).state,state);
   assert.equal(next.states.get(primary.id).archived,false);
   assert.deepEqual(next.sources[primary.id].standvirtual,signal);
   assert.notEqual(next.revision,result.revision);
   const later=projectCommercial(saved,[primary],feed,{[primary.id]:signal},now+168*3600000);
   assert.equal(later.states.get(primary.id).archived,state==='sold');
 }
});
