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
