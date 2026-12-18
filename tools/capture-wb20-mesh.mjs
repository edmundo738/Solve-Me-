/**
 * Captura das paredes laterais (Round 4.2) — geometria REAL dos
 * construtores, servida pelo dev :3001.
 *
 * `node tools/capture-wb20-mesh.mjs [porta]`
 * Saída: docs/world-builder/wb20/evidence/wb20-1X-mesh-<shape>.png
 * Cada captura é VERIFICADA por pixels (drawImage do canvas WebGL →
 * varredura: fração de pixels != fundo) e pelos contadores reais de
 * `window.__wb20mesh` (triângulos/anéis) — não se afirma validação
 * visual sem medição.
 */
import puppeteer from 'puppeteer-core';
import chromium from '@sparticuz/chromium';

// Libs do Chromium extraídas em /tmp/al2023: definir sempre, senão o binário
// arranca sem elas (a extração só define a env na PRIMEIRA vez).
process.env.LD_LIBRARY_PATH ??= '/tmp/al2023/lib';

const port = process.argv[2] ?? '3001';
const out = 'docs/world-builder/wb20/evidence';

const SHAPES = [
  ['irregular', 'wb20-10-mesh-irregular'],
  ['concave', 'wb20-11-mesh-concave'],
  ['hole', 'wb20-12-mesh-hole'],
  ['multi-hole', 'wb20-13-mesh-multi-hole'],
  ['heights', 'wb20-14-mesh-heights'],
  // Round 4.4 — formas GERADAS (seed no URL; id injetado cru → `mesh=gen&seed=N`)
  ['gen&seed=7', 'wb20-15-mesh-gen-7'],
  ['gen&seed=42', 'wb20-16-mesh-gen-42'],
  ['gen&seed=1337', 'wb20-17-mesh-gen-1337'],
  ['gen&seed=2026', 'wb20-18-mesh-gen-2026'],
  // Round 4.5 — duas geradas + adaptação (auto / proposta / separadas)
  ['gen-connect', 'wb20-19-mesh-gen-connect'],
  ['gen-connect-proposal', 'wb20-20-mesh-gen-connect-proposal'],
  ['gen-connect-separate', 'wb20-21-mesh-gen-connect-separate'],
  // Round 4.6 — cadeia de3 + estrutura + contorno reconstruído
  ['gen-connect-chain', 'wb20-22-mesh-structure'],
];

const browser = await puppeteer.launch({
  executablePath: await chromium.executablePath(),
  headless: true,
  args: [...chromium.args, '--disable-gpu'],
});
const page = await browser.newPage();
await page.setViewport({ width: 1100, height: 720, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

let failed = false;
for (const [id, file] of SHAPES) {
  await page.goto(`http://localhost:${port}/?wb20=1&mesh=${id}`, {
    waitUntil: 'networkidle0',
  });
  await page.waitForFunction('window.__wb20ready === true', { timeout: 25000 });
  await new Promise((r) => setTimeout(r, 300)); // estabilizar paint

  const info = JSON.parse(
    await page.evaluate(() => window.__wb20mesh ?? '{"error":"sem dados"}'),
  );
  if (info.error) {
    console.log('ERRO', id, info.error);
    failed = true;
    continue;
  }

  // verificação de pixels: fração do canvas que NÃO é o fundo (#14100d)
  const nonBg = await page.evaluate(() => {
    const src = document.querySelector('canvas');
    if (!src) return -1;
    const c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    const ctx = c.getContext('2d');
    if (!ctx) return -1;
    ctx.drawImage(src, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      // fundo #14100d = (20,16,13)
      if (Math.abs(d[i] - 20) > 14 || Math.abs(d[i + 1] - 16) > 14 || Math.abs(d[i + 2] - 13) > 14) n++;
    }
    return n / (d.length / 4);
  });
  if (nonBg < 0.05) {
    console.log('ERRO pixels', id, 'fração não-fundo =', nonBg.toFixed(3));
    failed = true;
    continue;
  }

  await page.screenshot({ path: `${out}/${file}.png` });
  const genTag = info.gen
    ? ` gen{seed=${info.gen.seed},vértices=${info.gen.vertexCount},rejeitados=${info.gen.rejected},área=${info.gen.areaSqMeters.toFixed(1)}}`
    : '';
  const pairTag = info.pair
    ? ` pair{gap=${info.pair.gapMeters},regiões=${info.pair.regions},avaliados=${info.pair.adaptation?.evaluated ?? 0},ligados=${info.pair.adaptation?.executed ?? 0},propostas=${info.pair.adaptation?.proposed ?? 0},separadas=${info.pair.adaptation?.keptSeparate.length ?? 0}}`
    : '';
  const structTag = info.pair?.structure
    ? ` estrutura{membros=${info.pair.structure.members},peças=${info.pair.structure.pieces},pontes=${info.pair.structure.bridges},contorno=${info.pair.structure.outlineRings} anéis,área=${info.pair.structure.outlineAreaSqMeters.toFixed(1)},costuras=${info.pair.structure.seamEdgeCount},transições=${info.pair.structure.transitions.length},válida=${info.pair.structure.valid}}`
    : '';
  console.log(
    `capturado ${file}: topTris=${info.topTris} sideTris=${info.sideTris} ringCount=${info.ringCount} não-fundo=${(nonBg * 100).toFixed(1)}%${genTag}${pairTag}${structTag}`,
  );
}

console.log('pageerrors:', errors.length ? errors : 'none');
if (errors.length) failed = true;
await browser.close();
process.exit(failed ? 1 : 0);
