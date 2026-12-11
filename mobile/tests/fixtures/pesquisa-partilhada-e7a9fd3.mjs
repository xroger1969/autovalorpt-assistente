  const nomes = {
    marca:'Marca', modelo:'Modelo ou versão', precoAte:'Preço até (€)', precoDesde:'Preço desde (€)', anoDesde:'Ano desde', anoAte:'Ano até',
    kmAte:'Quilómetros até', combustivel:'Combustível anunciado', local:'Localidade', vendedor:'Tipo de anunciante', autonomiaDesde:'Autonomia WLTP desde (km)',
    bateriaDesde:'Bateria desde (kWh)',dadosTecnicos:'Dados de bateria e autonomia'
  };

  const keys = ['q','motor',...Object.keys(nomes),'ordem','favoritos'];
  const norm = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLocaleLowerCase('pt-PT');
  const collator = new Intl.Collator('pt-PT', {numeric:true, sensitivity:'base'});
  const tipos = {own:'Stock AutoValorPT',stand:'Stand / empresa', particular:'Particular'};
  const technicalOptions={both:'Com bateria e autonomia WLTP',battery:'Com capacidade da bateria',range:'Com autonomia WLTP'};
  const positive=value=>typeof value==='number'&&Number.isFinite(value)&&value>0;

  // The same deterministic budget expression as the original EletriGO search. Match the complete
  // amount and unit before applying it, so "até 30 mil km" cannot become a monetary budget.
  function splitQuery(value) {
    let amount,maxKm;
    let text=norm(value).slice(0,200).replace(/\bate\s+(\d{1,3}(?:[ .]\d{3})+|\d+)(?:,(\d+))?(?:\s*(mil|k)\b)?(?:\s*(quilometros?\b|km\b|euros?\b|€))?/giu,(whole,integer,decimal,multiplier,unit,offset,full)=>{
      const after=full.slice(offset+whole.length);
      if(/^[\d.,]|^\s*(?:kwh|kw|anos|meses)\b/iu.test(after))return whole;
      let value=Number(integer.replace(/[ .]/g,'')+(decimal?'.'+decimal:''));
      if(multiplier)value*=1000;
      if(!Number.isFinite(value)||value<0)return whole;
      if(unit&&/^(?:km|quilometros?)$/i.test(unit))maxKm=Math.min(maxKm??Infinity,value);
      else if(value>0)amount=Math.min(amount??Infinity,value);
      else return whole;
      return ' ';
    }).replace(/\bele[c]?tric[oa]s?\b/g,'eletrico').replace(/\bhibrid[oa]s?\b/g,'hibrido').replace(/\b(?:carros?|automoveis|viaturas?)\b/g,' ').replace(/\s+/g,' ').trim();
    return {text,amount,maxKm};
  }

  function selection(params) {
    const result = new URLSearchParams();
    for (const key of keys) {
      const val = params.get(key)?.trim().slice(0,200);
      if (val) result.set(key,val);
    }
    result.sort();
    return result.toString();
  }
  function originType(car) { return car.source==='marketplace' ? (['stand','particular'].includes(car.sellerType)?car.sellerType:'') : car.contactName==='AutoValorPT'?'own':''; }
  function values(list, field) {
    return [...new Set(list.map(car=>car[field]).filter(value=>typeof value==='string' && value.trim()))].sort(collator.compare);
  }
  function matches(car,criteria) {
    if (criteria.motor && car.fuelGroup!==criteria.motor) return false;
    if (criteria.combustivel && norm(car.fuelLabel)!==norm(criteria.combustivel)) return false;
    if (criteria.marca && norm(car.make)!==norm(criteria.marca)) return false;
    if (criteria.modelo && norm(car.model)!==norm(criteria.modelo)) return false;
    if (criteria.local && norm(car.location)!==norm(criteria.local)) return false;
    if (criteria.vendedor && originType(car)!==criteria.vendedor) return false;
    if(criteria.dadosTecnicos&&!Object.hasOwn(technicalOptions,criteria.dadosTecnicos))return false;
    if(criteria.dadosTecnicos==='both'&&(!positive(car.batteryKwh)||!positive(car.rangeKm)))return false;
    if(criteria.dadosTecnicos==='battery'&&!positive(car.batteryKwh))return false;
    if(criteria.dadosTecnicos==='range'&&!positive(car.rangeKm))return false;
    const {amount,text,maxKm} = criteria.query;
    const limit = Math.min(amount ?? Infinity, criteria.precoAte ? Number(criteria.precoAte) : Infinity);
    if (limit!==Infinity && (!Number.isFinite(car.price) || car.price<=0 || car.price>limit)) return false;
    if (criteria.precoDesde && (!Number.isFinite(car.price) || car.price<=0 || car.price<Number(criteria.precoDesde))) return false;
    if (criteria.anoAte && (!Number.isFinite(car.year) || car.year<=0 || car.year>Number(criteria.anoAte))) return false;
    for (const [key,field] of [['anoDesde','year'],['autonomiaDesde','rangeKm'],['bateriaDesde','batteryKwh']]) {
      if (criteria[key] && (!Number.isFinite(car[field]) || car[field]<=0 || car[field]<Number(criteria[key]))) return false;
    }
    const kmLimit=Math.min(maxKm??Infinity,criteria.kmAte?Number(criteria.kmAte):Infinity);
    if(kmLimit!==Infinity&&(!Number.isFinite(car.km)||car.km<0||car.km>kmLimit))return false;
    const words = text.split(/\s+/).filter(Boolean);
    const haystack=norm([car.title,car.make,car.model,car.trim,car.year,car.fuelLabel,car.location,tipos[originType(car)],car.contactName,car.fuelGroup==='electric'?'elétrico electric BEV 100% elétrico':'híbrido hybrid'].filter(Boolean).join(' '));
    return words.every(word=>haystack.includes(word));
  }

