import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Custom building models.
 *
 * The game ships with a procedural castle, but a real model is better if you
 * have one. Drop a GLB at `packages/client/public/models/castle.glb` and it
 * replaces the procedural castle on the next load — nothing else to change.
 * If the file is missing, is not a GLB, or fails to parse, the procedural castle
 * stays and the console says why. A bad export can never break the game.
 *
 * Two reasons this is a runtime load and not a build step: the artist workflow
 * is "export, drop in, refresh", and users who never add a model never download
 * the loader (it is a dynamic import).
 */

/**
 * Relative on purpose: resolved against the page, so the game works at the site
 * root, under a sub-path, and inside the Worker's static assets without config.
 * Nothing here touches `document`, so the module also loads under Node tests.
 */
export const BUILDING_MODEL_URL = 'models/castle.glb';

/**
 * Per-side models take precedence: `castle-a.glb` for the amber side,
 * `castle-b.glb` for the blue one. A single `castle.glb` replaces both.
 */
export const SIDE_MODEL_URLS: readonly [string, string] = [
  'models/castle-a.glb',
  'models/castle-b.glb',
];

/**
 * The fleet's ships, supplied as models: one per side, in seat order.
 *
 * A missing file is not an error — the procedural hull in `render/ship.ts` stands in, so a
 * fleet can lose its detail but never its units.
 */
export const SHIP_MODEL_URLS: readonly [string, string] = [
  'models/ship-white.glb',
  'models/ship-black.glb',
];

/**
 * The university: a wide campus building, supplied as a model. 18 x 13 units across and
 * 6.87 tall, vertex colours, 1 472 triangles.
 */
export const UNIVERSITY_MODEL_URL = 'models/university.glb';

/**
 * Fit the campus to one cell **by its footprint**, not by its height: a building three times
 * wider than it is tall, squeezed into the unit box the castles use, becomes a tower block
 * that looks nothing like the file. Fit the footprint and the height follows — 0.38 of a
 * cell of roof, which is what a campus looks like from above.
 */
export function normalizeUniversity(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) return geometry;

  const size = new THREE.Vector3();
  box.getSize(size);
  const widest = Math.max(size.x, size.z);
  const scale = widest > 1e-6 ? 1 / widest : 1;
  const centre = new THREE.Vector3();
  box.getCenter(centre);

  geometry.translate(-centre.x, -box.min.y, -centre.z);
  geometry.scale(scale, scale, scale);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** The length both hulls are fitted to, in cells. */
export const SHIP_MODEL_LENGTH = 1.4;

/** How much of a supplied hull sits under the sea, in cells. */
export const SHIP_MODEL_DRAFT = 0.06;

/**
 * Fit a supplied ship to the board.
 *
 * Both files are authored the same way: length on **z** (11.57), bowsprit at +z — a
 * 0.21-wide spike is the giveaway — and the keel 0.34 units above their own origin. The
 * game assumes a hull with its length on +x and its waterline near zero, so this turns it a
 * quarter turn, scales the length to `SHIP_MODEL_LENGTH`, centres the footprint and sinks
 * the keel `SHIP_MODEL_DRAFT` below the sea plane.
 *
 * Each arrives as 153 meshes with material colours and no normals; the merge paints every
 * mesh from its material and the sanitiser recomputes the normals, so nothing here has to
 * care about either.
 */
export function normalizeShipModel(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.rotateY(Math.PI / 2);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) return geometry;

  const size = new THREE.Vector3();
  box.getSize(size);
  const scale = size.x > 1e-6 ? SHIP_MODEL_LENGTH / size.x : 1;
  const center = new THREE.Vector3();
  box.getCenter(center);

  geometry.translate(-center.x, -box.min.y, -center.z);
  geometry.scale(scale, scale, scale);
  geometry.translate(0, -SHIP_MODEL_DRAFT, 0);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Used for meshes that carry no material colour of their own. */
const DEFAULT_HEX = '#cfc7b4';

const scratch = new THREE.Color();

/**
 * Keep only what the instanced material reads, and give every mesh a vertex
 * colour. Models exported from Blender arrive with uv, tangents and sometimes
 * skin weights; merging geometries with mismatched attributes throws.
 */
function flatten(geometry: THREE.BufferGeometry, materialHex: string | null): THREE.BufferGeometry {
  // Clean first, paint second: a dropped face must not leave its colour behind, and the
  // normals the sanitiser computes are the ones that survive to the GPU.
  const out = sanitiseGeometry(geometry);
  if (!out.getAttribute('color')) {
    scratch.set(materialHex ?? DEFAULT_HEX);
    const count = out.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = scratch.r;
      colors[i * 3 + 1] = scratch.g;
      colors[i * 3 + 2] = scratch.b;
    }
    out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
  return out;
}

function materialHex(mesh: THREE.Mesh): string | null {
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const color = (material as THREE.MeshStandardMaterial | undefined)?.color;
  return color ? `#${color.getHexString()}` : null;
}

/**
 * Drop the triangles no renderer can survive.
 *
 * A model can arrive with degenerate faces — two vertices in the same place, a zero-length
 * edge. Their face normal is `0/0`, `computeVertexNormals` writes NaN into the normal
 * buffer, and NaN in a fragment is not a wrong colour: it is a colour that propagates. With
 * the glow pass always on, one NaN pixel is blurred across the whole HDR buffer and the
 * screen goes black with nothing in the console. That is not a hypothetical: a supplied
 * ship had ten such faces and 63 NaN normals.
 *
 * So every mesh is filtered here — non-finite positions and zero-area triangles are
 * dropped, colours are clamped, normals are recomputed for what is left — and a broken
 * model loses a few faces instead of the whole picture.
 */
