// Page bootstrap. The head script (public/boot.js) already decided whether
// the 3D stage is used (class "mode-3d"). Here the scene is loaded lazily,
// scroll position is mapped to timeline progress, the text sections are
// revealed in step with the beats and rendering pauses when not visible.
import { scrollFraction, T_MAX } from './timeline.js';

const root = document.documentElement;
const story = document.getElementById('story');
const stage = document.getElementById('stage');
const sections = Array.from(document.querySelectorAll('.beat'));
const wide = window.matchMedia('(min-width: 900px)');
const coarse = window.matchMedia('(pointer: coarse)');
// Window large enough for the pinned story (same query as in style.css).
const pinned = window.matchMedia('(min-width: 1100px) and (min-height: 740px)');
const stillParam = new URLSearchParams(window.location.search).get('still');
const captureMode = stillParam !== null;
const ogMode = stillParam === 'og';

// Fractional beat index for the current scroll position: section i is
// "reached" when its top meets the top of the text area.
function scrollProgress() {
  const first = sections[0].offsetTop;
  const anchor = window.scrollY + first;
  for (let i = sections.length - 1; i >= 0; i -= 1) {
    const top = sections[i].offsetTop;
    if (anchor >= top) {
      const next = sections[i + 1];
      if (!next) return T_MAX;
      // Each section holds its beat pose for a part of its scroll range,
      // so stopping near a beat shows a clean pose.
      return Math.min(T_MAX, i + scrollFraction((anchor - top) / (next.offsetTop - top)));
    }
  }
  return 0;
}

// Framing of the scene: horizontal and vertical shift, the share of the
// stage width the folder may fill, and how far the camera may move in
// when the stage is low and wide (the phone layout), so the folder is
// not left small. On the phone layout the header lies over the top of
// the stage, so the scene sits lower and a little further away there:
// the latch tip stays clear of the header and inside the stage.
function getLayout() {
  if (ogMode) return { shiftX: 0.22, shiftY: 0, fitFraction: 0.46, minFit: 1 };
  if (captureMode) return { shiftX: 0, shiftY: 0, fitFraction: 0.82, minFit: 1 };
  return wide.matches
    ? { shiftX: 0.21, shiftY: 0, fitFraction: 0.5, minFit: 1 }
    : { shiftX: 0, shiftY: 0.05, fitFraction: 0.9, minFit: 0.875 };
}

// Mark the section that belongs to the current pose; the CSS fades and
// lifts its text in. In the pinned story all texts share one place, so
// exactly one section is active. Otherwise the texts scroll past and two
// are active around a transition.
function revealSections(progress) {
  const current = Math.round(progress);
  sections.forEach((section, i) => {
    const active = pinned.matches ? i === current : Math.abs(progress - i) < 0.62;
    section.classList.toggle('is-active', active);
  });
}

// Keyboard focus on a link in a text that is not shown (pinned story):
// scroll to its beat, which shows the text.
function showFocusedBeat(event) {
  const index = sections.indexOf(event.target.closest('.beat'));
  if (index < 0 || !pinned.matches || sections[index].classList.contains('is-active')) return;
  window.scrollTo(0, sections[index].offsetTop - sections[0].offsetTop);
}

function fallBackToStills(error) {
  root.classList.remove('mode-3d', 'scene-ready', 'reveal');
  if (error) console.warn('3D scene unavailable, showing static layout.', error);
}

// Social card for ?still=og: brand, headline and lead next to the scene.
function buildOgCard() {
  const card = document.createElement('div');
  card.className = 'og-card';
  for (const selector of ['.site-header .brand', '.beat h1', '.beat .lead']) {
    card.append(document.querySelector(selector).cloneNode(true));
  }
  document.body.append(card);
  root.classList.add('capture-og');
}

async function initScene() {
  let view;
  try {
    const { createScene } = await import('./scene/index.js');
    const lowPower = !captureMode && (coarse.matches || !wide.matches);
    view = createScene(stage, {
      getLayout,
      still: captureMode,
      lowPower,
      maxPixelRatio: lowPower ? 1.5 : 2,
    });
  } catch (error) {
    fallBackToStills(error);
    return;
  }

  if (captureMode) {
    if (ogMode) buildOgCard();
    view.resize();
    view.setProgress(ogMode ? 1 : Math.min(T_MAX, Math.max(0, Number(stillParam) - 1)));
    root.classList.add('scene-ready');
    window.__stillReady = true;
    return;
  }

  let target = scrollProgress();
  let current = target;
  let last = performance.now();
  let lastScroll = 0;
  let raf = 0;
  let inView = true;

  // Ease the displayed progress towards the scroll position so wheel
  // steps do not show as jumps. Once the scroll has stopped close to a
  // beat, drift gently onto the beat itself.
  function follow(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const beat = Math.round(target);
    const resting = now - lastScroll > 350 && Math.abs(target - beat) < 0.12;
    const goal = resting ? beat : target;
    current += (goal - current) * (1 - Math.exp(-dt * (resting ? 3 : 9)));
    if (Math.abs(goal - current) < 0.0005) current = goal;
    view.setProgress(current);
    revealSections(current);
    raf = requestAnimationFrame(follow);
  }

  function play() {
    if (document.hidden || !inView) return;
    last = performance.now();
    view.start();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(follow);
  }

  function pause() {
    view.stop();
    cancelAnimationFrame(raf);
  }

  const onScroll = () => {
    target = scrollProgress();
    lastScroll = performance.now();
  };
  const onResize = () => {
    view.resize();
    onScroll();
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize);
  new ResizeObserver(onResize).observe(stage);
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : play()));
  // Stop rendering while the reader is in the sections below the story.
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    if (inView) play();
    else pause();
  }).observe(story);
  view.canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    pause();
    fallBackToStills();
  });

  view.resize();
  view.setProgress(current);
  revealSections(current);
  // "reveal" switches the dimming of inactive sections on; until here
  // all text is fully visible.
  root.classList.add('scene-ready', 'reveal');
  play();

  // Test hook for the screenshot script (scripts/shots.mjs).
  window.__latchfold = { progress: () => current, measure: () => view.measure() };
}

if (root.classList.contains('mode-3d')) {
  // Show the text of the beat at the current scroll position right away,
  // also after a reload further down the page.
  if (!captureMode) revealSections(scrollProgress());
  story.addEventListener('focusin', showFocusedBeat);
  // Lazy init: let the text paint first, then load three.js.
  const start = () => initScene();
  if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 1200 });
  else window.setTimeout(start, 200);
}
