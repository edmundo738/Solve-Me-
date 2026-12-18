/**
 * Round 4.7 — capturas do ambiente de testes: portal, editor & tester,
 * verificações ao vivo NO BROWSER (12/12) e painel de estado.
 * Uso: `LD_LIBRARY_PATH=/tmp/al2023/lib node tools/capture-wb20-47.mjs`
 * (requer o dev server em :3000).
 */
import puppeteer from 'puppeteer-core';
import chromium from '@sparticuz/chromium';

// Libs do Chromium extraídas em /tmp/al2023: definir sempre, senão o binário
// arranca sem elas (a extração só define a env na PRIMEIRA vez).
process.env.LD_LIBRARY_PATH ??= '/tmp/al2023/lib';
const base = 'http://localhost:3000';
const out = '/home/user/Solve-Me-/docs/world-builder/wb20/evidence';
const browser = await puppeteer.launch({
  executablePath: await chromium.executablePath(),
  headless: true,
  args: [...chromium.args, '--disable-gpu'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const shot = async (file) => { await page.screenshot({ path: `${out}/${file}` }); console.log('capturado', file); };
const clickByText = async (text) => {
  const ok = await page.evaluate((t) => {
    const els = [...document.querySelectorAll('button, a')];
    const lower = t.toLowerCase();
    // prioridade: igualdade exata (separadores) → depois conteúdo
    const el =
      els.find((e) => e.innerText.trim().toLowerCase() === lower) ??
      els.find((e) => e.innerText.toLowerCase().includes(lower));
    if (el) { el.click(); return true; }
    return false;
  }, text);
  if (!ok) throw new Error(`botão não encontrado: ${text}`);
};

//1 portal
await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => document.body.innerText.includes('Ambiente de Testes'), { timeout: 15000 });
await new Promise((r) => setTimeout(r, 300));
await shot('wb20-23-test-portal.png');

//2 editor (mundo inicial com proposta ciano)
await page.goto(`${base}/?wb20=editor`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction('window.__wb20ready === true', { timeout: 60000 });
await new Promise((r) => setTimeout(r, 700)); // pintar3D
await shot('wb20-24-editor-tester.png');

//3 testes ao vivo no browser
await clickByText('testes');
await new Promise((r) => setTimeout(r, 200));
await clickByText('CORRER VERIFICAÇÕES');
await page.waitForFunction(() => document.body.innerText.includes('/12 passam') || document.body.innerText.includes('/ 12 passam'), { timeout: 30000 });
await new Promise((r) => setTimeout(r, 300));
await shot('wb20-25-live-checks.png');
const checksText = await page.evaluate(() => document.body.innerText);
const m = checksText.match(/(\d+)\/(\d+) passam/);
console.log('checks no browser:', m ? m[0] : 'NÃO ENCONTRADO');
if (!m || m[1] !== m[2]) throw new Error(`checks não todos verdes: ${m && m[0]}`);

//4 estado (proposta + validação)
await clickByText('estado');
await new Promise((r) => setTimeout(r, 300));
await shot('wb20-26-estado-proposta.png');

if (errors.length) { console.log('pageerrors:', errors.join(' | ')); process.exit(1); }
await browser.close();
console.log('CAPTURAS4.7 OK');
