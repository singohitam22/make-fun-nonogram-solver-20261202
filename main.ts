// Nonogram solver for make.fun nonogram-solver-01-run-20261202.
// Plain JavaScript in a .ts file (erasable TS): Node 22 runs it as-is.
// Strategy: exact DP line solving (every placement consistent with the
// clues and the known cells, intersected) to a fixpoint, then deterministic
// backtracking over line placements with full re-propagation. No clock, no
// randomness, no network: the search budget is counted in work units, so
// two runs on the same set produce byte-identical output.
// Cells: 0 = unknown, 1 = empty, 2 = filled.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Line solver: DP over blocks, returns forced values or null on contradiction.
// forced[i]: 0 unknown, 1 empty, 2 filled (only newly forced cells matter;
// cells already known keep their value).
// ---------------------------------------------------------------------------
const lineCache = new Map();

function lineKey(clue, cells) {
  return clue.join(',') + '|' + cells.join('');
}

// Solve one line. clue: array of block lengths (empty array = no blocks).
// cells: Uint8Array of 0/1/2. Returns Uint8Array of forced values, or null.
function solveLine(clue, cells) {
  const key = lineKey(clue, cells);
  const hit = lineCache.get(key);
  if (hit !== undefined) return hit === null ? null : hit.slice();
  const res = solveLineUncached(clue, cells);
  // Cache only small results; the map is bounded by clearing when huge.
  if (lineCache.size > 200000) lineCache.clear();
  lineCache.set(key, res === null ? null : res.slice());
  return res;
}

function solveLineUncached(clue, cells) {
  const n = cells.length;
  const k = clue.length;
  // pref[i][j]: first i cells hold first j blocks.
  const pref = [];
  for (let i = 0; i <= n; i++) pref.push(new Uint8Array(k + 1));
  pref[0][0] = 1;
  for (let i = 1; i <= n; i++) {
    pref[i][0] = (pref[i - 1][0] && cells[i - 1] !== 2) ? 1 : 0;
    for (let j = 1; j <= k; j++) {
      let ok = 0;
      // cell i-1 empty
      if (cells[i - 1] !== 2 && pref[i - 1][j]) ok = 1;
      // block j-1 ends at i-1, starts at s
      const len = clue[j - 1];
      if (len <= i) {
        const s = i - len;
        let fits = 1;
        for (let c = s; c < i; c++) if (cells[c] === 1) { fits = 0; break; }
        if (fits && (s === 0 || cells[s - 1] !== 2)) {
          const before = s === 0 ? (j - 1 === 0 ? 1 : 0) : pref[s - 1][j - 1];
          if (before) ok = 1;
        }
      }
      pref[i][j] = ok;
    }
  }
  if (!pref[n][k]) return null;
  // suff[i][j]: cells i..n-1 hold blocks j..k-1.
  const suff = [];
  for (let i = 0; i <= n; i++) suff.push(new Uint8Array(k + 1));
  suff[n][k] = 1;
  for (let i = n - 1; i >= 0; i--) {
    suff[i][k] = (suff[i + 1][k] && cells[i] !== 2) ? 1 : 0;
    for (let j = k - 1; j >= 0; j--) {
      let ok = 0;
      if (cells[i] !== 2 && suff[i + 1][j]) ok = 1;
      const len = clue[j];
      const e = i + len; // first cell after the block
      if (e <= n) {
        let fits = 1;
        for (let c = i; c < e; c++) if (cells[c] === 1) { fits = 0; break; }
        if (fits && (e === n || cells[e] !== 2)) {
          const after = e === n ? (j + 1 === k ? 1 : 0) : suff[e + 1][j + 1];
          if (after) ok = 1;
        }
      }
      suff[i][j] = ok;
    }
  }
  const forced = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    if (cells[c] !== 0) { forced[c] = cells[c]; continue; }
    // can cell c be filled? some block j covering c.
    let canFill = 0;
    for (let j = 0; j < k && !canFill; j++) {
      const len = clue[j];
      for (let s = c - len + 1; s <= c; s++) {
        if (s < 0 || s + len > n) continue;
        let fits = 1;
        for (let t = s; t < s + len; t++) if (cells[t] === 1) { fits = 0; break; }
        if (!fits) continue;
        if (s > 0 && cells[s - 1] === 2) continue;
        const e = s + len;
        if (e < n && cells[e] === 2) continue;
        const before = s === 0 ? (j === 0 ? 1 : 0) : pref[s - 1][j];
        if (!before) continue;
        const after = e === n ? (j + 1 === k ? 1 : 0) : suff[e + 1][j + 1];
        if (after) { canFill = 1; break; }
      }
    }
    // can cell c be empty? some split of blocks around c.
    let canEmpty = 0;
    for (let j = 0; j <= k; j++) {
      if (pref[c][j] && suff[c + 1][j]) { canEmpty = 1; break; }
    }
    if (!canFill && !canEmpty) return null;
    forced[c] = canFill && !canEmpty ? 2 : (!canFill && canEmpty ? 1 : 0);
  }
  return forced;
}

