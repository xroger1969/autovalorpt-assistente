import test from 'node:test';
import assert from 'node:assert/strict';
import { automaticLinks } from '../lib/commercial-matches.js';

const sv = Object.freeze({id:'ID8Q1xvy', title:'Tesla Model 3 Standard Range Plus RWD', brand:'Tesla',
  year:2021, price:25990, mileage:114000, fuel:'Elétrico'});
const sam = Object.freeze({...sv, id:'SAM04d8c250582a4fa6b8df0a1915b14b21', title:'Tesla Model 3 Standard Range Plus'});
const expected = {[sv.id]:sam.id};

test('Tesla 2021 e variações de apresentação mantêm um único par', () => {
  for (const title of [sam.title, 'TESLA Model-3 SR+', 'Vendido · Tesla Model 3 Std. Range + GPS',
    'Tesla Model 3 Standard Range Plus (Tração Traseira) — Reservado', 'Model 3 SR+ Nacional']) {
    assert.deepEqual(automaticLinks([sv], [{...sam,title}]), expected, title);
  }
});

test('Marca, pontuação e designação de híbrido mantêm a versão e o combustível', () => {
  const first = {...sv, brand:'Mercedes-Benz',title:'Mercedes-Benz GLA 250 e',fuel:'Plug-in Híbrido Gasolina'};
  const second = {...sam, brand:'Mercedes',title:'Mercedes GLA 250e',fuel:'Híbrido-Gasolina'};
  assert.deepEqual(automaticLinks([first], [second]), expected);
  assert.deepEqual(automaticLinks([first], [{...second, fuel:'Híbrido-Diesel'}]), {});
  assert.deepEqual(automaticLinks([first], [{...second, fuel:'Mild Hybrid Gasolina'}]), {});
  assert.deepEqual(automaticLinks([first], [{...second, title:'Mercedes GLA 250e AMG'}]), {});
  assert.deepEqual(automaticLinks([{...first,fuel:'PHEV'}], [{...second, fuel:'MHEV'}]), {});
  assert.deepEqual(automaticLinks([{...sv,brand:'Peugeot',title:'Peugeot e-2008 Allure'}],
    [{...sam,brand:'Peugeot',title:'Peugeot e2008 Allure'}]), expected);
});

test('Indícios contraditórios ou insuficientes impedem a associação', () => {
  for (const change of [{title:'Tesla Model 3 Standard Range Plus AWD'}, {title:'Tesla Model 3 Performance'},
    {title:'Tesla Model 3 LR'}, {title:'Tesla Model 3 Standard Range'}, {title:'Tesla Model Y SR+'},
    {brand:'BYD'}, {year:2020}, {price:25989}, {mileage:114001}, {fuel:'Híbrido-Gasolina'},
    {fuel:''}, {id:'ID12345'}]) {
    assert.deepEqual(automaticLinks([sv], [{...sam,...change}]), {}, JSON.stringify(change));
  }
  for (const change of [{mileage:25990}, {mileage:0}, {mileage:null}, {year:null}, {price:0}, {fuel:'Gasolina'},
    {title:'Tesla'}, {title:''}, {brand:''}]) {
    assert.deepEqual(automaticLinks([{...sv,...change}], [{...sam,...change}]), {}, JSON.stringify(change));
  }
  assert.deepEqual(automaticLinks([{...sv,batteryKwh:75}], [{...sam,batteryKwh:50}]), {});
});

test('Não escolher quando duas fichas coincidem em qualquer das origens', () => {
  const sam2 = {...sam,id:'SAM'+'a'.repeat(32)};
  const sv2 = {...sv,id:'ID12345'};
  assert.deepEqual(automaticLinks([sv,sv2],[sam]), {});
  assert.deepEqual(automaticLinks([sv],[sam2,sam]), {});
  assert.deepEqual(automaticLinks([sv,sv2],[sam,sam2]), {});
  assert.deepEqual(automaticLinks([sv,{...sv,year:2020}],[sam]), {});
  assert.deepEqual(automaticLinks([sv2,sv],[sam,{...sam2,year:2020}]), {});
  assert.deepEqual(automaticLinks([sv2,{...sv,year:2020}],[{...sam2,year:2020},sam]),
    {[sv.id]:sam2.id,[sv2.id]:sam.id});
});

test('Pares revistos, ligações explícitas e decisões de viaturas distintas são preservados', () => {
  assert.deepEqual(automaticLinks([sv],[sam],expected), {});
  assert.deepEqual(automaticLinks([sv],[sam],{[sv.id]:'SAM'+'b'.repeat(32)}), {});
  assert.deepEqual(automaticLinks([sv],[sam],{ID88888:sam.id}), {});
  assert.deepEqual(automaticLinks([sv],[sam],{},[sam.id]), {});
  assert.deepEqual(automaticLinks([{...sv,id:'ID8Q1tsD'}],[sam]), {});
  assert.deepEqual(automaticLinks([sv],[{...sam,id:'SAM00000000000000000000001331226714'}]), {});
  assert.deepEqual(automaticLinks([], [sam]), {});
  assert.deepEqual(automaticLinks([sv], []), {});
});
