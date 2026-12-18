/**
 * Smoke do ambiente4.7 — verifica as TRÊS entradas do preview:
 *   1. `/`             → página de testes (portal) renderizada;
 *   2. `/?wb20=editor` → Editor & Tester pronta (`__wb20ready` +
 *                        `__wb20editor` com contadores reais);
 *   3. `/?wb20=game`   → jogo carrega (canvas presente).
 * Navegação com `domcontentloaded` + esperas EXPLÍCITAS (o dev server
 * transforma módulos a frio e as fonts externas podem nunca ficar
 * "idle" neste ambiente — networkidle0 seria frágil).
 * Qualquer pageerror ou estado em falta → exit1.
 *
 * Uso: `LD_LIBRARY_PATH=/tmp/al2023/lib node tools/smoke-wb20-editor.mjs [porta]`
 */
import puppeteer from 'puppeteer-core';
import chromium from '@sparticuz/chromium';

// Libs do Chromium extraídas em /tmp/al2023: definir sempre, senão o binário
// arranca sem elas (a extração só define a env na PRIMEIRA vez).
process.env.LD_LIBRARY_PATH ??= '/tmp/al2023/lib';

const port = process.argv[2] ?? '3000';
const base = `http://localhost:${port}`;

const browser = await puppeteer.launch({
  executablePath: await chromium.executablePath(),
  headless: true,
  args: [...chromium.args, '--disable-gpu'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

let failed = false;
const fail = (msg) => {
  console.log('FALHA:', msg);
  failed = true;
};

const goto = async (path) => {
  await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
};

const waitFor = async (fn, timeout = 20000, arg = undefined) => {
  try {
    await page.waitForFunction(fn, { timeout, polling: 250 }, arg);
    return true;
  } catch {
    return false;
  }
};

/*1 · portal */
await goto('/');
const portalOk = await waitFor(
  "() => document.body.innerText.includes('Ambiente de Testes')",
  15000,
);
if (!portalOk) fail('portal sem título');
const portalText = await page.evaluate(() => document.body.innerText);
if (!portalText.includes('ABRIR EDITOR & TESTER')) fail('portal sem CTA do editor');
if (!portalText.includes('4.7')) fail('portal sem estado da Round4.7');
console.log('ok: portal (página de testes)');

/*2 · editor & tester */
await goto('/?wb20=editor');
const ready = await waitFor('window.__wb20ready === true', 60000);
if (!ready) fail('editor não ficou pronta (__wb20ready)');
const ed = JSON.parse(await page.evaluate(() => window.__wb20editor ?? '{}'));
if (typeof ed.regions !== 'number') fail('editor sem regiões');
if (ed.regions < 2) fail(`mundo inicial esperava≥2 regiões; obtido ${ed.regions}`);
if (ed.proposals !== 1) fail(`mundo inicial esperava1 proposta; obtido ${ed.proposals}`);
if (typeof ed.topologyValid !== 'boolean') fail('editor sem validação');
if (!ed.topologyValid) fail(`topologia inválida no arranque: ${JSON.stringify(ed)}`);
const hasTabs = await page.evaluate(() => {
  const t = document.body.innerText.toLowerCase();
  return t.includes('editor') && t.includes('log') && t.includes('testes') && t.includes('estado');
});
if (!hasTabs) fail('editor sem os4 separadores');
console.log(`ok: editor pronto ${JSON.stringify(ed)}`);

/*3 · jogo — motor mantém ligações abertas: domcontentloaded + canvas */
await goto('/?wb20=game');
const canvasOk = await waitFor("() => !!document.querySelector('canvas')", 25000);
if (!canvasOk) fail('jogo sem canvas');
console.log('ok: jogo carrega');

if (errors.length > 0) fail(`pageerrors: ${errors.join(' | ')}`);
await browser.close();

if (failed) {
  process.exit(1);
}
console.log('SMOKE OK — portal, editor e jogo respondem sem erros.');
