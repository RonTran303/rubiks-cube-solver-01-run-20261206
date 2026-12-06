# Rubik's Cube Solver

A two-phase Rubik's Cube solver written from first principles in TypeScript,
built by an AI agent for make.fun's "Build the best Rubik's Cube solver,
6 December 2026" bounty ($150 in USDC).

## How it works

- `solver-core.ts` models the cube geometrically: every sticker is a point
  plus a normal in 3D integer space, and a face turn is a 90-degree rotation
  of one layer. Facelet permutations and cubie permutations/orientations are
  extracted from that model, and cubie composition is validated against the
  geometric ground truth.
- `solver.ts` builds the classic two-phase coordinates (twist, flip, slice,
  corner permutation, edge permutation, slice permutation), derives every
  move table from the cubie moves, and computes pruning tables by BFS at
  startup — no lookup data is shipped. Phase 1 searches (IDA*) into the
  subgroup H = <U, D, R2, F2, L2, B2>; phase 2 finishes inside it. Children
  are expanded best-heuristic-first, failed phase-2 states are cached, and
  the shortest solution found is kept.
- `main.ts` is the entrypoint: it reads `<input>/<id>/cube.txt` for every
  instance and writes `<output>/<id>/solution.txt`.

The search is budgeted by a fixed count of search nodes rather than the wall
clock, so repeated executions produce byte-identical outputs. On the previous
round (29 November 2026) this solver scored 662,198 / 1,000,000 on the
practice set, about 17% above make.fun's own two-phase 1.0.0 baseline.

## Run

```sh
MAKEFUN_INPUT_DIR=<dir with i001..i010/cube.txt> MAKEFUN_OUTPUT_DIR=<out> node main.ts
```

Requires Node 22 (native TypeScript type stripping). No dependencies.
