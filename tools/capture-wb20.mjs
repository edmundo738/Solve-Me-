// WB20-02 — captura de evidências visuais da aplicação real em execução.
// Uso: node tools/capture-wb20.mjs <porta>
import puppeteer from 'puppeteer-core';
import chromium from '@sparticuz/chromium';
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

// Vista de relações + proximidade (seleção por clique no centro do canvas)
await page.goto(`http://localhost:${port}/?wb20=1&scenario=normal`, {
  waitUntil: 'networkidle0',
});
await page.waitForFunction('window.__wb20ready === true', { timeout: 20000 });
const box = await page.$eval('canvas', (c) => {
  const r = c.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
});
// Centro da região A no cenário normal: offX=44 + (2 m × escala do bbox
// x0..17 / z0..10) — determinístico com viewport fixo 1440×900.
await page.mouse.click(box.x + 135, box.y + 261);
await page.waitForFunction(
  "document.body.innerText.includes('Relações de reg_')",
  { timeout: 10000 },
);
await new Promise((r) => setTimeout(r, 400));
await page.screenshot({ path: `${out}/wb20-07-relations-proximity.png` });
console.log('capturado wb20-07-relations-proximity');

// Dados de execução (logs + decisões) para acompanhar cada screenshot
const runJson = await page.evaluate(() => window.__wb20run);
const { writeFileSync } = await import('node:fs');
writeFileSync(`${out}/wb20-run-normal.json`, runJson ?? 'null');
console.log('capturado wb20-run-normal.json');

await browser.close();
console.log('OK');
