// three.js stage for the folder: renderer, lighting, camera and the
// per-frame mapping from the timeline pose to the model. Primary motion
// comes from the pure timeline; springs add secondary motion on top and
// settle on the timeline values when the scroll stops.
import {
  ACESFilmicToneMapping,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { poseAt } from '../timeline.js';
import { BODY_DROP, buildFolder, FLAP_OPEN, LATCH_OPEN, RING_IDLE, RING_OK } from './model.js';
import { contactShadowTexture } from './textures.js';

const BASE_DISTANCE = 7.6;
const FOV = 30;
const FIT_WIDTH = 3.0; // scene units that must fit horizontally
const PADLOCK_AWAY = -1.25; // pitch of the padlock while it swings in

// Damped spring with an optional one-sided stop that bounces a little.
function spring(frequency, damping, { min = -Infinity, max = Infinity, bounce = 0 } = {}) {
  const k = frequency * frequency;
  const c = 2 * damping * frequency;
  const state = { x: 0, v: 0 };
  state.snap = (target) => {
    state.x = target;
    state.v = 0;
  };
  state.step = (target, dt) => {
    // Fixed small substeps keep the integration stable on slow frames.
    const steps = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / steps;
    for (let i = 0; i < steps; i += 1) {
      state.v += (k * (target - state.x) - c * state.v) * h;
      state.x += state.v * h;
      if (state.x > max) {
        state.x = max;
        state.v = -state.v * bounce;
      } else if (state.x < min) {
        state.x = min;
        state.v = -state.v * bounce;
      }
    }
    return state.x;
  };
  return state;
}

function addLighting(scene, renderer, lowPower) {
  // Neutral studio room as image-based light, generated in code.
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  scene.environment = pmrem.fromScene(room, 0.04).texture;
  scene.environmentIntensity = 0.3;
  pmrem.dispose();
  room.traverse((object) => {
    if (!object.isMesh) return;
    object.geometry.dispose();
    object.material.dispose();
  });

  // Key from the upper left front with the only shadow map.
  const key = new DirectionalLight(0xffffff, 1.3);
  key.position.set(-3, 5.2, 6);
  key.target.position.set(0, 0.9, 0);
  key.castShadow = true;
  const size = lowPower ? 1024 : 2048;
  key.shadow.mapSize.set(size, size);
  key.shadow.radius = 4;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  const shadowCamera = key.shadow.camera;
  shadowCamera.left = -2.3;
  shadowCamera.right = 2.3;
  shadowCamera.top = 2.3;
  shadowCamera.bottom = -2.3;
  shadowCamera.near = 2;
  shadowCamera.far = 16;

  // Fill from the right front, rim from behind to lift the edges.
  const fill = new DirectionalLight(0xeef3ff, 0.25);
  fill.position.set(4.5, 1.6, 5);
  const rim = new DirectionalLight(0xffffff, 0.9);
  rim.position.set(1.8, 4, -6);
  scene.add(key, key.target, fill, rim);
}

export function createScene(container, { getLayout, still = false, lowPower = false, maxPixelRatio = 2 }) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: still });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxPixelRatio));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  container.appendChild(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 0.5, 40);
  addLighting(scene, renderer, lowPower);

  const parts = buildFolder();
  const rig = new Group();
  rig.add(parts.folder);
  scene.add(rig);

  // Soft contact shadow: a baked gradient under the folder.
  const contact = new Mesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({
      map: contactShadowTexture(),
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      toneMapped: false,
    }),
  );
  contact.rotation.x = -Math.PI / 2;
  contact.position.set(0, -0.006, 0.08);
  contact.renderOrder = -1;
  rig.add(contact);

  // Secondary motion.
  const latchSpring = spring(15, 0.55, { max: 0, bounce: 0.2 });
  const flapSpring = spring(16, 0.5, { min: 0, bounce: 0.15 });
  const sheetSprings = [spring(15, 0.75), spring(12, 0.7), spring(10, 0.65)];
  const swingSpring = spring(19, 0.4, { max: 0, bounce: 0.35 });
  const swaySpring = spring(10, 0.13, { min: -0.3, max: 0.3 });
  let previous = null;

  let fit = 1;
  let progress = 0;
  let running = false;
  let frame = 0;
  let lastDraw = performance.now();
  const startTime = lastDraw;

  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    const { shiftX, shiftY, fitFraction, minFit } = getLayout();
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Shift the scene to the side on wide layouts so the text column stays
    // free, and down on the phone layout to clear the header.
    if (shiftX || shiftY) camera.setViewOffset(w, h, -shiftX * w, -shiftY * h, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    const visibleHeight = 2 * BASE_DISTANCE * Math.tan((FOV * Math.PI) / 360);
    const pxPerUnit = h / visibleHeight;
    fit = Math.max(minFit, (pxPerUnit * FIT_WIDTH) / (fitFraction * w));
    draw();
  }

  // Scale a group in and out; hidden entirely at zero.
  function pop(group, scale) {
    group.visible = scale > 0.001;
    group.scale.setScalar(Math.max(0.0001, scale));
  }

  function draw() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - lastDraw) / 1000);
    lastDraw = now;
    const pose = poseAt(progress);
    const time = still ? 0 : (now - startTime) / 1000;
    const settle = still || previous === null;

    const latchTarget = (1 - pose.latchClosed) * LATCH_OPEN;
    const flapTarget = pose.flapOpen * FLAP_OPEN;
    const swingTarget = (1 - pose.padlockIn) * PADLOCK_AWAY;
    const sheetTargets = parts.sheets.map((sheet) => {
      const i = sheet.userData.index;
      return Math.min(1, Math.max(0, pose.sheetsUp * 1.3 - (2 - i) * 0.15));
    });

    if (settle) {
      latchSpring.snap(latchTarget);
      flapSpring.snap(flapTarget);
      swingSpring.snap(swingTarget);
      swaySpring.snap(0);
      sheetSprings.forEach((s, i) => s.snap(sheetTargets[i]));
    } else {
      latchSpring.step(latchTarget, dt);
      flapSpring.step(flapTarget, dt);
      swingSpring.step(swingTarget, dt);
      sheetSprings.forEach((s, i) => s.step(sheetTargets[i], dt));
      // The hanging padlock lags behind when the folder turns and is
      // knocked by the jolts of the latch and the click.
      swaySpring.v += (pose.yaw - previous.yaw) * 8 + (pose.jolt - previous.jolt) * 1.2;
      swaySpring.step(0, dt);
    }
    previous = pose;

    parts.flap.rotation.x = flapSpring.x;
    parts.gussets.update(flapSpring.x);
    parts.latch.rotation.x = latchSpring.x;
    parts.sheets.forEach((sheet, i) => {
      const up = sheetSprings[i].x;
      sheet.position.y = 0.71 + up * (0.42 + i * 0.07);
      // Fan out a little as the sheets come up.
      sheet.rotation.z = (i - 1) * (0.03 + 0.055 * up);
    });

    // Padlock: swings down into the staple, then the body is pushed up
    // onto the shackle (the click).
    const { padlock, body, bodyTop } = parts.lock;
    pop(padlock, Math.min(1, pose.padlockIn * 2.2));
    padlock.rotation.x = swingSpring.x;
    padlock.rotation.z = swaySpring.x * pose.padlockIn;
    body.position.y = bodyTop - (1 - pose.shackleClosed) * BODY_DROP;

    pop(parts.plate, pose.plateScale);
    const { ring, signal, print, setProgress: setRing } = parts.touchId;
    pop(ring, pose.ringScale * (1 - 0.05 * pose.ringPress));
    setRing(pose.ringProgress);
    signal.color.lerpColors(RING_IDLE, RING_OK, pose.ringOk);
    print.material.color.copy(signal.color);

    rig.rotation.y = pose.yaw + Math.sin(time * 0.5) * 0.09 * pose.idle;
    rig.position.y = -0.05 * pose.jolt;
    rig.rotation.x = 0.025 * pose.jolt;

    // The contact shadow grows with the open flap.
    const spread = flapSpring.x / FLAP_OPEN;
    contact.scale.set(3.5, 1.15 + 0.75 * spread, 1);
    contact.position.z = 0.08 + 0.22 * spread;

    const distance = BASE_DISTANCE * fit * pose.cameraDistance;
    camera.position.set(0, 1.9 + pose.cameraHeight, distance);
    camera.lookAt(0, pose.lookY, 0);
    renderer.render(scene, camera);
  }

  function loop() {
    if (!running) return;
    draw();
    frame = requestAnimationFrame(loop);
  }

  // Screen rectangle (CSS px, canvas relative) of an object's meshes.
  // Used by the screenshot script to check sizes and overlaps.
  function screenBox(object) {
    const w = container.clientWidth;
    const h = container.clientHeight;
    const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    const corner = new Vector3();
    object.updateWorldMatrix(true, true);
    object.traverse((mesh) => {
      if (!mesh.isMesh) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const { min, max } = mesh.geometry.boundingBox;
      for (let i = 0; i < 8; i += 1) {
        corner.set(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z);
        corner.applyMatrix4(mesh.matrixWorld).project(camera);
        const x = (corner.x * 0.5 + 0.5) * w;
        const y = (0.5 - corner.y * 0.5) * h;
        box.left = Math.min(box.left, x);
        box.right = Math.max(box.right, x);
        box.top = Math.min(box.top, y);
        box.bottom = Math.max(box.bottom, y);
      }
    });
    return box;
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
      lastDraw = performance.now();
      frame = requestAnimationFrame(loop);
    },
    stop() {
      running = false;
      cancelAnimationFrame(frame);
    },
    measure() {
      return {
        touchId: parts.touchId.ring.visible ? screenBox(parts.touchId.pad) : null,
        padlock: parts.lock.padlock.visible ? screenBox(parts.lock.padlock) : null,
      };
    },
  };
}
