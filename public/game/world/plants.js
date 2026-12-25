// The plants. Each kind (plants/*.js) is one shape, built once, and drawn for every plant of its kind at once.
// All the growing happens in the shader: a plant is only a few numbers (where, how tall, how old, what colour),
// so a note never has to build anything.
import * as THREE from 'three';
import { GLSL } from './common.js';
import { OF_A_KIND as MAX, VINES, VINE_POINTS } from './limits.js';
import { VERT, MAIN, FRAG } from './plants/kit.js';
import bell from './plants/bell.js';
import daisy from './plants/daisy.js';
import mushroom from './plants/mushroom.js';
import lily from './plants/lily.js';
import fern from './plants/fern.js';
import puff from './plants/puff.js';
import star from './plants/star.js';
import tuft from './plants/tuft.js';
import vine from './plants/vine.js';

const KINDS = { bell, daisy, mushroom, lily, fern, puff, star, tuft, vine };

export function createPlants(shared, { dim }) {
  const group = new THREE.Group();
  const kinds = {};
  const paths = new THREE.DataTexture(new Float32Array(VINE_POINTS * VINES * 4), VINE_POINTS, VINES, THREE.RGBAFormat, THREE.FloatType);
  paths.needsUpdate = true;
  const extra = { uBeat: { value: 0 }, uDim: { value: dim }, uPaths: { value: paths } };
  for (const [name, k] of Object.entries(KINDS)) {
    const g = k.shape().geometry();
    const at = {};
    for (const a of ['iPos', 'iCol', 'iA', 'iB']) { at[a] = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(a, at[a]); }
    g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({
      name, glslVersion: THREE.GLSL3, side: THREE.DoubleSide, uniforms: { ...shared, ...extra },
      vertexShader: GLSL + VERT + k.vert + MAIN.replace('SWAY', k.sway.toFixed(2)), fragmentShader: FRAG.replace('SURFACE', k.frag),
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    group.add(mesh);
    kinds[name] = { g, at, mesh, n: 0, triangles: g.index.count / 3 };
  }
  let over = false;
  return {
    group, kinds, extra, paths,
    top: p => KINDS[p.type].top(p),
    show: (p, o) => KINDS[p.type].show?.(p, o),
    begin() { for (const k of Object.values(kinds)) k.n = 0; },
    put(type, x, y, z, turn, col, seed, h, age, left, flash, b0, b1, b2, b3) {
      const k = kinds[type];
      if (k.n >= MAX) { if (!over) console.warn(`no room to draw another ${type}`); over = true; return; }      // (limits.js)
      const i = k.n++ * 4, { iPos, iCol, iA, iB } = k.at;
      iPos.array[i] = x; iPos.array[i + 1] = y; iPos.array[i + 2] = z; iPos.array[i + 3] = turn;
      iCol.array[i] = col.r; iCol.array[i + 1] = col.g; iCol.array[i + 2] = col.b; iCol.array[i + 3] = seed;
      iA.array[i] = h; iA.array[i + 1] = age; iA.array[i + 2] = left; iA.array[i + 3] = flash;
      iB.array[i] = b0; iB.array[i + 1] = b1; iB.array[i + 2] = b2; iB.array[i + 3] = b3;
    },
    end() {
      for (const k of Object.values(kinds)) {
        k.g.instanceCount = k.n;
        k.mesh.visible = k.n > 0;
        if (k.n) for (const a of Object.values(k.at)) { a.clearUpdateRanges(); a.addUpdateRange(0, k.n * 4); a.needsUpdate = true; }
      }
    },
  };
}
