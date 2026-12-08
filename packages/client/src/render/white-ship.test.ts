// The white ship is a real file, so this test reads it from disk the way the browser
// fetches it: through the loader's merge, then the fit the scene applies.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { WHITE_SHIP_LENGTH, mergeObject, normalizeWhiteShip } from './model';
import { SHIP_LENGTH } from './ship';

const file = new URL('../../public/models/ship-white.glb', import.meta.url);
const buffer = readFileSync(file);
const bytes = new Uint8Array(buffer);
const gltf = await new GLTFLoader().parseAsync(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  '',
);
const merged = mergeObject(gltf.scene) as THREE.BufferGeometry;
const ship = normalizeWhiteShip(merged);
ship.computeBoundingBox();
const bounds = ship.boundingBox as THREE.Box3;
const size = new THREE.Vector3();
bounds.getSize(size);

describe('white ship model', () => {
  it('is on disk as a GLB', () => {
    expect(buffer.byteLength).toBeGreaterThan(10_000);
    // Either end of a GLB is a magic number: "glTF".
    expect(buffer.subarray(0, 4).toString('ascii')).toBe('glTF');
  });

  it('arrives as one geometry with vertex colours', () => {
    const position = ship.getAttribute('position');
    expect(position.count).toBeGreaterThan(0);
    // The material in the file is plain white, so the colours have to be on the vertices
    // or the whole ship would be a white silhouette.
    expect(ship.getAttribute('color')).toBeDefined();
    expect(ship.getAttribute('color').count).toBe(position.count);
  });

  it('is fitted to the length a ship occupies', () => {
    expect(size.x).toBeCloseTo(WHITE_SHIP_LENGTH, 1);
    // Half again the old galleon, and the same length as the black fleet's hull, so the
    // two fleets are not visibly different sizes.
    expect(size.x).toBeGreaterThan(1.2);
    expect(size.x).toBeCloseTo(SHIP_LENGTH, 1);
  });

  it('keeps the artist waterline: the keel is under the sea, the rest above', () => {
    // The file is authored with y = 0 at the waterline, so the fit only scales and centres.
    expect(bounds.min.y).toBeLessThan(0);
    expect(bounds.min.y).toBeGreaterThan(-0.3);
    expect(bounds.max.y).toBeGreaterThan(0.55);
    expect(bounds.max.y).toBeLessThan(1.1);
  });

  it('is white', () => {
    const colour = ship.getAttribute('color');
    let sum = 0;
    for (let i = 0; i < colour.count; i++) {
      sum += 0.2126 * colour.getX(i) + 0.7152 * colour.getY(i) + 0.0722 * colour.getZ(i);
    }
    // Linear luminance of the whole model: ivory and cream, not a tinted hull.
    expect(sum / colour.count).toBeGreaterThan(0.5);
  });

  it('is a light mesh: under a thousand triangles', () => {
    const position = ship.getAttribute('position');
    const triangles = (ship.index ? ship.index.count : position.count) / 3;
    expect(triangles).toBeGreaterThan(100);
    expect(triangles).toBeLessThan(1000);
  });
});
