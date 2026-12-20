// Geometry helpers for the folder model: rounded outlines, bevelled solids
// and a slab builder for the thin, slightly bowed cardboard panels.
import {
  BufferAttribute,
  BufferGeometry,
  Curve,
  ExtrudeGeometry,
  Vector2,
  Vector3,
} from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

// Rounded rectangle; `r` is one radius or [bottomLeft, bottomRight, topRight, topLeft].
export function roundedRect(target, x, y, w, h, r) {
  const [bl, br, tr, tl] = Array.isArray(r) ? r : [r, r, r, r];
  target.moveTo(x + bl, y);
  target.lineTo(x + w - br, y);
  target.quadraticCurveTo(x + w, y, x + w, y + br);
  target.lineTo(x + w, y + h - tr);
  target.quadraticCurveTo(x + w, y + h, x + w - tr, y + h);
  target.lineTo(x + tl, y + h);
  target.quadraticCurveTo(x, y + h, x, y + h - tl);
  target.lineTo(x, y + bl);
  target.quadraticCurveTo(x, y, x + bl, y);
  return target;
}

// Bevelled extrusion with smooth shading across the bevel. The outline
// keeps its drawn size and the result spans z in [0, thickness].
export function solid(shape, thickness, bevel, { bevelSegments = 4, curveSegments = 10 } = {}) {
  const geometry = new ExtrudeGeometry(shape, {
    depth: thickness - 2 * bevel,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments,
    curveSegments,
  });
  geometry.translate(0, 0, bevel);
  // Smooth across the bevel, but keep the two caps exactly flat: their
  // large triangles would otherwise show the blended edge normals as fans.
  toCreasedNormals(geometry, Math.PI / 5);
  const caps = geometry.groups[0];
  const normal = geometry.getAttribute('normal');
  for (let i = caps.start; i < caps.start + caps.count; i += 1) {
    normal.setXYZ(i, 0, 0, Math.sign(normal.getZ(i)));
  }
  geometry.clearGroups();
  return geometry;
}

// Closed outline of a shape as a list of points with no segment longer
// than `maxStep`, so a bowed panel keeps a curved silhouette.
export function outlinePoints(shape, maxStep) {
  const raw = shape.getPoints(8);
  if (raw[0].distanceTo(raw[raw.length - 1]) < 1e-6) raw.pop();
  const points = [];
  for (let i = 0; i < raw.length; i += 1) {
    const a = raw[i];
    const b = raw[(i + 1) % raw.length];
    const length = a.distanceTo(b);
    if (length < 1e-6) continue;
    const pieces = Math.max(1, Math.ceil(length / maxStep));
    for (let k = 0; k < pieces; k += 1) points.push(a.clone().lerp(b, k / pieces));
  }
  return points;
}

// Thin panel from a counter-clockwise outline: flat caps, rounded edges
// and an optional bow. `bow(x)` returns [offset, slope] and is added to z,
// which bends the panel around the vertical axis. The outline has to be
// star-shaped as seen from `centre` (the caps are fans).
export function slab(points, { thickness, bevel, steps = 4, centre, bow = null, uvScale = 1 }) {
  const count = points.length;
  // Outward vertex normals with a mitre so the inset keeps its distance.
  const normals = points.map((p, i) => {
    const prev = points[(i + count - 1) % count];
    const next = points[(i + 1) % count];
    const inDir = p.clone().sub(prev).normalize();
    const outDir = next.clone().sub(p).normalize();
    const n = new Vector2(inDir.y + outDir.y, -(inDir.x + outDir.x)).normalize();
    const cosHalf = Math.max(0.5, n.x * inDir.y - n.y * inDir.x);
    return n.multiplyScalar(1 / cosHalf);
  });

  const rings = [];
  for (let side = 0; side < 2; side += 1) {
    for (let k = 0; k <= steps; k += 1) {
      const a = ((side === 0 ? k : steps - k) / steps) * (Math.PI / 2);
      const depth = bevel * (1 - Math.cos(a));
      rings.push({
        inset: bevel * (1 - Math.sin(a)),
        z: side === 0 ? thickness - depth : depth,
        nOut: Math.sin(a),
        nZ: side === 0 ? Math.cos(a) : -Math.cos(a),
      });
    }
  }

  const vertexCount = rings.length * count + 2;
  const position = new Float32Array(vertexCount * 3);
  const normal = new Float32Array(vertexCount * 3);
  const uv = new Float32Array(vertexCount * 2);
  const put = (index, x, y, z, nx, ny, nz) => {
    const [dz, slope] = bow ? bow(x) : [0, 0];
    // Shear z by the bow and tilt the normal to match.
    const tx = nx - slope * nz;
    const length = Math.hypot(tx, ny, nz);
    position.set([x, y, z + dz], index * 3);
    normal.set([tx / length, ny / length, nz / length], index * 3);
    uv.set([x * uvScale, y * uvScale], index * 2);
  };

  rings.forEach((ring, r) => {
    for (let i = 0; i < count; i += 1) {
      const p = points[i];
      const n = normals[i];
      const unit = Math.hypot(n.x, n.y);
      put(
        r * count + i,
        p.x - n.x * ring.inset,
        p.y - n.y * ring.inset,
        ring.z,
        (n.x / unit) * ring.nOut,
        (n.y / unit) * ring.nOut,
        ring.nZ,
      );
    }
  });
  const front = rings.length * count;
  const back = front + 1;
  put(front, centre.x, centre.y, thickness, 0, 0, 1);
  put(back, centre.x, centre.y, 0, 0, 0, -1);

  const index = [];
  const last = rings.length - 1;
  for (let i = 0; i < count; i += 1) {
    const j = (i + 1) % count;
    index.push(front, i, j);
    index.push(back, last * count + j, last * count + i);
    for (let r = 0; r < last; r += 1) {
      const a = r * count + i;
      const b = r * count + j;
      const c = (r + 1) * count + j;
      const d = (r + 1) * count + i;
      index.push(a, d, b, b, d, c);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}

// Apply a z offset that depends on one coordinate to an existing geometry
// (used to bend the paper sheets). `fn(x, y)` returns [offset, slopeX, slopeY].
export function bend(geometry, fn) {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const n = new Vector3();
  for (let i = 0; i < position.count; i += 1) {
    const [dz, sx, sy] = fn(position.getX(i), position.getY(i));
    position.setZ(i, position.getZ(i) + dz);
    const nz = normal.getZ(i);
    n.set(normal.getX(i) - sx * nz, normal.getY(i) - sy * nz, nz).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geometry;
}

// U-shaped path for round bar parts (shackle, staple): a leg of length
// `legA`, a half circle of radius `radius`, a leg of length `legB`. The
// arc centre is the origin, the legs point to -y, the path lies in the XY plane.
export class UCurve extends Curve {
  constructor(radius, legA, legB) {
    super();
    this.radius = radius;
    this.legA = legA;
    this.legB = legB;
  }

  getPoint(t, target = new Vector3()) {
    const arc = Math.PI * this.radius;
    const s = t * (this.legA + arc + this.legB);
    if (s < this.legA) return target.set(-this.radius, s - this.legA, 0);
    if (s > this.legA + arc) return target.set(this.radius, -(s - this.legA - arc), 0);
    const a = Math.PI - (s - this.legA) / this.radius;
    return target.set(Math.cos(a) * this.radius, Math.sin(a) * this.radius, 0);
  }
}
