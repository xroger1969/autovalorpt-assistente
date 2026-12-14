import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SOCIAL_CHANNELS, COMMUNITY_RESOURCES } from '../src/community-links.ts';
import { PORTAL_URLS } from '../src/portal.ts';
import { PUBLIC_MORE_MENU, ACCOUNT_AREAS, BUYER_TOOLS } from '../src/portal-menu.ts';

test('five confirmed channels match the public footer of 14 December 2026', () => {
  assert.deepEqual(SOCIAL_CHANNELS.map(s => s.id), ['instagram','facebook','tiktok','youtube','linkedin']);
  assert.deepEqual(SOCIAL_CHANNELS.map(s => s.url), [
    'https://www.instagram.com/autovalorpt/',
    'https://www.facebook.com/715772681621864',
    'https://www.tiktok.com/@autovalorpt',
    'https://www.youtube.com/channel/UCPu_hXwoOgaZ0-53bUKEE6g',
    'https://linkedin.com/feed/update/urn:li:ugcPost:7538231547259310080',
  ]);
  assert.equal(new Set(SOCIAL_CHANNELS.map(s => s.url)).size, 5);
  for (const channel of SOCIAL_CHANNELS) {
    const url = new URL(channel.url);
    assert.equal(url.protocol, 'https:');
    assert.equal(url.username + url.password, '');
  }
});
test('video and statistics remain served by the official portal and store link opens externally', () => {
  assert.equal(COMMUNITY_RESOURCES.demonstration.url,'https://eletrigo.pt/atualidade#demonstracao-app');
  assert.equal(COMMUNITY_RESOURCES.demonstration.external,false);
  assert.equal(COMMUNITY_RESOURCES.statistics.url,'https://eletrigo.pt/privacidade#redes-sociais');
  assert.equal(COMMUNITY_RESOURCES.statistics.external,false);
  assert.equal(COMMUNITY_RESOURCES.appStore.url,'https://apps.apple.com/pt/app/eletrigo/id6839660385');
  assert.equal(COMMUNITY_RESOURCES.appStore.external,true);
  assert.equal(PORTAL_URLS.social,'https://eletrigo.pt/ferramentas#redes-sociais');
});
test('native access adds community routes without replacing catalogue, account, tools or support', () => {
  const app = readFileSync(new URL('../App.tsx',import.meta.url),'utf8');
  const more = readFileSync(new URL('../src/MorePortalPages.tsx',import.meta.url),'utf8');
  const panel = readFileSync(new URL('../src/CommunityPanel.tsx',import.meta.url),'utf8');
  assert.deepEqual(PUBLIC_MORE_MENU.map(x=>x.id),['stands','tools','news','access']);
  assert.deepEqual(ACCOUNT_AREAS.map(x=>x.id),['administrator','stand','particular']);
  assert.equal(BUYER_TOOLS.length,4);
  assert.ok(app.includes('catalogue-community'));
  assert.ok(app.includes("morePage === 'community'"));
  assert.ok(more.includes('more-community'));
  assert.ok(app.includes('PORTAL_ACCOUNT_ROUTES.deletion'));
  assert.ok(app.includes('const FINANCE_ENABLED = false;'));
  assert.ok(app.includes('Conversar no WhatsApp'));
  assert.ok(app.includes('COMMUNITY_RESOURCES.statistics.url'));
  assert.ok(panel.includes('open(demonstration.url, demonstration.external)'));
  assert.ok(panel.includes('open(channel.url, true)'));
  assert.ok(panel.includes('community-social-'));
});
