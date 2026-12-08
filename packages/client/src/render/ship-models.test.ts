// The two supplied ships are real files, so this test reads them from disk the way the
// browser fetches them: through the loader's merge, then the fit the scene applies.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import {
  SHIP_MODEL_DRAFT,
  SHIP_MODEL_LENGTH,
  SHIP_MODEL_URLS,
  mergeObject,
  normalizeShipModel,
} from './model';
import { SHIP_LENGTH } from './ship';

interface Loaded {
  raw: THREE.BufferGeometry;
  ship: THREE.BufferGeometry;
  bounds: THREE.Box3;
  size: THREE.Vector3;
  made: Uint8Array;
}

const load = async (url: string): Promise<Loaded> => {
  const buffer = readFileSync(new URL(`../../public/${url}`, import.meta.url));
  const bytes = new Uint8Array(buffer);
  const gltf = await new GLTFLoader().parseAsync(bytes.slice().buffer as ArrayBuffer, '');
  const raw = mergeObject(gltf.scene) as THREE.BufferGeometry;
  const ship = normalizeShipModel(raw.clone());
  ship.computeBoundingBox();
  const bounds = ship.boundingBox as THREE.Box3;
  const size = new THREE.Vector3();
  bounds.getSize(size);
  return { raw, ship, bounds, size, made: bytes };
};

/** Mean linear luminance of a geometry's vertex colours. */
const luminance = (geometry: THREE.BufferGeometry): number => {
  const colour = geometry.getAttribute('color');
  let sum = 0;
  for (let i = 0; i < colour.count; i++) {
    sum += 0.2126 * colour.getX(i) + 0.7152 * colour.getY(i) + 0.0722 * colour.getZ(i);
  }
  return sum / colour.count;
};

const SIDES = [0, 1] as const;
const ships = await Promise.all(SHIP_MODEL_URLS.map(load));

describe.each(SIDES.map((side) => [side, ships[side]!] as const))(
  'supplied ship (side %i)',
  (side, ship) => {
    const { raw, size, bounds, made } = ship;

    it('is on disk as a self-contained GLB', () => {
      expect(SHIP_MODEL_URLS[side]).toMatch(/^models\/ship-(white|black)\.glb$/);
      expect(new TextDecoder().decode(made.subarray(0, 4))).toBe('glTF');
      expect(made.byteLength).toBeGreaterThan(10_000);
    });

    it('arrives as one painted geometry with nothing broken in it', () => {
      const position = ship.ship.getAttribute('position');
      expect(ship.ship.getAttribute('color')).toBeDefined();
      expect(ship.ship.getAttribute('color').count).toBe(position.count);
      for (const name of ['position', 'normal', 'color']) {
        const attribute = ship.ship.getAttribute(name);
        expect(attribute, name).toBeDefined();
        for (let i = 0; i < attribute.array.length; i++) {
          expect(Number.isFinite(attribute.array[i]), `${name}[${i}]`).toBe(true);
        }
      }
    });

    it('is fitted to the length a ship occupies', () => {
      expect(size.x).toBeCloseTo(SHIP_MODEL_LENGTH, 1);
      expect(size.x).toBeCloseTo(SHIP_LENGTH, 1);
    });

    it('sits in the water, keel first', () => {
      expect(bounds.min.y).toBeCloseTo(-SHIP_MODEL_DRAFT, 2);
      expect(size.y).toBeGreaterThan(0.9);
      expect(size.y).toBeLessThan(1.4);
      expect(size.z).toBeLessThan(0.6);
    });

    it('stays a few thousand triangles', () => {
      const position = raw.getAttribute('position');
      const triangles = (raw.index ? raw.index.count : position.count) / 3;
      expect(triangles).toBeGreaterThan(1000);
      expect(triangles).toBeLessThan(8000);
    });
  },
);

describe('the two fleets', () => {
  const white = ships[0]!;
  const black = ships[1]!;

  it('are one white ship and one black one, not two copies of the same paint', () => {
    // Linear luminance of the whole hull: 0.65 against 0.46, and the dominant cluster is
    // 0.72 against 0.33. At cell scale the fleets have to separate by brightness.
    const pale = luminance(white.ship);
    const dark = luminance(black.ship);
    expect(pale).toBeGreaterThan(dark);
    expect(pale - dark).toBeGreaterThan(0.1);
  });

  it('point their bows along +x', () => {
    // Both files are authored along z with the bowsprit at +z: the bow end is a spike, the
    // stern is a transom, so the widths at the two ends cannot be similar.
    for (const ship of [white, black]) {
      const span = (fromBow: boolean): number => {
        const position = ship.ship.getAttribute('position');
        const width = ship.bounds.max.x - ship.bounds.min.x;
        const edge = fromBow ? ship.bounds.max.x - width * 0.08 : ship.bounds.min.x + width * 0.08;
        let min = Infinity;
        let max = -Infinity;
        for (let i = 0; i < position.count; i++) {
          const x = position.getX(i);
          if (fromBow ? x < edge : x > edge) continue;
          min = Math.min(min, position.getZ(i));
          max = Math.max(max, position.getZ(i));
        }
        return max - min;
      };
      expect(span(true)).toBeLessThan(span(false) / 2);
    }
  });

  it('are fitted the same way, so the fleets look like one fleet', () => {
    expect(white.size.x).toBeCloseTo(black.size.x, 3);
    expect(white.size.y).toBeCloseTo(black.size.y, 3);
    expect(white.size.z).toBeCloseTo(black.size.z, 3);
  });
});
