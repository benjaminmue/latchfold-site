// Screenshot and asset helper. Usage (with `vite preview` running):
//   node scripts/shots.mjs assets http://localhost:4318/   -> public/stills/*.webp, public/og.png, icon PNGs
//   node scripts/shots.mjs hq     http://localhost:4318/   -> review screenshots, video, checks.json
//   node scripts/shots.mjs screens http://localhost:4318/  -> review screenshots of the screenshots section only
//   node scripts/shots.mjs perf   http://localhost:4318/   -> frame rate and transfer size only
// A third argument names the served build folder if it is not dist/.
// Review output never goes into the repository: it is written to
// ../latchfold-site-review/hq-shots, or to $LATCHFOLD_REVIEW_DIR/hq-shots.
// Chromium renders with the machine's GPU (ANGLE on Metal). Add --software
// for the SwiftShader software renderer, which is what a machine without
// a GPU would use; it is much slower and leaves a few stray pixels.
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { MOTION_FRAMES, timelineFraction } from '../src/timeline.js';

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const reviewDir = process.env.LATCHFOLD_REVIEW_DIR || join(rootDir, '..', 'latchfold-site-review');
const args = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const software = process.argv.includes('--software');
const [mode = 'hq', baseUrl = 'http://localhost:4318/', distDir = join(rootDir, 'dist')] = args;
const BEATS = ['hero', 'lock', 'encrypted', 'unlock', 'settings'];
const SIZES = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
};
const DARK_FRAMES = ['click', 'touch-id-half', 'touch-id-full', 'unclick'];
const problems = [];
const checks = { touchId: [], performance: {}, transfer: {} };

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

const contextOptions = (name, extra = {}) => ({
  viewport: SIZES[name],
  deviceScaleFactor: name === 'mobile' ? 2 : 1,
  isMobile: name === 'mobile',
  hasTouch: name === 'mobile',
  ...extra,
});

// Scroll so that the timeline sits at fractional beat index t, then wait
// until the eased progress and the springs have settled.
async function scrollToBeat(page, t, settle = 1500) {
  const i = Math.min(BEATS.length - 2, Math.floor(t));
  const fraction = t - i === 0 ? 0 : timelineFraction(t - i);
  await page.evaluate(([index, f]) => {
    const tops = Array.from(document.querySelectorAll('.beat')).map((el) => el.offsetTop);
    window.scrollTo(0, tops[index] + (tops[index + 1] - tops[index]) * f - tops[0]);
  }, [i, fraction]);
  // Close to a beat the page drifts onto the beat itself once the scroll rests.
  const shown = Math.abs(t - Math.round(t)) < 0.12 ? Math.round(t) : t;
  await page.waitForFunction((value) => Math.abs(window.__latchfold.progress() - value) < 0.002, shown);
  await page.waitForTimeout(settle);
}

async function waitForScene(page) {
  await page.waitForFunction(() => document.documentElement.classList.contains('scene-ready'));
}

// Touch ID button size and distance to the padlock at the current frame.
async function checkTouchId(page, label, t, minSize) {
  const boxes = await page.evaluate(() => window.__latchfold.measure());
  if (!boxes.touchId) return;
  const { touchId, padlock } = boxes;
  const size = Math.min(touchId.right - touchId.left, touchId.bottom - touchId.top);
  const overlap = padlock !== null
    && touchId.left < padlock.right && padlock.left < touchId.right
    && touchId.top < padlock.bottom && padlock.top < touchId.bottom;
  const fullSize = t >= 2.3 && t <= 3.05;
  checks.touchId.push({ label, t, size: Math.round(size * 10) / 10, overlap });
  if (overlap) problems.push({ label, type: 'check', text: `Touch ID overlaps the padlock at t=${t}` });
  if (fullSize && size < minSize) {
    problems.push({ label, type: 'check', text: `Touch ID is ${size.toFixed(1)} px at t=${t}, expected ${minSize}` });
  }
}

async function assets(browser) {
  const publicDir = join(rootDir, 'public');
  await mkdir(join(publicDir, 'stills'), { recursive: true });

  // Stills for the static layout: transparent WebP straight from the canvas.
  const context = await browser.newContext({ viewport: { width: 960, height: 720 }, deviceScaleFactor: 1.5 });
  for (let n = 1; n <= BEATS.length; n += 1) {
    const page = await context.newPage();
    watch(page, `still-${n}`);
    await page.goto(`${baseUrl}?still=${n}`);
    await page.waitForFunction(() => window.__stillReady === true);
    const dataUrl = await page.evaluate(() => document.querySelector('#stage canvas').toDataURL('image/webp', 0.9));
    if (!dataUrl.startsWith('data:image/webp;base64,')) throw new Error('WebP export is not available');
    await writeFile(join(publicDir, 'stills', `beat-${n}.webp`), Buffer.from(dataUrl.split(',')[1], 'base64'));
    await page.close();
  }
  await context.close();

  // Social card.
  {
    const og = await browser.newContext({ viewport: { width: 1200, height: 630 }, colorScheme: 'light' });
    const page = await og.newPage();
    watch(page, 'og');
    await page.goto(`${baseUrl}?still=og`);
    await page.waitForFunction(() => window.__stillReady === true);
    await page.screenshot({ path: join(publicDir, 'og.png') });
    await og.close();
  }

  // PNG icons rendered from the SVG.
  for (const [file, size] of [['icon-32.png', 32], ['apple-touch-icon.png', 180]]) {
    const icons = await browser.newContext({ viewport: { width: size, height: size } });
    const page = await icons.newPage();
    const svg = await readFile(join(publicDir, 'icon.svg'), 'utf8');
    await page.setContent(`<body style="margin:0">${svg.replace('<svg ', `<svg style="display:block;width:${size}px;height:${size}px" `)}</body>`);
    await page.screenshot({ path: join(publicDir, file), omitBackground: true });
    await icons.close();
  }
}