export function canonicalSearch(value){
 if(typeof value!=='string'||value.length>1500||/[\u0000-\u001f\u007f<>]/.test(value))throw Error('Pesquisa inválida.');
 const p=new URLSearchParams(value);
 for(const [k,v] of p){
  if(!keys.includes(k)||k==='favoritos'||p.getAll(k).length!==1||v.length>200||/[\u0000-\u001f\u007f<>]/.test(v))throw Error('Pesquisa inválida.');
 }
 p.delete('ordem');
 if(p.has('motor')&&!['electric','hybrid'].includes(p.get('motor')))throw Error('Motorização inválida.');
 if(p.has('vendedor')&&!Object.hasOwn(tipos,p.get('vendedor')))throw Error('Anunciante inválido.');
 if(p.has('dadosTecnicos')&&!Object.hasOwn(technicalOptions,p.get('dadosTecnicos')))throw Error('Filtro técnico inválido.');
 for(const [key,max] of Object.entries({precoDesde:10000000,precoAte:10000000,anoDesde:2100,anoAte:2100,kmAte:10000000,autonomiaDesde:2000,bateriaDesde:1000})){
  if(p.has(key)){const v=p.get(key);if(!/^\d+(?:\.\d{1,2})?$/.test(v)||!Number.isFinite(Number(v))||Number(v)<(key.startsWith('ano')?1886:0)||Number(v)>max)throw Error('Filtro numérico inválido.');}
 }
 for(const [lo,hi] of [['precoDesde','precoAte'],['anoDesde','anoAte']])if(p.has(lo)&&p.has(hi)&&Number(p.get(lo))>Number(p.get(hi)))throw Error('Intervalo inválido.');
 const q=selection(p);if(!q)throw Error('Escolhe pelo menos um filtro.');return q;
}
export function matchingSearch(query,cars){
 const p=new URLSearchParams(canonicalSearch(query));
 const c={...Object.fromEntries(Object.keys(nomes).map(k=>[k,p.get(k)||''])),motor:p.get('motor')||'',query:splitQuery(p.get('q')||'')};
 return cars.filter(car=>matches(car,c));
}
