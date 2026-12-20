// Low-render three.js scene: a folder built from extruded shapes, a few
// paper sheets, an amber latch and a Touch ID ring. Proportions and colours
// are taken from the LatchFold icon (VaultIcon.svg, 1024 px grid).
import {
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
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

// Icon pixel grid to scene units. Folder is 840 px wide in the icon.
const S = 2.4 / 840;
const px = (x) => (x - 512) * S; // icon x to scene x (centred)
const py = (y) => (880 - y) * S; // icon y to scene y (folder bottom = 0)

const WIDTH = 2.4;
const BACK_TOP = py(280);
const FRONT_TOP = py(380);
const DEPTH = 0.16; // gap between back and front panel
const PANEL = 0.05; // panel thickness
const LATCH_OPEN = -3.55; // radians around the hinge, flipped up and back
const FLAP_OPEN = 0.5;

const BASE_DISTANCE = 7.6;
const FOV = 30;
const LOOK_AT_Y = 1.15;
const FIT_WIDTH = 3.0; // scene units that must fit horizontally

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

function paperTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 176;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fafafa';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#c9ced6';
  for (let i = 0; i < 9; i += 1) {
    const w = i % 4 === 3 ? 120 : 208;
    ctx.fillRect(24, 22 + i * 16, w, 4);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function labelTexture(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f2f7fd';
  ctx.font = '600 84px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 4, canvas.width - 40);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function buildFolder() {
  const folder = new Group();

  const back = new Mesh(extrude(backPanelShape(), PANEL), matte(BLUE_BACK));
  back.position.z = -PANEL;
  folder.add(back);

  const bottom = new Mesh(new BoxGeometry(WIDTH - 0.08, PANEL, DEPTH), matte(BLUE_BACK));
  bottom.position.set(0, PANEL / 2, DEPTH / 2);
  folder.add(bottom);

  // Cipher label on the back face, read when the folder is turned around.
  const label = new Mesh(
    new PlaneGeometry(2.05, 2.05 * (160 / 1024)),
    new MeshBasicMaterial({ map: labelTexture('AES-256 \u00b7 Argon2id'), transparent: true }),
  );
  label.position.set(0, BACK_TOP * 0.5, -PANEL - 0.002);
  label.rotation.y = Math.PI;
  folder.add(label);

  // Front panel (flap), hinged at the bottom front edge.
  const flap = new Group();
  flap.position.set(0, 0, DEPTH);
  const frontShape = roundedRect(new Shape(), -WIDTH / 2, 0, WIDTH, FRONT_TOP, 40 * S);
  flap.add(new Mesh(extrude(frontShape, PANEL), matte(BLUE_FRONT)));

  // Stud the latch slot drops over. Same position as the slot in the icon.
  const studY = py(518);
  const stud = new Mesh(new BoxGeometry(0.1, 0.2, 0.07), matte(SLATE));
  stud.position.set(0, studY, PANEL + 0.035);
  flap.add(stud);

  // Touch ID ring around the stud: faint track plus a progress arc.
  const ring = new Group();
  ring.position.set(0, studY, PANEL + 0.1);
  const RING_R = 0.36;
  const RING_TUBE = 0.024;
  const track = new Mesh(
    new TorusGeometry(RING_R, RING_TUBE * 0.6, 6, 48),
    new MeshBasicMaterial({ color: SLATE, transparent: true, opacity: 0.28 }),
  );
  const arc = new Mesh(new TorusGeometry(RING_R, RING_TUBE, 6, 48, 0.001), new MeshBasicMaterial({ color: 0xffffff }));
  // Start at 12 o'clock and fill clockwise.
  arc.rotation.set(0, Math.PI, Math.PI / 2);
  ring.add(track, arc);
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

  // Latch: a strap hinged at the top rear edge of the back panel that
  // folds over the top and down the front. The slot is a real hole.
  const latch = new Group();
  latch.position.set(0, BACK_TOP, -PANEL);
  const latchW = 160 * S;
  const latchTop = py(250) - BACK_TOP;
  const latchBottom = py(610) - BACK_TOP;
  const strapShape = roundedRect(new Shape(), -latchW / 2, latchBottom, latchW, latchTop - latchBottom, 30 * S);
  const slotW = 56 * S;
  const slotH = 100 * S;
  strapShape.holes.push(
    roundedRect(new Path(), -slotW / 2, studY - BACK_TOP - slotH / 2, slotW, slotH, 18 * S),
  );
  const strapZ = PANEL + DEPTH + PANEL + 0.006;
  const strap = new Mesh(extrude(strapShape, PANEL), matte(AMBER));
  strap.position.z = strapZ;
  latch.add(strap);
  const bridge = new Mesh(new BoxGeometry(latchW - 60 * S, latchTop - 0.012, strapZ + 0.01), matte(AMBER));
  bridge.position.set(0, latchTop / 2 + 0.006, (strapZ + 0.01) / 2);
  latch.add(bridge);
  const pin = new Mesh(new CylinderGeometry(22 * S, 22 * S, 0.02, 20), matte(AMBER_DARK));
  pin.rotation.x = Math.PI / 2;
  pin.position.set(0, py(308) - BACK_TOP, strapZ + PANEL + 0.01);
  latch.add(pin);
  folder.add(latch);

  return { folder, flap, latch, sheets, ring, arc, ringRadius: RING_R, ringTube: RING_TUBE };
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

  // One hemisphere + one directional light, no shadows.
  // Intensities are tuned so a front-facing surface lands close to its
  // icon colour (matte material, no tone mapping).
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
    parts.ring.scale.setScalar(Math.max(0.0001, pose.ringScale));
    parts.ring.visible = pose.ringScale > 0.001;
    setRing(pose.ringProgress);

    rig.rotation.y = pose.yaw + Math.sin(time * 0.55) * 0.14 * pose.idle;
    rig.position.y = -0.045 * pose.settle + Math.sin(time * 0.8) * 0.012 * pose.idle;
    rig.rotation.x = 0.02 * pose.settle;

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
