// The campus is a real file, so this test reads it from disk the way the browser does:
// through the loader's merge, then the footprint fit the scene applies.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { UNIVERSITY_MODEL_URL, mergeObject, normalizeUniversity } from './model';

const buffer = readFileSync(new URL('../../public/models/university.glb', import.meta.url));
const bytes = new Uint8Array(buffer);
const gltf = await new GLTFLoader().parseAsync(bytes.slice().buffer as ArrayBuffer, '');
const merged = mergeObject(gltf.scene) as THREE.BufferGeometry;
const campus = normalizeUniversity(merged.clone());
campus.computeBoundingBox();
const bounds = campus.boundingBox as THREE.Box3;
const size = new THREE.Vector3();
bounds.getSize(size);

describe('university model', () => {
  it('is on disk as a self-contained GLB', () => {
    expect(UNIVERSITY_MODEL_URL).toBe('models/university.glb');
    expect(buffer.subarray(0, 4).toString('ascii')).toBe('glTF');
    expect(buffer.byteLength).toBeGreaterThan(10_000);
  });

  it('fits one cell by its footprint and keeps its shape', () => {
    // Authored 18 x 13 across and 6.87 tall: fitted by the footprint it stays a wide, low
    // campus (0.72 deep, 0.38 tall) instead of the tower block a unit-box fit would make.
    expect(Math.max(size.x, size.z)).toBeCloseTo(1, 2);
    expect(size.z).toBeGreaterThan(0.6);
    expect(size.y).toBeGreaterThan(0.3);
    expect(size.y).toBeLessThan(0.5);
  });

  it('stands on the ground and paints its own walls', () => {
    expect(bounds.min.y).toBeCloseTo(0, 2);
    const colour = campus.getAttribute('color');
    expect(colour).toBeDefined();
    expect(colour.count).toBe(campus.getAttribute('position').count);
    let bad = 0;
    for (const name of ['position', 'normal', 'color']) {
      const attribute = campus.getAttribute(name);
      for (let i = 0; i < attribute.array.length; i++) {
        if (!Number.isFinite(attribute.array[i])) bad++;
      }
    }
    expect(bad).toBe(0);
  });

  it('is a light mesh: a few thousand triangles', () => {
    const position = merged.getAttribute('position');
    const triangles = (merged.index ? merged.index.count : position.count) / 3;
    expect(triangles).toBeGreaterThan(500);
    expect(triangles).toBeLessThan(4000);
  });
});
