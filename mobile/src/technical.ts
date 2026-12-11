import type { Vehicle } from './catalogue';

const number = new Intl.NumberFormat('pt-PT');
export const TECHNICAL_EXPLANATION = 'Valores indicados no anúncio, quando disponíveis. A capacidade da bateria não mede o seu estado de saúde; a autonomia real varia com as condições de utilização.';
export const MISSING_TECHNICAL_EXPLANATION = 'Confirma os dados em falta junto do anunciante. Não estimamos valores para versões não confirmadas.';

export function advertisedTechnicalData(vehicle: Pick<Vehicle, 'batteryKwh' | 'rangeKm'>) {
  const valid = (value: number | null | undefined, max: number): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= max;
  const battery = valid(vehicle.batteryKwh, 1000) ? number.format(vehicle.batteryKwh) + ' kWh' : '';
  const range = valid(vehicle.rangeKm, 2000) ? number.format(vehicle.rangeKm) + ' km' : '';
  return { battery, range, summary: [battery, range ? range + ' WLTP' : ''].filter(Boolean).join(' · ') };
}

// These are the explanations published by the portal, not user-facing enum names.
export function technicalSourceNote(source: Vehicle['technicalSource']): string | null {
  if (source === 'advertised-title') return 'Valor expressamente indicado no título do anúncio, não confirmado por ensaio ou documentação. Confirma se se trata de capacidade bruta ou útil.';
  if (source === 'reviewed') return 'Dados revistos pela administração com indicação de fonte documental ou confirmação do anunciante. Não equivalem a medição do estado de saúde da bateria.';
  return null;
}

export const technicalLabels = {
  battery: 'Capacidade da bateria', range: 'Autonomia elétrica WLTP',
  estimate: 'Autonomia real estimada', motor: 'Potência do motor',
  ac: 'Potência de carregamento AC', dc: 'Potência de carregamento DC',
  time: 'Tempo de carregamento', soh: 'Saúde da bateria (SOH)', warranty: 'Garantia da bateria',
};
const peugeot = {
  name: 'Peugeot · Especificações do E-2008',
  url: 'https://www.media.stellantis.com/pt-pt/peugeot/press/novo-peugeot-2008-peugeot-anuncia-abertura-das-encomendas-e-precos-do-novo-suv-2008',
};
interface Specification {
  title: string; brand: string; year: number;
  source: { name: string; url: string };
  values: Partial<Record<keyof typeof technicalLabels, string>>;
}
// Exact reviewed listings only. Factory equipment options and unit-specific health,
// range and remaining warranty need independent evidence before assigning a value.
const reviewed: Record<string, Specification> = {
  ID8Q1n7N: { brand: 'Peugeot', title: 'Peugeot e-2008 50 kWh Active Pack', year: 2021, source: peugeot,
    values: { battery: '50 kWh (nominal)', motor: '100 kW · 136 cv' } },
  ID8Q1pSL: { brand: 'Peugeot', title: 'Peugeot e-2008 54 kWh Allure Plus', year: 2024, source: peugeot,
    values: { battery: '54 kWh (nominal)', motor: '115 kW · 156 cv',
      time: 'Cerca de 30 min de 20 a 80%, num posto DC de 100 kW (referência da marca)' } },
};
export function technicalSheet(vehicle: Pick<Vehicle, 'id' | 'brand' | 'title' | 'year' | 'seller' | 'batteryKwh' | 'rangeKm'>) {
  const candidate = reviewed[vehicle.id];
  const spec = candidate && candidate.title === vehicle.title && candidate.brand === vehicle.brand && candidate.year === vehicle.year ? candidate : null;
  const values={...spec?.values};
  if(vehicle.seller){values.battery=vehicle.batteryKwh!=null?vehicle.batteryKwh+' kWh (anunciada)':'Por confirmar';values.range=vehicle.rangeKm!=null?vehicle.rangeKm+' km':'Por confirmar';}
  return {
    source: spec?.source ?? null,
    rows: (Object.keys(technicalLabels) as (keyof typeof technicalLabels)[]).map(key => ({
      key, label: technicalLabels[key], value: values[key] ?? 'Por confirmar',
    })),
  };
}
