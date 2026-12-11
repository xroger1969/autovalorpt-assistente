/** Public catalogue data only. This module cannot update stock or publish messages. */
export const CATALOGUE_ENDPOINT = 'https://autovalorpt-assistente.vercel.app/api/stock?integration=catalogue-app&version=3';
const MANAGEMENT_ORIGIN = 'https://autovalorpt-assistente.vercel.app';
export const ELETRIGO_ENDPOINT = 'https://eletrigo.pt/api/app-catalogo';
export const PORTAL_CATALOGUE_ENDPOINT = 'https://eletrigo.pt/api/catalogo';
const PORTAL_ORIGIN='https://eletrigo.pt';
const MARKET_ID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const WHATSAPP_NUMBER = '351965637736';
export const MAX_COMPARISON_VEHICLES = 3;
export const STOCK_STALE_AFTER_MS = 36 * 60 * 60 * 1000;
export const MAX_VEHICLE_IMAGES = 100;
const STANDVIRTUAL_ID = /^ID[A-Za-z0-9]{5,30}$/;
const SAMUCAR_ID = /^SAM[a-f0-9]{32}$/;
const SAMUCAR_ADVERT_PATH = /^\/viaturas\/[a-z0-9]+(?:-[a-z0-9]+)*-([a-f0-9]{6})$/;
const SAMUCAR_PHOTO_PATH = /^\/api\/images\/(?:migrated\/[0-9]{1,16}\/[0-9]{1,4}|20[0-9]{2}\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})\.(?:jpe?g|png|webp|avif)$/;
const REVISION = /^[a-f0-9]{64}$/;
const MAX_VEHICLES = 2000;

export interface Vehicle {
  id: string;
  title: string;
  brand: string;
  model?: string;
  trim?: string;
  year: number | null;
  mileage: number | null;
  price: number;
  fuel: string;
  fuelGroup?: 'electric' | 'hybrid';
  description?: string;
  seller?: 'own'|'stand'|'particular';
  contactName?: string;
  whatsapp?: string;
  phone?: string;
  location?: string;
  batteryKwh?: number|null;
  rangeKm?: number|null;
  technicalSource?: string;
  priceNote?: string|null;
  aliases?: string[];
  image: string;
  images: string[];
  url: string;
}

export interface Snapshot {
  items: Vehicle[];
  updatedAt: string;
  revision: string;
  schema?: 'eletrigo-marketplace-v1';
  sourceUpdatedAt?: string|null;
  /** Publicly available subset only: display in memory, never treat as a full stock observation. */
  partial?: true;
}

export type FuelCategory = 'electric' | 'hybrid' | 'diesel' | 'petrol' | 'other';
export type SortOrder = 'portal' | 'price-asc' | 'price-desc' | 'year-desc' | 'mileage-asc' | 'range-desc' | 'battery-desc' | 'title';
export const SELLER_LABELS = {all:'Todos os anunciantes',own:'Stock AutoValorPT',stand:'Stands / empresas',particular:'Particulares'} as const;
// Match the portal's searchable origin labels; plural picker labels are UI only.
const SEARCH_SELLER_LABELS={stand:'Stand / empresa',particular:'Particular'} as const;
export type SellerFilter=keyof typeof SELLER_LABELS;
export function isSellerFilter(value:unknown):value is SellerFilter{return typeof value==='string'&&Object.hasOwn(SELLER_LABELS,value);}
export const TECHNICAL_FILTER_LABELS = {
  all: 'Todos os anúncios', both: 'Com bateria e autonomia WLTP',
  battery: 'Com capacidade da bateria', range: 'Com autonomia WLTP',
} as const;
export type TechnicalFilter = keyof typeof TECHNICAL_FILTER_LABELS;
export function isTechnicalFilter(value: unknown): value is TechnicalFilter {
  return typeof value === 'string' && Object.hasOwn(TECHNICAL_FILTER_LABELS, value);
}
export interface AdvancedSearchFilters {
  model?: string;
  minPrice?: number | null;
  minYear?: number | null;
  maxYear?: number | null;
  maxMileage?: number | null;
  fuelDetail?: string;
  location?: string;
  minRange?: number | null;
  minBattery?: number | null;
  technical?: TechnicalFilter;
}
export interface VehicleFilters extends AdvancedSearchFilters {
  query?: string;
  fuel?: CatalogueFuelFilter;
  brand?: string;
  seller?: SellerFilter;
  maxPrice?: number | string | null;
  sort?: SortOrder;
  favoritesOnly?: boolean;
  favoriteIds?: readonly string[];
}

