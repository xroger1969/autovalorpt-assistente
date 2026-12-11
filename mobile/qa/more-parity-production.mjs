import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PUBLIC_MORE_MENU, ACCOUNT_AREAS, BUYER_TOOLS,
  PORTAL_ACCESS_TITLE, PORTAL_ACCESS_INTRO,
} from '../src/portal-menu.ts';
import { PORTAL_URLS } from '../src/portal.ts';

// GET-only verification against the published website. Remote JavaScript is
// parsed as a restricted set of string literals; it is never imported/evaluated.
const origin = 'https://eletrigo.pt';
const snapshotDir = process.env.ELETRIGO_PARITY_SNAPSHOT_DIR
  ? resolve(process.env.ELETRIGO_PARITY_SNAPSHOT_DIR)
  : fileURLToPath(new URL('../../../site-current/site-web/public/', import.meta.url));
const sources = [
  { key: 'home', path: '/', file: 'index.html' },
  { key: 'areas', path: '/areas-conta.js', file: 'areas-conta.js' },
  { key: 'account', path: '/conta.js', file: 'conta.js' },
  { key: 'tools', path: '/ferramentas', file: 'ferramentas.html' },
];
const reads = [], checks = [], limitations = [];

async function loadSource(source) {
  const url = origin + source.path;
  let content, response, mode = 'production';
  try {
    response = await fetch(url, {
      method: 'GET', redirect: 'error', credentials: 'omit',
      headers: { Accept: source.file.endsWith('.js') ? 'text/javascript, text/plain' : 'text/html', 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    mode = 'snapshot';
    const reason = error?.name === 'TimeoutError' ? 'GET excedeu 15 segundos' : String(error?.message || error);
    limitations.push({ url, limitation: 'Produção inacessível por falha de transporte; comparação limitada ao snapshot local.', reason });
    try { content = await readFile(resolve(snapshotDir, source.file), 'utf8'); }
    catch { throw new Error(`${url}: ${reason}; falta o snapshot local ${resolve(snapshotDir, source.file)}.`); }
  }
  if (response) {
    // An HTTP error is evidence about the live website, not a network fallback.
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}; não foi usado snapshot para ocultar um erro HTTP.`);
    content = await response.text();
  }
  if (!content || Buffer.byteLength(content) > 2_000_000) throw new Error(`${url}: conteúdo vazio ou maior do que o limite de verificação.`);
  reads.push({ url, mode, ...(mode === 'snapshot' ? { file: resolve(snapshotDir, source.file) } : {}), bytes: Buffer.byteLength(content), sha256: createHash('sha256').update(content).digest('hex') });
  return content;
}

function equal(name, actual, expected) {
  try { assert.deepEqual(actual, expected); checks.push({ name, ok: true }); }
  catch { checks.push({ name, ok: false, actual, expected }); }
}
function required(value, message) { if (!value) throw new Error(message); return value; }
const absolute = value => new URL(value, origin).href;
const decodeHtml = value => value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (whole, entity) => {
  const known = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  if (entity[0] !== '#') return known[entity.toLowerCase()] ?? whole;
  const n = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
  return Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
});

// Small HTML reader for the static navigation/tool markup. It retains nesting,
// so anchors in templates, hidden content and SVGs cannot become visible tools.
function htmlTree(html) {
  const root = { tag: '#root', attrs: {}, children: [] }, stack = [root];
  const voidTags = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
  const cleaned = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  for (const token of cleaned.matchAll(/<![^>]*>|<\/?[a-z][^>]*(?:>|$)|[^<]+/gi)) {
    const raw = token[0];
    if (raw.startsWith('<!')) continue;
    if (raw.startsWith('</')) {
      const tag = /^<\/\s*([^\s>]+)/.exec(raw)?.[1]?.toLowerCase();
      const index = stack.findLastIndex(node => node.tag === tag);
      if (index > 0) stack.length = index;
    } else if (raw.startsWith('<')) {
      const match = /^<([a-z][\w:-]*)([\s\S]*?)\/?\s*>$/i.exec(raw);
      if (!match) throw new Error('HTML público incompleto; rever a resposta antes de validar.');
      const attrs = {};
      for (const attribute of match[2].matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) {
        attrs[attribute[1].toLowerCase()] = decodeHtml(attribute[2] ?? attribute[3] ?? attribute[4] ?? '');
      }
      const node = { tag: match[1].toLowerCase(), attrs, children: [] };
      stack.at(-1).children.push(node);
      if (!voidTags.has(node.tag) && !raw.endsWith('/>')) stack.push(node);
    } else stack.at(-1).children.push(decodeHtml(raw));
  }
  return root;
}
const hidden = node => ['template', 'svg', 'script', 'style'].includes(node.tag) || Object.hasOwn(node.attrs, 'hidden') || node.attrs['aria-hidden'] === 'true';
function descendants(node, predicate) {
  if (typeof node === 'string' || hidden(node)) return [];
  return [...(predicate(node) ? [node] : []), ...node.children.flatMap(child => descendants(child, predicate))];
}
const hasClass = (node, name) => (node.attrs.class || '').split(/\s+/).includes(name);
function textContent(node) {
  const raw = typeof node === 'string' ? node : hidden(node) ? '' : node.children.map(textContent).join(' ');
  return raw.replace(/\s+/g, ' ').trim();
}

const JS_STRING = String.raw`(?:'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")`;
function stringLiteral(raw) {
  if (!new RegExp(`^${JS_STRING}$`).test(raw)) throw new Error('Literal JavaScript público não reconhecido.');
  const body = raw.slice(1, -1), simple = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0', "'": "'", '"': '"', '\\': '\\', '/': '/' };
  let out = '';
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== '\\') { out += body[i]; continue; }
    const escaped = body[++i];
    if (Object.hasOwn(simple, escaped)) out += simple[escaped];
    else if (escaped === 'u' || escaped === 'x') {
      const size = escaped === 'u' ? 4 : 2, hex = body.slice(i + 1, i + 1 + size);
      if (!new RegExp(`^[\\da-f]{${size}}$`, 'i').test(hex)) throw new Error('Escape num literal público não reconhecido.');
      out += String.fromCharCode(parseInt(hex, 16)); i += size;
    } else throw new Error('Escape JavaScript público não suportado; nenhum código remoto foi executado.');
  }
  return out;
}
const captures = match => match.slice(1).map(stringLiteral);
function parseAreas(source, accountSource) {
  const block = required(/export\s+const\s+AREAS\s*=\s*\{([\s\S]*?)\n\s*\};/.exec(source), 'Não foi encontrado o objeto literal AREAS publicado.')[1];
  const roles = {};
  const remainder = block.replace(/\b([a-z]+)\s*:\s*\{([^{}]*)\}\s*,?/gi, (_, id, inner) => {
    if (Object.hasOwn(roles, id)) throw new Error('Perfil público repetido.');
    const data = {};
    const rest = inner.replace(new RegExp(`\\b(title|description|path)\\s*:\\s*(${JS_STRING})\\s*,?`, 'g'), (_whole, field, literal) => {
      if (Object.hasOwn(data, field)) throw new Error('Campo de perfil repetido.');
      data[field] = stringLiteral(literal); return '';
    });
    if (rest.trim() || Object.keys(data).length !== 3) throw new Error(`Perfil ${id}: deixou de ser um objeto de três literais; revisão manual necessária.`);
    roles[id] = data; return '';
  });
  if (remainder.trim()) throw new Error('Estrutura AREAS mudou; não executar código remoto para a interpretar.');
  const section = required(/export\s+function\s+areaSelection\s*\([^)]*\)\s*\{([\s\S]*?)export\s+function\s+loginAfter/.exec(source), 'Seletor público de áreas não reconhecido.')[1];
  const loop = required(/for\s*\(\s*const\s+key\s+of\s+\[([^\]]*)\]\s*\)/.exec(section), 'Ordem pública das áreas não reconhecida.')[1];
  const order = [...loop.matchAll(new RegExp(JS_STRING, 'g'))].map(m => stringLiteral(m[0]));
  if (loop.replace(new RegExp(JS_STRING, 'g'), '').replace(/[\s,]/g, '')) throw new Error('Ordem de áreas contém expressão não literal.');
  equal('Perfis publicados e apresentados no seletor', [...Object.keys(roles)].sort(), [...order].sort());

  const ternary = `key\\s*===\\s*(${JS_STRING})\\s*\\?\\s*(${JS_STRING})\\s*:\\s*key\\s*===\\s*(${JS_STRING})\\s*\\?\\s*(${JS_STRING})\\s*:\\s*(${JS_STRING})`;
  const branches = [...section.matchAll(new RegExp(ternary, 'g'))];
  if (branches.length !== 2) throw new Error('Rótulos das áreas mudaram de estrutura; revisão manual necessária.');
  const eyebrowValues = captures(branches[0]);
  if (eyebrowValues[0] !== 'admin' || eyebrowValues[2] !== 'stand') throw new Error('Condições dos perfis públicos mudaram.');
  const eyebrows = { admin: eyebrowValues[1], stand: eyebrowValues[3], particular: eyebrowValues[4] };
  const action = required(new RegExp(`a\\(\\s*(${JS_STRING})\\s*\\+\\s*\\(\\s*${ternary}\\s*\\)\\s*,\\s*role\\.path\\s*,`).exec(section), 'Ação principal de entrada não reconhecida.');
  const [prefix, adminKey, adminLabel, standKey, standLabel, particularLabel] = captures(action);
  if (adminKey !== 'admin' || standKey !== 'stand') throw new Error('Condições dos destinos de entrada mudaram.');
  const labels = { admin: prefix + adminLabel, stand: prefix + standLabel, particular: prefix + particularLabel };
  const register = required(new RegExp(`a\\(\\s*key\\s*===\\s*(${JS_STRING})\\s*\\?\\s*(${JS_STRING})\\s*:\\s*(${JS_STRING})\\s*,\\s*role\\.path\\s*\\+\\s*(${JS_STRING})`).exec(section), 'Ações de registo público não reconhecidas.');
  const [registerKey, registerStand, registerParticular, suffix] = captures(register);
  if (registerKey !== 'stand' || !/if\s*\(\s*key\s*!==\s*['"]admin['"]\s*\)/.test(section)) throw new Error('O registo já não está limitado a stands e particulares.');
  const intro = required(new RegExp(`el\\(\\s*['"]p['"]\\s*,\\s*\\{\\s*class\\s*:\\s*['"]intro['"]\\s*\\}\\s*,\\s*(${JS_STRING})`).exec(section), 'Introdução pública de acessos não encontrada.');
  const heading = required(new RegExp(`setHeading\\(\\s*(${JS_STRING})\\s*\\);\\s*area\\.replaceChildren\\(\\s*areaSelection\\(\\)\\s*\\)`).exec(accountSource), 'Título público de acessos não encontrado.');
  const nativeIds = { admin: 'administrator', stand: 'stand', particular: 'particular' };
  return {
    title: stringLiteral(heading[1]), intro: stringLiteral(intro[1]),
    areas: order.map(id => {
      const role = required(roles[id], `Perfil ${id} sem definição.`);
      return { id: nativeIds[id] ?? id, eyebrow: eyebrows[id], title: role.title, description: role.description, url: absolute(role.path), actionLabel: labels[id],
        ...(id === 'admin' ? {} : { registration: { label: id === 'stand' ? registerStand : registerParticular, url: absolute(role.path + suffix) } }) };
    }),
  };
}

function actionRows(areas) {
  return areas.flatMap(area => [{ profile: area.id, label: area.actionLabel, url: area.url },
    ...(area.registration ? [{ profile: area.id, label: area.registration.label, url: area.registration.url }] : [])]);
}

async function main() {
  const results = await Promise.allSettled(sources.map(loadSource));
  const failures = results.flatMap((result, index) => result.status === 'rejected' ? [{ url: origin + sources[index].path, error: result.reason?.message || String(result.reason) }] : []);
  if (failures.length) throw new Error(JSON.stringify(failures));
  const data = Object.fromEntries(results.map((result, index) => [sources[index].key, result.value]));
  const home = htmlTree(data.home);
  const menus = descendants(home, node => hasClass(node, 'menu-links'));
  if (menus.length !== 1) throw new Error(`Esperado um menu público principal; encontrados ${menus.length}.`);
  const destinations = { stands: PORTAL_URLS.stands, tools: PORTAL_URLS.tools, news: PORTAL_URLS.news, access: PORTAL_URLS.account };
  const nativeMenu = PUBLIC_MORE_MENU.map(item => ({ id: item.id, title: item.title, url: destinations[item.id] }));
  const webMenu = descendants(menus[0], node => node.tag === 'a').map(node => ({ title: textContent(node), url: absolute(node.attrs.href) }))
    .filter(item => Object.values(destinations).includes(item.url)).map(item => ({ id: Object.keys(destinations).find(key => destinations[key] === item.url), ...item }));
  equal('Menu público: nomes, ordem e destinos', nativeMenu, webMenu);
  equal('Quantidade de entradas públicas nativas', nativeMenu.length, 4);

  const webAccess = parseAreas(data.areas, data.account);
  equal('Título de acessos', PORTAL_ACCESS_TITLE, webAccess.title);
  equal('Introdução de acessos', PORTAL_ACCESS_INTRO, webAccess.intro);
  const nativeAreas = ACCOUNT_AREAS.map(({ icon, ...area }) => area);
  equal('Áreas: ordem, identificação, títulos, descrições e rotas', nativeAreas, webAccess.areas);
  equal('Quantidade de áreas nativas', nativeAreas.length, 3);
  const nativeActions = actionRows(nativeAreas), webActions = actionRows(webAccess.areas);
  equal('Entrar/registar: cinco rótulos e destinos', nativeActions, webActions);
  equal('Quantidade de ações entrar/registar', nativeActions.length, 5);

  const tools = htmlTree(data.tools);
  const webTools = descendants(tools, node => node.tag === 'a' && hasClass(node, 'buyer-tool')).map(node => {
    const copy = required(descendants(node, element => hasClass(element, 'buyer-tool-copy'))[0], 'Ferramenta sem bloco de texto.');
    const title = required(descendants(copy, element => element.tag === 'strong')[0], 'Ferramenta sem título.');
    const description = required(copy.children.find(child => typeof child !== 'string' && child.tag === 'span'), 'Ferramenta sem descrição.');
    return { title: textContent(title), description: textContent(description), url: absolute(node.attrs.href) };
  });
  const nativeTools = BUYER_TOOLS.map(({ title, description, url }) => ({ title, description, url }));
  equal('Ferramentas visíveis: ordem, títulos, descrições e destinos', nativeTools, webTools);
  equal('Quantidade de ferramentas ativas no site', webTools.length, 4);
  equal('Quantidade de ferramentas ativas na app', nativeTools.length, 4);
  const finance = tool => /credicarros|cr[eé]dito|financiamento|prestaç/i.test(tool.title + ' ' + tool.description + ' ' + tool.url);
  const webFinance = webTools.filter(finance).length, nativeFinance = nativeTools.filter(finance).length;
  equal('Financiamento ausente das ferramentas visíveis do site', webFinance, 0);
  equal('Financiamento ausente das ferramentas visíveis da app', nativeFinance, 0);
  equal('Navegador integrado preservado; App Store abre externamente', BUYER_TOOLS.map(tool => tool.external), webTools.map(tool => new URL(tool.url).hostname === 'apps.apple.com'));

  const ok = checks.every(check => check.ok);
  console.log(JSON.stringify({ ok, scope: limitations.length ? 'snapshot-or-mixed-read-only' : 'production-read-only', checkedAt: new Date().toISOString(),
    counts: { publicMenuEntries: nativeMenu.length, accountAreas: nativeAreas.length, accountEntryRegistrationActions: nativeActions.length, visibleTools: nativeTools.length, visibleFinanceTools: nativeFinance, checks: checks.length, passed: checks.filter(check => check.ok).length },
    sources: reads, limitations, checks }, null, 2));
  if (!ok) process.exitCode = 1;
}

main().catch(error => {
  console.error(JSON.stringify({ ok: false, checkedAt: new Date().toISOString(), error: error?.message || String(error), attemptedUrls: sources.map(source => origin + source.path), sources: reads, limitations, checks }, null, 2));
  process.exitCode = 1;
});
