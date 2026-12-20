// The folder model: two bowed cardboard panels with side gussets, paper
// sheets, an amber latch on a hinge, a staple, a padlock, the AES-256
// plate and the Touch ID button. Proportions and colours follow the
// LatchFold icon (1024 px grid).
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  Path,
  PlaneGeometry,
  RingGeometry,
  Shape,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { bend, outlinePoints, roundedRect, slab, solid, UCurve } from './geometry.js';
import { fingerprintTexture, grainTexture, paperTexture, plateTextTexture } from './textures.js';

// Icon palette: #3E8EDE, #6CB2F2, #F2A93B, #B8741A, #1F2A37. The albedo
// values below are more saturated than the icon, because lighting and
// the filmic tone mapping take saturation out again; on screen the lit
// surfaces land close to the icon colours.
const BLUE_BACK = 0x2a7fe0;
const BLUE_FRONT = 0x56aaff;
const BLUE_GUSSET = 0x2672cc;
const AMBER = 0xff9f18;
const AMBER_DARK = 0xb56c10;
const SLATE = 0x1f2a37;
const PAPER = 0xfafafa;
// Additions outside the icon: metals, ink and the Touch ID "ok" colour.
const STEEL = 0xc5ccd6;
const STEEL_DARK = 0x8a939e;
const INK = 0xf2f7fd;
export const RING_IDLE = new Color(INK);
export const RING_OK = new Color(0x5fdc8d);

// Icon pixel grid to scene units. The folder is 840 px wide in the icon.
const S = 2.4 / 840;
const px = (x) => (x - 512) * S; // icon x to scene x (centred)
const py = (y) => (880 - y) * S; // icon y to scene y (folder bottom = 0)

const WIDTH = 2.4;
const BACK_TOP = py(280);
const FRONT_TOP = py(380);
const TAB_TOP = py(210);
const DEPTH = 0.16; // gap between back and front panel
const PANEL = 0.035; // panel thickness
const BOW_FRONT = 0.03; // how far the front panel bulges out in the middle
const BOW_BACK = 0.02;
export const LATCH_OPEN = -3.95; // radians around the hinge: flipped over, leaning well back
export const FLAP_OPEN = 0.5;

// Bow profile across the folder width: [z offset, slope] at x.
const bow = (amount) => (x) => [
  amount * (1 - (2 * x / WIDTH) ** 2),
  (-8 * amount * x) / WIDTH ** 2,
];
const frontBow = bow(BOW_FRONT);

// Latch dimensions (folder coordinates, closed pose).
const LATCH_W = 160 * S;
const LATCH_T = 0.04;
const LATCH_BOTTOM = py(610);
const STUD_Y = py(518); // staple and slot centre
const HINGE = new Vector3(0, BACK_TOP + 0.03, -PANEL - BOW_BACK - 0.02);
const HINGE_R = 0.035;
const LATCH_TOP = HINGE.y + HINGE_R;
const LATCH_Z = DEPTH + PANEL + BOW_FRONT + 0.006; // rear face of the strap

// Padlock: the shackle plane sits this far in front of the flap surface.
const SHACKLE_R = 0.12;
const SHACKLE_TUBE = 0.026;
const BODY_D = 0.11;
const SHACKLE_Z = 0.006 + LATCH_T + 0.007 + BODY_D / 2;
export const BODY_DROP = 0.1; // travel of the body between open and shut

// Touch ID button: beside the padlock on the right half of the flap, so
// it is large and never covered by the padlock.
const RING_X = 0.72;
const RING_Y = 0.6;
const PAD_R = 0.33;
const RING_R = 0.289;
const RING_BAND = 0.038;

function makeMaterials() {
  const cardGrain = grainTexture(7, { level: 0.84, speckle: 0.1, blotch: 0.1, repeat: 2 });
  const satinGrain = grainTexture(23, { level: 0.5, speckle: 0.04, blotch: 0.08, repeat: 3 });
  const card = (color) => new MeshStandardMaterial({
    color,
    roughness: 1,
    roughnessMap: cardGrain,
    bumpMap: cardGrain,
    bumpScale: 0.35,
  });
  const plain = (color, roughness, metalness = 0) =>
    new MeshStandardMaterial({ color, roughness, metalness });
  return {
    back: card(BLUE_BACK),
    front: card(BLUE_FRONT),
    gusset: new MeshStandardMaterial({ color: BLUE_GUSSET, roughness: 0.9, side: DoubleSide, flatShading: true }),
    latch: new MeshStandardMaterial({ color: AMBER, roughness: 1, roughnessMap: satinGrain }),
    amberDark: plain(AMBER_DARK, 0.5),
    amber: plain(AMBER, 0.42),
    slate: plain(SLATE, 0.5, 0.15),
    steel: plain(STEEL, 0.3, 1),
    steelDark: plain(STEEL_DARK, 0.45, 0.7),
    paper: plain(PAPER, 0.95),
    paperFace: new MeshStandardMaterial({ map: paperTexture(), roughness: 0.95 }),
    plate: plain(BLUE_BACK, 0.6),
    pad: plain(BLUE_BACK, 0.55),
    track: plain(0x2f6fb4, 0.7),
    ink: plain(INK, 0.6),
  };
}

