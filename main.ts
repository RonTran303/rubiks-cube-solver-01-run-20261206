// Entrypoint for make.fun's "Build the best Rubik's Cube solver,
// 6 December 2026" bounty.
//
// For every instance id found under the input directory it reads
// <id>/cube.txt — a 54-letter facelet string in Kociemba's U,R,F,D,L,B
// order — and writes <id>/solution.txt holding a space-separated move
// string in the half-turn metric.
//
// The solver itself lives in solver.ts / solver-core.ts: a two-phase
// search in the style of Kociemba's algorithm, built from first
// principles. The cube is modelled as stickers in 3D integer space,
// face turns are layer rotations, and every coordinate move table and
// pruning table is computed at startup from that geometry, so the entry
// ships no lookup data and reads nothing outside its own repository.
//
// Determinism: the search is budgeted by a fixed number of search
// nodes, never by the wall clock, so two runs on the same input write
// byte-identical answers. The node budget is shared across the whole
// set: each instance gets an equal share of whatever is left when its
// turn comes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildTables, solveCube, movesToString } from "./solver.ts";

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
// 40M nodes total: the previous round's entry finished the practice set
// in ~12s of the 60s wall on this budget, with room to spare.
const TOTAL_NODE_BUDGET = 40_000_000;

const tables = buildTables();
const ids = readdirSync(INPUT_DIR).sort();
let budgetLeft = TOTAL_NODE_BUDGET;

for (let k = 0; k < ids.length; k++) {
  const id = ids[k];
  const cubesLeft = ids.length - k;
  // Equal share of what remains, so a hard early cube cannot starve
  // the rest of the set.
  const budget = Math.max(1, Math.floor(budgetLeft / cubesLeft));
  let answer = "";
  try {
    const facelets = readFileSync(join(INPUT_DIR, id, "cube.txt"), "utf8").trim();
    if (facelets.length === 54) {
      const { moves, nodes } = solveCube(facelets, tables, budget);
      budgetLeft -= Math.min(nodes, budget);
      answer = movesToString(moves);
    }
  } catch {
    // A missing or malformed instance still gets its (empty) answer
    // file, so the set stays fully answered.
    answer = "";
  }
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, "solution.txt"), answer + "\n");
}
