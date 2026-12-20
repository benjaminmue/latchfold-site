// Low-render three.js scene: a folder built from extruded shapes, a few
// paper sheets, an amber latch, a padlock and a Touch ID button.
// Proportions and colours are taken from the LatchFold icon
// (VaultIcon.svg, 1024 px grid).
import {
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Path,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Shape,
  SRGBColorSpace,
  TorusGeometry,
  WebGLRenderer,
} from 'three';
import { poseAt } from './timeline.js';

// Icon palette.
const BLUE_BACK = 0x3e8ede;
const BLUE_FRONT = 0x6cb2f2;
const AMBER = 0xf2a93b;
const AMBER_DARK = 0xb8741a;
const SLATE = 0x1f2a37;
const PAPER = 0xfafafa;
// Additions outside the icon: shackle metal and the Touch ID "ok" colour.
const STEEL = 0xc5ccd6;
const INK = '#f2f7fd';
const RING_IDLE = new Color(0xffffff);
const RING_OK = new Color(0x7ee2a4);

// Icon pixel grid to scene units. Folder is 840 px wide in the icon.
const S = 2.4 / 840;
const px = (x) => (x - 512) * S; // icon x to scene x (centred)
const py = (y) => (880 - y) * S; // icon y to scene y (folder bottom = 0)

const WIDTH = 2.4;
const BACK_TOP = py(280);
const FRONT_TOP = py(380);
const DEPTH = 0.16; // gap between back and front panel
const PANEL = 0.05; // panel thickness
const LATCH_OPEN = -3.95; // radians around the hinge: flipped over, leaning well back
const FLAP_OPEN = 0.5;

const BASE_DISTANCE = 7.6;
const FOV = 30;
const LOOK_AT_Y = 1.15;
const FIT_WIDTH = 3.0; // scene units that must fit horizontally

const SANS = '-apple-system, BlinkMacSystemFont, "Helvetica Neue", "Segoe UI", Arial, sans-serif';

function roundedRect(target, x, y, w, h, r) {
  target.moveTo(x + r, y);
  target.lineTo(x + w - r, y);
  target.quadraticCurveTo(x + w, y, x + w, y + r);
  target.lineTo(x + w, y + h - r);
  target.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  target.lineTo(x + r, y + h);
  target.quadraticCurveTo(x, y + h, x, y + h - r);
  target.lineTo(x, y + r);
  target.quadraticCurveTo(x, y, x + r, y);
  return target;
}

const extrude = (shape, depth) =>
  new ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 });

const matte = (color) => new MeshStandardMaterial({ color, roughness: 1, metalness: 0 });

