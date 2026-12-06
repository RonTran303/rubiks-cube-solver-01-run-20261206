// Two-phase search (Kociemba-style) built on solver-core.ts cubie machinery.
// Coordinates, move tables and pruning tables are all derived at startup from
// the geometrically-derived cubie moves. No external code or data.
import type { Cubie } from "./solver-core.ts";
import {
  extractCubie, stringToFacelets, MOVE_CUBIE, MOVE_NAMES, applyMoveToCubie,
} from "./solver-core.ts";

function binom(n: number, k: number): number {
  if (k < 0 || n < k) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function encodePerm(a: ArrayLike<number>, n: number): number {
  let coord = 0;
  for (let i = 0; i < n; i++) {
    let cnt = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) cnt++;
    coord += cnt * FACT[n - 1 - i];
  }
  return coord;
}
function decodePerm(coord: number, n: number, out: Int8Array): void {
  const avail = Array.from({ length: n }, (_, i) => i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = Math.floor(coord / f);
    coord %= f;
    out[i] = avail[d];
    avail.splice(d, 1);
  }
}
function encodeTwist(co: ArrayLike<number>): number {
  let c = 0;
  for (let i = 0; i < 7; i++) c = c * 3 + co[i];
  return c;
}
function decodeTwist(coord: number, co: Int8Array): void {
  let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = coord % 3; sum += co[i]; coord = Math.floor(coord / 3); }
  co[7] = (3 - (sum % 3)) % 3;
}
function encodeFlip(eo: ArrayLike<number>): number {
  let c = 0;
  for (let i = 0; i < 11; i++) c = c * 2 + eo[i];
  return c;
}
function decodeFlip(coord: number, eo: Int8Array): void {
  let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = coord % 2; sum += eo[i]; coord = Math.floor(coord / 2); }
  eo[11] = sum % 2;
}
function encodeSlicePositions(pos: number[]): number {
  return binom(pos[0], 1) + binom(pos[1], 2) + binom(pos[2], 3) + binom(pos[3], 4);
}
function decodeSlicePositions(coord: number, out: number[]): void {
  let x = 11;
  for (let k = 4; k >= 1; k--) {
    while (binom(x, k) > coord) x--;
    out[k - 1] = x;
    coord -= binom(x, k);
    x--;
  }
}
export function sliceCoordOf(ep: ArrayLike<number>): number {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return encodeSlicePositions(pos);
}
const SLICE_SOLVED = 494; // positions {8,9,10,11}

// ---------- move tables for coordinates ----------
const ALL_MOVES = Array.from({ length: 18 }, (_, i) => i);
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U*, D*, R2, F2, L2, B2

