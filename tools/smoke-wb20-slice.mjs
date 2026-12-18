/**
 * Smoke do VERTICAL SLICE — gameplay real no browser (roteiro §3).
 *   · página ?wb20=slice fica pronta (__wb20slice.ready);
 *   · checklist9/9 no DOM;
 *   · W1s move o personagem (física real) e Espaço salta;
 *   · screenshot captures/wb20-27-slice.png; pageerror → exit1.
 * Uso: node tools/smoke-wb20-slice.mjs   (dev server em :3000)
 */
import puppeteer from 'puppeteer-core';
import chromium from '@sparticuz/chromium';

// @sparticuz/chromium só define LD_LIBRARY_PATH na PRIMEIRA extração;
// com /tmp/chromium já extraído, o binário arranca sem as libs → define sempre.
process.env.LD_LIBRARY_PATH ??= '/tmp/al2023/lib';

const base = 'http://localhost:3000';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({
  executablePath: await chromium.executablePath(),
  headless: true,
  args: [...chromium.args, '--disable-gpu'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

let failed = false;
const fail = (msg) => { console.log('FALHA:', msg); failed = true; };

await page.goto(`${base}/?wb20=slice`, { waitUntil: 'domcontentloaded', timeout: 45000 });
try {
  await page.waitForFunction(() => window.__wb20slice?.ready === true, { timeout: 25000 });
  console.log('OK slice pronta (__wb20slice.ready)');
} catch { fail('slice não ficou pronta em25s'); }

//1) checklist9/9 no DOM
const text = await page.evaluate(() => document.body.innerText);
const okCount = (text.match(/✅/g) || []).length;
console.log('CHECKS✅:', okCount, '/9');
if (okCount < 9) fail(`checklist ${okCount}/9`);

//2) estado inicial
const s0 = await page.evaluate(() => window.__wb20slice.char);
console.log('INICIAL:', JSON.stringify(s0));

//3) andar W1s — percurso tem de aumentar (física real a correr)
await page.keyboard.down('w');
await sleep(1000);
await page.keyboard.up('w');
const s1 = await page.evaluate(() => window.__wb20slice.char);
const delta = s1.traveled - s0.traveled;
console.log('DEPOIS W1s: traveled', s1.traveled.toFixed(2), '(+' + delta.toFixed(2) + ') · y', s1.y.toFixed(2));
if (delta <= 0.5) fail('personagem não andou com W');

//4) salto
await page.keyboard.down(' ');
await sleep(130);
const sAir = await page.evaluate(() => window.__wb20slice.char);
await page.keyboard.up(' ');
console.log('SALTO: grounded=', sAir.grounded, '· y', sAir.y.toFixed(2));
if (sAir.grounded !== false) fail('salto não levantou');

//5) screenshots (vista geral + depois de andar)
await page.screenshot({ path: 'captures/wb20-27-slice.png' });
console.log('SCREENSHOT captures/wb20-27-slice.png');
console.log('PAGE ERRORS:', errors.length ? errors.join(' | ') : 'nenhuma');
if (errors.length) fail('erros de página');

await browser.close();
console.log(failed ? 'SMOKE: FALHOU' : 'SMOKE: PASSOU');
process.exit(failed ? 1 : 0);