function backPanel(material) {
  // Outline as in the icon: rounded body with a tab on the left. The tab
  // shoulder is moved a little to the left so the latch clears it.
  const r = 40 * S;
  const left = -WIDTH / 2;
  const right = WIDTH / 2;
  const shape = new Shape();
  shape.moveTo(left + r, 0);
  shape.lineTo(right - r, 0);
  shape.quadraticCurveTo(right, 0, right, r);
  shape.lineTo(right, BACK_TOP - r);
  shape.quadraticCurveTo(right, BACK_TOP, right - r, BACK_TOP);
  shape.lineTo(-0.27, BACK_TOP);
  shape.lineTo(-0.42, TAB_TOP - 0.03);
  shape.quadraticCurveTo(-0.45, TAB_TOP, -0.5, TAB_TOP);
  shape.lineTo(left + r, TAB_TOP);
  shape.quadraticCurveTo(left, TAB_TOP, left, TAB_TOP - r);
  shape.lineTo(left, r);
  shape.quadraticCurveTo(left, 0, left + r, 0);
  const mesh = new Mesh(
    slab(outlinePoints(shape, 0.08), {
      thickness: PANEL,
      bevel: 0.012,
      centre: new Vector2(0, 0.8),
      bow: bow(-BOW_BACK),
    }),
    material,
  );
  mesh.position.z = -PANEL;
  return mesh;
}

// Staple: a round steel bar bent to a U that stands out of the flap. The
// latch slot drops over it and the padlock shackle passes through it.
function buildStaple(materials) {
  const staple = new Group();
  const centreZ = SHACKLE_Z + 0.012;
  const bar = new TubeGeometry(new UCurve(0.058, centreZ + 0.01, centreZ + 0.01), 40, 0.018, 12);
  // Curve x becomes y (the two legs), curve y becomes z (out of the flap).
  bar.rotateZ(Math.PI / 2);
  bar.rotateY(Math.PI / 2);
  bar.translate(0, 0, centreZ);
  const base = solid(roundedRect(new Shape(), -0.05, -0.11, 0.1, 0.22, 0.03), 0.012, 0.004);
  staple.add(new Mesh(bar, materials.steelDark), new Mesh(base, materials.steelDark));
  return staple;
}

// Padlock, origin on the centre line of the shackle top, which is where
// it hangs in the staple. The body is its own group: it travels against
// the shackle for the click.
function buildPadlock(materials) {
  const padlock = new Group();
  const arcCentreY = -SHACKLE_R;
  const longLeg = 0.2;
  const shortLeg = 0.07;

  const bar = new TubeGeometry(new UCurve(SHACKLE_R, longLeg, shortLeg), 56, SHACKLE_TUBE, 14);
  bar.translate(0, arcCentreY, 0);
  const tip = new Mesh(new SphereGeometry(SHACKLE_TUBE, 14, 8), materials.steel);
  tip.position.set(SHACKLE_R, arcCentreY - shortLeg, 0);
  tip.scale.y = 0.5;
  padlock.add(new Mesh(bar, materials.steel), tip);

  const body = new Group();
  const bodyW = 0.44;
  const bodyH = 0.3;
  const bodyTop = arcCentreY - 0.02;
  const block = solid(
    roundedRect(new Shape(), -bodyW / 2, -bodyH, bodyW, bodyH, 0.07),
    BODY_D,
    0.026,
    { bevelSegments: 6, curveSegments: 14 },
  );
  block.translate(0, 0, -BODY_D / 2);
  body.add(new Mesh(block, materials.slate));

  // Keyhole: round top with a flared stem, bevelled, set into the front.
  const holeY = -bodyH * 0.42;
  const keyhole = new Shape();
  keyhole.moveTo(-0.022, holeY - 0.09);
  keyhole.lineTo(0.022, holeY - 0.09);
  keyhole.lineTo(0.015, holeY - 0.035);
  keyhole.absarc(0, holeY, 0.038, -1.165, Math.PI + 1.165, false);
  keyhole.closePath();
  const key = new Mesh(solid(keyhole, 0.01, 0.004, { bevelSegments: 3 }), materials.amber);
  key.position.z = BODY_D / 2 - 0.003;
  body.add(key);
  body.position.y = bodyTop;
  padlock.add(body);

  return { padlock, body, bodyTop };
}