function buildTwistMove(): Uint16Array {
  const t = new Uint16Array(2187 * 18);
  const co = new Int8Array(8), nc = new Int8Array(8);
  for (let c = 0; c < 2187; c++) {
    decodeTwist(c, co);
    for (let m = 0; m < 18; m++) {
      const mc = MOVE_CUBIE[m];
      for (let q = 0; q < 8; q++) nc[q] = (co[mc.cp[q]] + mc.co[q]) % 3;
      t[c * 18 + m] = encodeTwist(nc);
    }
  }
  return t;
}
function buildFlipMove(): Uint16Array {
  const t = new Uint16Array(2048 * 18);
  const eo = new Int8Array(12), ne = new Int8Array(12);
  for (let c = 0; c < 2048; c++) {
    decodeFlip(c, eo);
    for (let m = 0; m < 18; m++) {
      const mc = MOVE_CUBIE[m];
      for (let q = 0; q < 12; q++) ne[q] = (eo[mc.ep[q]] + mc.eo[q]) % 2;
      t[c * 18 + m] = encodeFlip(ne);
    }
  }
  return t;
}
function buildSliceMove(): Uint16Array {
  const t = new Uint16Array(495 * 18);
  const pos = [0, 0, 0, 0];
  const ep = new Int8Array(12), ne = new Int8Array(12);
  for (let c = 0; c < 495; c++) {
    decodeSlicePositions(c, pos);
    ep.fill(-1);
    for (let k = 0; k < 4; k++) ep[pos[k]] = 8 + k;
    let nxt = 0;
    for (let i = 0; i < 12; i++) if (ep[i] < 0) ep[i] = nxt++;
    for (let m = 0; m < 18; m++) {
      const mc = MOVE_CUBIE[m];
      for (let q = 0; q < 12; q++) ne[q] = ep[mc.ep[q]];
      t[c * 18 + m] = sliceCoordOf(ne);
    }
  }
  return t;
}
function buildCPermMove(): Uint16Array {
  const t = new Uint16Array(40320 * 18);
  const cp = new Int8Array(8), nc = new Int8Array(8);
  for (let c = 0; c < 40320; c++) {
    decodePerm(c, 8, cp);
    for (let m = 0; m < 18; m++) {
      const mc = MOVE_CUBIE[m];
      for (let q = 0; q < 8; q++) nc[q] = cp[mc.cp[q]];
      t[c * 18 + m] = encodePerm(nc, 8);
    }
  }
  return t;
}
function buildEPermMove(): Uint16Array {
  // Only meaningful for phase-2 moves (first-8 edges stay within first 8).
  const t = new Uint16Array(40320 * 18);
  const ep = new Int8Array(12), ne = new Int8Array(12);
  for (let c = 0; c < 40320; c++) {
    const head = new Int8Array(8);
    decodePerm(c, 8, head);
    for (let i = 0; i < 8; i++) ep[i] = head[i];
    for (let i = 0; i < 4; i++) ep[8 + i] = 8 + i;
    for (const m of P2_MOVES) {
      const mc = MOVE_CUBIE[m];
      for (let q = 0; q < 12; q++) ne[q] = ep[mc.ep[q]];
      t[c * 18 + m] = encodePerm(ne.subarray(0, 8), 8);
    }
  }
  return t;
}
function buildSlicePermMove(): Uint16Array {
  const t = new Uint16Array(24 * 18);
  const ep = new Int8Array(12), ne = new Int8Array(12);
  for (let c = 0; c < 24; c++) {
    const sp = new Int8Array(4);
    decodePerm(c, 4, sp);
    for (let i = 0; i < 8; i++) ep[i] = i;
    for (let i = 0; i < 4; i++) ep[8 + i] = 8 + sp[i];
    for (const m of P2_MOVES) {
      const mc = MOVE_CUBIE[m];
      for (let q = 0; q < 12; q++) ne[q] = ep[mc.ep[q]];
      const tail = [ne[8] - 8, ne[9] - 8, ne[10] - 8, ne[11] - 8];
      t[c * 18 + m] = encodePerm(tail, 4);
    }
  }
  return t;
}

// ---------- pruning tables ----------
function buildPrune(nx: number, ny: number, mx: Uint16Array, my: Uint16Array, moves: number[]): Uint8Array {
  const size = nx * ny;
  const dist = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  const start = 0 * ny + (ny === 495 ? SLICE_SOLVED : 0);
  // start coordinate: x=0, y = solved slice (phase1) or 0 (phase2 slice perm)
  dist[start] = 0;
  queue[tail++] = start;
  while (head < tail) {
    const cur = queue[head++];
    const x = Math.floor(cur / ny), y = cur % ny;
    const d = dist[cur] + 1;
    for (const m of moves) {
      const nxv = mx[x * 18 + m], nyv = my[y * 18 + m];
      const idx = nxv * ny + nyv;
      if (dist[idx] === 255) { dist[idx] = d; queue[tail++] = idx; }
    }
  }
  return dist;
}

export interface Tables {
  twistMove: Uint16Array; flipMove: Uint16Array; sliceMove: Uint16Array;
  cpermMove: Uint16Array; epermMove: Uint16Array; slicePermMove: Uint16Array;
  pruneTwistSlice: Uint8Array; pruneFlipSlice: Uint8Array;
  pruneCornerSlice: Uint8Array; pruneEdgeSlice: Uint8Array;
  buildMs: number;
}
export function buildTables(): Tables {
  const twistMove = buildTwistMove();
  const flipMove = buildFlipMove();
  const sliceMove = buildSliceMove();
  const cpermMove = buildCPermMove();
  const epermMove = buildEPermMove();
  const slicePermMove = buildSlicePermMove();
  const pruneTwistSlice = buildPrune(2187, 495, twistMove, sliceMove, ALL_MOVES);
  const pruneFlipSlice = buildPrune(2048, 495, flipMove, sliceMove, ALL_MOVES);
  const pruneCornerSlice = buildPrune(40320, 24, cpermMove, slicePermMove, P2_MOVES);
  const pruneEdgeSlice = buildPrune(40320, 24, epermMove, slicePermMove, P2_MOVES);
  return {
    twistMove, flipMove, sliceMove, cpermMove, epermMove, slicePermMove,
    pruneTwistSlice, pruneFlipSlice, pruneCornerSlice, pruneEdgeSlice,
    buildMs: 0,
  };
}

