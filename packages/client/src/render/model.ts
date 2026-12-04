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
 * The dock: a Quaternius harbour (CC0) from the Ultimate Fantasy RTS pack, converted
 * to GLB. Optional like the castles — without it the procedural plank deck stands in.
 */
export const DOCK_MODEL_URL = 'models/dock.glb';

/** The ship, on trial: a tall galleon from the same pack, moored like a pier. */
export const SHIP_MODEL_URL = 'models/ship.glb';

/**
 * A ship is fitted by its length, like the pier: 1.9 cells covers the land and water
 * halves. Its masts are as tall as its hull is long — that is the model, not a mistake.
 */
export const SHIP_LENGTH = 1.9;

/**
 * How much of the hull is under the water, as a fraction of the model's height. A ship
 * drawn sitting on top of the sea reads as a toy; a ship with its waterline below the
 * surface reads as afloat.
 */
export const SHIP_DRAFT = 0.16;

/**
 * A pier spans two cells — the land half and the water half — so its long axis is
 * fitted to 1.9 cells: the two centres are one cell apart, and the model has to cover
 * both halves without spilling into a third.
 */
export const DOCK_LENGTH = 1.9;

/** Where the deck sits in the model's own height: the pilings below, the buildings above. */
export const DOCK_DECK_FRACTION = 0.42;

/** Used for meshes that carry no material colour of their own. */
const DEFAULT_HEX = '#cfc7b4';

const scratch = new THREE.Color();

/**
 * Keep only what the instanced material reads, and give every mesh a vertex
 * colour. Models exported from Blender arrive with uv, tangents and sometimes
 * skin weights; merging geometries with mismatched attributes throws.
 */
function flatten(geometry: THREE.BufferGeometry, materialHex: string | null): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', geometry.getAttribute('position'));

  const normal = geometry.getAttribute('normal');
  if (normal) out.setAttribute('normal', normal);

  const color = geometry.getAttribute('color');
  if (color) {
    out.setAttribute('color', color);
  } else {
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

  if (!out.getAttribute('normal')) out.computeVertexNormals();
  return out;
}

function materialHex(mesh: THREE.Mesh): string | null {
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const color = (material as THREE.MeshStandardMaterial | undefined)?.color;
  return color ? `#${color.getHexString()}` : null;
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
    const flat = flatten(mesh.geometry, materialHex(mesh));
    const part = flat.index ? flat.toNonIndexed() : flat;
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
 * A dock keeps its own proportions: the building fit makes everything one unit tall,
 * which turns a pier into a fence post. The footprint is fitted instead, and the
 * height follows from the model.
 */
export function normalizeDock(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  return normalizeFootprint(geometry, DOCK_LENGTH);
}

/** Fit the footprint — the widest of x and z — to `length`, and stand the model on 0. */
function normalizeFootprint(geometry: THREE.BufferGeometry, length: number): THREE.BufferGeometry {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) return geometry;

  const size = new THREE.Vector3();
  box.getSize(size);
  const widest = Math.max(size.x, size.z);
  const scale = widest > 1e-6 ? length / widest : 1;
  const center = new THREE.Vector3();
  box.getCenter(center);
  geometry.translate(-center.x, -box.min.y, -center.z);
  geometry.scale(scale, scale, scale);
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * The ship: its long axis is z in the file, while every placement here assumes x, so it
 * is turned once at load and then fitted like the pier.
 */
export function normalizeShip(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.rotateY(Math.PI / 2);
  return normalizeFootprint(geometry, SHIP_LENGTH);
}

/** The merged model, before any fitting: the caller decides what to do with it. */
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
