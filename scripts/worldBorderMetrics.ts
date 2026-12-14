/**
 * Quantitative border orientation metric (±5° around X/Z axes) and per-region area stats
 * for Phase 1 QA (`qa:worldmap`).
 *
 * Traces dual-grid boundary polylines between every pair of adjacent land regions, then
 * estimates the local tangent at every boundary step using a centered chord window
 * (`pts[i + k] - pts[i - k]`, default half-window `k = 6` grid steps ≈ 96 m span at 8 m/px).
 * This removes 1-pixel raster staircase bias without Douglas-Peucker split-phase aliasing.
 *
 * Note on ±5° vs ±10°:
 * For uniformly oriented borders (e.g. a smooth circle), ±10° covers 4×20°/360° = 22.2%,
 * making "< 15%" mathematically unreachable. At ±5°, a circle scores 4×10°/360° = 11.1%,
 * making "< 15%" a meaningful, achievable test against grid-aligned borders.
 */

export interface BorderMetricResult {
  totalBorderLengthMeters: number;
  axisAlignedLengthMeters: number;
  axisAlignedPct: number;
  polylineCount: number;
  sampleCount: number;
  toleranceDeg: number;
  windowHalfSteps: number;
}

interface Pt {
  x: number;
  y: number;
}

/**
 * Computes the arc-length-weighted fraction of land-border tangents within `toleranceDeg`
 * (default 5°) of the X or Z axes.
 * `regionGrid` has dimensions `W * H`; negative values mean water/outside and are ignored.
 */
export function computeAxisAlignedBorderMetric(
  regionGrid: Int16Array,
  W: number,
  H: number,
  mpp: number,
  options?: { toleranceDeg?: number; windowHalfSteps?: number },
): BorderMetricResult {
  const toleranceDeg = options?.toleranceDeg ?? 5;
  const windowHalfSteps = options?.windowHalfSteps ?? 6;
  const V = W + 1; // dual vertex stride

  // Group undirected dual edges by unordered land region pair
  const pairEdges = new Map<number, Array<[number, number]>>();
  const addEdge = (r1: number, r2: number, u: number, v: number): void => {
    const lo = r1 < r2 ? r1 : r2;
    const hi = r1 < r2 ? r2 : r1;
    const key = lo * 1024 + hi;
    let list = pairEdges.get(key);
    if (!list) {
      list = [];
      pairEdges.set(key, list);
    }
    list.push([u, v]);
  };

  for (let j = 0; j < H; j++) {
    const row = j * W;
    for (let i = 0; i < W; i++) {
      const r = regionGrid[row + i];
      if (r < 0) continue;
      if (i + 1 < W) {
        const rr = regionGrid[row + i + 1];
        if (rr >= 0 && rr !== r) {
          addEdge(r, rr, j * V + (i + 1), (j + 1) * V + (i + 1));
        }
      }
      if (j + 1 < H) {
        const rb = regionGrid[row + W + i];
        if (rb >= 0 && rb !== r) {
          addEdge(r, rb, (j + 1) * V + i, (j + 1) * V + (i + 1));
        }
      }
    }
  }

  let totalLenPx = 0;
  let axisLenPx = 0;
  let polylineCount = 0;
  let sampleCount = 0;

  const toPt = (vid: number): Pt => ({ x: vid % V, y: Math.floor(vid / V) });

  for (const edges of pairEdges.values()) {
    const adj = new Map<number, number[]>();
    for (let ei = 0; ei < edges.length; ei++) {
      const [u, v] = edges[ei];
      let lu = adj.get(u);
      if (!lu) adj.set(u, (lu = []));
      lu.push(ei);
      let lv = adj.get(v);
      if (!lv) adj.set(v, (lv = []));
      lv.push(ei);
    }

    const used = new Uint8Array(edges.length);

    const traceFrom = (startVertex: number, firstEdge: number): void => {
      const chain: Pt[] = [toPt(startVertex)];
      let cur = startVertex;
      let ei: number | undefined = firstEdge;
      while (ei !== undefined) {
        used[ei] = 1;
        const [u, v] = edges[ei];
        const next = u === cur ? v : u;
        chain.push(toPt(next));
        cur = next;
        if (cur === startVertex) break;
        const inc = adj.get(cur)!;
        if (inc.length !== 2) break;
        ei = inc.find((e) => !used[e]);
      }

      const closed =
        chain.length > 2 &&
        chain[0].x === chain[chain.length - 1].x &&
        chain[0].y === chain[chain.length - 1].y;
      const pts = closed ? chain.slice(0, -1) : chain;
      const n = pts.length;
      if (n < 2) return;

      polylineCount++;
      const k = Math.max(1, Math.min(windowHalfSteps, Math.floor((n - 1) / 2)));

      // Evaluate centered tangent chord at each sample along the polyline
      const stepCount = closed ? n : n - 1;
      for (let i = 0; i < stepCount; i++) {
        let a: Pt;
        let b: Pt;
        if (closed) {
          a = pts[(i - k + n) % n];
          b = pts[(i + k) % n];
        } else {
          const i0 = Math.max(0, i - k);
          const i1 = Math.min(n - 1, i + k);
          a = pts[i0];
          b = pts[i1];
        }
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const chordLen = Math.hypot(dx, dy);
        if (chordLen < 1e-6) continue;

        // Weight each sample by local Euclidean arc increment (~chordLen / (2*k) corrects staircase L1 vs L2 length)
        const spanSteps = closed ? 2 * k : Math.min(n - 1, i + k) - Math.max(0, i - k);
        const weight = chordLen / Math.max(1, spanSteps);

        sampleCount++;
        totalLenPx += weight;
        const angDeg = Math.abs((Math.atan2(dy, dx) * 180) / Math.PI) % 90;
        if (angDeg <= toleranceDeg || angDeg >= 90 - toleranceDeg) {
          axisLenPx += weight;
        }
      }
    };

    // 1) Open chains starting at endpoints/junctions (degree !== 2)
    for (const [vid, inc] of adj) {
      if (inc.length === 2) continue;
      for (const ei of inc) {
        if (!used[ei]) traceFrom(vid, ei);
      }
    }
    // 2) Remaining closed loops
    for (let ei = 0; ei < edges.length; ei++) {
      if (!used[ei]) traceFrom(edges[ei][0], ei);
    }
  }

  return {
    totalBorderLengthMeters: totalLenPx * mpp,
    axisAlignedLengthMeters: axisLenPx * mpp,
    axisAlignedPct: totalLenPx > 0 ? (axisLenPx / totalLenPx) * 100 : 0,
    polylineCount,
    sampleCount,
    toleranceDeg,
    windowHalfSteps,
  };
}

