import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { checkPortalReport } from './check-portal-report.mjs';
import { mobileRoot, qaDependency, renderComponents } from './component-audit-runtime.mjs';

const checks = [];
const passed = (area, name) => checks.push({ area, name, result: 'pass' });
const harness = await renderComponents();
const { window, waitFor, tick } = harness;
const document = window.document;
const image = () => document.querySelector('[data-vehicle-image]');
const src = () => image()?.getAttribute('src');
const error = () => image().dispatchEvent(new window.Event('error', { bubbles: false }));
const press = node => { assert.ok(node); node.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); };
const byLabel = label => [...document.querySelectorAll('[role="button"]')].find(node => node.getAttribute('aria-label') === label);
const a = 'https://images.invalid/a.jpg', b = 'https://images.invalid/b.jpg', c = 'https://images.invalid/c.jpg';
const imageProps = (uri, fallbackUris = []) => ({ uri, fallbackUris, title: 'Viatura de teste' });

try {
  window.renderImage(imageProps(a, [a, b, c])); await waitFor(() => src() === a);
  const staleFailure = window.imageCallbacks[a];
  error(); await waitFor(() => src() === b); error(); await waitFor(() => src() === c);
  error(); await waitFor(() => !image() && document.body.textContent.includes('Fotografia indisponível'));
  passed('VehicleImage', 'Cover then distinct fallback URIs, followed by unavailable state');
  press(document.querySelector('[role="button"]')); await waitFor(() => src() === a);
  assert.equal(window.parentClicks, 0); passed('VehicleImage', 'Retry restores cover without opening the parent card');
  const d = 'https://images.invalid/d.jpg';
  window.renderImage(imageProps(d, [b])); await waitFor(() => src() === d);
  staleFailure(); await tick(); assert.equal(src(), d);
  passed('VehicleImage', 'Stale image error cannot replace a different vehicle cover');
  const g = 'https://images.invalid/gallery.jpg';
  window.renderImage(imageProps(g)); await waitFor(() => src() === g); error(); await waitFor(() => !image());
  window.renderImage({ ...imageProps(g), title: 'Título atualizado' }); await tick(); assert.equal(image(), null);
  passed('VehicleImage', 'No-fallback photograph keeps its failed URI across title-only updates');
  press(document.querySelector('[role="button"]')); await waitFor(() => src() === g);
  passed('VehicleImage', 'Explicit retry uses the same gallery URI');
  window.renderImage(imageProps('')); await waitFor(() => !image());
  assert.equal(document.querySelector('[role="button"]'), null);
  passed('VehicleImage', 'Missing photograph provides no retry without a candidate');

  const vehicle = { id: '00000000-0000-4000-8000-000000000001', title: 'Viatura de teste', brand: 'Renault',
    year: 2022, mileage: 30000, price: 15000, fuel: 'Elétrico', image: a, images: [a, b, c], url: '' };
  const thumbnails = () => [...document.querySelectorAll('[role="button"]')].filter(node => /^Escolher fotografia \d+ de \d+$/.test(node.getAttribute('aria-label') || ''));
  // RN Web 0.21 does not translate RN 0.88's accessibilityState prop. Inspect
  // the actual selected border and accessible counter, not invented DOM props.
  const selectedPhoto = () => thumbnails().find(node => window.getComputedStyle(node).borderTopColor === 'rgb(0, 105, 120)')?.querySelector('img')?.getAttribute('src');
  window.renderGallery(vehicle); await waitFor(() => thumbnails().length === 3 && selectedPhoto() === a);
  assert.ok(document.querySelector('[aria-label="Fotografia 1 de 3"]'));
  press(byLabel('Escolher fotografia 3 de 3')); await waitFor(() => selectedPhoto() === c);
  assert.ok(document.querySelector('[aria-label="Fotografia 3 de 3"]'));
  passed('VehicleGallery', 'Thumbnail selection updates selected URI, rendered border and accessible counter');
  press(byLabel('Fotografia seguinte')); await waitFor(() => selectedPhoto() === a);
  press(byLabel('Fotografia anterior')); await waitFor(() => selectedPhoto() === c);
  passed('VehicleGallery', 'Next wraps last-to-first; previous wraps first-to-last');
  window.renderGallery({ ...vehicle, images: [b, c, a] }); await waitFor(() => selectedPhoto() === c && document.querySelector('[aria-label="Fotografia 2 de 3"]'));
  assert.ok(document.querySelector('[aria-label="Fotografia 2 de 3"]'));
  passed('VehicleGallery', 'A reordered stock refresh preserves the selected photograph by URI');
  window.renderGallery({ ...vehicle, images: [b, a] }); await waitFor(() => selectedPhoto() === b);
  assert.ok(document.querySelector('[aria-label="Fotografia 1 de 2"]'));
  passed('VehicleGallery', 'Removed selected photograph falls back to the first remaining URI');
  window.renderGallery({ ...vehicle, images: [d] }); await waitFor(() => document.querySelector('[aria-label="Fotografia 1 de 1"]'));
  assert.equal(byLabel('Fotografia anterior'), undefined); assert.equal(byLabel('Fotografia seguinte'), undefined);
  assert.equal(thumbnails().length, 0);
  passed('VehicleGallery', 'One photograph omits redundant arrows and thumbnails');
  window.renderGallery({ ...vehicle, images: [] }); await waitFor(() => document.body.textContent.includes('Fotografia indisponível'));
  assert.equal(byLabel('Fotografia seguinte'), undefined);
  passed('VehicleGallery', 'Empty gallery renders its unavailable state without navigation');

  // Regression observed in the iOS simulator: opening chat used to unmount the
  // whole vehicle page, losing the selected photo and the native scroll view.
  // Exercise the real host + ScrollView + VehicleGallery. jsdom cannot prove
  // native pixel geometry; it can prove that the same state and node survive.
  window.renderDetailPages(vehicle, 'vehicle');
  await waitFor(() => thumbnails().length === 3 && selectedPhoto() === a);
  press(byLabel('Escolher fotografia 2 de 3')); await waitFor(() => selectedPhoto() === b);
  const detailScroll = document.querySelector('[data-testid="qa-detail-scroll"]');
  assert.ok(detailScroll);
  detailScroll.scrollTop = 320;
  window.renderDetailPages(vehicle, 'chat');
  await waitFor(() => document.querySelector('[data-secondary-page="chat"]'));
  assert.equal(document.querySelector('[data-testid="qa-detail-scroll"]'), detailScroll);
  assert.equal(selectedPhoto(), b);
  assert.equal(detailScroll.scrollTop, 320);
  const hiddenPage = detailScroll.parentElement;
  assert.equal(window.getComputedStyle(hiddenPage).opacity, '0');
  assert.equal(window.getComputedStyle(hiddenPage).pointerEvents, 'none');
  assert.notEqual(window.getComputedStyle(hiddenPage).display, 'none');
  passed('VehicleDetailPages', 'Opening chat preserves the actual gallery state and the same scroll node');
  passed('VehicleDetailPages', 'Inactive vehicle page blocks pointers without display:none layout collapse');
  window.renderDetailPages(vehicle, 'vehicle');
  await waitFor(() => !document.querySelector('[data-secondary-page]'));
  assert.equal(document.querySelector('[data-testid="qa-detail-scroll"]'), detailScroll);
  assert.equal(detailScroll.scrollTop, 320); assert.equal(selectedPhoto(), b);
  assert.notEqual(window.getComputedStyle(hiddenPage).opacity, '0');
  assert.equal(window.getComputedStyle(hiddenPage).pointerEvents, 'auto');
  passed('VehicleDetailPages', 'Returning from chat restores the same visible page, photo and modeled scroll offset');
  detailScroll.scrollTop = 540;
  window.renderDetailPages(vehicle, 'report');
  await waitFor(() => document.querySelector('[data-secondary-page="report"]'));
  assert.equal(document.querySelector('[data-testid="qa-detail-scroll"]'), detailScroll);
  assert.equal(selectedPhoto(), b);
  window.renderDetailPages(vehicle, 'vehicle');
  await waitFor(() => !document.querySelector('[data-secondary-page]'));
  assert.equal(document.querySelector('[data-testid="qa-detail-scroll"]'), detailScroll);
  assert.equal(detailScroll.scrollTop, 540); assert.equal(selectedPhoto(), b);
  passed('VehicleDetailPages', 'Opening and closing the report preserves the same page, photo and modeled scroll offset');

  window.renderHelp(); await waitFor(() => document.body.textContent.includes('Conta e anúncios'));
  const links = [
    ['Catálogo do site', 'https://eletrigo.pt/anuncios'], ['A minha conta', 'https://eletrigo.pt/conta'],
    ['Anunciar viatura', 'https://eletrigo.pt/anunciar'], ['Guardados no site', 'https://eletrigo.pt/guardados'],
    ['Ferramentas', 'https://eletrigo.pt/ferramentas'], ['Notícias e guias', 'https://eletrigo.pt/atualidade'],
    ['Privacidade', 'https://eletrigo.pt/privacidade'], ['Condições de utilização', 'https://eletrigo.pt/termos'],
  ];
  for (const [label, url] of links) {
    const button = [...document.querySelectorAll('[role="button"]')].find(node => node.textContent.includes(label));
    press(button); assert.deepEqual(JSON.parse(JSON.stringify(window.actionLog.at(-1))), { url });
    passed('HelpContent', label + ' opens its official route');
  }
  const chat = [...document.querySelectorAll('[role="button"]')].find(node => node.textContent.includes('Chat EletriGO'));
  press(chat); assert.equal(window.actionLog.at(-1).chat, true);
  passed('HelpContent', 'Support chat invokes the supplied native callback');
  assert.equal(/AutoValorPT|crédito|financiamento|apoio\.html/i.test(document.body.textContent), false);
  passed('HelpContent', 'Current EletriGO help contains no obsolete support URL or credit workflow');
  window.renderHelp(false); await tick();
  assert.equal([...document.querySelectorAll('[role="button"]')].some(node => node.textContent.includes('Chat EletriGO')), false);
  passed('HelpContent', 'Optional chat action is absent when no callback is provided');
  assert.deepEqual(harness.effects, { network: 0, browser: 0 });
  assert.deepEqual(harness.errors, []);
} finally { window.close(); }