export const FUEL_LABELS = { all: 'Todos', electric: 'Elétricos', hybrid: 'Híbridos' } as const;
export type CatalogueFuelFilter = keyof typeof FUEL_LABELS;

const currency = new Intl.NumberFormat('pt-PT', {
  style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 2,
});
const integer = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 0 });
const collator = new Intl.Collator('pt-PT', { sensitivity: 'base', numeric: true });
const fold = (value: unknown): string => typeof value === 'string'
  ? value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim().replace(/\s+/g, ' ')
  : '';
const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const invalidInventory = (): Error => new Error('Não foi possível confirmar o catálogo recebido.');

function text(value: unknown, maximum: number, allowEmpty = false): string {
  if (typeof value !== 'string' || value.length > maximum || /[\u0000-\u001f\u007f<>]/.test(value)) {
    throw invalidInventory();
  }
  const result = value.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (!allowEmpty && !result) throw invalidInventory();
  return result;
}

export function normalizeTimestamp(value: unknown): string {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    throw invalidInventory();
  }
  const datePart = value.slice(0, 10);
  const calendarDate = new Date(`${datePart}T00:00:00Z`);
  const millis = Date.parse(value);
  if (!Number.isFinite(millis) || !Number.isFinite(calendarDate.getTime()) ||
      calendarDate.toISOString().slice(0, 10) !== datePart) throw invalidInventory();
  return new Date(millis).toISOString();
}

function isStockId(value: unknown): value is string {
  return typeof value === 'string' && (STANDVIRTUAL_ID.test(value) || SAMUCAR_ID.test(value));
}
export function isVehicleId(value: unknown): value is string {
  return isStockId(value)||typeof value==='string'&&MARKET_ID.test(value);
}
export function findVehicle(items:readonly Vehicle[],id:string|null):Vehicle|undefined{return id?items.find(v=>v.id===id)||items.find(v=>v.aliases?.includes(id)):undefined;}
export function isFavorite(item:Vehicle,ids:readonly string[]):boolean{return ids.includes(item.id)||Boolean(item.aliases?.some(id=>ids.includes(id)));}
export function sellerLabel(item:Vehicle):string{return item.seller==='stand'?'Stand / empresa':item.seller==='particular'?'Particular':'AutoValorPT';}

/** Opens the existing protected web editor; it never includes a credential. */
export function stockManagementUrl(id: string | null = null): string {
  if (id === null) return `${MANAGEMENT_ORIGIN}/stock-editar.html`;
  if (!isStockId(id)) throw new Error('Viatura inválida.');
  return `${MANAGEMENT_ORIGIN}/stock-editar.html?id=${encodeURIComponent(id)}`;
}

function vehicleDescription(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > 4000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) throw invalidInventory();
  return value.normalize('NFC').replace(/\r\n?/g, '\n').trim();
}

export function incomingVehicleId(url: string | null | undefined): string | null {
  const id = typeof url === 'string' ? /^autovalorpt:\/\/viatura\/([^/]+)$/.exec(url)?.[1] : undefined;
  return isVehicleId(id) ? id : null;
}

function publicUrl(value: unknown, kind: 'advert' | 'image', id: string): string {
  if (typeof value !== 'string' || value.length > 4096 || /[\s\\]/.test(value)) throw invalidInventory();
  let url: URL;
  try { url = new URL(value); } catch { throw invalidInventory(); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash) {
    throw invalidInventory();
  }
  const photo = url.searchParams.get('photo');
  if (kind === 'image' && REVISION.test(photo || '') &&
      value === `${MANAGEMENT_ORIGIN}/api/stock?integration=stock-edit-image&id=${id}&photo=${photo}`) return value;
  if (url.search) throw invalidInventory();
  if (SAMUCAR_ID.test(id)) {
    const matchesPath = kind === 'advert'
      ? SAMUCAR_ADVERT_PATH.exec(url.pathname)?.[1] === id.slice(-6)
      : SAMUCAR_PHOTO_PATH.test(url.pathname);
    if (url.hostname !== 'www.samucar.pt' || !matchesPath) throw invalidInventory();
  } else if (kind === 'advert') {
    const match = url.pathname.match(/^\/carros\/anuncio\/[^/]+-(ID[A-Za-z0-9]{5,30})\.html$/);
    if (!['www.standvirtual.com', 'standvirtual.com'].includes(url.hostname) || match?.[1] !== id) {
      throw invalidInventory();
    }
  } else if (url.hostname !== 'ireland.apollo.olxcdn.com' ||
      !/^\/v1\/files\/[^/]+\/image(?:;[a-z]=[A-Za-z0-9,._-]+)*$/.test(url.pathname)) {
    throw invalidInventory();
  }
  return value;
}

