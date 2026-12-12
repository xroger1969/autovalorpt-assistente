// Extract only statements present in the authorised advert. Model/version
// numbers, charging power, consumption and odometer readings are not evidence.
const number = value => {
  const parsed = Number(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
};
const unique = values => {
  const found = [...new Set(values.filter(value => value !== null))];
  return found.length === 1 ? found[0] : null;
};
const fold = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function plainText(value) {
  if (typeof value !== 'string' || value.length > 100_000) return '';
  return value.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<\/(?:p|div|li|h[1-6])\s*>|<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (whole, code) => {
      const point = code[0].toLowerCase() === 'x' ? parseInt(code.slice(1), 16) : Number(code);
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
    }).replace(/[\t\r ]+/g, ' ').trim();
}

function clauses(value) {
  return fold(plainText(value)).split(/\n+|;|[!?]|\.(?:\s|$)/).map(part => part.trim()).filter(Boolean);
}

function advertisedTextData(text) {
  const batteries = []; const wltp = []; const advertised = [];
  for (const clause of clauses(text)) {
    if (/\b(?:bateria|battery)\b/.test(clause) && !/\b(?:consumo|consumption|carregamento|charging)\b/.test(clause)) {
      for (const match of clause.matchAll(/\b(\d{1,3}(?:[.,]\d{1,2})?)\s*kwh\b(?!\s*\/)/g)) {
        const capacity = number(match[1]);
        if (capacity >= 1 && capacity <= 250) {
          const type = /\b(?:util|usable|net|liquida)\b/.test(clause) ? 'usable'
            : /\b(?:bruta|gross|total)\b/.test(clause) ? 'gross' : null;
          batteries.push({ value: capacity, type });
        }
      }
    }
    if (!/\b(?:autonomia|range|wltp)\b/.test(clause) ||
        /\b(?:real|reais|realista|urban[oa]s?|cidade|city|nedc|epa|cltc|wltc|gasolina|diesel|gasoleo|combustivel|deposito)\b/.test(clause) ||
        /\bautonomia\s+(?:total|conjunta)\b/.test(clause) ||
        !/\bwltp\b/.test(clause) && /\bcombinad[oa]\b/.test(clause) ||
        /(?:kwh|kw)\s*\//.test(clause)) continue;
    const target = /\bwltp\b/.test(clause) ? wltp : advertised;
    for (const match of clause.matchAll(/(?<![\d.,])\b(\d{1,3}(?:[ .\u00a0\u202f]\d{3})+|\d{1,4}(?:[.,]\d)?)\s*km\b/g)) {
      // Parse the entire grouped number; never the trailing 100 in 139 100 km.
      const grouped = /^\d{1,3}(?:[ .\u00a0\u202f]\d{3})+$/.test(match[1]);
      const distance = number(grouped ? match[1].replace(/[ .\u00a0\u202f]/g, '') : match[1]);
      if (distance >= 10 && distance <= 1500) target.push(distance);
    }
  }
  const usable = batteries.filter(item => item.type === 'usable');
  const chosen = usable.length ? usable : batteries;
  const batteryKwh = unique(chosen.map(item => item.value));
  const types = [...new Set(chosen.map(item => item.type))];
  const conflicts = [];
  if (new Set(chosen.map(item => item.value)).size > 1) conflicts.push('batteryKwh');
  if (new Set(wltp).size > 1) conflicts.push('rangeKm');
  if (new Set(advertised).size > 1) conflicts.push('advertisedRangeKm');
  return {
    ...(batteryKwh !== null ? { batteryKwh, ...(types.length === 1 && types[0] ? { batteryCapacityType: types[0] } : {}) } : {}),
    ...(unique(wltp) !== null ? { rangeKm: unique(wltp), rangeStandard: 'WLTP' } : {}),
    ...(unique(advertised) !== null ? { advertisedRangeKm: unique(advertised), ...(!wltp.length ? { rangeStandard: 'unspecified' } : {}) } : {}),
    conflicts,
  };
}

// Structured labels are interpreted with the same unit/cycle rules as text.
// An electric_range field alone does not establish a WLTP measurement.
function structuredStatements(advert) {
  const entries = [...(Array.isArray(advert.attributes) ? advert.attributes : []), ...(Array.isArray(advert.details) ? advert.details : [])];
  for (const [key, parameter] of Object.entries(advert.parametersDict || {})) {
    const value = parameter?.values?.[0];
    if (value) entries.push({ key, value: value.value, valueLabel: value.label, label: parameter.label });
  }
  const statements = [];
  for (const entry of entries) {
    const key = String(entry?.key || '');
    const value = entry?.valueLabel || entry?.value;
    if (typeof value !== 'string' && typeof value !== 'number') continue;
    const raw = plainText(String(value));
    if (!raw || raw.length > 100) continue;
    if (['battery_capacity', 'battery_capacity_kwh'].includes(key)) {
      // These schema fields express capacity in kWh. Unexpected units are not
      // silently converted into a capacity.
      if (/^\d{1,3}(?:[.,]\d{1,2})?(?:\s*kwh)?$/i.test(raw)) statements.push(`Bateria: ${raw}${/kwh/i.test(raw) ? '' : ' kWh'}`);
    } else if (['electric_range', 'electric_range_km'].includes(key)) {
      if (/^\d{1,4}(?:[.,]\d)?(?:\s*km)?$/i.test(raw)) {
        const label = plainText(entry.label || entry.name || '');
        statements.push(`Autonomia ${/\bwltp\b/i.test(label) ? label : ''}: ${raw}${/km/i.test(raw) ? '' : ' km'}`);
      }
    } else if (['wltp_range', 'electric_range_wltp', 'wltp_range_km'].includes(key)) {
      if (/^\d{1,4}(?:[.,]\d)?(?:\s*km)?$/i.test(raw)) statements.push(`Autonomia WLTP: ${raw}${/km/i.test(raw) ? '' : ' km'}`);
    }
  }
  return statements.join('\n');
}

export function extractAdvertisedTechnicalData(advert = {}) {
  const fromText = advertisedTextData(advert.description || '');
  const fromFields = advertisedTextData(structuredStatements(advert));
  const result = {};
  for (const key of ['batteryKwh', 'rangeKm', 'advertisedRangeKm']) {
    if (fromText.conflicts.includes(key) || fromFields.conflicts.includes(key)) continue;
    const values = [fromText[key], fromFields[key]].filter(value => value !== undefined);
    const value = unique(values);
    if (value !== null) result[key] = value;
  }
  if (result.batteryKwh && fromText.batteryKwh === result.batteryKwh && fromText.batteryCapacityType) result.batteryCapacityType = fromText.batteryCapacityType;
  if (result.rangeKm) result.rangeStandard = 'WLTP';
  else if (result.advertisedRangeKm) result.rangeStandard = 'unspecified';
  return result;
}

// Canonical sentences travel inside the existing immutable CSV. Do not copy
// the whole advert: it can include finance offers and unrelated contact data.
export function advertisedTechnicalText(data = {}) {
  const parts = [];
  if (Number.isFinite(data.batteryKwh) && data.batteryKwh >= 1 && data.batteryKwh <= 250) {
    const type = data.batteryCapacityType === 'usable' ? ' útil' : data.batteryCapacityType === 'gross' ? ' bruta' : '';
    parts.push(`Bateria${type}: ${data.batteryKwh} kWh.`);
  }
  if (Number.isFinite(data.rangeKm) && data.rangeKm >= 10 && data.rangeKm <= 1500) parts.push(`Autonomia WLTP anunciada: até ${data.rangeKm} km.`);
  else if (Number.isFinite(data.advertisedRangeKm) && data.advertisedRangeKm >= 10 && data.advertisedRangeKm <= 1500) parts.push(`Autonomia anunciada: até ${data.advertisedRangeKm} km (ciclo não indicado).`);
  return parts.join(' ');
}

export function technicalDataFromCanonicalText(text, source) {
  if (typeof text !== 'string' || !text) return {};
  const extracted = extractAdvertisedTechnicalData({ description: text });
  // Only our exact generated suffix may introduce source facts into a public
  // snapshot. Free-form legacy/manual descriptions keep their existing rules.
  if (advertisedTechnicalText(extracted) !== text) return {};
  return Object.keys(extracted).length ? { ...extracted, technicalSource: source } : {};
}
