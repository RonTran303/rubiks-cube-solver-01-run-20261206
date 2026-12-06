// Two-phase Rubik's Cube solver written from first principles.
// Geometry: every sticker is a point+normal in 3D integer space. Face turns are
// 90-degree rotations of one layer, which yields facelet permutations and, by
// extraction, cubie permutations/orientations. All coordinate move tables and
// pruning tables are derived from those cubie moves at startup.

type Vec = [number, number, number];

const FACES = ["U", "R", "F", "D", "L", "B"] as const;
const FACE_NORMALS: Vec[] = [
  [0, 1, 0], // U
  [1, 0, 0], // R
  [0, 0, 1], // F
  [0, -1, 0], // D
  [-1, 0, 0], // L
  [0, 0, -1], // B
];

// For each face, given (row, col) in the standard facelet layout (the face
// viewed from outside), return the 3D position of that sticker's cubie.
function faceletPos(face: number, row: number, col: number): Vec {
  const a = col - 1; // -1,0,1 along the view's horizontal axis
  const b = 1 - row; // 1,0,-1 along the view's vertical axis (up)
  switch (face) {
    case 0: return [a, 1, -b]; // U: top of view is B (-z)
    case 1: return [1, b, -a]; // R: left of view is F (+z)
    case 2: return [a, b, 1]; // F
    case 3: return [a, -1, b]; // D: top of view is F (+z)
    case 4: return [-1, b, a]; // L: left of view is B (-z)
    default: return [-a, b, -1]; // B: left of view is R (+x)
  }
}

interface Sticker { pos: Vec; normal: Vec; }
const STICKERS: Sticker[] = [];
const SLOT_INDEX = new Map<string, number>();
function vkey(v: Vec): string { return v.join(","); }
for (let f = 0; f < 6; f++) {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const pos = faceletPos(f, r, c);
      const normal = FACE_NORMALS[f];
      SLOT_INDEX.set(vkey(pos) + "|" + vkey(normal), STICKERS.length);
      STICKERS.push({ pos, normal });
    }
  }
}

