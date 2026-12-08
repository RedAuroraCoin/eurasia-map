#!/usr/bin/env node
/**
 * Check a model against docs/MODEL-SPEC.md before it ships.
 *
 *   node tools/check-model.mjs packages/client/public/models/castle-a.glb
 *   node tools/check-model.mjs models/*.glb      # several at once
 *
 * It loads the file the way the client does — GLTFLoader, every mesh merged into one
 * geometry, colours read from vertices or the material — and reports what would arrive on
 * the board. Exit code is 1 if anything would break.
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Budgets are set around the two castles that ship today (146 KB, 1 545 triangles), so the
 * reference models pass cleanly and anything twice their weight gets a warning rather than
 * a lecture. The hard limits are what a phone can still draw eight hundred times.
 */
const BUDGET = {
  bytes: 500 * 1024,
  bytesWarn: 200 * 1024,
  triangles: 8000,
  trianglesWarn: 3000,
  meshes: 32,
  materials: 8,
};

const lines = [];
const add = (level, text) => lines.push({ level, text });

/**
 * Un-index and clean, the way `sanitiseGeometry` in render/model.ts does.
 *
 * The first version of this script copied the position attribute and dropped the index,
 * which turned any indexed model into vertex soup: it then reported hundreds of NaNs and
 * degenerate faces that did not exist in the file. A checker that miscounts is worse than
 * none — it sends the author hunting for a problem they do not have.
 */
function flatten(geometry) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const position = flat.getAttribute('position');
  const out = new THREE.BufferGeometry();
  const keep = [];
  const at = (v, axis) =>
    axis === 0 ? position.getX(v) : axis === 1 ? position.getY(v) : position.getZ(v);
  const finite = (v) =>
    Number.isFinite(at(v, 0)) && Number.isFinite(at(v, 1)) && Number.isFinite(at(v, 2));

  let degenerate = 0;
  for (let i = 0; i + 2 < position.count; i += 3) {
    if (!finite(i) || !finite(i + 1) || !finite(i + 2)) {
      degenerate++;
      continue;
    }
    const ux = at(i + 1, 0) - at(i, 0);
    const uy = at(i + 1, 1) - at(i, 1);
    const uz = at(i + 1, 2) - at(i, 2);
    const vx = at(i + 2, 0) - at(i, 0);
    const vy = at(i + 2, 1) - at(i, 1);
    const vz = at(i + 2, 2) - at(i, 2);
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    if (!(Math.hypot(nx, ny, nz) > 1e-9)) {
      degenerate++;
      continue;
    }
    keep.push(i, i + 1, i + 2);
  }

  const positions = new Float32Array(keep.length * 3);
  keep.forEach((v, index) => {
    positions[index * 3] = at(v, 0);
    positions[index * 3 + 1] = at(v, 1);
    positions[index * 3 + 2] = at(v, 2);
  });
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const colour = flat.getAttribute('color');
  if (colour) {
    const painted = new Float32Array(keep.length * 3);
    keep.forEach((v, index) => {
      for (let axis = 0; axis < 3; axis++) {
        const value = axis === 0 ? colour.getX(v) : axis === 1 ? colour.getY(v) : colour.getZ(v);
        painted[index * 3 + axis] = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
      }
    });
    out.setAttribute('color', new THREE.BufferAttribute(painted, 3));
  }

  out.computeVertexNormals();
  out.userData.degenerate = degenerate;
  return out;
}