async function beatsAndMotion(browser, outDir) {
  for (const name of Object.keys(SIZES)) {
    for (const scheme of ['light', 'dark']) {
      const label = `${name}-${scheme}`;
      const context = await browser.newContext(contextOptions(name, { colorScheme: scheme }));
      const page = await context.newPage();
      watch(page, label);
      await page.goto(baseUrl);
      await waitForScene(page);
      const minSize = name === 'mobile' ? 64 : 0;
      for (let i = 0; i < BEATS.length; i += 1) {
        await scrollToBeat(page, i);
        await checkTouchId(page, label, i, minSize);
        await page.screenshot({ path: join(outDir, `${label}-${i + 1}-${BEATS[i]}.png`) });
      }
      const frames = Object.entries(MOTION_FRAMES)
        .filter(([key]) => scheme === 'light' || DARK_FRAMES.includes(key));
      for (const [key, t] of frames) {
        await scrollToBeat(page, t);
        await checkTouchId(page, label, t, minSize);
        await page.screenshot({ path: join(outDir, `${label}-mid-${key}.png`) });
      }
      // Sweep the whole unlock sequence without screenshots.
      if (scheme === 'light') {
        for (let t = 2.1; t <= 3.35; t += 0.05) {
          await scrollToBeat(page, Math.round(t * 100) / 100, 350);
          await checkTouchId(page, `${label}-sweep`, Math.round(t * 100) / 100, minSize);
        }
      }
      await context.close();
    }
  }
}

async function fallbacks(browser, outDir) {
  // Reduced motion: static layout, no canvas.
  for (const name of Object.keys(SIZES)) {
    // Scale 1: at scale 2 the full mobile page is taller than a screenshot may be.
    const context = await browser.newContext(contextOptions(name, { reducedMotion: 'reduce', deviceScaleFactor: 1 }));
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

  // No WebGL: same static layout, here in dark.
  {
    const context = await browser.newContext(contextOptions('desktop', { colorScheme: 'dark' }));
    await context.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = () => null;
    });
    const page = await context.newPage();
    watch(page, 'no-webgl');
    await page.goto(baseUrl);
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: join(outDir, 'no-webgl-desktop-dark.png') });
    await context.close();
  }

  // Lost WebGL context: the page has to fall back to the static layout.
  {
    const context = await browser.newContext(contextOptions('desktop'));
    const page = await context.newPage();
    watch(page, 'context-lost');
    await page.goto(baseUrl);
    await waitForScene(page);
    await page.evaluate(() => {
      const canvas = document.querySelector('#stage canvas');
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      gl.getExtension('WEBGL_lose_context').loseContext();
    });
    await page.waitForFunction(() => !document.documentElement.classList.contains('mode-3d'));
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(outDir, 'context-lost-desktop.png') });
    await context.close();
  }

  // Details sections below the story and keyboard focus.
  for (const name of Object.keys(SIZES)) {
    for (const scheme of ['light', 'dark']) {
      const context = await browser.newContext(contextOptions(name, { colorScheme: scheme, deviceScaleFactor: 1 }));
      const page = await context.newPage();
      watch(page, `details-${name}-${scheme}`);
      await page.goto(baseUrl);
      await waitForScene(page);
      const top = await page.evaluate(() => document.querySelector('.details').offsetTop);
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.evaluate((y) => window.scrollTo(0, y), top);
      await page.waitForTimeout(500);
      await page.screenshot({
        path: join(outDir, `details-${name}-${scheme}.png`),
        fullPage: true,
        clip: { x: 0, y: top, width: SIZES[name].width, height: height - top },
      });
      if (name === 'desktop' && scheme === 'light') {
        await scrollToBeat(page, 0, 2500);
        for (let i = 0; i < 6; i += 1) await page.keyboard.press('Tab');
        await page.screenshot({ path: join(outDir, 'focus-desktop.png') });
      }
      await context.close();
    }
  }
}