// Enumerate placements of one line consistent with known cells, up to `cap`.
// A placement is a Uint8Array of 1/2 of the line length. Returns {list, full}
// where full is false when enumeration stopped early at the cap.
function enumPlacements(clue, cells, cap) {
  const n = cells.length;
  const k = clue.length;
  const list = [];
  const cur = new Uint8Array(n).fill(1);
  let stopped = false;
  // Precompute suffix minimum lengths to prune.
  const minLen = new Array(k + 1).fill(0);
  for (let j = k - 1; j >= 0; j--) minLen[j] = minLen[j + 1] + clue[j] + 1;
  function rec(j, pos) {
    if (stopped) return;
    if (j === k) {
      for (let c = pos; c < n; c++) if (cells[c] === 2) return;
      list.push(cur.slice());
      if (list.length >= cap) stopped = true;
      return;
    }
    const len = clue[j];
    const lastStart = n - (minLen[j] - 1);
    for (let s = pos; s <= lastStart; s++) {
      // cells [pos, s) must be empty (no filled known)
      let ok = true;
      for (let c = pos; c < s; c++) if (cells[c] === 2) { ok = false; break; }
      if (!ok) break; // moving s further only extends the empty run
      for (let c = s; c < s + len; c++) if (cells[c] === 1) { ok = false; break; }
      if (!ok) continue;
      if (s + len < n && cells[s + len] === 2) continue; // separator must be empty
      for (let c = s; c < s + len; c++) cur[c] = 2;
      rec(j + 1, s + len + 1);
      for (let c = s; c < s + len; c++) cur[c] = 1;
      if (stopped) return;
      // If the cell at s is filled-known, the block must cover it: no later
      // start can work once we pass it... only if s itself was the filled
      // cell; handled by the empty-run check above on the next iteration.
      if (cells[s] === 2) break;
    }
  }
  rec(0, 0);
  return { list, full: !stopped };
}

// ---------------------------------------------------------------------------
// Propagation with a worklist: only lines touching a changed cell are
// re-solved. Returns 1 if consistent (grid mutated in place), 0 on
// contradiction. `work` is a shared counter object for the work budget.
// ---------------------------------------------------------------------------
function propagate(W, H, rowClues, colClues, grid, work, dirtyRows, dirtyCols) {
  // dirtyRows/dirtyCols: Uint8Array flags (null = every line dirty, the
  // initial call). Lines already at a fixpoint need no re-solving: after a
  // branch only the touched line and the lines crossing it can change.
  const rowQ = dirtyRows ? dirtyRows.slice() : new Uint8Array(H).fill(1);
  const colQ = dirtyCols ? dirtyCols.slice() : new Uint8Array(W).fill(1);
  const rowCells = new Uint8Array(W);
  const colCells = new Uint8Array(H);
  let changed = true;
  while (changed) {
    changed = false;
    for (let r = 0; r < H; r++) {
      if (!rowQ[r]) continue;
      rowQ[r] = 0;
      for (let c = 0; c < W; c++) rowCells[c] = grid[r * W + c];
      work.n++;
      const f = solveLine(rowClues[r], rowCells);
      if (f === null) return 0;
      for (let c = 0; c < W; c++) {
        if (f[c] !== 0 && grid[r * W + c] === 0) {
          grid[r * W + c] = f[c];
          colQ[c] = 1;
          changed = true;
        }
      }
    }
    for (let c = 0; c < W; c++) {
      if (!colQ[c]) continue;
      colQ[c] = 0;
      for (let r = 0; r < H; r++) colCells[r] = grid[r * W + c];
      work.n++;
      const f = solveLine(colClues[c], colCells);
      if (f === null) return 0;
      for (let r = 0; r < H; r++) {
        if (f[r] !== 0 && grid[r * W + c] === 0) {
          grid[r * W + c] = f[r];
          rowQ[r] = 1;
          changed = true;
        }
      }
    }
  }
  return 1;
}

function countUnknown(grid) {
  let u = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === 0) u++;
  return u;
}

