import {sanitizeSearch,type SavedSearch} from './saved-searches.ts';
import {isVehicleId,type SortOrder} from './catalogue.ts';
import {catalogueQuery} from './cloud-guardados.ts';
import {resolveSmartFilters} from './smart-search.ts';
import {APP_STORE_URL} from './app-store-update.ts';

const ORIGIN='https://eletrigo.pt';
export const PORTAL_URLS={
  home:ORIGIN+'/',
  catalogue:ORIGIN+'/anuncios',
  tools:ORIGIN+'/ferramentas',
  charging:ORIGIN+'/carregamento',
  news:ORIGIN+'/atualidade',
  demonstration:ORIGIN+'/atualidade#demonstracao-app',
  social:ORIGIN+'/ferramentas#redes-sociais',
  guides:ORIGIN+'/guias',
  stands:ORIGIN+'/stands',
  account:ORIGIN+'/conta',
  advertise:ORIGIN+'/anunciar',
  saved:ORIGIN+'/guardados',
  terms:ORIGIN+'/termos',
  privacy:ORIGIN+'/privacidade',
  statisticsPreferences:ORIGIN+'/privacidade#redes-sociais',
  appStore:APP_STORE_URL,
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
  registerStand:ORIGIN+'/conta?area=stand&acao=registar',
  registerParticular:ORIGIN+'/conta?area=particular&acao=registar',
  deletion:ORIGIN+'/apagar-conta',
} as const;

// Reuse the official search rather than implementing a second version of its
// advanced rules. Pass only public search criteria; never tokens or user IDs.
export function portalSortSupported(sort:SortOrder):boolean{return sort!=='price-desc'&&sort!=='title';}
export function portalCatalogueUrl(search:SavedSearch):string{
  const clean=sanitizeSearch(search,true);
  if(!clean)throw new Error('Revê os filtros antes de abrir o portal. Indica preços válidos e anos completos.');
  if(resolveSmartFilters(clean)===null)throw new Error('A motorização escrita na pesquisa não corresponde ao filtro escolhido. Ajusta a pesquisa ou o filtro antes de abrir o portal.');
  const serialized=catalogueQuery(clean);
  const p=new URLSearchParams(serialized);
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