/** Older API responses and saved snapshots contain only the cover image. */
function normalizeImages(value: unknown, cover: string, id: string): string[] {
  if (value === undefined) return [cover];
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_VEHICLE_IMAGES) throw invalidInventory();
  const images = [...new Set(value.map(image => publicUrl(image, 'image', id)))];
  // Keep the cover and gallery consistent; a malformed response must never
  // silently replace a known-good local catalogue.
  if (images[0] !== cover) throw invalidInventory();
  return images;
}

/** Reject the complete response if a row, count or identifier is invalid. */
export function normalizeInventory(payload: unknown): Snapshot {
  if(isRecord(payload)&&payload.partial)throw invalidInventory();
  if(isRecord(payload)&&payload.schema==='eletrigo-marketplace-v1')return normalizeMarketplaceInventory(payload);
  if (!isRecord(payload) || payload.ok !== true || typeof payload.revision !== 'string' ||
      !REVISION.test(payload.revision) || !Array.isArray(payload.items) ||
      typeof payload.total !== 'number' || !Number.isSafeInteger(payload.total) ||
      payload.total < 0 || payload.total > MAX_VEHICLES || payload.total !== payload.items.length) {
    throw invalidInventory();
  }
  const updatedAt = normalizeTimestamp(payload.updatedAt);
  const ids = new Set<string>();
  const maximumYear = new Date().getUTCFullYear() + 1;
  const items: Vehicle[] = payload.items.map((item: unknown) => {
    if (!isRecord(item) || !isStockId(item.id) || ids.has(item.id) ||
        typeof item.price !== 'number' || !Number.isFinite(item.price) || item.price <= 0 || item.price > 9_999_999.99 ||
        !(item.year === null || typeof item.year === 'number' && Number.isSafeInteger(item.year) && item.year >= 1900 && item.year <= maximumYear) ||
        !(item.mileage === null || typeof item.mileage === 'number' && Number.isSafeInteger(item.mileage) && item.mileage >= 0 && item.mileage <= 3_000_000)) {
      throw invalidInventory();
    }
    ids.add(item.id);
    const image = publicUrl(item.image, 'image', item.id);
    const description = vehicleDescription(item.description);
    // Never spread the server object into local storage or components.
    return {
      id: item.id, title: text(item.title, 500), brand: text(item.brand, 100),
      year: item.year as number | null, mileage: item.mileage as number | null,
      price: item.price, fuel: text(item.fuel, 100, true),
      ...(description !== undefined ? { description } : {}),
      image, images: normalizeImages(item.images, image, item.id), url: publicUrl(item.url, 'advert', item.id),
    };
  });
  return { updatedAt, revision: payload.revision, items: items.filter(isElectrifiedVehicle) };
}