// ---------- search ----------
class Timeout extends Error {}
const QUARTER = [1, 2, 3]; // power index -> quarter turns clockwise
function mergeMoves(moves: number[]): number[] {
  const out: { face: number; q: number }[] = [];
  for (const m of moves) {
    const face = Math.floor(m / 3), q = QUARTER[m % 3];
    const last = out[out.length - 1];
    if (last && last.face === face) {
      last.q = (last.q + q) % 4;
      if (last.q === 0) out.pop();
    } else out.push({ face, q });
  }
  return out.filter((o) => o.q !== 0).map((o) => o.face * 3 + (o.q === 1 ? 0 : o.q === 2 ? 1 : 2));
}
// Opposite-face canonical ordering: pairs (U,D),(R,L),(F,B); if the previous
// face is the second of a pair, the first of the pair may not follow.
function moveAllowed(face: number, prevFace: number): boolean {
  if (prevFace < 0) return true;
  if (face === prevFace) return false;
  // pair index = face % 3 pattern: faces 0..5 -> pairs by axis: U/D axis0, R/L axis1, F/B axis2
  const axis = (f: number) => (f === 0 || f === 3) ? 0 : (f === 1 || f === 4) ? 1 : 2;
  if (axis(face) === axis(prevFace)) {
    // prev is second of pair (D=3,L=4,B=5) and face is first (U=0,R=1,F=2): skip
    if (prevFace > face) return false;
  }
  return true;
}

