import type { SavedSearch } from './saved-searches.ts';
import {isVehicleId,isSellerFilter} from './catalogue.ts';

const ORIGIN='https://eletrigo.pt';
export const PORTAL_URLS={
  home:ORIGIN+'/',
  catalogue:ORIGIN+'/anuncios',
  tools:ORIGIN+'/ferramentas',
  charging:ORIGIN+'/carregamento',
  news:ORIGIN+'/atualidade',
  guides:ORIGIN+'/guias',
  stands:ORIGIN+'/stands',
  account:ORIGIN+'/conta',
  advertise:ORIGIN+'/anunciar',
  saved:ORIGIN+'/guardados',
  terms:ORIGIN+'/termos',
  privacy:ORIGIN+'/privacidade',
  notice:ORIGIN+'/notificar-conteudo',
  salesFriend:'https://apps.apple.com/pt/app/salesfriend/id6822905424',
} as const;

// These areas share one authenticated web portal. Native guardados tokens
// never grant administrator or advertiser permissions.
export const PORTAL_ACCOUNT_ROUTES={
  entry:PORTAL_URLS.account,
  administrator:ORIGIN+'/admin',
  stand:ORIGIN+'/conta?area=stand',
  particular:ORIGIN+'/conta?area=particular',
  deletion:ORIGIN+'/apagar-conta',
} as const;

// Reuse the official search rather than implementing a second version of its
// advanced rules. Pass only public search criteria; never tokens or user IDs.
export function portalCatalogueUrl(search:SavedSearch):string{
  const p=new URLSearchParams();
  if(search.query.trim())p.set('q',search.query.trim().slice(0,200));
  if(search.fuel==='electric'||search.fuel==='hybrid')p.set('motor',search.fuel);
  if(search.brand!=='all'&&search.brand.trim())p.set('marca',search.brand.trim().slice(0,100));
  if(search.seller&&search.seller!=='all'&&isSellerFilter(search.seller))p.set('vendedor',search.seller);
  if(typeof search.maxPrice==='number'&&Number.isFinite(search.maxPrice)&&search.maxPrice>0)p.set('precoAte',String(search.maxPrice));
  const order:Partial<Record<SavedSearch['sort'],string>>={'price-asc':'preco','mileage-asc':'km','year-desc':'ano','range-desc':'autonomia','battery-desc':'bateria'};
  const sort=order[search.sort];if(sort)p.set('ordem',sort);
  return PORTAL_URLS.catalogue+(p.size?'?'+p.toString():'')+'#catalogo';
}

export function portalListingUrl(id:string):string{
  if(!isVehicleId(id))throw Error('Anúncio inválido.');
  return ORIGIN+'/?'+new URLSearchParams({viatura:id});
}
export function portalNoticeUrl(id:string):string{
  return PORTAL_URLS.notice+'?'+new URLSearchParams({url:portalListingUrl(id)});
}