function portalPhoto(value:unknown,id:string,seller:Vehicle['seller']):string{
 if(typeof value!=='string'||value.length>4096||/[\s\\]/.test(value))throw invalidInventory();
 const u=new URL(value);
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash)throw invalidInventory();
 if(seller==='own'){
  if(u.origin===PORTAL_ORIGIN&&u.pathname.startsWith('/media/viaturas/'+id+'/')&&/^[a-f0-9]{16}\.webp$/.test(u.pathname.slice(('/media/viaturas/'+id+'/').length))&&!u.search)return u.href;
  if(u.origin===MANAGEMENT_ORIGIN&&u.pathname==='/api/stock'&&u.searchParams.size===3&&u.searchParams.get('integration')==='stock-edit-image'&&u.searchParams.get('id')===id&&/^[a-f0-9]{64}$/.test(u.searchParams.get('photo')||''))return u.href;
 }else if(u.origin===PORTAL_ORIGIN&&u.pathname==='/api/fotos-anuncio'&&u.searchParams.size===2&&u.searchParams.get('anuncio')===id&&MARKET_ID.test(u.searchParams.get('foto')||''))return u.href;
 throw invalidInventory();
}
const optionalNumber=(value:unknown,min:number,max:number,integer=false):number|null=>{
 if(value===null)return null;
 if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max||integer&&!Number.isSafeInteger(value))throw invalidInventory();
 return value;
};
function safePortalUrl(value:unknown,id:string):string{
 const url=PORTAL_ORIGIN+'/?'+new URLSearchParams({viatura:id});
 if(value!==url)throw invalidInventory();return url;
}
function safeWhatsApp(value:unknown):string{
 if(value==='')return '';
 if(typeof value!=='string'||!/^https:\/\/wa\.me\/[1-9]\d{7,14}$/.test(value))throw invalidInventory();
 return value;
}
function normalizeMarketplaceItems(rows:unknown):Vehicle[]{
 if(!Array.isArray(rows)||rows.length>MAX_VEHICLES)throw invalidInventory();
 const ids=new Set<string>(),allRefs=new Set<string>();
 const items:Vehicle[]=rows.map((row:unknown)=>{
  if(!isRecord(row)||!isVehicleId(row.id)||ids.has(row.id)||!['own','stand','particular'].includes(String(row.seller)))throw invalidInventory();
  const id=row.id,seller=row.seller as NonNullable<Vehicle['seller']>;
  if((seller!=='own')!==MARKET_ID.test(id))throw invalidInventory();
  ids.add(id);
  const fuel=text(row.fuel,100);if(!isElectrifiedVehicle({fuel})||!(row.fuelGroup==='electric'||row.fuelGroup==='hybrid'))throw invalidInventory();
  const fuelGroup=row.fuelGroup;
  const price=optionalNumber(row.price,.01,9999999.99);if(price===null)throw invalidInventory();
  if(!Array.isArray(row.images)||row.images.length>MAX_VEHICLE_IMAGES)throw invalidInventory();
  const images=[...new Set(row.images.map(p=>portalPhoto(p,id,seller)))];
  if(row.image!==(images[0]||''))throw invalidInventory();
  if(!Array.isArray(row.aliases)||row.aliases.length>10||row.aliases.some(a=>!isStockId(a)||a===id)||seller!=='own'&&row.aliases.length)throw invalidInventory();
  const aliases=[...new Set(row.aliases as string[])];
  if(typeof row.phone!=='string'||row.phone!==''&&!/^\+[1-9]\d{7,14}$/.test(row.phone))throw invalidInventory();
  const description=vehicleDescription(row.description);
  return {id,seller,title:text(row.title,500),brand:text(row.brand,100),
   ...(row.model!==undefined?{model:text(row.model,200,true)}:{}),
   ...(row.trim!==undefined?{trim:text(row.trim,200,true)}:{}),
   ...(row.technicalSource!==undefined?{technicalSource:text(row.technicalSource,100,true)}:{}),
   year:optionalNumber(row.year,1886,2100,true),
   mileage:optionalNumber(row.mileage,0,10000000,true),price,fuel,fuelGroup,...(description!==undefined?{description}:{}),
   images,image:images[0]||'',url:safePortalUrl(row.url,id),contactName:text(row.contactName,100,true),whatsapp:safeWhatsApp(row.whatsapp),phone:row.phone,
   location:text(row.location,100,true),batteryKwh:optionalNumber(row.batteryKwh,.01,1000),rangeKm:optionalNumber(row.rangeKm,1,2000,true),
   priceNote:row.priceNote===null?null:text(row.priceNote,280,true)||null,aliases};
 });
 for(const car of items)for(const id of [car.id,...car.aliases||[]]){if(allRefs.has(id))throw invalidInventory();allRefs.add(id);}
 return items;
}
export function normalizeMarketplaceInventory(payload:unknown):Snapshot{
 if(!isRecord(payload)||payload.schema!=='eletrigo-marketplace-v1'||payload.ok!==true||payload.partial||typeof payload.revision!=='string'||!REVISION.test(payload.revision)||
 !Array.isArray(payload.items)||payload.total!==payload.items.length)throw invalidInventory();
 const items=normalizeMarketplaceItems(payload.items);
 return {schema:'eletrigo-marketplace-v1',updatedAt:normalizeTimestamp(payload.updatedAt),sourceUpdatedAt:payload.sourceUpdatedAt===null?null:normalizeTimestamp(payload.sourceUpdatedAt),revision:payload.revision,items};
}

