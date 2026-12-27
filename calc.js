'use strict';
// Baseline, threshold, Cq, melt curve and standard curve, without anything from the screen.
const Calc = {
  wellName: (i, cols) => { let r = Math.floor(i / cols), s = ''; do { s = String.fromCharCode(65 + (r % 26)) + s; r = Math.floor(r / 26) - 1; } while (r >= 0); return s + ((i % cols) + 1); },
  median(list) { const s = list.filter(Number.isFinite).sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; },
  line(x, y) { // least squares; sd is the spread of the points around the line
    const n = x.length, mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n;
    let xx = 0, xy = 0, yy = 0;
    for (let i = 0; i < n; i++) { xx += (x[i] - mx) ** 2; xy += (x[i] - mx) * (y[i] - my); yy += (y[i] - my) ** 2; }
    const slope = xx ? xy / xx : 0, rest = Math.max(0, yy - slope * xy);
    return { slope, at0: my - slope * mx, sd: n > 2 ? Math.sqrt(rest / (n - 2)) : 0, r2: yy ? 1 - rest / yy : 0 };
  },
  // Where does the curve go through the threshold for good? A curve that ends below it has no Cq.
  crossing(cycles, y, threshold) {
    let i = y.length - 1;
    if (!(y[i] >= threshold)) return null;
    while (i > 0 && y[i - 1] >= threshold) i--;
    if (!i || !Number.isFinite(y[i - 1])) return null;
    const [a, b, c] = y[i - 1] > 0 ? [y[i - 1], y[i], threshold].map(Math.log) : [y[i - 1], y[i], threshold]; // growth is a straight line on a log scale
    return cycles[i - 1] + (c - a) / (b - a) * (cycles[i] - cycles[i - 1]);
  },
  // A straight line through the cycles from 3 up to six before the bend, or a flat line if there are fewer than five.
  baseline(cycles, rn) {
    const line = (from, to) => {
      const at = cycles.flatMap((c, i) => (c >= from && c <= to && Number.isFinite(rn[i]) ? [i] : [])), y = at.map((i) => rn[i]);
      if (at.length < 3) return null;
      const f = at.length < 5 ? { slope: 0, at0: Calc.median(y), sd: 0 } : Calc.line(at.map((i) => cycles[i]), y);
      return { drn: rn.map((v, i) => v - f.at0 - f.slope * cycles[i]), sd: f.sd };
    };
    const bend = Calc.bend(cycles, rn), last = cycles[cycles.length - 1], all = line(Math.min(3, last - 2), last);
    if (bend === null) return all;
    const end = Math.max(3, bend - 6), fit = line(end < 5 ? 1 : 3, end);
    return !fit || Math.max(...fit.drn.filter(Number.isFinite)) < 10 * fit.sd ? all : fit; // nothing rises: the whole curve is baseline
  },
  // The cycle at which the curve bends upward the most: the peak of the second derivative, each over five readings.
  bend(cycles, y) {
    let best = -Infinity, at = null;
    for (let i = 2; i < y.length - 2; i++) { const d = 2 * y[i - 2] - y[i - 1] - 2 * y[i] - y[i + 1] + 2 * y[i + 2]; if (d > best) { best = d; at = cycles[i]; } }
    return at;
  },
  // Fills in drn, cq and mean values. own: thresholds typed by the person, by target.
  analyse(run, own = {}) {
    const cycles = run.cycleNumbers, of = new Map(run.targets.map((g) => [g.name, []]));
    for (const w of run.wells) for (const a of w.assays) {
      of.get(a.target).push(a);
      a.omit = w.omit;
      if (!a.rn?.length) { a.curve = null; continue; }
      if (a.drn?.length) { a.curve = a.drn; a.sd = null; continue; }
      const b = Calc.baseline(cycles, a.rn);
      a.curve = b?.drn ?? null;
      a.sd = b?.sd ?? null;
    }
    for (const g of run.targets) {
      const all = of.get(g.name).filter((a) => a.curve && !a.omit);
      [g.threshold, g.source] = own[g.name] > 0 ? [own[g.name], 'own'] : Calc.threshold(cycles, all, g);
      for (const a of of.get(g.name)) a.cq = a.curve && g.threshold ? Calc.crossing(cycles, a.curve, g.threshold) : null;
    }
    // replicates: the same sample, target and quantity; omitted wells do not count
    const groups = new Map(), best = (a) => (run.analysed ? a.fileCq : a.cq) ?? null;
    for (const w of run.wells) for (const a of w.assays) {
      a.group = JSON.stringify([w.sample, a.target, a.task, a.task === 'STANDARD' ? a.quantity : null]);
      if (!groups.has(a.group)) groups.set(a.group, []);
      if (!w.omit && w.sample && best(a) !== null) groups.get(a.group).push(best(a));
    }
    for (const w of run.wells) for (const a of w.assays) {
      const v = groups.get(a.group), mean = v.length ? v.reduce((x, y) => x + y, 0) / v.length : null;
      Object.assign(a, { n: v.length, mean, spread: v.length > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / (v.length - 1)) : null });
    }
    for (const g of run.targets) {
      const s = of.get(g.name).filter((a) => a.task === 'STANDARD' && a.quantity > 0 && !a.omit && best(a) !== null);
      g.standard = null;
      if (new Set(s.map((a) => a.quantity)).size >= 3) {
        const fit = Calc.line(s.map((a) => Math.log10(a.quantity)), s.map(best));
        g.standard = { slope: fit.slope, r2: fit.r2, efficiency: fit.slope < 0 ? (10 ** (-1 / fit.slope) - 1) * 100 : null, n: s.length };
      }
      g.ntc = of.get(g.name).filter((a) => a.task === 'NTC' && !a.omit && best(a) !== null).length;
      g.wells = of.get(g.name).length;
    }
    return run;
  },
  threshold(cycles, assays, target) {
    const stored = Calc.median(assays.map((a) => a.fileThreshold).filter((n) => n > 0));
    if (stored) return [stored, 'file'];
    if (target.setting > 0) return [target.setting, 'file'];
    // The software chose it and did not write it down: read the height of its own curves at its own Cq.
    const heights = assays.filter((a) => a.fileCq && a.drn?.length).map((a) => {
      const i = cycles.findLastIndex((c) => c <= a.fileCq), f = a.fileCq - cycles[i], p = a.drn[i], q = a.drn[i + 1];
      return p > 0 && q > 0 ? p * (q / p) ** f : NaN;
    }).filter(Number.isFinite);
    const mid = Calc.median(heights);
    if (mid && Calc.median(heights.map((h) => Math.abs(h / mid - 1))) < 0.1) return [mid, 'derived'];
    if (cycles.length < 10) return [null, 'none']; // too short to tell growth from noise
    // Otherwise ten times the noise of the baseline, but at least 2% of the highest curve so that drift does not count as growth.
    const sd = Calc.median(assays.map((a) => a.sd ?? Calc.baseline(cycles, a.curve)?.sd)), top = Math.max(0, ...assays.flatMap((a) => a.curve.filter(Number.isFinite)));
    return sd === null || !top ? [null, 'none'] : [Math.max(10 * sd, 0.02 * top), 'auto'];
  },
  // The melt curve as -dF/dT. The one from the file is used if it is there.
  derivative(m) {
    if (m.d?.length && m.dt?.length === m.d.length) return { t: m.dt, d: m.d };
    const p = m.t.map((t, i) => [t, m.f[i]]).filter(([t, f]) => Number.isFinite(t) && Number.isFinite(f)).sort((a, b) => a[0] - b[0]), t = [], d = [];
    for (let i = 2; i < p.length - 2; i++) { const s = p.slice(i - 2, i + 3); t.push(p[i][0]); d.push(-Calc.line(s.map((x) => x[0]), s.map((x) => x[1])).slope); }
    return { t, d };
  },
};
globalThis.Calc = Calc;
