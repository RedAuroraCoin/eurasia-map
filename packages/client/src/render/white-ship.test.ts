// The supplied white ship is a real file, so this test reads it from disk the way the
// browser fetches it: through the loader's merge, then the fit the scene applies.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import {
  SHIP_WHITE_MODEL_URL,
  WHITE_SHIP_DRAFT,
  WHITE_SHIP_LENGTH,
  mergeObject,
  normalizeWhiteShip,
} from './model';
import { SHIP_LENGTH } from './ship';

const file = new URL('../../public/models/ship-white.glb', import.meta.url);
const buffer = readFileSync(file);
const bytes = new Uint8Array(buffer);
const gltf = await new GLTFLoader().parseAsync(bytes.slice().buffer as ArrayBuffer, '');
const merged = mergeObject(gltf.scene) as THREE.BufferGeometry;
const ship = normalizeWhiteShip(merged.clone());
ship.computeBoundingBox();
const bounds = ship.boundingBox as THREE.Box3;
const size = new THREE.Vector3();
bounds.getSize(size);

const position = ship.getAttribute('position');
/** How wide the hull is in the last slice along +x — the bowsprit is a spike. */
const zSpanNear = (fraction: number, fromBow: boolean): number => {
  const edge = fromBow
    ? bounds.max.x - (bounds.max.x - bounds.min.x) * fraction
    : bounds.min.x + (bounds.max.x - bounds.min.x) * fraction;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const inside = fromBow ? x >= edge : x <= edge;
    if (!inside) continue;
    min = Math.min(min, position.getZ(i));
    max = Math.max(max, position.getZ(i));
  }
  return max - min;
};

describe('white ship model', () => {
  it('is on disk as a self-contained GLB', () => {
    expect(SHIP_WHITE_MODEL_URL).toBe('models/ship-white.glb');
    expect(buffer.subarray(0, 4).toString('ascii')).toBe('glTF');
    expect(buffer.byteLength).toBeGreaterThan(10_000);
  });

  it('arrives as one painted geometry with nothing broken in it', () => {
    expect(ship.getAttribute('color')).toBeDefined();
    expect(ship.getAttribute('color').count).toBe(position.count);
    for (const name of ['position', 'normal', 'color']) {
      const attribute = ship.getAttribute(name);
      expect(attribute, name).toBeDefined();
      for (let i = 0; i < attribute.array.length; i++) {
        expect(Number.isFinite(attribute.array[i]), `${name}[${i}]`).toBe(true);
      }
    }
  });

  it('is fitted to the length a ship occupies', () => {
    expect(size.x).toBeCloseTo(WHITE_SHIP_LENGTH, 1);
    expect(size.x).toBeCloseTo(SHIP_LENGTH, 1);
  });

  it('sits in the water, keel first', () => {
    // The file has its keel 0.34 units above its own origin, so the fit has to seat it.
    expect(bounds.min.y).toBeCloseTo(-WHITE_SHIP_DRAFT, 2);
    // Tall — it is a ship under sail — but not a tower.
    expect(size.y).toBeGreaterThan(0.9);
    expect(size.y).toBeLessThan(1.4);
    // The beam stays inside a cell, so two hulls side by side do not merge.
    expect(size.z).toBeLessThan(0.6);
  });

  it('points its bow along +x', () => {
    // The file is authored along z with the bowsprit at +z; the fit turns it a quarter turn.
    // The bow end is a spike, the stern is a transom: the widths cannot be similar.
    const bow = zSpanNear(0.08, true);
    const stern = zSpanNear(0.08, false);
    expect(bow).toBeLessThan(stern / 2);
  });

  it('keeps its own palette', () => {
    const colour = ship.getAttribute('color');
    const seen = new Set<string>();
    for (let i = 0; i < colour.count; i += 5) {
      seen.add(`${colour.getX(i).toFixed(2)}/${colour.getY(i).toFixed(2)}`);
    }
    // Twelve material colours in the file, so a handful survive the merge.
    expect(seen.size).toBeGreaterThan(3);
  });

  it('is a light mesh: a few thousand triangles', () => {
    const triangles =
      (merged.index ? merged.index.count : merged.getAttribute('position').count) / 3;
    expect(triangles).toBeGreaterThan(1000);
    expect(triangles).toBeLessThan(8000);
  });
});