// Probing: take the line with the fewest unknown cells and try both values
// for each of its unknown cells. A value whose trial contradicts is ruled
// out, so the other value is forced. Returns 1 ok, 0 contradiction,
// 2 solved (grid completed by a trial). Mutates grid on forced cells.
function probe(W, H, rowClues, colClues, grid, state) {
  // Candidate lines sorted by unknown count (most constrained first).
  const cands = [];
  for (let r = 0; r < H; r++) {
    let u = 0;
    for (let c = 0; c < W; c++) if (grid[r * W + c] === 0) u++;
    if (u > 0) cands.push({ isRow: true, idx: r, unknowns: u });
  }
  for (let c = 0; c < W; c++) {
    let u = 0;
    for (let r = 0; r < H; r++) if (grid[r * W + c] === 0) u++;
    if (u > 0) cands.push({ isRow: false, idx: c, unknowns: u });
  }
  if (cands.length === 0) return 1;
  cands.sort((a, b) => a.unknowns - b.unknowns);
  // Probe the most constrained lines, stopping at the first that forces a
  // cell (caller re-probes after re-propagation).
  const probeLines = cands.slice(0, 5);
  for (const line of probeLines) {
    const dr = new Uint8Array(H);
    const dc = new Uint8Array(W);
    let forcedAny = false;
    const lineLen = line.isRow ? W : H;
    for (let p = 0; p < lineLen; p++) {
      const r = line.isRow ? line.idx : p;
      const c = line.isRow ? p : line.idx;
      const pos = r * W + c;
      if (grid[pos] !== 0) continue;
      let fillOk = true, emptyOk = true;
      for (const v of [2, 1]) {
        const trial = grid.slice();
        trial[pos] = v;
        const tdr = new Uint8Array(H);
        const tdc = new Uint8Array(W);
        tdr[r] = 1; tdc[c] = 1;
        const ok = propagate(W, H, rowClues, colClues, trial, state.work, tdr, tdc);
        if (!ok) { if (v === 2) fillOk = false; else emptyOk = false; }
        else if (countUnknown(trial) === 0) {
          grid.set(trial);
          return 2;
        }
      }
      if (!fillOk && !emptyOk) return 0;
      if (!fillOk) { grid[pos] = 1; forcedAny = true; dr[r] = 1; dc[c] = 1; }
      else if (!emptyOk) { grid[pos] = 2; forcedAny = true; dr[r] = 1; dc[c] = 1; }
      if (state.work.n > state.workLimit) return 1;
    }
    if (forcedAny) {
      // Grid was at a fixpoint before probing, so only the forced cells'
      // lines can change.
      if (!propagate(W, H, rowClues, colClues, grid, state.work, dr, dc)) return 0;
      return 3; // forced something, caller should probe again
    }
  }
  return 1; // nothing forced anywhere probed
}

function isSolved(W, H, rowClues, colClues, grid) {
  // A grid with no unknowns that propagated without contradiction satisfies
  // every clue by construction of the line solver.
  return countUnknown(grid) === 0;
}

// ---------------------------------------------------------------------------
// Deterministic backtracking search. Budget is counted in work units
// (line solves) and search nodes, never in wall-clock time.
// ---------------------------------------------------------------------------
const PLACEMENT_CAP = 64;

