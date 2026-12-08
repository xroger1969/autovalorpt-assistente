/** Prestações apresentadas apenas a partir de uma cotação pública recente.
 * A fonte CREDICARROS aceita montantes discretos. Não apresentar um valor
 * ajustado como cotação exata para o PVP da viatura.
 */
import type { Vehicle } from './catalogue';

export const QUICK_TERMS = [60, 72, 84, 120] as const;
export type QuickTerm = (typeof QUICK_TERMS)[number];

export interface CreditLimits {
  minAmount: number;
  maxAmount: number;
  amountStep: number;
  minMonths: number;
  maxMonths: number;
  monthStep: number;
}
export interface ReferenceAmount {
  amount: number;
  differentAmount: boolean;
}

export function eligibleTerm(months: number, limits: CreditLimits): boolean {
  return Number.isInteger(months) && Number.isInteger(limits.monthStep) &&
    limits.monthStep > 0 && months >= limits.minMonths && months <= limits.maxMonths &&
    (months - limits.minMonths) % limits.monthStep === 0;
}

/** Same cent-based reference calculation as CREDICARROS. */
function roundedReference(amount: number, limits: CreditLimits): number | null {
  if (!Number.isFinite(amount) || amount <= 0 ||
      !Number.isFinite(limits.minAmount) || !Number.isFinite(limits.maxAmount) ||
      !Number.isFinite(limits.amountStep) || limits.amountStep <= 0 ||
      amount < limits.minAmount || amount > limits.maxAmount) return null;
  const cents = Math.round(amount * 100);
  const step = Math.round(limits.amountStep * 100);
  if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(step) || step <= 0) return null;
  const first = Math.ceil(Math.round(limits.minAmount * 100) / step) * step;
  const last = Math.floor(Math.round(limits.maxAmount * 100) / step) * step;
  if (first > last) return null;
  const reference = Math.max(first, Math.min(last, Math.round(cents / step) * step));
  // Never use a distant amount if the provider changes its discrete price grid.
  if (Math.abs(reference - cents) > Math.min(50000, cents * 0.05)) return null;
  return reference / 100;
}

/** Never silently replace the advertised PVP by a different financed amount. */
export function referenceAmount(price: number, limits: CreditLimits): ReferenceAmount | null {
  const amount = roundedReference(price, limits);
  return amount === null ? null : { amount, differentAmount: Math.round(amount * 100) !== Math.round(price * 100) };
}

export function fullSimulatorUrl(price: number, term: QuickTerm, year: number | null,
  vehicle?: Pick<Vehicle, 'id' | 'title' | 'brand' | 'mileage' | 'fuel' | 'url'>): string {
  const cleanPrice = Number.isFinite(price) && price > 0 ? Math.round(price * 100) / 100 : 0;
  const cleanYear = year !== null && Number.isInteger(year) && year >= 1900 && year <= new Date().getFullYear() + 1
    ? `&ano=${year}` : '';
  // Public catalogue fields only; no personal data, documents or credentials in the URL.
  const fields: [string, string][] = vehicle ? [
    ['viatura_ref', vehicle.id], ['viatura', vehicle.title], ['marca', vehicle.brand],
    ['combustivel', vehicle.fuel], ['anuncio', vehicle.url],
  ] : [];
  if (vehicle?.mileage !== null && vehicle?.mileage !== undefined && Number.isSafeInteger(vehicle.mileage) && vehicle.mileage >= 0 && vehicle.mileage <= 3000000) {
    fields.push(['km', String(vehicle.mileage)]);
  }
  const catalogue = fields.map(([key, value]) => `&${key}=${encodeURIComponent(value)}`).join('');
  return `https://xroger1969.github.io/CREDICARROS/?tema=eletrigo&pvp=${cleanPrice}&entrada=0&prazo=${term}&tipo=used${cleanYear}&utm_source=autovalorpt-app${catalogue}`;
}

/** Let the marketplace resolve the current seller and financing destination. */
export function financeListingUrl(id: unknown, term: number): string{
  if(typeof id!=="string"||! /^(?:ID[A-Za-z0-9]{5,30}|SAM[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(id))return "https://eletrigo.pt/anuncios";
  const months=[60,72,84,120].includes(term)?term:84;
  return "https://eletrigo.pt/?viatura="+encodeURIComponent(id)+"&prazo="+months+"#financiamento";
}
