// Pure scroll timeline: maps a progress value t in [0, 4] (one unit per
// beat transition) to the pose of the folder. No three.js in here, so
// scrolling backwards simply evaluates the same functions in reverse.
//
// Beats (pose at integer t):
//   0 hero      open folder, sheets peeking out
//   1 lock      sheets in, flap closed, latch snapped shut
//   2 encrypted closed folder turned, back face with the cipher label
//   3 unlock    Touch ID ring full, latch lifted, folder open again
//   4 settings  camera pulled back, scene at rest

export const BEAT_COUNT = 5;
export const T_MAX = BEAT_COUNT - 1;

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const seg = (t, a, b) => clamp01((t - a) / (b - a));
const smooth = (x) => x * x * (3 - 2 * x);
const easeInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOutBack = (x) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};
const lerp = (a, b, x) => a + (b - a) * x;

// Latch closing curve: accelerates into the hit at HIT, then one small
// rebound off the front panel (never passes through it).
const HIT = 0.7;
const snap = (x) => {
  if (x < HIT) {
    const u = x / HIT;
    return u * u * u;
  }
  const u = (x - HIT) / (1 - HIT);
  return 1 - 0.035 * Math.sin(Math.PI * u) * (1 - 0.5 * u);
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

const LOCK_LATCH = [0.68, 0.97];
const HIT_T = lerp(LOCK_LATCH[0], LOCK_LATCH[1], HIT);
const YAW_FRONT = -0.42;
const YAW_BACK = Math.PI - 0.5;

export function poseAt(tRaw) {
  const t = Math.min(T_MAX, Math.max(0, tRaw));
  const locking = t < 2;

  const sheetsUp = locking
    ? 1 - easeInOut(seg(t, 0.08, 0.45))
    : easeInOut(seg(t, 2.84, 2.97));
  const flapOpen = locking
    ? 1 - easeInOut(seg(t, 0.4, 0.72))
    : easeOutBack(seg(t, 2.8, 2.96));
  const latchClosed = locking
    ? snap(seg(t, LOCK_LATCH[0], LOCK_LATCH[1]))
    : 1 - easeInOut(seg(t, 2.66, 2.86));

  // Small dip of the whole folder when the latch hits.
  const settle = Math.sin(Math.PI * seg(t, HIT_T, 1.0)) * (1 - seg(t, HIT_T, 1.0));

  let yaw;
  if (t < 2) yaw = lerp(YAW_FRONT, YAW_BACK, easeInOut(seg(t, 1.08, 1.92)));
  else if (t < 3) yaw = lerp(YAW_BACK, Math.PI * 2 + YAW_FRONT, easeInOut(seg(t, 2.02, 2.42)));
  else yaw = Math.PI * 2 + lerp(YAW_FRONT, YAW_FRONT - 0.12, smooth(seg(t, 3, 4)));

  const ringScale = smooth(seg(t, 2.3, 2.42)) * (1 - smooth(seg(t, 3.1, 3.4)));
  const ringProgress = seg(t, 2.42, 2.66);

  return {
    sheetsUp,
    flapOpen,
    latchClosed,
    settle,
    yaw,
    ringScale,
    ringProgress,
    cameraDistance: keyframes(t, [[0, 1], [1, 1], [2, 1], [3, 1], [4, 1.3]]),
    cameraHeight: keyframes(t, [[0, 0], [3, 0], [4, 0.9]]),
    idle: keyframes(t, [[0, 1], [0.35, 0.25], [3.6, 0.25], [4, 1]]),
  };
}