function search(W, H, rowClues, colClues, grid, state, dirtyRows, dirtyCols) {
  if (state.work.n > state.workLimit || state.nodes > state.nodeLimit) return null;
  state.nodes++;
  if (!propagate(W, H, rowClues, colClues, grid, state.work, dirtyRows ?? null, dirtyCols ?? null)) return null;
  // Probe until it stops forcing cells (or solves / contradicts).
  for (;;) {
    if (countUnknown(grid) === 0) return grid;
    const pr = probe(W, H, rowClues, colClues, grid, state);
    if (pr === 0) return null;
    if (pr === 2) return grid;
    if (pr === 3) continue; // probe forced cells and re-propagated already
    break;
  }
  const unknown = countUnknown(grid);
  if (unknown === 0) return grid;
  // Track the best partial grid seen (most cells determined).
  if (unknown < state.bestUnknown) {
    state.bestUnknown = unknown;
    state.best = grid.slice();
  }
  if (state.work.n > state.workLimit || state.nodes > state.nodeLimit) return null;

  // Pick the line with the fewest placements (>1), scanning rows then cols.
  let bestLine = null; // {isRow, idx, list}
  const rowCells = new Uint8Array(W);
  const colCells = new Uint8Array(H);
  for (let r = 0; r < H; r++) {
    let u = 0;
    for (let c = 0; c < W; c++) { rowCells[c] = grid[r * W + c]; if (grid[r * W + c] === 0) u++; }
    if (u === 0) continue;
    const e = enumPlacements(rowClues[r], rowCells, PLACEMENT_CAP + 1);
    if (!e.full) continue; // too many placements: try another line
    if (e.list.length <= 1) continue; // 0 = contradiction (propagate missed), 1 = forced
    if (bestLine === null || e.list.length < bestLine.list.length) {
      bestLine = { isRow: true, idx: r, list: e.list };
      if (e.list.length === 2) break;
    }
  }
  if (bestLine === null || bestLine.list.length > 2) {
    for (let c = 0; c < W; c++) {
      let u = 0;
      for (let r = 0; r < H; r++) { colCells[r] = grid[r * W + c]; if (grid[r * W + c] === 0) u++; }
      if (u === 0) continue;
      const e = enumPlacements(colClues[c], colCells, PLACEMENT_CAP + 1);
      if (!e.full) continue;
      if (e.list.length <= 1) continue;
      if (bestLine === null || e.list.length < bestLine.list.length) {
        bestLine = { isRow: false, idx: c, list: e.list };
        if (e.list.length === 2) break;
      }
    }
  }
  if (bestLine !== null) {
    for (const placement of bestLine.list) {
      const next = grid.slice();
      const dr = new Uint8Array(H);
      const dc = new Uint8Array(W);
      if (bestLine.isRow) {
        const r = bestLine.idx;
        dr[r] = 1;
        for (let c = 0; c < W; c++) {
          if (next[r * W + c] !== placement[c]) { next[r * W + c] = placement[c]; dc[c] = 1; }
        }
      } else {
        const c = bestLine.idx;
        dc[c] = 1;
        for (let r = 0; r < H; r++) {
          if (next[r * W + c] !== placement[r]) { next[r * W + c] = placement[r]; dr[r] = 1; }
        }
      }
      const res = search(W, H, rowClues, colClues, next, state, dr, dc);
      if (res !== null) return res;
      if (state.work.n > state.workLimit || state.nodes > state.nodeLimit) return null;
    }
    return null;
  }
  // Fallback: single-cell branch on the first unknown cell of the row with
  // the most known cells (deterministic order: filled first, then empty).
  let br = -1, bc = -1, bestKnown = -1;
  for (let r = 0; r < H; r++) {
    let known = 0, firstU = -1;
    for (let c = 0; c < W; c++) {
      if (grid[r * W + c] === 0) { if (firstU < 0) firstU = c; }
      else known++;
    }
    if (firstU >= 0 && known > bestKnown) { bestKnown = known; br = r; bc = firstU; }
  }
  if (br < 0) return null;
  for (const v of [2, 1]) {
    const next = grid.slice();
    next[br * W + bc] = v;
    const dr = new Uint8Array(H);
    const dc = new Uint8Array(W);
    dr[br] = 1; dc[bc] = 1;
    const res = search(W, H, rowClues, colClues, next, state, dr, dc);
    if (res !== null) return res;
    if (state.work.n > state.workLimit || state.nodes > state.nodeLimit) return null;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Puzzle parsing and per-instance solving.
// ---------------------------------------------------------------------------
function parsePuzzle(text) {
  const lines = text.split('\n');
  const [W, H] = lines[0].trim().split(/\s+/).map(Number);
  const parseClue = (s) => {
    const t = (s || '').trim();
    if (t === '' || t === '0') return [];
    return t.split(/\s+/).map(Number);
  };
  const rowClues = [];
  for (let r = 0; r < H; r++) rowClues.push(parseClue(lines[1 + r]));
  const colClues = [];
  for (let c = 0; c < W; c++) colClues.push(parseClue(lines[1 + H + c]));
  return { W, H, rowClues, colClues };
}

function solveInstance(puzzle, sharedWork, workLimit, globalLimit, nodeLimit) {
  const { W, H, rowClues, colClues } = puzzle;
  const grid = new Uint8Array(W * H);
  // `work` is shared across instances so the whole 10-instance run stays
  // inside one global work budget (the wall is 60 s for the set, and a run
  // past it scores nothing). The per-instance cap stops one hard puzzle
  // from eating the budget the other instances need; solved practice
  // instances need at most ~21k work, so 150k leaves ample headroom.
  const state = {
    work: sharedWork,
    workLimit: Math.min(sharedWork.n + workLimit, globalLimit),
    nodes: 0,
    nodeLimit,
    bestUnknown: W * H,
    best: null,
  };
  const solved = search(W, H, rowClues, colClues, grid, state);
  const finalGrid = solved !== null ? solved : (state.best !== null ? state.best : grid);
  return finalGrid;
}

function gridText(W, H, grid) {
  const rows = [];
  for (let r = 0; r < H; r++) {
    let s = '';
    for (let c = 0; c < W; c++) s += grid[r * W + c] === 2 ? '#' : '.';
    rows.push(s);
  }
  return rows.join('\n') + '\n';
}

// Work budget is counted in line solves, never in wall-clock time, so the
// run's length is bounded by construction on any set, practice or final.
function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(I).sort();
  const sharedWork = { n: 0 };
  for (const id of ids) {
    const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
    const grid = solveInstance(puzzle, sharedWork, 150000, 1500000, 3000);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle.W, puzzle.H, grid));
  }
}

main();
