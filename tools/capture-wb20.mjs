// WB20-02 — captura de evidências visuais da aplicação real em execução.
// Uso: node tools/capture-wb20.mjs <porta>
import puppeteer from 'puppeteer-core';
import chromium from '@sparticuz/chromium';

// Libs do Chromium extraídas em /tmp/al2023: definir sempre, senão o binário
// arranca sem elas (a extração só define a env na PRIMEIRA vez).
process.env.LD_LIBRARY_PATH ??= '/tmp/al2023/lib';
import { mkdirSync } from 'node:fs';

const port = process.argv[2] ?? '3001';
const out = 'docs/world-builder/wb20/evidence';
mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: await chromium.executablePath(),
  headless: true,
  args: [
    ...chromium.args,
    '--disable-gpu',
    '--hide-scrollbars',
    '--window-size=1440,900',
  ],
});

const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });

const scenarios = [
  ['normal', 'wb20-01-normal'],
  ['conflict', 'wb20-02-conflict'],
  ['problem', 'wb20-03-problem-geometry'],
  ['link-ok', 'wb20-04-link-compatible'],
  ['link-maybe', 'wb20-05-link-ambiguous'],
  ['link-no', 'wb20-06-link-impossible'],
  ['relations', 'wb20-07-relations-types'],
  ['chain', 'wb20-09-material-chain'],
];

for (const [id, file] of scenarios) {
  await page.goto(`http://localhost:${port}/?wb20=1&scenario=${id}`, {
    waitUntil: 'networkidle0',
  });
  await page.waitForFunction('window.__wb20ready === true', { timeout: 20000 });
  await new Promise((r) => setTimeout(r, 350)); // estabilizar paints
  await page.screenshot({ path: `${out}/${file}.png` });
  console.log('capturado', file);
}

// Painel de relações COMPLETO (aresta + vértice + proximidade na mesma
// seleção): clique no centro de P1 no cenário "relations"
await page.goto(`http://localhost:${port}/?wb20=1&scenario=relations`, {
  waitUntil: 'networkidle0',
});
await page.waitForFunction('window.__wb20ready === true', { timeout: 20000 });
const box = await page.$eval('canvas', (c) => {
  const r = c.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
// Centro de P1 (mundo2,2): minX=−5,5 → x=44+(2−(−5,5))×escala≈472;
// z=168,35+2×escala≈282 — determinístico com viewport fixo1440×900.
await page.mouse.click(box.x + 472, box.y + 282);
await page.waitForFunction(
  "document.body.innerText.includes('Relações de reg_00001')",
  { timeout: 10000 },
);
await new Promise((r) => setTimeout(r, 400));
await page.screenshot({ path: `${out}/wb20-08-relations-panel.png` });
console.log('capturado wb20-08-relations-panel');

// Dados de execução (logs + decisões) para acompanhar cada screenshot
await page.goto(`http://localhost:${port}/?wb20=1&scenario=normal`, {
  waitUntil: 'networkidle0',
});
await page.waitForFunction('window.__wb20ready === true', { timeout: 20000 });
const runJson = await page.evaluate(() => window.__wb20run);
const { writeFileSync } = await import('node:fs');
writeFileSync(`${out}/wb20-run-normal.json`, runJson ?? 'null');
console.log('capturado wb20-run-normal.json');

await browser.close();
console.log('OK');