export function sanitiseGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const flat = source.index ? source.toNonIndexed() : source;
  const position = flat.getAttribute('position');
  const colors = flat.getAttribute('color');
  if (!position) return new THREE.BufferGeometry();

  const keep: number[] = [];
  const at = (vertex: number, axis: number): number =>
    axis === 0 ? position.getX(vertex) : axis === 1 ? position.getY(vertex) : position.getZ(vertex);
  const finite = (vertex: number): boolean =>
    Number.isFinite(at(vertex, 0)) &&
    Number.isFinite(at(vertex, 1)) &&
    Number.isFinite(at(vertex, 2));

  for (let i = 0; i + 2 < position.count; i += 3) {
    if (!finite(i) || !finite(i + 1) || !finite(i + 2)) continue;
    // |AB x AC| is twice the area: zero means the face has no plane to be lit by.
    const ux = at(i + 1, 0) - at(i, 0);
    const uy = at(i + 1, 1) - at(i, 1);
    const uz = at(i + 1, 2) - at(i, 2);
    const vx = at(i + 2, 0) - at(i, 0);
    const vy = at(i + 2, 1) - at(i, 1);
    const vz = at(i + 2, 2) - at(i, 2);
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)) continue;
    if (Math.hypot(nx, ny, nz) < 1e-9) continue;
    keep.push(i, i + 1, i + 2);
  }

  const out = new THREE.BufferGeometry();
  const positions = new Float32Array(keep.length * 3);
  keep.forEach((vertex, index) => {
    positions[index * 3] = at(vertex, 0);
    positions[index * 3 + 1] = at(vertex, 1);
    positions[index * 3 + 2] = at(vertex, 2);
  });
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  if (colors) {
    const painted = new Float32Array(keep.length * 3);
    keep.forEach((vertex, index) => {
      for (let axis = 0; axis < 3; axis++) {
        const value =
          axis === 0 ? colors.getX(vertex) : axis === 1 ? colors.getY(vertex) : colors.getZ(vertex);
        painted[index * 3 + axis] = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
      }
    });
    out.setAttribute('color', new THREE.BufferAttribute(painted, 3));
  }

  out.computeVertexNormals();
  return out;
}

/**
 * Flatten a loaded scene into one geometry, in world space. One geometry is what
 * lets eight hundred castles stay a single instanced draw call.
 */
export function mergeObject(root: THREE.Object3D): THREE.BufferGeometry | null {
  root.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];

  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const part = flatten(mesh.geometry, materialHex(mesh));
    part.applyMatrix4(mesh.matrixWorld);
    parts.push(part);
  });

  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  return merged;
}

/**
 * Fit the model into the unit box the instancing contract expects: base at
 * y = 0, centred on x/z, one unit tall, one unit across.
 *
 * Height and footprint are fitted *independently* on purpose. The game places a
 * building 0.66 cells wide and up to 1.3 units tall, which is a 1 : 2 slot; a
 * model fitted by its longest side would come out at a third of the cell — a
 * needle next to the procedural castles. Filling both axes means every building
 * occupies the same footprint, and a model authored around 2 : 1 (tall : wide)
 * keeps its proportions almost exactly.
 */
export function normalizeToUnitBox(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) return geometry;

  const size = new THREE.Vector3();
  box.getSize(size);
  const widest = Math.max(size.x, size.z);
  const scaleY = size.y > 1e-6 ? 1 / size.y : 1;
  const scaleXZ = widest > 1e-6 ? 1 / widest : 1;

  const center = new THREE.Vector3();
  box.getCenter(center);
  geometry.translate(-center.x, -box.min.y, -center.z);
  geometry.scale(scaleXZ, scaleY, scaleXZ);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Both sides at once. A side without its own file falls back to the shared
 * `castle.glb`, and a side with neither keeps the procedural castle.
 */
export async function loadSideModels(): Promise<
  [THREE.BufferGeometry | null, THREE.BufferGeometry | null]
> {
  const [a, b] = await Promise.all([
    loadBuildingModel(SIDE_MODEL_URLS[0]),
    loadBuildingModel(SIDE_MODEL_URLS[1]),
  ]);
  if (a && b) return [a, b];
  const shared = await loadBuildingModel(BUILDING_MODEL_URL);
  return [a ?? shared, b ?? shared];
}

/**
 * The merged model, before any fitting: the caller decides what to do with it.
 *
 * Only the castles are loaded now. The dock and the ship are built in code, so their
 * proportions are theirs to keep and this file has nothing to fit them to.
 */
export async function loadRawModel(url: string): Promise<THREE.BufferGeometry | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const data = await response.arrayBuffer();
    // Imported only once a model actually exists, so it is not in the main bundle.
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().parseAsync(data, '');
    return mergeObject(gltf.scene);
  } catch (error) {
    console.warn('[eurasia] custom model ignored:', error);
    return null;
  }
}

/** Returns null when there is no model at `url` — the caller keeps its fallback. */
export async function loadBuildingModel(url: string): Promise<THREE.BufferGeometry | null> {
  const merged = await loadRawModel(url);
  return merged ? normalizeToUnitBox(merged) : null;
}