/** Use the same public text projection as api/app-catalogo; never copy arbitrary server fields. */
function publicCatalogueText(value:unknown,maximum:number):string{
 if(value===undefined||value===null)return '';
 if(typeof value!=='string')throw invalidInventory();
 return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f<>]/g,'').trim().slice(0,maximum);
}

/** A partial public response has no complete revision. Validate every available row,
 * keep only that observed subset and deliberately leave the full-snapshot contract closed.
 */
function normalizePartialPortalCatalogue(payload:unknown,observedAt:string):Snapshot{
 if(!isRecord(payload)||payload.partial!==true||!Array.isArray(payload.vehicles)||
   !payload.vehicles.length||payload.vehicles.length>MAX_VEHICLES)throw invalidInventory();
 const projected=payload.vehicles.map((raw:unknown)=>{
  if(!isRecord(raw)||!isVehicleId(raw.id)||!Array.isArray(raw.photos)||raw.photos.length>MAX_VEHICLE_IMAGES)throw invalidInventory();
  const external=raw.source==='marketplace';
  // An unrecognised source must never acquire the operator's identity by default.
  if(!external&&raw.source!==undefined||external&&!['stand','particular'].includes(String(raw.sellerType))||
    !external&&raw.sellerType!==undefined||external!==MARKET_ID.test(raw.id))throw invalidInventory();
  const seller=external?raw.sellerType as 'stand'|'particular':'own';
  const images=[...new Set(raw.photos.map(value=>{
   if(typeof value!=='string'||value.length>4096||/[\s\\]/.test(value))throw invalidInventory();
   return portalPhoto(new URL(value,PORTAL_ORIGIN).href,raw.id as string,seller);
  }))];
  const phone=raw.phone??'';
  if(typeof phone!=='string'||phone!==''&&!/^\+[1-9]\d{7,14}$/.test(phone))throw invalidInventory();
  return {id:raw.id,seller,title:publicCatalogueText(raw.title,500),brand:publicCatalogueText(raw.make,100),
   model:publicCatalogueText(raw.model,200),trim:publicCatalogueText(raw.trim,200),technicalSource:publicCatalogueText(raw.technicalSource,100),
   year:raw.year??null,mileage:raw.km??null,price:raw.price,fuel:publicCatalogueText(raw.fuelLabel,100),fuelGroup:raw.fuelGroup,
   description:publicCatalogueText(raw.description,4000),images,image:images[0]||'',url:PORTAL_ORIGIN+'/?'+new URLSearchParams({viatura:raw.id}),
   contactName:publicCatalogueText(raw.contactName,100),whatsapp:raw.whatsapp??'',phone:external?phone:'',
   location:publicCatalogueText(raw.location,100),batteryKwh:raw.batteryKwh??null,rangeKm:raw.rangeKm??null,
   priceNote:publicCatalogueText(raw.priceNote,280)||null,aliases:raw.aliases??[]};
 });
 const items=normalizeMarketplaceItems(projected);
 const updatedAt=normalizeTimestamp(observedAt);
 return {schema:'eletrigo-marketplace-v1',partial:true,updatedAt,
  sourceUpdatedAt:payload.updatedAt===null?null:normalizeTimestamp(payload.updatedAt),
  // This is a local observation marker, never a server-issued complete revision.
  revision:'partial:'+updatedAt,items};
}

interface PublicCatalogueResponse {status:number;payload:unknown;}

/** Both endpoint responses are required. No authentication, transport or generic server
 * failure qualifies: the app endpoint must explicitly report its incomplete contract,
 * and the public endpoint must independently confirm a non-empty partial catalogue.
 */
export function normalizeCatalogueResponses(app:PublicCatalogueResponse,portal:PublicCatalogueResponse,observedAt=new Date().toISOString()):Snapshot{
 if(portal.status!==200)throw invalidInventory();
 if(app.status===200)return mergePortalCatalogueDetails(normalizeInventory(app.payload),portal.payload);
 if(app.status!==503||!isRecord(app.payload)||Object.keys(app.payload).length!==1||
   app.payload.error!=='Catálogo completo temporariamente indisponível.')throw invalidInventory();
 return normalizePartialPortalCatalogue(portal.payload,observedAt);
}