// AES-256 plate: a raised slab with an embossed lock glyph and flat text.
function buildPlate(materials) {
  const plate = new Group();
  const w = 0.96;
  const h = 0.3;
  const t = 0.024;
  plate.add(new Mesh(solid(roundedRect(new Shape(), -w / 2, -h / 2, w, h, 0.07), t, 0.008), materials.plate));

  // Lock glyph: body and shackle as one raised piece each.
  const cx = -0.315;
  const glyphBody = roundedRect(new Shape(), cx - 0.056, -0.084, 0.112, 0.086, 0.018);
  const arcY = 0.02;
  const outer = 0.044;
  const inner = 0.025;
  const glyphShackle = new Shape();
  glyphShackle.moveTo(cx + outer, 0);
  glyphShackle.absarc(cx, arcY, outer, 0, Math.PI, false);
  glyphShackle.lineTo(cx - outer, 0);
  glyphShackle.lineTo(cx - inner, 0);
  glyphShackle.absarc(cx, arcY, inner, Math.PI, 0, true);
  glyphShackle.lineTo(cx + inner, 0);
  glyphShackle.closePath();
  for (const shape of [glyphBody, glyphShackle]) {
    const part = new Mesh(solid(shape, 0.012, 0.004, { bevelSegments: 3 }), materials.ink);
    part.position.z = t - 0.002;
    plate.add(part);
  }

  const textW = 0.6;
  const text = new Mesh(
    new PlaneGeometry(textW, textW * (160 / 512)),
    new MeshStandardMaterial({
      map: plateTextTexture('#f2f7fd'),
      transparent: true,
      depthWrite: false,
      roughness: 0.6,
    }),
  );
  text.position.set(0.085, 0, t + 0.0012);
  text.userData.decal = true;
  plate.add(text);
  return plate;
}

// Touch ID button: a low round pad, a track, a progress band that fills
// clockwise from 12 o'clock, and the fingerprint glyph.
function buildTouchId(materials) {
  const ring = new Group();
  const h = 0.02;
  const b = 0.012;
  const profile = [new Vector2(PAD_R, 0)];
  for (let k = 0; k <= 6; k += 1) {
    const a = (k / 6) * (Math.PI / 2);
    profile.push(new Vector2(PAD_R - b + Math.cos(a) * b, h - b + Math.sin(a) * b));
  }
  profile.push(new Vector2(0, h));
  const pad = new LatheGeometry(profile, 64);
  pad.rotateX(Math.PI / 2);
  ring.add(new Mesh(pad, materials.pad));

  const inner = RING_R - RING_BAND / 2;
  const outer = RING_R + RING_BAND / 2;
  const track = new Mesh(new RingGeometry(inner, outer, 72), materials.track);
  track.position.z = h + 0.0008;
  const signal = new MeshStandardMaterial({ color: RING_IDLE.clone(), roughness: 0.6 });
  const arc = new Mesh(new BufferGeometry(), signal);
  arc.position.z = h + 0.0018;
  const print = new Mesh(
    new PlaneGeometry(0.44, 0.44),
    new MeshStandardMaterial({
      map: fingerprintTexture(),
      color: RING_IDLE.clone(),
      transparent: true,
      depthWrite: false,
      roughness: 0.6,
    }),
  );
  print.position.z = h + 0.0014;
  ring.add(track, arc, print);
  for (const flat of [track, arc, print]) flat.userData.decal = true;

  let shown = -1;
  // Rebuild the band only when the visible step changes.
  const setProgress = (value) => {
    const stepped = Math.round(value * 72) / 72;
    if (stepped === shown) return;
    shown = stepped;
    arc.geometry.dispose();
    const length = Math.max(0.001, stepped * Math.PI * 2);
    arc.geometry = new RingGeometry(inner, outer, Math.max(2, Math.round(stepped * 72)), 1, Math.PI / 2 - length, length);
    arc.visible = stepped > 0;
  };
  return { ring, pad: ring.children[0], signal, print, setProgress };
}

