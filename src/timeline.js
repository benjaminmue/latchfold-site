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

export const BEAT_COUNT = 5;
export const T_MAX = BEAT_COUNT - 1;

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
const LATCH_DOWN = [0.52, 0.76];
const LATCH_HIT = 0.7;
const CLICK = [0.89, 0.95];
const CLICK_HIT = 0.5;
const latchHitT = lerp(LATCH_DOWN[0], LATCH_DOWN[1], LATCH_HIT);
const clickHitT = lerp(CLICK[0], CLICK[1], CLICK_HIT);

// Unlock sequence windows (t in [2, 3]).
const UNCLICK = [2.6, 2.65];

export function poseAt(tRaw) {
  const t = Math.min(T_MAX, Math.max(0, tRaw));
  const locking = t < 2;

  const sheetsUp = locking
    ? 1 - easeInOut(seg(t, 0.06, 0.34))
    : easeInOut(seg(t, 2.87, 2.99));
  const flapOpen = locking
    ? 1 - easeInOut(seg(t, 0.3, 0.56))
    : easeOutBack(seg(t, 2.84, 2.97));
  const latchClosed = locking
    ? impact(seg(t, LATCH_DOWN[0], LATCH_DOWN[1]), LATCH_HIT, 0.03)
    : 1 - easeInOut(seg(t, 2.74, 2.9));

  // Padlock: 0 = absent, 1 = hanging in the staple.
  const padlockIn = locking
    ? easeOutCubic(seg(t, 0.76, 0.88))
    : 1 - Math.pow(seg(t, 2.66, 2.78), 2);
  // Shackle: 1 = pushed home. The click is a fast drop with a hard stop,
  // the unclick a quick spring pop (overshoots a little).
  const shackleClosed = locking
    ? impact(seg(t, CLICK[0], CLICK[1]), CLICK_HIT, 0.16)
    : 1 - easeOutBack(seg(t, UNCLICK[0], UNCLICK[1]));

  // Jolt of the whole folder: small on the latch hit, sharper on the
  // click, a light upward tick on the unclick.
  const jolt = 0.55 * kick(seg(t, latchHitT, 0.76))
    + kick(seg(t, clickHitT, 0.985))
    - 0.45 * kick(seg(t, UNCLICK[0], 2.68));

  // AES-256 plate: stamped on while locked, makes room for Touch ID.
  const plateScale = easeOutBack(seg(t, 1.3, 1.5)) * (1 - smooth(seg(t, 2.06, 2.18)));

  // Touch ID: ring fills, turns green when full, then the unclick starts.
  const ringScale = easeOutBack(seg(t, 2.2, 2.34)) * (1 - smooth(seg(t, 3.12, 3.35)));
  const ringProgress = seg(t, 2.36, 2.56);
  const ringOk = smooth(seg(t, 2.56, 2.6));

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
    yaw: keyframes(t, [[0, -0.42], [1, -0.42], [2, 0.42], [2.4, -0.3], [3, -0.42], [4, -0.54]]),
    cameraDistance: keyframes(t, [[0, 1], [0.7, 1], [0.92, 0.9], [1.3, 1], [2.1, 1], [2.45, 0.86], [2.75, 0.9], [3, 1], [4, 1.3]]),
    cameraHeight: keyframes(t, [[0, 0], [3, 0], [4, 0.9]]),
    idle: keyframes(t, [[0, 1], [0.35, 0.25], [1.6, 0.25], [2, 1], [2.25, 0.25], [3.6, 0.25], [4, 1]]),
  };
}