/** Enrich the app contract only when the two public responses describe the same stock.
 * A refresh racing a publication must not mix a new car/price with older model details.
 * Only the additional public fields below enter the native cache.
 */
export function mergePortalCatalogueDetails(snapshot: Snapshot, payload: unknown): Snapshot {
  if (snapshot.schema !== 'eletrigo-marketplace-v1' || snapshot.partial || !isRecord(payload) || payload.partial ||
      !Array.isArray(payload.vehicles) || payload.vehicles.length !== snapshot.items.length) throw invalidInventory();
  const rows = new Map<string, Record<string, unknown>>();
  for (const raw of payload.vehicles) {
    if (!isRecord(raw) || !isVehicleId(raw.id) || rows.has(raw.id)) throw invalidInventory();
    rows.set(raw.id, raw);
  }
  const items = snapshot.items.map(item => {
    const raw = rows.get(item.id);
    if (!raw || text(raw.title,500) !== item.title || text(raw.make,100) !== item.brand ||
        raw.price !== item.price || (raw.year ?? null) !== item.year || (raw.km ?? null) !== item.mileage ||
        raw.fuelGroup !== item.fuelGroup || text(raw.fuelLabel,100) !== item.fuel ||
        (raw.batteryKwh ?? null) !== (item.batteryKwh ?? null) || (raw.rangeKm ?? null) !== (item.rangeKm ?? null) ||
        text(raw.location ?? '',100,true) !== (item.location ?? '') ||
        text(raw.contactName ?? '',100,true) !== (item.contactName ?? '') || !Array.isArray(raw.photos)) throw invalidInventory();
    const photos = [...new Set(raw.photos.map(value => {
      if(typeof value!=='string'||value.length>4096||/[\s\\]/.test(value))throw invalidInventory();
      return portalPhoto(new URL(value,PORTAL_ORIGIN).href,item.id,item.seller);
    }))];
    if (photos.length !== item.images.length || photos.some((photo,index) => photo !== item.images[index])) throw invalidInventory();
    const seller = raw.source === 'marketplace' ? raw.sellerType : 'own';
    if (seller !== item.seller) throw invalidInventory();
    return {...item, model:text(raw.model ?? '',200,true), trim:text(raw.trim ?? '',200,true),
      technicalSource:text(raw.technicalSource ?? '',100,true)};
  });
  return {...snapshot,items};
}
export function listingContactUrl(item:Vehicle,confirmed:boolean,technical=false):string{
 if(!isVehicleId(item.id))throw Error('Anúncio inválido.');
 const listing=PORTAL_ORIGIN+'/?'+new URLSearchParams({viatura:item.id});
 if(!confirmed)return listing;
 const independent=item.seller==='stand'||item.seller==='particular';
 const configured=typeof item.whatsapp==='string'&&/^https:\/\/wa\.me\/[1-9]\d{7,14}$/.test(item.whatsapp)?item.whatsapp:'';
 const own=(item.seller==='own'||item.seller===undefined)&&item.contactName==='AutoValorPT'&&configured==='https://wa.me/'+WHATSAPP_NUMBER;
 if(configured&&(independent||own)){
  const title=text(item.title,500)+(item.year?' ('+item.year+')':'');
  const price=typeof item.price==='number'&&Number.isFinite(item.price)&&item.price>0?formatPrice(item.price):'';
  const message=technical?'Olá, gostaria de confirmar os dados técnicos desta viatura: '+item.title+' ('+formatPrice(item.price)+').\n'+listing:
   ['Olá! Vi no EletriGO o anúncio de '+title+'.',...(price?['Preço anunciado: '+price+'.']:[]),
    'Gostaria de saber se a viatura ainda está disponível e obter mais informações.',listing].join('\n');
  return configured+'?text='+encodeURIComponent(message);
 }
 if(independent&&/^\+[1-9]\d{7,14}$/.test(item.phone||''))return 'tel:'+item.phone;
 return listing;
}