// The screenshots section: every picture loaded and decoded, no lazy
// image left out of the capture.
async function screens(browser, outDir) {
  for (const name of Object.keys(SIZES)) {
    for (const scheme of ['light', 'dark']) {
      const label = `screens-${name}-${scheme}`;
      const context = await browser.newContext(contextOptions(name, { colorScheme: scheme }));
      const page = await context.newPage();
      watch(page, label);
      await page.goto(baseUrl);
      const section = page.locator('#screens');
      await section.scrollIntoViewIfNeeded();
      const broken = await section.locator('img').evaluateAll((images) => Promise.all(images.map(async (img) => {
        img.loading = 'eager';
        await img.decode().catch(() => {});
        return img.naturalWidth > 0 ? null : img.currentSrc || img.src;
      })));
      for (const src of broken.filter(Boolean)) {
        problems.push({ label, type: 'check', text: `image did not load: ${src}` });
      }
      await page.waitForTimeout(300);
      await section.screenshot({ path: join(outDir, `${label}.png`) });
      await context.close();
    }
  }
}

async function video(browser, outDir) {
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
  const end = await page.evaluate(() => document.querySelector('.details').offsetTop + 500);
  const steps = 520;
  for (let i = 0; i <= steps; i += 1) {
    await page.evaluate((y) => window.scrollTo(0, y), (i / steps) * end);
    await page.waitForTimeout(33);
  }
  await page.waitForTimeout(800);
  for (let i = steps; i >= 0; i -= 3) {
    await page.evaluate((y) => window.scrollTo(0, y), (i / steps) * end);
    await page.waitForTimeout(33);
  }
  await page.waitForTimeout(800);
  await context.close();
  const [file] = await readdir(tmp);
  await rename(join(tmp, file), join(outDir, 'full-scroll.webm'));
  await rm(tmp, { recursive: true, force: true });
}

// Frame rate while the page scrolls through the story, measured with
// requestAnimationFrame in the page. Headless numbers are indicative only.
async function performance(browser) {
  for (const name of Object.keys(SIZES)) {
    const context = await browser.newContext(contextOptions(name));
    const page = await context.newPage();
    watch(page, `performance-${name}`);
    const requests = [];
    page.on('requestfinished', (request) => requests.push(new URL(request.url()).pathname));
    await page.goto(baseUrl);
    await waitForScene(page);
    await page.waitForTimeout(1000);
    const result = await page.evaluate(() => new Promise((resolve) => {
      const end = document.querySelector('.details').offsetTop;
      const duration = 8000;
      const deltas = [];
      const start = performance.now();
      let last = start;
      const tick = (now) => {
        deltas.push(now - last);
        last = now;
        const u = Math.min(1, (now - start) / duration);
        window.scrollTo(0, u * end);
        if (u < 1) requestAnimationFrame(tick);
        else {
          deltas.shift();
          deltas.sort((a, b) => a - b);
          const sum = deltas.reduce((a, b) => a + b, 0);
          const canvas = document.querySelector('#stage canvas');
          const gl = canvas.getContext('webgl2');
          const info = gl.getExtension('WEBGL_debug_renderer_info');
          resolve({
            frames: deltas.length,
            averageFps: Math.round((1000 * deltas.length) / sum),
            medianFrameMs: Math.round(deltas[Math.floor(deltas.length / 2)] * 10) / 10,
            p95FrameMs: Math.round(deltas[Math.floor(deltas.length * 0.95)] * 10) / 10,
            canvas: `${canvas.width}x${canvas.height}`,
            renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown',
          });
        }
      };
      requestAnimationFrame(tick);
    }));
    checks.performance[name] = result;

    // Transfer size of what the page loaded, as gzip of the files in dist/.
    if (name === 'desktop') {
      let raw = 0;
      let gzip = 0;
      const files = {};
      for (const path of new Set(requests)) {
        const file = path.endsWith('/') ? 'index.html' : path.replace(/^\//, '');
        const buffer = await readFile(join(distDir, file));
        const compressible = /\.(html|js|css|svg)$/.test(file);
        const sent = compressible ? gzipSync(buffer).length : buffer.length;
        files[file] = { bytes: buffer.length, transfer: sent };
        raw += buffer.length;
        gzip += sent;
      }
      checks.transfer = { files, totalBytes: raw, totalTransfer: gzip };
    }
    await context.close();
  }
}

async function reviewOutDir() {
  const outDir = join(reviewDir, 'hq-shots');
  await mkdir(outDir, { recursive: true });
  return outDir;
}

async function hq(browser) {
  const outDir = await reviewOutDir();
  await beatsAndMotion(browser, outDir);
  await fallbacks(browser, outDir);
  await screens(browser, outDir);
  await video(browser, outDir);
  await performance(browser);
  await writeFile(join(outDir, 'checks.json'), `${JSON.stringify(checks, null, 2)}\n`);
  await writeFile(join(outDir, 'console.json'), `${JSON.stringify(problems, null, 2)}\n`);
}

const browser = await chromium.launch({
  args: software
    ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
    : ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  if (mode === 'assets') await assets(browser);
  else if (mode === 'screens') await screens(browser, await reviewOutDir());
  else if (mode === 'perf') {
    await performance(browser);
    console.log(JSON.stringify(checks, null, 2));
  } else await hq(browser);
} finally {
  await browser.close();
}
console.log(`${mode}: ${problems.length} console/page problems`);
for (const p of problems) console.log(`  [${p.label}] ${p.type}: ${p.text}`);
process.exitCode = problems.length ? 1 : 0;
