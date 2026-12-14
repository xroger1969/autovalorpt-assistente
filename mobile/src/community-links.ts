import type { IconName } from './ui';
import { BIO_LINKS } from './links.ts';
import { PORTAL_URLS } from './portal.ts';

// Destinos públicos confirmados no rodapé EletriGO.pt, revisão de 14-12-2026.
// O WhatsApp permanece um contacto de apoio. O LinkedIn aponta para a
// publicação confirmada; não presume a existência de uma página empresarial.
export const SOCIAL_CHANNELS = [
  { id: 'instagram', title: 'Instagram', icon: 'logo-instagram', url: BIO_LINKS.instagram },
  { id: 'facebook', title: 'Facebook', icon: 'logo-facebook', url: 'https://www.facebook.com/715772681621864' },
  { id: 'tiktok', title: 'TikTok', icon: 'logo-tiktok', url: 'https://www.tiktok.com/@autovalorpt' },
  { id: 'youtube', title: 'YouTube', icon: 'logo-youtube', url: 'https://www.youtube.com/channel/UCPu_hXwoOgaZ0-53bUKEE6g' },
  { id: 'linkedin', title: 'LinkedIn', icon: 'logo-linkedin', url: 'https://linkedin.com/feed/update/urn:li:ugcPost:7538231547259310080' },
] as const satisfies readonly { id: string; title: string; icon: IconName; url: string }[];

export const COMMUNITY_RESOURCES = {
  demonstration: { title: 'Ver vídeo de demonstração', url: PORTAL_URLS.demonstration, external: false },
  appStore: { title: 'Ver na App Store', url: PORTAL_URLS.appStore, external: true },
  website: { title: 'Abrir EletriGO.pt', url: PORTAL_URLS.home, external: false },
  statistics: { title: 'Preferências de estatísticas do portal', url: PORTAL_URLS.statisticsPreferences, external: false },
} as const;