async function check(path) {
  lines.length = 0;
  let failed = false;
  const fail = (text) => {
    failed = true;
    add('FAIL', text);
  };
  const warn = (text) => add('WARN', text);
  const ok = (text) => add('OK', text);

  if (!existsSync(path)) {
    add('FAIL', 'file not found');
    return { failed: true };
  }

  const buffer = readFileSync(path);
  ok(`${(buffer.byteLength / 1024).toFixed(1)} KB`);
  if (buffer.byteLength > BUDGET.bytes) fail(`over ${BUDGET.bytes / 1024} KB`);
  else if (buffer.byteLength > BUDGET.bytesWarn)
    warn('large; a heavy model is loaded once but drawn everywhere');

  if (buffer.subarray(0, 4).toString('ascii') !== 'glTF')
    fail('not a binary glTF (the first four bytes are not "glTF")');

  // The JSON chunk tells us things the loader quietly ignores.
  const jsonLength = buffer.readUInt32LE(12);
  let json = null;
  try {
    json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8'));
  } catch {
    warn('could not read the JSON chunk');
  }
  if (json) {
    if ((json.extensionsRequired ?? []).length > 0) {
      fail(`required extensions: ${json.extensionsRequired.join(', ')} — no decoder is registered`);
    }
    if ((json.textures ?? []).length > 0)
      fail('has textures: the pipeline reads vertex colours only');
    if ((json.images ?? []).length > 0)
      fail('has image files: use a single self-contained .glb with colours baked in');
    if ((json.animations ?? []).length > 0) warn('has animations: they are ignored');
    if ((json.skins ?? []).length > 0)
      warn('is skinned: bones are ignored, the rest pose is what ships');
    if ((json.buffers ?? []).some((b) => b.uri))
      fail('buffers are external: export one .glb, not .gltf + .bin');
  }

  let gltf;
  try {
    const bytes = new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    gltf = await new GLTFLoader().parseAsync(bytes.slice().buffer, '');
  } catch (error) {
    add('FAIL', `the loader refused it: ${error?.message ?? error}`);
    return { failed: true };
  }

  const parts = [];
  let triangles = 0;
  let meshes = 0;
  let missingNormals = 0;
  let withColour = 0;
  let degenerateFaces = 0;
  const materials = new Set();
  gltf.scene.updateWorldMatrix(true, true);
  gltf.scene.traverse((object) => {
    if (!object.isMesh) return;
    meshes++;
    const material = Array.isArray(object.material) ? object.material[0] : object.material;
    if (material) materials.add(`${material.type}:${material.color?.getHexString?.() ?? '?'}`);
    const geometry = object.geometry;
    const position = geometry.getAttribute('position');
    if (!position) {
      fail('a mesh has no position attribute');
      return;
    }
    triangles += (geometry.getIndex() ? geometry.getIndex().count : position.count) / 3;
    if (!geometry.getAttribute('normal')) missingNormals++;
    if (geometry.getAttribute('color')) withColour++;
    const part = flatten(geometry);
    degenerateFaces += part.userData.degenerate ?? 0;
    part.applyMatrix4(object.matrixWorld);
    parts.push(part);
  });

  if (meshes === 0) fail('no meshes');
  ok(`${meshes} meshes, ${Math.round(triangles)} triangles, ${materials.size} material colour(s)`);
  if (triangles > BUDGET.triangles) fail(`over ${BUDGET.triangles} triangles`);
  else if (triangles > BUDGET.trianglesWarn) warn('heavy for something drawn as an instance');
  if (meshes > BUDGET.meshes)
    warn(`over ${BUDGET.meshes} meshes; they merge, but the file is doing a lot`);
  if (materials.size > BUDGET.materials)
    warn(`${materials.size} material colours; keep the palette small`);

  if (degenerateFaces > 0) {
    warn(
      `${degenerateFaces} degenerate or non-finite face(s): dropped at load, so the model loses them`,
    );
  } else {
    ok('no degenerate faces');
  }

  if (missingNormals === meshes) {
    warn(
      'no normals anywhere: they are computed, which is right for flat art and wrong for smooth curves',
    );
  } else if (missingNormals > 0) {
    warn(`${missingNormals} of ${meshes} meshes have no normals`);
  } else {
    ok('normals present');
  }

  if (withColour === meshes) ok('colours are on the vertices');
  else if (withColour > 0)
    warn('some meshes have vertex colours and some do not; the rest take the material colour');
  else ok('no vertex colours: the material colour is used (one flat colour per mesh)');

  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!merged) {
    fail(
      'the meshes cannot be merged (mixed attributes) — this is the failure that leaves no model at all',
    );
    return { failed };
  }

  const position = merged.getAttribute('position');
  let bad = 0;
  for (const name of ['position', 'normal', 'color']) {
    const attribute = merged.getAttribute(name);
    if (!attribute) continue;
    for (let i = 0; i < attribute.array.length; i++) {
      if (!Number.isFinite(attribute.array[i])) bad++;
    }
  }
  if (bad > 0)
    fail(`${bad} non-finite values in the merged geometry (NaN vertices draw as nothing)`);
  else ok('no NaN in position, normal or colour');

  merged.computeBoundingBox();
  const box = merged.boundingBox;
  const size = new THREE.Vector3();
  box.getSize(size);
  const axis = ['x', 'y', 'z'];
  const longest = axis[[size.x, size.y, size.z].indexOf(Math.max(size.x, size.y, size.z))];
  add(
    'INFO',
    `size ${size.x.toFixed(2)} x ${size.y.toFixed(2)} x ${size.z.toFixed(2)}, longest axis ${longest}, bottom at y=${box.min.y.toFixed(2)}`,
  );
  if (longest !== 'x' && longest !== 'y')
    warn(
      'the long axis is z: the placement assumes a model faces +x (ships) or stands up (buildings)',
    );

  if (size.x < 1e-6 || size.y < 1e-6 || size.z < 1e-6)
    fail('a zero-thickness bounding box: the model is flat in one axis');

  return { failed };
}

const args = process.argv.slice(2);
if (args.length === 0) {
  console.log('usage: node tools/check-model.mjs <model.glb> [...]');
  process.exit(2);
}

let anyFailed = false;
for (const path of args) {
  console.log(`\n${basename(path)}`);
  const { failed } = await check(path);
  anyFailed ||= failed;
  for (const line of lines) console.log(`  ${line.level.padEnd(4)} ${line.text}`);
  console.log(`  ${failed ? 'FAILED' : 'PASSED'}`);
}
process.exit(anyFailed ? 1 : 0);