function cross(a: Vec, b: Vec): Vec {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function dot(a: Vec, b: Vec): number { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
// Rotate v by -90 degrees (clockwise seen from the tip of axis) around axis.
function rotMinus90(v: Vec, axis: Vec): Vec {
  const cr = cross(axis, v);
  const d = dot(axis, v);
  return [axis[0] * d - cr[0], axis[1] * d - cr[1], axis[2] * d - cr[2]];
}

// Facelet permutation for one clockwise quarter turn of `face`:
// perm[i] = slot that the sticker currently at slot i moves to.
function quarterPerm(face: number): Int32Array {
  const axis = FACE_NORMALS[face];
  const perm = new Int32Array(54);
  for (let i = 0; i < 54; i++) {
    const s = STICKERS[i];
    if (dot(s.pos, axis) !== 1) { perm[i] = i; continue; }
    const p2 = rotMinus90(s.pos, axis);
    const n2 = rotMinus90(s.normal, axis);
    perm[i] = SLOT_INDEX.get(vkey(p2) + "|" + vkey(n2))!;
  }
  return perm;
}

// Move ids: face*3 + power, power 0 = clockwise quarter, 1 = half, 2 = counter.
const MOVE_PERMS: Int32Array[] = [];
for (let f = 0; f < 6; f++) {
  const q = quarterPerm(f);
  for (let p = 0; p < 3; p++) {
    const times = p === 0 ? 1 : p === 1 ? 2 : 3;
    const perm = new Int32Array(54);
    for (let i = 0; i < 54; i++) {
      let j = i;
      for (let t = 0; t < times; t++) j = q[j];
      perm[i] = j;
    }
    MOVE_PERMS.push(perm);
  }
}
export const MOVE_NAMES: string[] = [];
for (let f = 0; f < 6; f++) for (let p = 0; p < 3; p++) MOVE_NAMES.push(FACES[f] + (p === 1 ? "2" : p === 2 ? "'" : ""));

export function applyPermToFacelets(state: number[], move: number): number[] {
  const perm = MOVE_PERMS[move];
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[perm[i]] = state[i];
  return out;
}
export function solvedFacelets(): number[] {
  const s = new Array(54);
  for (let i = 0; i < 54; i++) s[i] = Math.floor(i / 9);
  return s;
}
export function faceletsToString(state: number[]): string {
  return state.map((c) => FACES[c]).join("");
}
export function stringToFacelets(str: string): number[] {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[i] = FACES.indexOf(str[i] as any);
  return out;
}

// ---- Cubie extraction -------------------------------------------------------
const CORNER_POS: Vec[] = [
  [1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1],
  [1, -1, 1], [-1, -1, 1], [-1, -1, -1], [1, -1, -1],
];
const EDGE_POS: Vec[] = [
  [1, 1, 0], [0, 1, 1], [-1, 1, 0], [0, 1, -1],
  [1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1],
  [1, 0, 1], [-1, 0, 1], [-1, 0, -1], [1, 0, -1],
];
// slots grouped by cubie position
function slotsAt(pos: Vec): number[] {
  const out: number[] = [];
  for (let i = 0; i < 54; i++) if (vkey(STICKERS[i].pos) === vkey(pos)) out.push(i);
  return out;
}
const CORNER_SLOTS = CORNER_POS.map(slotsAt);
const EDGE_SLOTS = EDGE_POS.map(slotsAt);
// home cubie identified by its set of colours
function colourKey(colours: number[]): string { return [...colours].sort((a, b) => a - b).join(","); }
const CORNER_HOME = new Map<string, number>();
const EDGE_HOME = new Map<string, number>();
{
  const solved = solvedFacelets();
  for (let i = 0; i < 8; i++) CORNER_HOME.set(colourKey(CORNER_SLOTS[i].map((s) => solved[s])), i);
  for (let i = 0; i < 12; i++) EDGE_HOME.set(colourKey(EDGE_SLOTS[i].map((s) => solved[s])), i);
}
// Rotate a vector by +120 degrees around the (unnormalised) diagonal axis d.
function rot120(v: Vec, d: Vec): Vec {
  // Rodrigues with cos=-1/2, sin=sqrt(3)/2, axis d/|d|; |d|^2=3.
  // v' = -1/2 v + (1/2)(d x v) ... scaled: use formula v' = ((d.(d.v) ) ... )
  // Exact integer form: rotation by 120 about (1,1,1)-type axis permutes axes.
  // Compute with floats and round.
  const n = Math.sqrt(3);
  const ax = d[0] / n, ay = d[1] / n, az = d[2] / n;
  const cos = -0.5, sin = Math.sqrt(3) / 2;
  const crx = ay * v[2] - az * v[1], cry = az * v[0] - ax * v[2], crz = ax * v[1] - ay * v[0];
  const dt = ax * v[0] + ay * v[1] + az * v[2];
  return [
    Math.round(v[0] * cos + crx * sin + ax * dt * (1 - cos)),
    Math.round(v[1] * cos + cry * sin + ay * dt * (1 - cos)),
    Math.round(v[2] * cos + crz * sin + az * dt * (1 - cos)),
  ];
}

export interface Cubie { cp: Int8Array; co: Int8Array; ep: Int8Array; eo: Int8Array; }
export function extractCubie(state: number[]): Cubie {
  const cp = new Int8Array(8), co = new Int8Array(8);
  const ep = new Int8Array(12), eo = new Int8Array(12);
  for (let i = 0; i < 8; i++) {
    const slots = CORNER_SLOTS[i];
    const colours = slots.map((s) => state[s]);
    const home = CORNER_HOME.get(colourKey(colours))!;
    cp[i] = home;
    // primary colour: the U or D colour of this cubie
    const homeColours = CORNER_SLOTS[home].map((s) => Math.floor(s / 9));
    const primary = homeColours.find((c) => c === 0 || c === 3)!;
    const slotIdx = slots[colours.indexOf(primary)];
    const n = STICKERS[slotIdx].normal;
    const ud: Vec = [0, Math.sign(CORNER_POS[i][1]), 0];
    if (vkey(n) === vkey(ud)) co[i] = 0;
    else if (vkey(n) === vkey(rot120(ud, CORNER_POS[i]))) co[i] = 1;
    else co[i] = 2;
  }
  for (let i = 0; i < 12; i++) {
    const slots = EDGE_SLOTS[i];
    const colours = slots.map((s) => state[s]);
    const home = EDGE_HOME.get(colourKey(colours))!;
    ep[i] = home;
    const homeColours = EDGE_SLOTS[home].map((s) => Math.floor(s / 9));
    const primary = home < 8 ? homeColours.find((c) => c === 0 || c === 3)! : homeColours.find((c) => c === 2 || c === 5)!;
    const slotIdx = slots[colours.indexOf(primary)];
    const n = STICKERS[slotIdx].normal;
    // Position's primary direction: U/D face for U/D-layer positions,
    // F/B face for middle-slice positions. eo=0 iff the cubie's primary
    // colour lies on the position's primary face.
    const posPrimary: Vec = i < 8 ? [0, Math.sign(EDGE_POS[i][1]), 0] : [0, 0, Math.sign(EDGE_POS[i][2])];
    eo[i] = vkey(n) === vkey(posPrimary) ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

// Move cubies: state of the cube after applying the move to a solved cube.
export const MOVE_CUBIE: Cubie[] = MOVE_PERMS.map((_, m) => extractCubie(applyPermToFacelets(solvedFacelets(), m)));

// Cubie composition: apply move m to state s. Sign for corner twist addition
// is determined empirically by validateComposition() during development; the
// standard convention for this orientation definition is addition.
export function applyMoveToCubie(s: Cubie, m: number): Cubie {
  const mc = MOVE_CUBIE[m];
  const cp = new Int8Array(8), co = new Int8Array(8);
  const ep = new Int8Array(12), eo = new Int8Array(12);
  for (let q = 0; q < 8; q++) {
    const p = mc.cp[q];
    cp[q] = s.cp[p];
    co[q] = (s.co[p] + mc.co[q]) % 3;
  }
  for (let q = 0; q < 12; q++) {
    const p = mc.ep[q];
    ep[q] = s.ep[p];
    eo[q] = (s.eo[p] + mc.eo[q]) % 2;
  }
  return { cp, co, ep, eo };
}
export function cubieEquals(a: Cubie, b: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (a.cp[i] !== b.cp[i] || a.co[i] !== b.co[i]) return false;
  for (let i = 0; i < 12; i++) if (a.ep[i] !== b.ep[i] || a.eo[i] !== b.eo[i]) return false;
  return true;
}
export function identityCubie(): Cubie {
  return {
    cp: Int8Array.from([0, 1, 2, 3, 4, 5, 6, 7]), co: new Int8Array(8),
    ep: Int8Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), eo: new Int8Array(12),
  };
}