/** Reuse an unchanged validated snapshot without keeping an older client's partial cache. */
export function reconcileCatalogueSnapshot(previous: Snapshot | null, next: Snapshot): Snapshot {
  if (!previous || previous.revision !== next.revision || previous.updatedAt !== next.updatedAt ||
      previous.items.length !== next.items.length) return next;
  if(previous.schema||next.schema){return JSON.stringify(previous)===JSON.stringify(next)?previous:next;}
  // A pre-gallery app can have saved the current server revision while dropping
  // images. Compare the represented content as well as the server metadata so
  // the first successful refresh after an app upgrade restores every photograph.
  const unchanged = previous.items.every((item, index) => {
    const current = next.items[index];
    return item.id === current.id && item.title === current.title && item.brand === current.brand &&
      item.year === current.year && item.mileage === current.mileage && item.price === current.price &&
      item.fuel === current.fuel && item.description === current.description && item.image === current.image && item.url === current.url &&
      item.images.length === current.images.length && item.images.every((image, photoIndex) => image === current.images[photoIndex]);
  });
  return unchanged ? previous : next;
}

export function fuelCategory(fuel: unknown): FuelCategory {
  const label = fold(fuel);
  const hasElectric = /\b(?:eletric[oa]s?|electric(?:[oa]s?)?|bev|ev)\b/.test(label);
  const hasPetrol = /\b(?:gasolina|gasoline|petrol|benzina)\b/.test(label);
  const hasDiesel = /\b(?:gasoleo|diesel)\b/.test(label);
  if (/\b(?:hibrid\w*|hybrid\w*|phev|mhev|fhev|hev)\b|\bplug[\s-]?in\b/.test(label) ||
      hasElectric && (hasPetrol || hasDiesel)) return 'hybrid';
  if (hasElectric) return 'electric';
  if (hasDiesel) return 'diesel';
  if (hasPetrol) return 'petrol';
  return 'other';
}

function isElectrifiedVehicle({ fuel }: Pick<Vehicle, 'fuel'>): boolean {
  const category = fuelCategory(fuel);
  return category === 'electric' || category === 'hybrid';
}

export function vehicleFuelCategory(item: Pick<Vehicle,'fuel'|'fuelGroup'>): FuelCategory { return item.fuelGroup ?? fuelCategory(item.fuel); }