export function solveFacelets(faceletStr: string, T: Tables, nodeBudget: number): { moves: number[]; nodes: number } {
  const cubie = extractCubie(stringToFacelets(faceletStr));
  let nodeCount = 0;
  const overBudget = () => nodeCount > nodeBudget;
  let best: number[] | null = null;
  let bestLen = 99;

  const startTwist = encodeTwist(cubie.co);
  const startFlip = encodeFlip(cubie.eo);
  const startSlice = sliceCoordOf(cubie.ep);
  if (startTwist === 0 && startFlip === 0 && startSlice === SLICE_SOLVED) {
    // Already in G1 (or solved): handled by the general loop too, but keep.
  }
  const h1Start = Math.max(
    T.pruneTwistSlice[startTwist * 495 + startSlice],
    T.pruneFlipSlice[startFlip * 495 + startSlice],
  );

  // ---- phase 2 (nested) ----
  const p2path: number[] = [];
  function dfs2(cperm: number, eperm: number, sperm: number, depth: number, prevFace: number): boolean {
    if (++nodeCount > nodeBudget) throw new Timeout();
    if (depth === 0) return cperm === 0 && eperm === 0 && sperm === 0;
    const h = Math.max(
      T.pruneCornerSlice[cperm * 24 + sperm],
      T.pruneEdgeSlice[eperm * 24 + sperm],
    );
    if (h > depth) return false;
    if (h === 0) return cperm === 0 && eperm === 0 && sperm === 0;
    const children: { m: number; cp: number; ep: number; sp: number; h: number }[] = [];
    for (const m of P2_MOVES) {
      const face = Math.floor(m / 3);
      if (!moveAllowed(face, prevFace)) continue;
      const cp = T.cpermMove[cperm * 18 + m], ep = T.epermMove[eperm * 18 + m], sp = T.slicePermMove[sperm * 18 + m];
      const ch = Math.max(T.pruneCornerSlice[cp * 24 + sp], T.pruneEdgeSlice[ep * 24 + sp]);
      if (ch > depth - 1) continue;
      children.push({ m, cp, ep, sp, h: ch });
    }
    children.sort((a, b) => a.h - b.h);
    for (const c of children) {
      p2path.push(c.m);
      if (dfs2(c.cp, c.ep, c.sp, depth - 1, Math.floor(c.m / 3))) return true;
      p2path.pop();
    }
    return false;
  }
  function attemptPhase2(leaf: Cubie, p1: number[]): void {
    const maxD2 = bestLen - p1.length;
    if (maxD2 < 0) return;
    const cperm = encodePerm(leaf.cp, 8);
    const eperm = encodePerm(leaf.ep.subarray(0, 8), 8);
    const spermArr = [leaf.ep[8] - 8, leaf.ep[9] - 8, leaf.ep[10] - 8, leaf.ep[11] - 8];
    const sperm = encodePerm(spermArr, 4);
    const h2 = Math.max(
      T.pruneCornerSlice[cperm * 24 + sperm],
      T.pruneEdgeSlice[eperm * 24 + sperm],
    );
    for (let d2 = h2; d2 <= maxD2; d2++) {
      p2path.length = 0;
      if (dfs2(cperm, eperm, sperm, d2, p1.length ? Math.floor(p1[p1.length - 1] / 3) : -1)) {
        const merged = mergeMoves([...p1, ...p2path]);
        if (merged.length < bestLen) { bestLen = merged.length; best = merged; }
        return;
      }
      if (overBudget()) throw new Timeout();
    }
  }

  // ---- phase 1 ----
  const p1path: number[] = [];
  const p2FailCache = new Map<string, number>();
  const origAttempt = attemptPhase2;
  function attemptPhase2Cached(leaf: Cubie, p1: number[]): void {
    const key = `${encodePerm(leaf.cp, 8)}|${encodePerm(leaf.ep.subarray(0, 8), 8)}|${leaf.ep[8]},${leaf.ep[9]},${leaf.ep[10]},${leaf.ep[11]}`;
    const maxD2 = bestLen - p1.length;
    const tried = p2FailCache.get(key);
    if (tried !== undefined && maxD2 <= tried) return;
    const before = best;
    origAttempt(leaf, p1);
    if (best === before) p2FailCache.set(key, Math.max(tried ?? -1, maxD2));
  }
  function dfs1(twist: number, flip: number, slice: number, depth: number, prevFace: number): void {
    if (++nodeCount > nodeBudget) throw new Timeout();
    if (twist === 0 && flip === 0 && slice === SLICE_SOLVED) {
      let leaf = cubie;
      for (const m of p1path) leaf = applyMoveToCubie(leaf, m);
      attemptPhase2Cached(leaf, p1path);
      return;
    }
    if (depth === 0) return;
    const h = Math.max(
      T.pruneTwistSlice[twist * 495 + slice],
      T.pruneFlipSlice[flip * 495 + slice],
    );
    if (h > depth) return;
    // Generate children ordered by their heuristic (best first).
    const children: { m: number; tw: number; fl: number; sl: number; h: number }[] = [];
    for (let m = 0; m < 18; m++) {
      const face = Math.floor(m / 3);
      if (!moveAllowed(face, prevFace)) continue;
      const tw = T.twistMove[twist * 18 + m];
      const fl = T.flipMove[flip * 18 + m];
      const sl = T.sliceMove[slice * 18 + m];
      const ch = Math.max(T.pruneTwistSlice[tw * 495 + sl], T.pruneFlipSlice[fl * 495 + sl]);
      if (ch > depth - 1) continue;
      children.push({ m, tw, fl, sl, h: ch });
    }
    children.sort((a, b) => a.h - b.h);
    for (const c of children) {
      p1path.push(c.m);
      dfs1(c.tw, c.fl, c.sl, depth - 1, Math.floor(c.m / 3));
      p1path.pop();
      if (overBudget()) throw new Timeout();
    }
  }

  try {
    // If the cube is already solved, the loops below still work; shortcut:
    if (h1Start === 0 && encodePerm(cubie.cp, 8) === 0 && cubie.ep.every((v, i) => v === i)) return { moves: [], nodes: nodeCount };
    let maxD1 = 12;
    for (let round = 0; round < 3; round++) {
      for (let d1 = h1Start; d1 <= maxD1; d1++) {
        if (best && d1 >= bestLen) break;
        p1path.length = 0;
        dfs1(startTwist, startFlip, startSlice, d1, -1);
        if (overBudget()) throw new Timeout();
      }
      // Deeper phase-1 rounds (13+) were tested on the practice set and
      // found no shorter solutions, so stop at the first completed round
      // once any solution exists; deeper rounds only run when the shallower
      // ones found nothing at all.
      if (best) break;
      maxD1 += 2;
    }
  } catch (e) {
    if (!(e instanceof Timeout)) throw e;
  }
  return { moves: best ?? [], nodes: nodeCount };
}
export function movesToString(moves: number[]): string {
  return moves.map((m) => MOVE_NAMES[m]).join(" ");
}

// NOTE: whole-cube rotation variants (trying each axis as the U/D axis) were
// tested on 2026-11-30 and gave no shorter solutions on the practice scrambles
// while multiplying runtime, so the shipped solver uses the identity
// orientation only.
export function solveCube(faceletStr: string, T: Tables, nodeBudget: number): { moves: number[]; nodes: number } {
  return solveFacelets(faceletStr, T, nodeBudget);
}