for (const name of await checkPortalReport()) passed('PortalReport reveal', name);
const chatOutput = execFileSync(process.execPath, ['--experimental-strip-types', '--test', 'tests/live-chat.test.ts', 'tests/live-chat-context.test.ts'], {
  cwd: mobileRoot, encoding: 'utf8', env: { ...process.env, NODE_NO_WARNINGS: '1' },
});
assert.match(chatOutput, /(?:#|ℹ) pass 21/);
assert.match(chatOutput, /(?:#|ℹ) fail 0/);
const files = ['App.tsx', 'src/ui.tsx', 'src/vehicle-photos.ts', 'src/VehicleGallery.tsx', 'src/VehicleDetailPages.tsx', 'src/HelpContent.tsx',
  'src/portal-report.ts', 'src/PortalReportContent.tsx', 'src/live-chat.ts', 'src/LiveChatSheet.tsx',
  'tests/live-chat.test.ts', 'tests/live-chat-context.test.ts'];
const sourceHashes = Object.fromEntries(await Promise.all(files.map(async file => [file,
  createHash('sha256').update(await readFile(resolve(mobileRoot, file))).digest('hex')])));
const dependencies = Object.fromEntries(['react', 'react-dom', 'react-native-web', 'esbuild', 'jsdom'].map(name => [name, qaDependency(name + '/package.json').version]));
const result = {
  checkedAt: new Date().toISOString(), scope: 'Actual components in React/RN Web DOM, embedded-script execution and read-only source review',
  passed: checks.length + 21, failed: 0, componentChecks: checks.length, chatTests: 21, dependencies,
  adapters: ['expo-image: DOM image and error callback only', 'expo-font: font loading bypassed; no glyph/layout verification',
    'SafeAreaProvider/SafeAreaView: layout wrappers only', 'expo-status-bar: no-op outside native runtime'],
  sourceHashes, checks, networkRequests: 0, submissions: 0, automaticBrowserLaunches: 0,
  mountReview: {
    method: 'Real VehicleDetailPages + VehicleGallery DOM regression and read-only App.tsx wiring review; not execution of the complete app',
    observations: ['Vehicle chat passes embedded and reuses the existing vehicle Modal.',
      'PortalReportContent has no Modal; the vehicle host presents it.',
      'The detail close handler returns chat/report to the vehicle page.',
      'VehicleDetailPages keeps the vehicle content mounted at the same layout size; inactive content blocks pointers and is hidden from native accessibility.',
      'Chat and report remain mounted when a catalogue refresh removes the selected vehicle; only chat metadata returns to general support.',
      'General support keeps its own LiveChatSheet Modal.',
      'Chat and report have accessible close controls and loading/failure states.'],
  },
  limitations: ['No iOS/Android build, simulator, device, screenshots or native layout validation.',
    'Detail-page regression proves preserved React gallery state and DOM scroll-node identity/scrollTop; native viewport geometry, scroll restoration and hidden-page VoiceOver still require device verification.',
    'Gallery DOM checks cover thumbnail/controller state. Full-size pager geometry, swipe, pinch zoom and native fullscreen presentation require device verification.',
    'No real image decoding: error callbacks were simulated at expo-image boundary.',
    'RN Web accessibility prop translation differs from RN 0.88; native selected traits and VoiceOver were not tested.',
    'No live Tawk conversation, message or user identity was sent. Widget network/cookies, context receipt and conversation restoration need native verification.',
    'The official report form was not submitted; its script was tested on a local DOM fixture.',
    'Help actions record destinations without loading external pages.',
    'Browser fallback has no supported automatic transfer of the native chat context or conversation.'],
};
const output = resolve(mobileRoot, process.env.ELETRIGO_QA_OUTPUT || 'docs/qa/auditoria-componentes-20261211.json');
await mkdir(resolve(mobileRoot, 'docs/qa'), { recursive: true });
await writeFile(output, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ output, passed: result.passed, componentChecks: result.componentChecks, chatTests: result.chatTests, failed: 0, limitations: result.limitations }, null, 2));