function canvasTexture(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  paint(canvas.getContext('2d'), width, height);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function backPanelShape() {
  // Same outline as the icon path: rounded body with a tab on the left.
  const r = 40 * S;
  const left = px(92);
  const right = px(932);
  const tabTop = py(210);
  const shape = new Shape();
  shape.moveTo(left + r, 0);
  shape.lineTo(right - r, 0);
  shape.quadraticCurveTo(right, 0, right, r);
  shape.lineTo(right, BACK_TOP - r);
  shape.quadraticCurveTo(right, BACK_TOP, right - r, BACK_TOP);
  shape.lineTo(px(462), BACK_TOP);
  shape.lineTo(px(392), tabTop);
  shape.lineTo(left + r, tabTop);
  shape.quadraticCurveTo(left, tabTop, left, tabTop - r);
  shape.lineTo(left, r);
  shape.quadraticCurveTo(left, 0, left + r, 0);
  return shape;
}

const paperTexture = () =>
  canvasTexture(256, 176, (ctx, w, h) => {
    ctx.fillStyle = '#fafafa';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#c9ced6';
    for (let i = 0; i < 9; i += 1) {
      ctx.fillRect(24, 22 + i * 16, i % 4 === 3 ? 120 : 208, 4);
    }
  });

// Plate artwork: small lock glyph plus "AES-256" in the system sans font.
const plateTexture = () =>
  canvasTexture(640, 200, (ctx, w, h) => {
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;
    ctx.lineCap = 'round';
    // Lock glyph: shackle arc and body.
    ctx.lineWidth = 13;
    ctx.beginPath();
    ctx.moveTo(84, 96);
    ctx.lineTo(84, 78);
    ctx.arc(110, 78, 26, Math.PI, 0);
    ctx.lineTo(136, 96);
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(66, 94, 88, 66, 12);
    ctx.fill();
    ctx.font = `600 92px ${SANS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('AES-256', 194, h / 2 + 6, w - 220);
  });

// Fingerprint glyph, own drawing: concentric open arcs with short tails.
const fingerprintTexture = () =>
  canvasTexture(256, 256, (ctx) => {
    const cx = 128;
    const cy = 122;
    const deg = (d) => (d * Math.PI) / 180;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    // [radius, start angle, end angle, left tail, right tail] (canvas angles, clockwise)
    const ridges = [
      [92, 205, 335, 0, 0],
      [70, 170, 350, 0, 46],
      [48, 180, 372, 62, 0],
      [26, 180, 360, 44, 70],
    ];
    for (const [r, a0, a1, leftTail, rightTail] of ridges) {
      ctx.beginPath();
      if (leftTail) ctx.moveTo(cx - r, cy + leftTail);
      ctx.arc(cx, cy, r, deg(a0), deg(a1));
      if (rightTail) ctx.lineTo(cx + r, cy + rightTail);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx, cy + 4);
    ctx.lineTo(cx, cy + 84);
    ctx.stroke();
  });

// Staple on the front panel: a loop the latch slot drops over and the
// padlock shackle passes through. Built in the YZ plane, hole along x.
function buildStaple() {
  const reach = 0.22; // how far it sticks out of the panel
  const shape = roundedRect(new Shape(), 0, -0.09, reach, 0.17, 0.03);
  shape.holes.push(roundedRect(new Path(), 0.105, -0.055, 0.075, 0.1, 0.025));
  const staple = new Mesh(extrude(shape, 0.06), matte(SLATE));
  staple.rotation.y = -Math.PI / 2; // shape x becomes scene z
  staple.position.x = 0.03;
  return staple;
}

// Padlock, origin at the centre of the staple hole. The shackle is its
// own group so it can travel against the body.
function buildPadlock() {
  const padlock = new Group();
  const R = 0.12;
  const TUBE = 0.026;
  const steel = matte(STEEL);

  const shackle = new Group();
  const arcCentreY = -0.02 - R;
  const arc = new Mesh(new TorusGeometry(R, TUBE, 8, 16, Math.PI), steel);
  arc.position.y = arcCentreY;
  shackle.add(arc);
  // Long leg stays in the body, short leg leaves it when open.
  for (const [x, length] of [[-R, 0.22], [R, 0.06]]) {
    const leg = new Mesh(new CylinderGeometry(TUBE, TUBE, length, 8), steel);
    leg.position.set(x, arcCentreY - length / 2, 0);
    shackle.add(leg);
  }
  padlock.add(shackle);

  const body = new Group();
  const bodyW = 0.42;
  const bodyH = 0.28;
  const bodyD = 0.1;
  const bodyTop = arcCentreY - 0.02;
  const block = new Mesh(extrude(roundedRect(new Shape(), -bodyW / 2, -bodyH, bodyW, bodyH, 0.05), bodyD), matte(SLATE));
  block.position.z = -bodyD / 2;
  body.add(block);
  // Keyhole: amber disc with a short slot below it.
  const amber = matte(AMBER);
  const hole = new Mesh(new CylinderGeometry(0.042, 0.042, 0.012, 16), amber);
  hole.rotation.x = Math.PI / 2;
  hole.position.set(0, -bodyH * 0.42, bodyD / 2 + 0.004);
  const slot = new Mesh(new BoxGeometry(0.034, 0.09, 0.012), amber);
  slot.position.set(0, -bodyH * 0.42 - 0.05, bodyD / 2 + 0.004);
  body.add(hole, slot);
  body.position.y = bodyTop;
  padlock.add(body);

  return { padlock, shackle, body, bodyTop };
}

function buildFolder() {
  const folder = new Group();

  const back = new Mesh(extrude(backPanelShape(), PANEL), matte(BLUE_BACK));
  back.position.z = -PANEL;
  folder.add(back);

  const bottom = new Mesh(new BoxGeometry(WIDTH - 0.08, PANEL, DEPTH), matte(BLUE_BACK));
  bottom.position.set(0, PANEL / 2, DEPTH / 2);
  folder.add(bottom);

  // Front panel (flap), hinged at the bottom front edge.
  const flap = new Group();
  flap.position.set(0, 0, DEPTH);
  const frontShape = roundedRect(new Shape(), -WIDTH / 2, 0, WIDTH, FRONT_TOP, 40 * S);
  flap.add(new Mesh(extrude(frontShape, PANEL), matte(BLUE_FRONT)));

  // Staple at the slot position of the icon.
  const studY = py(518);
  const staple = buildStaple();
  staple.position.y = studY;
  staple.position.z = PANEL;
  flap.add(staple);

  const lock = buildPadlock();
  lock.padlock.position.set(0, studY, PANEL + 0.142);
  flap.add(lock.padlock);

  // Shared spot below the padlock: the AES-256 plate while locked, the
  // Touch ID button while unlocking.
  const spotY = 0.29;

  const plate = new Group();
  plate.position.set(0, spotY, PANEL);
  const plateW = 0.96;
  const plateH = 0.3;
  const slab = new Mesh(
    extrude(roundedRect(new Shape(), -plateW / 2, -plateH / 2, plateW, plateH, 0.07), 0.02),
    matte(BLUE_BACK),
  );
  const plateArt = new Mesh(
    new PlaneGeometry(plateW, plateW * (200 / 640)),
    new MeshBasicMaterial({ map: plateTexture(), transparent: true }),
  );
  plateArt.position.z = 0.023;
  plate.add(slab, plateArt);
  flap.add(plate);

  const ring = new Group();
  ring.position.set(0, spotY, PANEL);
  const RING_R = 0.22;
  const RING_TUBE = 0.02;
  const pad = new Mesh(new CylinderGeometry(RING_R, RING_R, 0.016, 40), matte(BLUE_BACK));
  pad.rotation.x = Math.PI / 2;
  pad.position.z = 0.008;
  const track = new Mesh(
    new TorusGeometry(RING_R, RING_TUBE * 0.55, 6, 48),
    new MeshBasicMaterial({ color: SLATE, transparent: true, opacity: 0.35 }),
  );
  track.position.z = 0.018;
  const signal = new MeshBasicMaterial({ color: RING_IDLE.clone() });
  const arc = new Mesh(new TorusGeometry(RING_R, RING_TUBE, 6, 48, 0.001), signal);
  arc.position.z = 0.02;
  // Start at 12 o'clock and fill clockwise.
  arc.rotation.set(0, Math.PI, Math.PI / 2);
  const print = new Mesh(
    new PlaneGeometry(0.31, 0.31),
    new MeshBasicMaterial({ map: fingerprintTexture(), transparent: true, color: RING_IDLE.clone() }),
  );
  print.position.z = 0.02;
  ring.add(pad, track, arc, print);
  flap.add(ring);
  folder.add(flap);

  // Paper sheets between the panels.
  const paperMap = paperTexture();
  const sheets = [0, 1, 2].map((i) => {
    const sheet = new Mesh(
      new BoxGeometry(1.95 - i * 0.06, 1.3, 0.012),
      [matte(PAPER), matte(PAPER), matte(PAPER), matte(PAPER),
        new MeshStandardMaterial({ map: paperMap, roughness: 1 }), matte(PAPER)],
    );
    sheet.position.set((i - 1) * 0.05, 0, 0.04 + i * 0.04);
    sheet.rotation.z = (i - 1) * 0.035;
    sheet.userData.index = i;
    folder.add(sheet);
    return sheet;
  });

  // Latch: a strap that folds over the top and down the front. The hinge
  // sits on top of the rear edge so the strap can flip over and lie back
  // without cutting through the back panel. The slot is a real hole.
  const latchW = 160 * S;
  const latchTop = py(250) - BACK_TOP;
  const latchBottom = py(610) - BACK_TOP;
  const latch = new Group();
  latch.position.set(0, BACK_TOP + latchTop, -PANEL);
  const strapParts = new Group();
  strapParts.position.y = -latchTop;
  latch.add(strapParts);

  const strapShape = roundedRect(new Shape(), -latchW / 2, latchBottom, latchW, latchTop - latchBottom, 30 * S);
  const slotW = 56 * S;
  const slotH = 100 * S;
  strapShape.holes.push(
    roundedRect(new Path(), -slotW / 2, studY - BACK_TOP - slotH / 2, slotW, slotH, 18 * S),
  );
  const strapZ = PANEL + DEPTH + PANEL + 0.006;
  const strap = new Mesh(extrude(strapShape, PANEL), matte(AMBER));
  strap.position.z = strapZ;
  const bridge = new Mesh(new BoxGeometry(latchW - 60 * S, latchTop - 0.012, strapZ + 0.01), matte(AMBER));
  bridge.position.set(0, latchTop / 2 + 0.006, (strapZ + 0.01) / 2);
  const pin = new Mesh(new CylinderGeometry(22 * S, 22 * S, 0.02, 20), matte(AMBER_DARK));
  pin.rotation.x = Math.PI / 2;
  pin.position.set(0, py(308) - BACK_TOP, strapZ + PANEL + 0.01);
  strapParts.add(strap, bridge, pin);
  folder.add(latch);

  return {
    folder, flap, latch, sheets, lock, plate, ring, arc, print, signal,
    ringRadius: RING_R, ringTube: RING_TUBE,
  };
}

export function createScene(container, { getLayout, still = false }) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: still });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  container.appendChild(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 50);

  // One hemisphere + one directional light, no shadows. Intensities are
  // tuned so a front-facing surface lands close to its icon colour
  // (matte material, no tone mapping).
  scene.add(new HemisphereLight(0xffffff, 0xe6ecf3, 2.45));
  const sun = new DirectionalLight(0xffffff, 1.0);
  sun.position.set(2, 3, 7);
  scene.add(sun);

  const parts = buildFolder();
  const rig = new Group();
  rig.add(parts.folder);
  scene.add(rig);

  // Flat contact patch instead of a shadow map.
  const patch = new Mesh(
    new CircleGeometry(1, 32),
    new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.07, depthWrite: false }),
  );
  patch.rotation.x = -Math.PI / 2;
  patch.scale.set(1.5, 0.62, 1);
  patch.position.set(0, -0.01, 0.1);
  rig.add(patch);

  let fit = 1;
  let ringShown = -1;
  let progress = 0;
  let running = false;
  let frame = 0;
  const startTime = performance.now();

  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    const { shiftX, fitFraction } = getLayout();
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Shift the scene to the side on wide layouts so the text column stays free.
    if (shiftX) camera.setViewOffset(w, h, -shiftX * w, 0, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    const visibleHeight = 2 * BASE_DISTANCE * Math.tan((FOV * Math.PI) / 360);
    const pxPerUnit = h / visibleHeight;
    fit = Math.max(1, (pxPerUnit * FIT_WIDTH) / (fitFraction * w));
    draw();
  }

  function setRing(value) {
    const stepped = Math.round(value * 60) / 60;
    if (stepped === ringShown) return;
    ringShown = stepped;
    parts.arc.geometry.dispose();
    parts.arc.geometry = new TorusGeometry(
      parts.ringRadius, parts.ringTube, 6, 48, Math.max(0.001, stepped * Math.PI * 2),
    );
    parts.arc.visible = stepped > 0;
  }

  // Scale a group in and out; hidden entirely at zero.
  function pop(group, scale) {
    group.visible = scale > 0.001;
    group.scale.setScalar(Math.max(0.0001, scale));
  }

  function draw() {
    const pose = poseAt(progress);
    const time = still ? 0 : (performance.now() - startTime) / 1000;

    parts.flap.rotation.x = pose.flapOpen * FLAP_OPEN;
    parts.latch.rotation.x = (1 - pose.latchClosed) * LATCH_OPEN;
    for (const sheet of parts.sheets) {
      const i = sheet.userData.index;
      const up = Math.min(1, Math.max(0, pose.sheetsUp * 1.3 - (2 - i) * 0.15));
      sheet.position.y = 0.06 + 0.65 + up * (0.42 + i * 0.07);
    }

    // Padlock: swings down into place, then the shackle and the body
    // close on each other (the click).
    const { padlock, shackle, body, bodyTop } = parts.lock;
    pop(padlock, Math.min(1, pose.padlockIn * 2.2));
    padlock.rotation.x = (1 - pose.padlockIn) * -1.25;
    const open = 1 - pose.shackleClosed;
    shackle.position.y = open * 0.03;
    body.position.y = bodyTop - open * 0.09;

    pop(parts.plate, pose.plateScale);
    pop(parts.ring, pose.ringScale);
    setRing(pose.ringProgress);
    parts.signal.color.lerpColors(RING_IDLE, RING_OK, pose.ringOk);
    parts.print.material.color.copy(parts.signal.color);

    rig.rotation.y = pose.yaw + Math.sin(time * 0.55) * 0.14 * pose.idle;
    rig.position.y = -0.05 * pose.jolt + Math.sin(time * 0.8) * 0.012 * pose.idle;
    rig.rotation.x = 0.025 * pose.jolt;

    const distance = BASE_DISTANCE * fit * pose.cameraDistance;
    camera.position.set(0, 1.9 + pose.cameraHeight, distance);
    camera.lookAt(0, LOOK_AT_Y, 0);
    renderer.render(scene, camera);
  }

  function loop() {
    if (!running) return;
    draw();
    frame = requestAnimationFrame(loop);
  }

  return {
    canvas,
    resize,
    setProgress(value) {
      progress = value;
      if (!running) draw();
    },
    start() {
      if (running || still) return;
      running = true;
      frame = requestAnimationFrame(loop);
    },
    stop() {
      running = false;
      cancelAnimationFrame(frame);
    },
  };
}
