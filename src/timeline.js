// Pure scroll timeline: maps a progress value t in [0, 4] (one unit per
// beat transition) to the pose of the folder. No three.js in here, so
// scrolling backwards simply evaluates the same functions in reverse.
//
// Beats (pose at integer t):
//   0 hero      open folder, sheets peeking out, latch lying back
//   1 lock      sheets in, flap closed, latch down, padlock clicked shut
//   2 encrypted locked folder turned to its other side, AES-256 plate on it
//   3 unlock    Touch ID confirmed, padlock gone, latch back, folder open
//   4 settings  camera pulled back, scene at rest
//
// Every sequence is finished at least 0.1 before the next integer, so a
// scroll that stops near a beat rests on a clean pose. Secondary motion
// (wobble, sway, flex) is not part of the timeline: the scene adds it
// with springs that settle on the values returned here.

export const BEAT_COUNT = 5;
export const T_MAX = BEAT_COUNT - 1;

// Part of each section's scroll range that holds the beat pose still, at
// its start and at its end. scrollFraction maps the position inside a
// section (0 to 1) to timeline progress (0 to 1), timelineFraction is
// its inverse for the moving part.
export const DWELL = 0.12;
export const scrollFraction = (f) => Math.min(1, Math.max(0, (f - DWELL) / (1 - 2 * DWELL)));
export const timelineFraction = (e) => DWELL + e * (1 - 2 * DWELL);

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const seg = (t, a, b) => clamp01((t - a) / (b - a));
const smooth = (x) => x * x * (3 - 2 * x);
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOutCubic = (x) => 1 - Math.pow(1 - x, 3);
const easeOutBack = (x) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};
const lerp = (a, b, x) => a + (b - a) * x;
// One-sided bump: rises fast at the start of the window, then decays to 0.
const kick = (x) => (x <= 0 || x >= 1 ? 0 : Math.sin(Math.PI * x) * (1 - x) * 1.6);

// Impact curve: accelerates into a hard stop at `hit`, then one small
// rebound of size `bounce`. Used for the latch landing and the padlock click.
const impact = (x, hit, bounce) => {
  if (x < hit) {
    const u = x / hit;
    return u * u * u;
  }
  const u = (x - hit) / (1 - hit);
  return 1 - bounce * Math.sin(Math.PI * u) * (1 - 0.5 * u);
};

// Smoothstep interpolation through [t, value] keyframes.
const keyframes = (t, frames) => {
  if (t <= frames[0][0]) return frames[0][1];
  for (let i = 1; i < frames.length; i += 1) {
    const [t1, v1] = frames[i];
    if (t <= t1) {
      const [t0, v0] = frames[i - 1];
      return lerp(v0, v1, smooth(seg(t, t0, t1)));
    }
  }
  return frames[frames.length - 1][1];
};

// Lock sequence windows (t in [0, 1]).
const LATCH_DOWN = [0.44, 0.64];
const LATCH_HIT = 0.7;
const CLICK = [0.78, 0.84];
const CLICK_HIT = 0.5;
const latchHitT = lerp(LATCH_DOWN[0], LATCH_DOWN[1], LATCH_HIT);
const clickHitT = lerp(CLICK[0], CLICK[1], CLICK_HIT);

// Unlock sequence windows (t in [2, 3]).
const RING_FILL = [2.3, 2.5];
const UNCLICK = [2.55, 2.6];

// Frames worth a screenshot when checking the motion (used by scripts/shots.mjs).
export const MOTION_FRAMES = {
  'latch-swing': 0.54,
  'padlock-arriving': 0.7,
  'shackle-open': 0.775,
  'click': clickHitT,
  'plate': 1.45,
  'touch-id-half': lerp(RING_FILL[0], RING_FILL[1], 0.5),
  'touch-id-full': 2.54,
  'unclick': 2.585,
  'padlock-leaving': 2.66,
  'latch-lifting': 2.76,
};

export function poseAt(tRaw) {
  const t = Math.min(T_MAX, Math.max(0, tRaw));
  const locking = t < 2;

  const sheetsUp = locking
    ? 1 - easeInOut(seg(t, 0.05, 0.3))
    : easeInOut(seg(t, 2.78, 2.9));
  const flapOpen = locking
    ? 1 - easeInOut(seg(t, 0.24, 0.46))
    : easeOutCubic(seg(t, 2.76, 2.88));
  const latchClosed = locking
    ? impact(seg(t, LATCH_DOWN[0], LATCH_DOWN[1]), LATCH_HIT, 0.02)
    : 1 - easeInOut(seg(t, 2.68, 2.82));

  // Padlock: 0 = absent, 1 = hanging in the staple.
  const padlockIn = locking
    ? easeOutCubic(seg(t, 0.64, 0.75))
    : 1 - Math.pow(seg(t, 2.61, 2.71), 2);
  // Shackle: 1 = pushed home. The click is a fast push with a hard stop,
  // the unclick a quick spring pop (overshoots a little).
  const shackleClosed = locking
    ? impact(seg(t, CLICK[0], CLICK[1]), CLICK_HIT, 0.14)
    : 1 - easeOutBack(seg(t, UNCLICK[0], UNCLICK[1]));

  // Jolt of the whole folder: small on the latch hit, sharper on the
  // click, a light upward tick on the unclick.
  const jolt = 0.5 * kick(seg(t, latchHitT, LATCH_DOWN[1] + 0.02))
    + kick(seg(t, clickHitT, 0.875))
    - 0.45 * kick(seg(t, UNCLICK[0], 2.63));

  // AES-256 plate: stamped on while locked, gone before Touch ID shows.
  const plateScale = easeOutBack(seg(t, 1.3, 1.5)) * (1 - smooth(seg(t, 2.04, 2.14)));

  // Touch ID: ring fills, turns green when full, then the unclick starts.
  const ringScale = easeOutBack(seg(t, 2.16, 2.28)) * (1 - smooth(seg(t, 3.1, 3.3)));
  const ringProgress = seg(t, RING_FILL[0], RING_FILL[1]);
  const ringOk = smooth(seg(t, 2.5, 2.54));
  const ringPress = kick(seg(t, 2.5, 2.6));

  return {
    sheetsUp,
    flapOpen,
    latchClosed,
    padlockIn,
    shackleClosed,
    jolt,
    plateScale,
    ringScale,
    ringProgress,
    ringOk,
    ringPress,
    yaw: keyframes(t, [[0, -0.42], [0.8, -0.3], [1, -0.34], [2, 0.42], [2.32, -0.3], [2.6, -0.26], [3, -0.42], [4, -0.54]]),
    cameraDistance: keyframes(t, [[0, 1], [0.5, 1], [0.8, 0.86], [1, 0.92], [1.3, 1], [2.05, 1], [2.4, 0.86], [2.7, 0.88], [3, 1], [4, 1.25]]),
    cameraHeight: keyframes(t, [[0, 0.1], [0.8, -0.25], [1, -0.15], [2, 0], [2.4, -0.25], [3, 0.1], [4, 0.9]]),
    lookY: keyframes(t, [[0, 1.15], [0.8, 1.0], [1, 1.05], [2, 1.1], [2.45, 0.95], [3, 1.15], [4, 1.1]]),
    idle: keyframes(t, [[0, 1], [0.3, 0.2], [1.6, 0.2], [2, 1], [2.2, 0.2], [3.6, 0.2], [4, 1]]),
  };
}
