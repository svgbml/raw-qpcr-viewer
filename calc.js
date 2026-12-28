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
  // The t value that leaves (1 - level) outside on both sides, for a whole number of degrees of freedom.
  student(df, level = 0.95) {
    const inside = (a) => { // the chance between -t and t, with a = atan(t / √df)
      const s = Math.sin(a), c = Math.cos(a), odd = df % 2;
      let term = odd ? c : 1, sum = df === 1 ? 0 : term;
      for (let k = odd ? 3 : 2; k < df; k += 2) { term *= c * c * (k - 1) / k; sum += term; }
      return odd ? 2 / Math.PI * (a + s * sum) : s * sum;
    };
    let lo = 0, hi = Math.PI / 2;
    for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (inside(mid) < level) lo = mid; else hi = mid; }
    return Math.tan(lo) * Math.sqrt(df);
  },
  // Relative expression per sample and target. refs: names of the reference targets, control: the sample that gets the value 1,
  // eff: efficiency in % by target (100 if absent). With 100% everywhere this is 2^-ΔΔCq, otherwise the method of Pfaffl.
  expression(run, refs, control, eff = {}) {
    const best = (a) => (run.analysed ? a.fileCq : a.cq) ?? null, groups = new Map(), samples = [], names = refs.filter((r) => run.targets.some((g) => g.name === r));
    for (const w of run.wells) for (const a of w.assays) {
      if (w.omit || !w.sample || a.task !== 'UNKNOWN') continue;
      if (!samples.includes(w.sample)) samples.push(w.sample);
      const k = JSON.stringify([w.sample, a.target]);
      if (!groups.has(k)) groups.set(k, { all: 0, v: [], file: null });
      const g = groups.get(k);
      g.all++;
      g.file ??= a.fileRq ?? null;
      if (best(a) !== null) g.v.push(best(a) * Math.log2(1 + (eff[a.target] ?? 100) / 100)); // in doublings
    }
    const stats = (sample, target) => {
      const g = groups.get(JSON.stringify([sample, target]));
      if (!g) return null;
      const n = g.v.length, mean = n ? g.v.reduce((a, b) => a + b, 0) / n : null;
      return { n, all: g.all, mean, var: n > 1 ? g.v.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1) : 0, file: g.file };
    };
    const delta = (sample, target) => {
      const g = stats(sample, target), r = names.map((x) => stats(sample, x));
      if (!g) return null;
      const out = { n: g.n, all: g.all, file: g.file, d: null, sd: null, se: null, df: 0, why: !g.n ? 'noCq' : !r.length || r.some((x) => !x?.n) ? 'noRef' : null };
      if (out.why) return out;
      const k = r.length, sum = (f) => r.reduce((s, x) => s + f(x), 0);
      out.d = g.mean - sum((x) => x.mean) / k;
      out.df = g.n + sum((x) => x.n) - 1 - k;
      if (g.n > 1 && r.every((x) => x.n > 1)) { out.sd = Math.sqrt(g.var + sum((x) => x.var) / k ** 2); out.se = Math.sqrt(g.var / g.n + sum((x) => x.var / x.n) / k ** 2); }
      return out;
    };
    return run.targets.filter((g) => !names.includes(g.name)).flatMap((g) => {
      const zero = delta(control, g.name);
      return samples.flatMap((sample) => {
        const s = delta(sample, g.name);
        if (!s) return [];
        const why = s.why ?? (zero?.d === null || !zero ? 'noControl' : null), dd = why ? null : s.d - zero.d, t = s.se !== null ? Calc.student(s.df) * s.se : null;
        return [{ sample, target: g.name, n: s.n, all: s.all, dcq: s.d, sd: s.sd, why, ddcq: dd, rq: why ? null : 2 ** -dd, lo: why || t === null ? null : 2 ** (-dd - t), hi: why || t === null ? null : 2 ** (-dd + t), file: s.file }];
      });
    });
  },
  // Genotypes from the signal of both alleles. The angle of a well in the graph, 0° for only allele 1 and 90° for only allele 2, decides.
  // own: { [marker]: { cut, low, high } }, limits typed by the person.
  genotypes(run, own = {}) {
    const EDGE = 3; // a well this close to a limit, in degrees, gets no genotype
    for (const m of run.markers) {
      const list = run.wells.flatMap((w) => (w.calls ?? []).filter((c) => c.marker === m.name).map((c) => ({ w, c })));
      for (const { c } of list) {
        const ok = Number.isFinite(c.x) && Number.isFinite(c.y), x = Math.max(0, c.x), y = Math.max(0, c.y);
        c.signal = ok ? Math.hypot(x, y) : null;
        c.angle = ok && c.signal ? Math.atan2(y, x) * 180 / Math.PI : null;
      }
      const use = list.filter(({ w, c }) => !w.omit && c.signal !== null), blank = Calc.median(use.filter(({ c }) => c.task === 'NTC').map(({ c }) => c.signal)), top = Math.max(0, ...use.map(({ c }) => c.signal));
      const o = own[m.name] ?? {};
      Object.assign(m, { blank, auto: Math.max(3 * (blank ?? 0), 0.2 * top), low: o.low ?? 22.5, high: o.high ?? 67.5 });
      m.cut = o.cut ?? m.auto;
      for (const { c } of list) {
        const near = [m.low, m.high].some((v) => Math.abs(c.angle - v) < EDGE);
        c.call = c.task === 'NTC' ? 'NTC' : c.angle === null || c.signal < m.cut || near ? 'none' : c.angle < m.low ? '11' : c.angle > m.high ? '22' : '12';
      }
      m.weak = use.some(({ c }) => c.task !== 'NTC') && !use.some(({ c }) => c.task !== 'NTC' && c.signal >= m.cut);
      m.dirty = use.filter(({ c }) => c.task === 'NTC' && c.signal >= m.cut).length;
      m.stored = list.some(({ c }) => c.fileCall);
      // the same sample with different genotypes
      for (const key of ['fileCall', 'call']) {
        const seen = new Map(), real = (c) => ['11', '12', '22'].includes(c[key]);
        for (const { w, c } of use) if (w.sample && real(c)) seen.set(w.sample, (seen.get(w.sample) ?? new Set()).add(c[key]));
        for (const { w, c } of list) c[key === 'call' ? 'clash' : 'fileClash'] = !w.omit && real(c) && seen.get(w.sample)?.size > 1;
      }
    }
    return run;
  },
  genotypeName: (m, call) => ({ 11: `${m.alleles[0]}/${m.alleles[0]}`, 12: m.alleles.join('/'), 22: `${m.alleles[1]}/${m.alleles[1]}` }[call] ?? null),
  // The melt curve as -dF/dT. The one from the file is used if it is there.
  derivative(m) {
    if (m.d?.length && m.dt?.length === m.d.length) return { t: m.dt, d: m.d };
    const p = m.t.map((t, i) => [t, m.f[i]]).filter(([t, f]) => Number.isFinite(t) && Number.isFinite(f)).sort((a, b) => a[0] - b[0]), t = [], d = [];
    for (let i = 2; i < p.length - 2; i++) { const s = p.slice(i - 2, i + 3); t.push(p[i][0]); d.push(-Calc.line(s.map((x) => x[0]), s.map((x) => x[1])).slope); }
    return { t, d };
  },
};
globalThis.Calc = Calc;
