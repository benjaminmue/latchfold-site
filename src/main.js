// Page bootstrap. The head script already decided whether the 3D stage is
// used (class "mode-3d"). Here the scene is loaded lazily, scroll position
// is mapped to timeline progress and rendering is paused when hidden.
import { T_MAX } from './timeline.js';

const root = document.documentElement;
const stage = document.getElementById('stage');
const sections = Array.from(document.querySelectorAll('.beat'));
const wide = window.matchMedia('(min-width: 900px)');
const stillParam = new URLSearchParams(window.location.search).get('still');
const captureMode = stillParam !== null;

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
      return Math.min(T_MAX, i + (anchor - top) / (next.offsetTop - top));
    }
  }
  return 0;
}

function getLayout() {
  if (captureMode) return { shiftX: 0, fitFraction: 0.82 };
  return wide.matches ? { shiftX: 0.21, fitFraction: 0.5 } : { shiftX: 0, fitFraction: 0.9 };
}

function fallBackToStills(error) {
  root.classList.remove('mode-3d', 'scene-ready');
  if (error) console.warn('3D scene unavailable, showing static layout.', error);
}

async function initScene() {
  let view;
  try {
    const { createScene } = await import('./scene.js');
    view = createScene(stage, { getLayout, still: captureMode });
  } catch (error) {
    fallBackToStills(error);
    return;
  }

  if (captureMode) {
    view.resize();
    view.setProgress(Math.min(T_MAX, Math.max(0, Number(stillParam) - 1)));
    root.classList.add('scene-ready');
    window.__stillReady = true;
    return;
  }

  let target = scrollProgress();
  let current = target;
  let last = performance.now();
  let raf = 0;

  // Ease the displayed progress towards the scroll position so wheel
  // steps do not show as jumps. Direction does not matter.
  function follow(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    current += (target - current) * (1 - Math.exp(-dt * 9));
    if (Math.abs(target - current) < 0.0005) current = target;
    view.setProgress(current);
    raf = requestAnimationFrame(follow);
  }

  function play() {
    if (document.hidden) return;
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
  };
  const onResize = () => {
    view.resize();
    onScroll();
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize);
  new ResizeObserver(onResize).observe(stage);
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : play()));
  view.canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    pause();
    fallBackToStills();
  });

  view.resize();
  view.setProgress(current);
  root.classList.add('scene-ready');
  play();

  // Test hook for the screenshot script.
  window.__latchfold = { progress: () => current };
}

if (root.classList.contains('mode-3d')) {
  // Lazy init: let the text paint first, then load three.js.
  const start = () => initScene();
  if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 1200 });
  else window.setTimeout(start, 200);
}
