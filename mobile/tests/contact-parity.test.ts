import test from 'node:test';
import assert from 'node:assert/strict';
import {listingContactUrl,whatsappUrl,formatPrice,type Vehicle} from '../src/catalogue.ts';

// Contract: published site-web/public/catalogo.js commercialContact and
// commercialMessage at e7a9fd3034a8214dd9ba8061d0b788517831d2f2.
const own:Vehicle={id:'IDQA12345',seller:'own',title:'Renault Zoe Intens',brand:'Renault',year:2022,mileage:40000,price:20000,
  fuel:'Elétrico',image:'',images:[],url:'https://eletrigo.pt/?viatura=IDQA12345',contactName:'AutoValorPT',
  whatsapp:'https://wa.me/351965637736',phone:''};
const independent:Vehicle={...own,id:'00000000-0000-4000-8000-000000000001',seller:'stand',contactName:'Stand Ensaio',
  url:'https://eletrigo.pt/?viatura=00000000-0000-4000-8000-000000000001',whatsapp:'https://wa.me/351910000001',phone:'+351910000002'};

test('commercial contact matches the exact public message and verified recipient',()=>{
  for(const car of [own,independent,{...independent,seller:'particular' as const}]){
    const url=new URL(listingContactUrl(car,true));
    assert.equal(url.origin+url.pathname,car.whatsapp);
    assert.equal(url.searchParams.get('text'),['Olá! Vi no EletriGO o anúncio de Renault Zoe Intens (2022).',
      'Preço anunciado: '+formatPrice(20000)+'.','Gostaria de saber se a viatura ainda está disponível e obter mais informações.',car.url].join('\n'));
    assert.equal(whatsappUrl(car),url.href);
  }
  const noYear=new URL(listingContactUrl({...own,year:null},true)).searchParams.get('text')!;
  assert.match(noYear,/anúncio de Renault Zoe Intens\.\n/);
});

test('telephone-only sellers work without routing to another advertiser',()=>{
  for(const seller of ['stand','particular'] as const){
    const car={...independent,seller,whatsapp:''};
    assert.equal(listingContactUrl(car,true),'tel:'+car.phone);
    assert.equal(listingContactUrl(car,false),car.url,'unconfirmed data opens the official listing');
    assert.equal(listingContactUrl({...car,phone:''},true),car.url);
    assert.equal(listingContactUrl({...car,phone:'invalid'},true),car.url);
    assert.equal(listingContactUrl({...car,whatsapp:'https://example.invalid'},true),'tel:'+car.phone);
  }
});

test('own stock requires the same identity and WhatsApp as the published site',()=>{
  assert.equal(listingContactUrl({...own,whatsapp:independent.whatsapp},true),own.url);
  assert.equal(listingContactUrl({...own,contactName:'Outro anunciante'},true),own.url);
  assert.equal(listingContactUrl({...own,whatsapp:'',phone:'+351910000002'},true),own.url,'a phone is not a fallback for unidentified own stock');
  assert.equal(listingContactUrl(own,false),own.url);
  assert.equal(new URL(whatsappUrl()).searchParams.get('text'),'Olá, gostaria de contactar a equipa do EletriGO.');
});