// Paper sheets: thin, slightly curled, leaning against the back panel.
function buildSheets(materials) {
  return [0, 1, 2].map((i) => {
    const w = 1.86 - i * 0.06;
    const h = 1.3;
    const lean = 0.045 + i * 0.012;
    const curl = 0.014;
    const geometry = bend(new BoxGeometry(w, h, 0.008, 12, 14, 1), (x, y) => {
      const u = (y + h / 2) / h;
      const v = (2 * x / w) ** 2;
      return [
        -lean * u * u + curl * v * u,
        (curl * u * 8 * x) / (w * w),
        (-2 * lean * u + curl * v) / h,
      ];
    });
    const sheet = new Mesh(geometry, [
      materials.paper, materials.paper, materials.paper, materials.paper,
      materials.paperFace, materials.paper,
    ]);
    sheet.position.set((i - 1) * 0.05, 0, 0.036 + i * 0.038);
    sheet.userData.index = i;
    return sheet;
  });
}

// Side gussets: a pleated strip on each side between the back panel and
// the flap, so the open folder is not hollow. The pleat depth follows
// the flap angle, as paper of a fixed length would.
function buildGussets(material) {
  const x0 = WIDTH / 2 - 0.035;
  const top = 1.12;
  const bottom = 0.06;
  const strips = 4;
  const stripLength = 0.2; // paper length of one strip at the top edge
  const position = new Float32Array(2 * strips * 6 * 3);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  const mesh = new Mesh(geometry, material);

  // Pleat line between the back edge and the flap edge at height y.
  const pleat = (y, angle, length) => {
    const backY = y;
    const frontY = y * Math.cos(angle);
    const frontZ = DEPTH + y * Math.sin(angle);
    const span = Math.hypot(frontY - backY, frontZ);
    const fold = Math.sqrt(Math.max(0, length * length - (span / strips) ** 2));
    return Array.from({ length: strips + 1 }, (_, k) => ({
      y: backY + (frontY - backY) * (k / strips),
      z: frontZ * (k / strips),
      inward: k % 2 === 1 ? fold : 0,
    }));
  };

  const update = (angle) => {
    const upper = pleat(top, angle, stripLength);
    const lower = pleat(bottom, angle, DEPTH / strips + 0.004);
    let offset = 0;
    for (const side of [-1, 1]) {
      const at = (p) => [side * (x0 - p.inward), p.y, p.z];
      for (let k = 0; k < strips; k += 1) {
        const quad = [at(lower[k]), at(upper[k]), at(upper[k + 1]), at(lower[k + 1])];
        for (const corner of [0, 1, 2, 0, 2, 3]) {
          position.set(quad[corner], offset);
          offset += 3;
        }
      }
    }
    geometry.getAttribute('position').needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  };
  update(0);
  return { mesh, update };
}

// Latch: a strap that comes over the top on a hinge and down the front.
// Built in folder coordinates (closed pose) inside a group that turns
// around the hinge axis.
function buildLatch(materials) {
  const latch = new Group();
  latch.position.copy(HINGE);
  const parts = new Group();
  parts.position.copy(HINGE).negate();
  latch.add(parts);

  // Cap: the bent top part, a J profile extruded across the latch width.
  const proud = 0.004;
  const capBottom = py(308) - 0.1;
  const zFront = LATCH_Z + LATCH_T + proud;
  const zInner = LATCH_Z - proud;
  const R = 0.06;
  const profile = new Shape(); // x = folder z, y = folder y
  profile.moveTo(zFront, capBottom);
  profile.lineTo(zFront, LATCH_TOP - R);
  profile.quadraticCurveTo(zFront, LATCH_TOP, zFront - R, LATCH_TOP);
  profile.lineTo(HINGE.z, LATCH_TOP);
  profile.lineTo(HINGE.z, LATCH_TOP - LATCH_T);
  profile.lineTo(zInner - 0.014, LATCH_TOP - LATCH_T);
  profile.quadraticCurveTo(zInner, LATCH_TOP - LATCH_T, zInner, LATCH_TOP - LATCH_T - 0.014);
  profile.lineTo(zInner, capBottom);
  profile.closePath();
  const capW = LATCH_W + 2 * proud;
  const cap = solid(profile, capW, 0.008);
  cap.rotateY(-Math.PI / 2);
  cap.translate(capW / 2, 0, 0);
  parts.add(new Mesh(cap, materials.latch));

  // Strap with the slot as a real hole. Its top end is hidden in the cap.
  const strapTop = capBottom + 0.05;
  const r = 30 * S;
  const strapShape = roundedRect(
    new Shape(), -LATCH_W / 2, LATCH_BOTTOM, LATCH_W, strapTop - LATCH_BOTTOM, [r, r, 0.012, 0.012],
  );
  const slotW = 56 * S;
  const slotH = 100 * S;
  strapShape.holes.push(roundedRect(new Path(), -slotW / 2, STUD_Y - slotH / 2, slotW, slotH, 18 * S));
  const strap = new Mesh(solid(strapShape, LATCH_T, 0.009), materials.latch);
  strap.position.z = LATCH_Z;
  parts.add(strap);

  // Rivet where the icon shows the hinge pin.
  const rivet = new Mesh(new SphereGeometry(22 * S, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), materials.amberDark);
  rivet.rotation.x = Math.PI / 2;
  rivet.scale.y = 0.32;
  rivet.position.set(0, py(308), zFront - 0.002);
  parts.add(rivet);

  // The latch's own hinge knuckle (the middle one).
  const knuckle = new CylinderGeometry(HINGE_R, HINGE_R, 0.17, 24);
  knuckle.rotateZ(Math.PI / 2);
  latch.add(new Mesh(knuckle, materials.latch));
  return latch;
}