export function filterVehicles(items: readonly Vehicle[], {
  query = '', fuel = 'all', brand = 'all', seller = 'all', maxPrice = null,
  model = '', minPrice = null, minYear = null, maxYear = null, maxMileage = null,
  fuelDetail = '', location = '', minRange = null, minBattery = null, technical = 'all',
  sort = 'portal', favoritesOnly = false, favoriteIds = [],
}: VehicleFilters = {}): Vehicle[] {
  const searchNorm = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('pt-PT');
  const words = searchNorm(query).split(/\s+/).filter(Boolean);
  const wantedBrand = searchNorm(brand);
  const favorites = new Set(favoriteIds);
  const limit = maxPrice === null || maxPrice === '' ? null : Number(maxPrice);
  const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
  const nonnegative = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  const filtered = items.filter(item => {
    const category = vehicleFuelCategory(item);
    if (category !== 'electric' && category !== 'hybrid' || fuel !== 'all' && category !== fuel) return false;
    if (wantedBrand && wantedBrand !== 'all' && searchNorm(item.brand) !== wantedBrand) return false;
    if (model && searchNorm(item.model) !== searchNorm(model)) return false;
    if (fuelDetail && searchNorm(item.fuel) !== searchNorm(fuelDetail)) return false;
    if (location && searchNorm(item.location) !== searchNorm(location)) return false;
    const originSeller = item.seller === 'stand' || item.seller === 'particular' ? item.seller : item.contactName === 'AutoValorPT' ? 'own' : '';
    if(seller!=='all'&&originSeller!==seller)return false;
    if (limit !== null && Number.isFinite(limit) && (!positive(item.price) || item.price > limit)) return false;
    if (minPrice !== null && (!positive(item.price) || item.price < minPrice)) return false;
    if (minYear !== null && (!positive(item.year) || item.year < minYear)) return false;
    if (maxYear !== null && (!positive(item.year) || item.year > maxYear)) return false;
    if (maxMileage !== null && (!nonnegative(item.mileage) || item.mileage > maxMileage)) return false;
    if (minRange !== null && (!positive(item.rangeKm) || item.rangeKm < minRange)) return false;
    if (minBattery !== null && (!positive(item.batteryKwh) || item.batteryKwh < minBattery)) return false;
    if (!isTechnicalFilter(technical)) return false;
    if ((technical === 'both' || technical === 'battery') && !positive(item.batteryKwh)) return false;
    if ((technical === 'both' || technical === 'range') && !positive(item.rangeKm)) return false;
    if (favoritesOnly && !favorites.has(item.id) && !item.aliases?.some(id=>favorites.has(id))) return false;
    const originLabel=item.seller==='stand'||item.seller==='particular'?SEARCH_SELLER_LABELS[item.seller]
      :item.contactName==='AutoValorPT'?'Stock AutoValorPT':'';
    const searchable = searchNorm([item.title,item.brand,item.model,item.trim,item.year,item.fuel,item.location,originLabel,item.contactName,
      category==='electric'?'elétrico electric BEV 100% elétrico':'híbrido hybrid'].filter(Boolean).join(' '));
    return words.every(word => searchable.includes(word));
  });
  const title = (a: Vehicle, b: Vehicle): number => collator.compare(a.title, b.title) || collator.compare(a.id, b.id);
  const numericOrder = (field: 'rangeKm'|'batteryKwh'|'price'|'year'|'mileage', descending = false) => (a: Vehicle, b: Vehicle): number => {
    const av = a[field], bv = b[field];
    const knownA = field === 'mileage' ? nonnegative(av) : positive(av);
    const knownB = field === 'mileage' ? nonnegative(bv) : positive(bv);
    if (knownA !== knownB) return knownA ? -1 : 1;
    return knownA && knownB && typeof av === 'number' && typeof bv === 'number' && av !== bv ? (descending ? bv - av : av - bv) : 0;
  };
  const comparators: Record<SortOrder, (a: Vehicle, b: Vehicle) => number> = {
    portal: () => 0,
    'range-desc': numericOrder('rangeKm',true),
    'battery-desc': numericOrder('batteryKwh',true),
    'price-asc': numericOrder('price'),
    'price-desc': numericOrder('price',true),
    'year-desc': numericOrder('year',true),
    'mileage-asc': numericOrder('mileage'),
    title,
  };
  const compare = comparators[sort] || comparators['price-asc'];
  return filtered.sort((a, b) => Number(vehicleFuelCategory(b) === 'electric') - Number(vehicleFuelCategory(a) === 'electric')
    || compare(a, b));
}

export function cleanVehicleIds(value: unknown, limit = MAX_VEHICLES): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(isVehicleId))].slice(0, limit);
}

/** null means that an invalid ID or the three-vehicle limit blocked the change. */
export function toggleComparisonIds(current: readonly string[], id: string): string[] | null {
  if (!cleanVehicleIds([id]).length) return null;
  const selected = cleanVehicleIds([...current], MAX_COMPARISON_VEHICLES);
  if (selected.includes(id)) return selected.filter(value => value !== id);
  if (selected.length >= MAX_COMPARISON_VEHICLES) return null;
  return [...selected, id];
}

/** A successful API read does not make an old source synchronisation current. */
export function isSnapshotStale(snapshot: Pick<Snapshot, 'updatedAt'|'partial'> | null, now = Date.now()): boolean {
  if (!snapshot || snapshot.partial) return true;
  const updated = Date.parse(snapshot.updatedAt);
  return !Number.isFinite(updated) || now - updated > STOCK_STALE_AFTER_MS;
}

export function formatPrice(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? currency.format(value) : 'Preço sob consulta';
}

export function formatMileage(value: unknown): string {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? `${integer.format(value)} km` : 'Quilómetros por confirmar';
}

/** The original advert is already public and opens without the native app. */
export function vehicleShareUrl(item: Vehicle): string {
  return item.seller?safePortalUrl(item.url,item.id):publicUrl(item.url, 'advert', item.id);
}

export function vehicleShareMessage(item: Vehicle): string {
  return `${text(item.title, 500)} · ${formatPrice(item.price)}\n${vehicleShareUrl(item)}`;
}

/** Only prepares a link. Linking.openURL and the final send remain user actions. */
export function whatsappUrl(item: Vehicle | null = null): string {
  if(item)return listingContactUrl(item,true);
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent('Olá, gostaria de contactar a equipa do EletriGO.')}`;
}
