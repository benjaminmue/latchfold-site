// Screenshot helper for the POC. Usage (with `vite preview` running):
//   node scripts/shots.mjs stills http://localhost:4173/   -> public/stills/beat-N.png
//   node scripts/shots.mjs poc    http://localhost:4173/   -> poc-shots/*
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const [mode = 'poc', baseUrl = 'http://localhost:4173/'] = process.argv.slice(2);
const BEATS = ['hero', 'lock', 'encrypted', 'unlock', 'settings'];
const problems = [];

function watch(page, label) {
  page.on('console', (msg) => {
    // Headless Chromium renders with SwiftShader; taking a screenshot makes
    // the driver log a ReadPixels performance note. Not a page problem.
    if (msg.text().includes('GL Driver Message')) return;
    if (msg.type() === 'error' || msg.type() === 'warning') {
      problems.push({ label, type: msg.type(), text: msg.text() });
    }
  });
  page.on('pageerror', (error) => problems.push({ label, type: 'pageerror', text: String(error) }));
  page.on('requestfailed', (req) => problems.push({ label, type: 'requestfailed', text: req.url() }));
}

// Scroll so that the timeline sits at fractional beat index t.
async function scrollToBeat(page, t) {
  await page.evaluate((value) => {
    const tops = Array.from(document.querySelectorAll('.beat')).map((el) => el.offsetTop);
    const i = Math.min(tops.length - 2, Math.floor(value));
    const y = tops[i] + (tops[i + 1] - tops[i]) * (value - i) - tops[0];
    window.scrollTo(0, y);
  }, t);
}

async function waitForScene(page) {
  await page.waitForFunction(() => document.documentElement.classList.contains('scene-ready'));
}

async function stills(browser) {
  const outDir = join(rootDir, 'public', 'stills');
  await mkdir(outDir, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 960, height: 720 }, deviceScaleFactor: 1 });
  for (let n = 1; n <= BEATS.length; n += 1) {
    const page = await context.newPage();
    watch(page, `still-${n}`);
    await page.goto(`${baseUrl}?still=${n}`);
    await page.waitForFunction(() => window.__stillReady === true);
    await page.locator('#stage canvas').screenshot({ path: join(outDir, `beat-${n}.png`), omitBackground: true });
    await page.close();
  }
  await context.close();
}

async function poc(browser) {
  const outDir = join(rootDir, 'poc-shots');
  await mkdir(outDir, { recursive: true });
  const sizes = {
    desktop: { width: 1440, height: 900 },
    mobile: { width: 390, height: 844 },
  };

  for (const [name, viewport] of Object.entries(sizes)) {
    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: name === 'mobile' ? 2 : 1,
      isMobile: name === 'mobile',
      hasTouch: name === 'mobile',
    });
    const page = await context.newPage();
    watch(page, name);
    await page.goto(baseUrl);
    await waitForScene(page);
    for (let i = 0; i < BEATS.length; i += 1) {
      await scrollToBeat(page, i);
      await page.waitForTimeout(1300);
      await page.screenshot({ path: join(outDir, `${name}-${i + 1}-${BEATS[i]}.png`) });
    }
    // In-between frames to check the motion itself (desktop only).
    if (name === 'desktop') {
      // Latch swing, padlock arriving, shackle open, click, plate, Touch ID
      // half and full, unclick, padlock leaving, latch lifting.
      for (const t of [0.62, 0.82, 0.9, 0.925, 1.45, 2.46, 2.59, 2.64, 2.72, 2.84]) {
        await scrollToBeat(page, t);
        await page.waitForTimeout(1300);
        await page.screenshot({ path: join(outDir, `desktop-mid-${t.toFixed(2)}.png`) });
      }
    }
    await context.close();
  }

  // Dark colour scheme: lock, encrypted and Touch ID frames.
  {
    const context = await browser.newContext({ viewport: sizes.desktop, colorScheme: 'dark' });
    const page = await context.newPage();
    watch(page, 'dark');
    await page.goto(baseUrl);
    await waitForScene(page);
    for (const [t, name] of [[1, '2-lock'], [2, '3-encrypted'], [2.59, 'mid-2.59']]) {
      await scrollToBeat(page, t);
      await page.waitForTimeout(1300);
      await page.screenshot({ path: join(outDir, `desktop-dark-${name}.png`) });
    }
    await context.close();
  }

  // Reduced motion: static layout, no canvas.
  for (const [name, viewport] of Object.entries(sizes)) {
    const context = await browser.newContext({ viewport, reducedMotion: 'reduce' });
    const page = await context.newPage();
    watch(page, `reduced-motion-${name}`);
    await page.goto(baseUrl);
    await page.waitForLoadState('networkidle');
    // Trigger lazy images before the full-page capture.
    await page.evaluate(() => document.querySelectorAll('img[loading]').forEach((img) => { img.loading = 'eager'; }));
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(outDir, `reduced-motion-${name}.png`), fullPage: true });
    const hasCanvas = await page.evaluate(() => !!document.querySelector('canvas'));
    if (hasCanvas) problems.push({ label: `reduced-motion-${name}`, type: 'check', text: 'canvas present' });
    await context.close();
  }

  // No WebGL: same static layout.
  {
    const context = await browser.newContext({ viewport: sizes.desktop });
    await context.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = () => null;
    });
    const page = await context.newPage();
    watch(page, 'no-webgl');
    await page.goto(baseUrl);
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: join(outDir, 'no-webgl-desktop.png') });
    await context.close();
  }

  // Video of one full scroll down and back up.
  {
    const tmp = join(outDir, 'video-tmp');
    await rm(tmp, { recursive: true, force: true });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      recordVideo: { dir: tmp, size: { width: 1280, height: 800 } },
    });
    const page = await context.newPage();
    watch(page, 'video');
    await page.goto(baseUrl);
    await waitForScene(page);
    await page.waitForTimeout(1200);
    const steps = 420;
    for (let i = 0; i <= steps; i += 1) {
      await scrollToBeat(page, (i / steps) * 4);
      await page.waitForTimeout(33);
    }
    await page.waitForTimeout(800);
    for (let i = steps; i >= 0; i -= 3) {
      await scrollToBeat(page, (i / steps) * 4);
      await page.waitForTimeout(33);
    }
    await page.waitForTimeout(600);
    await context.close();
    const [file] = await readdir(tmp);
    await rename(join(tmp, file), join(outDir, 'full-scroll.webm'));
    await rm(tmp, { recursive: true, force: true });
  }

  await writeFile(join(outDir, 'console.json'), `${JSON.stringify(problems, null, 2)}\n`);
}

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
try {
  if (mode === 'stills') await stills(browser);
  else await poc(browser);
} finally {
  await browser.close();
}
console.log(`${mode}: ${problems.length} console/page problems`);
for (const p of problems) console.log(`  [${p.label}] ${p.type}: ${p.text}`);
process.exitCode = problems.length ? 1 : 0;