// Fixed half of the hinge on the back panel: leaf, two knuckles and the
// pin, whose ends show as steel dots in the barrel.
function buildHinge(materials) {
  const hinge = new Group();
  hinge.position.copy(HINGE);
  for (const side of [-1, 1]) {
    const knuckle = new CylinderGeometry(HINGE_R, HINGE_R, 0.135, 24);
    knuckle.rotateZ(Math.PI / 2);
    const mesh = new Mesh(knuckle, materials.latch);
    mesh.position.x = side * 0.16;
    hinge.add(mesh);
  }
  const pin = new CylinderGeometry(0.013, 0.013, LATCH_W + 0.006, 12);
  pin.rotateZ(Math.PI / 2);
  hinge.add(new Mesh(pin, materials.steelDark));
  const leaf = new Mesh(new RoundedBoxGeometry(LATCH_W, 0.16, 0.012, 2, 0.005), materials.amberDark);
  leaf.position.set(0, -0.1, 0.014);
  hinge.add(leaf);
  return hinge;
}

export function buildFolder() {
  const materials = makeMaterials();
  const folder = new Group();

  folder.add(backPanel(materials.back));

  const spine = new Mesh(new RoundedBoxGeometry(WIDTH - 0.26, 0.04, DEPTH + 0.02, 3, 0.016), materials.back);
  spine.position.set(0, 0.02, DEPTH / 2);
  folder.add(spine);

  const gussets = buildGussets(materials.gusset);
  folder.add(gussets.mesh);

  // Front panel (flap), hinged at the bottom front edge.
  const flap = new Group();
  flap.position.set(0, 0, DEPTH);
  const frontShape = roundedRect(new Shape(), -WIDTH / 2, 0, WIDTH, FRONT_TOP, 40 * S);
  flap.add(new Mesh(
    slab(outlinePoints(frontShape, 0.08), {
      thickness: PANEL,
      bevel: 0.012,
      centre: new Vector2(0, FRONT_TOP / 2),
      bow: frontBow,
    }),
    materials.front,
  ));

  // Everything mounted on the middle of the flap sits on the bowed surface.
  const surfaceZ = PANEL + BOW_FRONT;
  const staple = buildStaple(materials);
  staple.position.set(0, STUD_Y, surfaceZ - 0.002);
  flap.add(staple);

  const lock = buildPadlock(materials);
  lock.padlock.position.set(0, STUD_Y, surfaceZ + SHACKLE_Z);
  flap.add(lock.padlock);

  const plate = buildPlate(materials);
  plate.position.set(0, 0.29, surfaceZ - 0.006);
  flap.add(plate);

  const touchId = buildTouchId(materials);
  const [ringLift, ringSlope] = frontBow(RING_X);
  touchId.ring.position.set(RING_X, RING_Y, PANEL + ringLift - 0.003);
  touchId.ring.rotation.y = -Math.atan(ringSlope);
  flap.add(touchId.ring);
  folder.add(flap);

  const sheets = buildSheets(materials);
  folder.add(...sheets);

  const latch = buildLatch(materials);
  folder.add(latch, buildHinge(materials));

  folder.traverse((object) => {
    if (!object.isMesh) return;
    // Flat decals (text, glyph, bands) only receive.
    object.castShadow = !object.userData.decal;
    object.receiveShadow = true;
  });

  return { folder, flap, latch, sheets, gussets, lock, plate, touchId };
}