export interface SyntheticValidationReport {
  gridPct: number;
  circlePct: number;
  diagonalPct: number;
  passed: boolean;
}

/** Validates the ±5° border orientation metric on synthetic grid, circle, and 45° diagonal shapes. */
export function runSyntheticBorderValidation(): SyntheticValidationReport {
  // 1. 4x4 axis-aligned grid (200x200) -> should score ~100%
  const gw = 200;
  const grid = new Int16Array(gw * gw);
  for (let j = 0; j < gw; j++) {
    for (let i = 0; i < gw; i++) {
      grid[j * gw + i] = Math.floor(j / 50) * 4 + Math.floor(i / 50);
    }
  }
  const gridRes = computeAxisAlignedBorderMetric(grid, gw, gw, 8);

  // 2. Smooth circle (radius 95 px inside 240x240) -> theoretical 4*10/360 = 11.11%
  const cw = 240;
  const circle = new Int16Array(cw * cw);
  for (let j = 0; j < cw; j++) {
    for (let i = 0; i < cw; i++) {
      circle[j * cw + i] = Math.hypot(i - 120, j - 120) <= 95 ? 1 : 0;
    }
  }
  const circleRes = computeAxisAlignedBorderMetric(circle, cw, cw, 8);

  // 3. 45-degree diagonal split (200x200) -> should score ~0%
  const diag = new Int16Array(gw * gw);
  for (let j = 0; j < gw; j++) {
    for (let i = 0; i < gw; i++) {
      diag[j * gw + i] = i > j ? 1 : 0;
    }
  }
  const diagRes = computeAxisAlignedBorderMetric(diag, gw, gw, 8);

  const passed =
    gridRes.axisAlignedPct >= 99.0 &&
    circleRes.axisAlignedPct >= 8.0 &&
    circleRes.axisAlignedPct <= 14.5 &&
    diagRes.axisAlignedPct <= 2.0;

  return {
    gridPct: Math.round(gridRes.axisAlignedPct * 100) / 100,
    circlePct: Math.round(circleRes.axisAlignedPct * 100) / 100,
    diagonalPct: Math.round(diagRes.axisAlignedPct * 100) / 100,
    passed,
  };
}
