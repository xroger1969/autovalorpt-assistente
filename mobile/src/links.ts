export const ADVERTISE_URL = 'https://eletrigo.pt/anunciar';
// O servidor verifica a conta de stand. Não transportar dados, tokens ou pagamentos na URL.
export const PREMIUM_ACCOUNT_URL = 'https://eletrigo.pt/conta';

// Public destinations verified in the @autovalorpt Instagram bio on 2026-11-26.
// Keep the original pages; Instagram attribution/tracking parameters are omitted.
export const BIO_LINKS = {
  valuation: 'https://xroger1969.github.io/autovalorpt-avaliacao-v2/',
  credit: 'https://xroger1969.github.io/CREDICARROS/?tema=eletrigo',
  charging: 'https://xroger1969.github.io/CARREGADOR/',
  instagram: 'https://www.instagram.com/autovalorpt/',
} as const;
