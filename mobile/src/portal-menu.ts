import type { IconName } from './ui';
import { BIO_LINKS } from './links.ts';
import { PORTAL_ACCOUNT_ROUTES, PORTAL_URLS } from './portal.ts';

export type PortalMenuDestination = 'stands' | 'tools' | 'news' | 'access';
export type PortalMenuItem = {
  id: PortalMenuDestination;
  title: string;
  description: string;
  icon: IconName;
};

// Published public-navigation order. Catalogue, favourites, comparison and
// advertising retain their existing native tabs/actions.
export const PUBLIC_MORE_MENU: readonly PortalMenuItem[] = [
  {
    id: 'stands', title: 'Para stands', icon: 'car-sport-outline',
    description: 'Apresenta os teus elétricos e híbridos a quem procura um carro em Portugal.',
  },
  {
    id: 'tools', title: 'Ferramentas', icon: 'calculator-outline',
    description: 'Avalia a tua retoma e compara os custos de utilização e de carregamento de um carro elétrico.',
  },
  {
    id: 'news', title: 'Notícias e guias', icon: 'newspaper-outline',
    description: 'Informação para escolher, carregar e utilizar um carro eletrificado.',
  },
  {
    id: 'access', title: 'A minha conta', icon: 'person-outline',
    description: 'Escolhe a área correspondente à tua conta. Cada área tem acesso e ferramentas próprios.',
  },
];

export const PORTAL_ACCESS_TITLE = 'Acessos EletriGO';
export const PORTAL_ACCESS_INTRO = 'Escolhe a área correspondente à tua conta. Cada área tem acesso e ferramentas próprios.';

export type PortalAccountArea = {
  id: 'administrator' | 'stand' | 'particular';
  eyebrow: string;
  title: string;
  description: string;
  icon: IconName;
  actionLabel: string;
  url: string;
  registration?: { label: string; url: string };
};

// Exact labels and destinations from public/areas-conta.js. Opening an entry
// authenticates through the official portal; saved-items pairing grants no role.
export const ACCOUNT_AREAS: readonly PortalAccountArea[] = [
  {
    id: 'administrator', eyebrow: 'Acesso reservado', title: 'Administração EletriGO',
    description: 'Controlo do portal, stock e moderação. Acesso reservado.',
    icon: 'shield-checkmark-outline', actionLabel: 'Entrar — Administração',
    url: PORTAL_ACCOUNT_ROUTES.administrator,
  },
  {
    id: 'stand', eyebrow: 'Profissional', title: 'Conta anunciante · Stand',
    description: 'Gerir o stock profissional, importar viaturas e acompanhar os anúncios.',
    icon: 'business-outline', actionLabel: 'Entrar — Stand',
    url: PORTAL_ACCOUNT_ROUTES.stand,
    registration: { label: 'Registar o meu stand', url: PORTAL_ACCOUNT_ROUTES.registerStand },
  },
  {
    id: 'particular', eyebrow: 'Particular', title: 'Conta anunciante · Particular',
    description: 'Anunciar a tua viatura e acompanhar a publicação.',
    icon: 'person-outline', actionLabel: 'Entrar — Particular',
    url: PORTAL_ACCOUNT_ROUTES.particular,
    registration: { label: 'Criar conta particular', url: PORTAL_ACCOUNT_ROUTES.registerParticular },
  },
];

export type BuyerTool = {
  id: 'valuation' | 'running-costs' | 'charging' | 'salesfriend';
  title: string;
  description: string;
  url: string;
  icon: IconName;
  /** Open outside the in-app browser (for the App Store), not a domain check. */
  external: boolean;
};

// The four visible cards from public/ferramentas.html. The suspended credit
// template is deliberately absent; the existing calculator remains preserved.
export const BUYER_TOOLS: readonly BuyerTool[] = [
  {
    id: 'valuation', title: 'Avaliar a minha retoma',
    description: 'Envia os dados e as fotos do teu carro.',
    url: BIO_LINKS.valuation, icon: 'car-sport-outline', external: false,
  },
  {
    id: 'running-costs', title: 'Elétrico ou combustão?',
    description: 'Compara o custo mensal da eletricidade, gasolina ou gasóleo.',
    url: BIO_LINKS.charging, icon: 'flash-outline', external: false,
  },
  {
    id: 'charging', title: 'Simulador de carregamento',
    description: 'Calcula o custo de uma sessão com os preços do teu tarifário.',
    url: PORTAL_URLS.charging, icon: 'battery-charging-outline', external: false,
  },
  {
    id: 'salesfriend', title: 'SalesFriend · App Store',
    description: 'Gestão de stock, reservas e equipas de stands no iPhone.',
    url: PORTAL_URLS.salesFriend, icon: 'phone-portrait-outline', external: true,
  },
];

export function showAppleStoreLinks(platform: string): boolean {
  return platform !== 'android';
}

export function buyerToolsForPlatform(platform: string): readonly BuyerTool[] {
  return showAppleStoreLinks(platform) ? BUYER_TOOLS : BUYER_TOOLS.filter(tool => tool.id !== 'salesfriend');
}
