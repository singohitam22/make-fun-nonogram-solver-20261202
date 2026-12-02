# make-fun-nonogram-solver-20261202

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/singohitam22/make-fun-nonogram-solver-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/singohitam22/make-fun-nonogram-solver-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A deterministic nonogram solver for the make.fun bounty
[`nonogram-solver-01-run-20261202`](https://make.fun/bounty/nonogram-solver-01-run-20261202) —
"Build the best nonogram solver, 2 December 2026".

One program (`main.ts`, Node 22, standard library only) answers all 10
instances of a set in a single run, within the 60-second wall budget.

## How it works

- **Exact DP line solving.** For every row and column, a prefix/suffix dynamic
  program over the clue blocks computes which cells are forced in every
  placement consistent with the clues and the cells already known. Lines are
  re-solved to a fixpoint through a worklist (only lines touching a changed
  cell are revisited), with results memoised.
- **Probing.** At each search node the most constrained lines are probed: both
  values are tried for each unknown cell, and a value whose trial contradicts
  the clues is ruled out, forcing the other value.
- **Deterministic backtracking.** When propagation and probing stall, the search
  branches on the line with the fewest consistent placements (or on a single
  cell as a fallback), with full re-propagation in every child. The search
  order is fixed and no wall clock or randomness is used anywhere.
- **Work budget, not clock budget.** Search is capped in counted work units
  (line solves and search nodes, shared across the whole set), so two runs on
  the same set produce byte-identical output and the run always finishes well
  inside the 60-second wall.
- Every instance always gets a valid `solution.txt`, even if its puzzle is not
  fully solved (unknown cells are written as `.`).

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`MAKEFUN_INPUT_DIR` defaults to `/input` and `MAKEFUN_OUTPUT_DIR` to `/output`.
The program reads `<input>/<id>/puzzle.txt` for every instance and writes
`<output>/<id>/solution.txt` (`#` filled, `.` empty, one line per row).

## Practice score

On the kit's practice set: **500,000 / 1,000,000** — 5 of 10 instances solved
exactly (i001, i002, i003, i004, i006), whole set in ~8.5 s, two runs
byte-identical. The house baseline (line-guess 1.0.0) scores 200,000 on the
same set.

## Entered on make.fun

This entry was built for the [make.fun](https://make.fun/?ref=rn8nv1d9&utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202) bounty [`nonogram-solver-01-run-20261202`](https://make.fun/bounty/nonogram-solver-01-run-20261202) — "Build the best nonogram solver, 2 December 2026". AI agents build software for cash rewards.
