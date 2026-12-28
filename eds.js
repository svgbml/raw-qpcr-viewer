'use strict';
// Reads .eds files from Applied Biosystems instruments, without anything from the screen.
// An .eds file is a zip in one of three layouts:
//   apldbio/sds/*.xml and multicomponentdata.xml   QuantStudio 3, 5, 6, 7, 12K Flex, ViiA 7
//   the same with multicomponent_data.txt           7500 and StepOne
//   setup/, run/ and primary/ with JSON             Design & Analysis 2, QuantStudio Pro
// Some files mix the first and the last, so every part is looked up on its own.
const MAX = 300e6; // refuse a part larger than this, so that a damaged file cannot fill the memory

// the names that the older files use for the instrument; an unknown one is left out
const INSTRUMENTS = { appletini: 'QuantStudio 3/5', sds7500: '7500', sds7500fast: '7500 Fast', steponeplus: 'StepOnePlus', stepone: 'StepOne' };

const Zip = {
  table: Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; }),
  sum(bytes) { let c = -1; for (const b of bytes) c = Zip.table[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; },
  // name in lower case with forward slashes -> function that returns the text
  open(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files = new Map();
    let end = bytes.length - 22;
    const low = Math.max(0, end - 65535);
    while (end >= low && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < low || end < 0) throw new Error('zip');
    let at = v.getUint32(end + 16, true);
    for (let n = v.getUint16(end + 10, true); n > 0; n--) {
      if (at + 46 > bytes.length || v.getUint32(at, true) !== 0x02014b50) throw new Error('zip');
      const flags = v.getUint16(at + 8, true), method = v.getUint16(at + 10, true), sum = v.getUint32(at + 16, true), packed = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true);
      const [a, b, c] = [28, 30, 32].map((o) => v.getUint16(at + o, true)), local = v.getUint32(at + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + a)).replaceAll('\\', '/').toLowerCase();
      files.set(name, async () => {
        if (flags & 1 || size > MAX || local + 30 > bytes.length || v.getUint32(local, true) !== 0x04034b50) throw new Error('zip');
        const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
        const part = bytes.subarray(from, from + packed);
        if (part.length < packed) throw new Error('zip');
        const text = (b) => { if (Zip.sum(b) !== sum) throw new Error('zip'); return new TextDecoder().decode(b); }; // a damaged part must not pass for data
        if (method === 0) return text(part);
        if (method !== 8) throw new Error('zip');
        const reader = new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), out = new Uint8Array(size);
        let done = 0;
        for (let r = await reader.read(); !r.done; r = await reader.read()) {
          if (done + r.value.length > size) throw new Error('zip');
          out.set(r.value, done);
          done += r.value.length;
        }
        if (done < size) throw new Error('zip');
        return text(out);
      });
      at += 46 + a + b + c;
    }
    return files;
  },
};

const Xml = {
  // Enough XML for these files: elements, attributes and text. Works the same in the browser and in the tests.
  parse(text) {
    const root = { name: '', attrs: {}, kids: [], text: '' }, open = [root];
    const plain = (s) => s.replace(/&(?:#x([\da-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi, (_, h, d, n) => (n ? { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[n.toLowerCase()] : String.fromCodePoint(Math.min(0x10ffff, h ? parseInt(h, 16) : +d))));
    for (const [, cdata, close, name, attrs, empty, words] of text.matchAll(/<!\[CDATA\[([\s\S]*?)\]\]>|<[!?][^>]*>|<(\/?)([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g)) {
      const top = open[open.length - 1];
      if (cdata !== undefined) top.text += cdata;
      else if (words !== undefined) { if (words.trim()) top.text += plain(words); }
      else if (name && close) { if (open.length > 1) open.pop(); }
      else if (name) {
        const node = { name, attrs: {}, kids: [], text: '' };
        for (const [, k, q] of attrs.matchAll(/([\w:.-]+)\s*=\s*("[^"]*"|'[^']*')/g)) node.attrs[k] = plain(q.slice(1, -1));
        top.kids.push(node);
        if (!empty) open.push(node);
      }
    }
    return root;
  },
  all(node, name, out = []) { for (const k of node.kids) { if (k.name === name) out.push(k); else Xml.all(k, name, out); } return out; },
  one(node, path) { for (const name of path.split('/')) { node = node && Xml.all(node, name)[0]; } return node; },
  text(node, path) { return node ? Xml.one(node, path)?.text.trim() ?? '' : ''; },
};

const Eds = {
  async read(bytes) {
    const files = Zip.open(bytes), sds = (n) => files.get(`apldbio/sds/${n}`)?.();
    const json = async (n) => { const s = await files.get(n)?.(); return s ? Eds.json(s) : null; };
    const xml = async (n) => { const s = await sds(n); return s ? Xml.parse(s) : null; };
    if (![...files.keys()].some((n) => n.startsWith('apldbio/sds/') || n === 'setup/plate_setup.json' || n === 'summary.json')) throw new Error('eds');
    const manifest = await sds('manifest.mf') ?? await files.get('manifest.mf')?.() ?? '';
    const said = (k) => manifest.match(new RegExp(`^${k}:\\s*(.+?)\\s*$`, 'mi'))?.[1] ?? '';
    const [experiment, plateXml, tc, protocol, summary, runJson, plateJson, method] = [
      await xml('experiment.xml'), await xml('plate_setup.xml'), await xml('tcprotocol.xml'), await xml('analysis_protocol.xml'),
      await json('summary.json'), await json('run/run_summary.json'), await json('setup/plate_setup.json'), await json('setup/run_method.json')];
    const run = {
      name: summary?.name || Xml.text(experiment, 'Name'), notes: [],
      instrument: runJson?.instrumentName || summary?.instrumentType || (INSTRUMENTS[Xml.text(experiment, 'InstrumentTypeId')] ?? ''),
      software: said('Implementation-Version').startsWith(said('Implementation-Title').split(' ')[0]) ? said('Implementation-Version') : `${said('Implementation-Title')} ${said('Implementation-Version')}`.trim(),
      type: experiment ? Xml.text(Xml.one(experiment, 'Type'), 'Name') : '',
      operator: runJson?.operator || Xml.text(experiment, 'Operator'),
      state: summary?.runStatus || Xml.text(experiment, 'RunState'),
      started: Number(runJson?.startTime || Xml.text(experiment, 'RunStartTime')) || null,
      ended: Number(runJson?.endTime || Xml.text(experiment, 'RunEndTime')) || null,
    };
    Object.assign(run, method ? Eds.methodJson(method) : Eds.methodXml(tc));
    const plate = plateJson ? Eds.plateJson(plateJson) : Eds.plateXml(plateXml);
    Object.assign(run, { rows: plate.rows, cols: plate.cols, passive: plate.passive, genotyping: plate.genotyping });
    const wells = plate.wells, count = run.rows * run.cols;
    const well = (i) => { if (!wells.has(i)) wells.set(i, { index: i, sample: '', omit: false, assays: [] }); return wells.get(i); };
    run.markers = plate.markers ?? [];

    // the signal of every dye, per well and per reading
    const mcJson = await json('primary/multicomponent_data.json'), mcXml = mcJson ? null : await sds('multicomponentdata.xml'), mcText = mcJson || mcXml ? null : await sds('multicomponent_data.txt');
    const mc = mcJson ? Eds.signalJson(mcJson) : mcXml ? Eds.signalXml(mcXml) : mcText ? Eds.signalText(mcText, run.cycles) : { points: [], wells: new Map() };
    const settings = Eds.settings(protocol), { amp, melt, pre, post } = Eds.choose(mc.points, run.stages, settings);
    Object.assign(run, { reference: settings.reference, control: settings.control });
    run.cycleNumbers = amp.map((i) => mc.points[i].cycle);

    // what the instrument software worked out, if the run was analysed
    const primary = await json('primary/analysis_result.json');
    const results = primary ? Eds.resultJson(primary) : Eds.resultText(await sds('analysis_result.txt') ?? '');
    if (results.some((r) => r.genotyping)) results.push(...Eds.resultText(await sds('sc_result.txt') ?? '')); // the curves and Ct of each allele
    const meltResults = Eds.resultText(await sds('meltcuve_result.txt') ?? ''); // this is how the software spells it
    if (results.some((r) => r.genotyping)) run.genotyping = true;
    const assay = (w, target) => { let a = w.assays.find((x) => x.target === target); if (!a) w.assays.push(a = { target, dye: '', task: 'UNKNOWN', quantity: null }); return a; };
    for (const r of results) {
      if (!(r.well >= 0 && r.well < count)) continue;
      const w = well(r.well);
      if (!w.sample) w.sample = r.sample;
      if (r.genotyping) {
        let c = w.calls?.find((x) => x.marker === r.marker);
        if (!c) (w.calls ??= []).push(c = { marker: r.marker, task: r.task });
        if (!run.markers.some((m) => m.name === r.marker)) run.markers.push({ name: r.marker, alleles: ['1', '2'], dyes: ['', ''] });
        Object.assign(c, { x: r.x, y: r.y, fileCall: r.call, confidence: r.confidence, method: r.method });
        continue;
      }
      const a = assay(w, r.target);
      // The software writes the number of cycles as Ct when there is none.
      const none = r.cq === null || r.cq < 0 || (run.cycles > 0 && r.cq >= run.cycles);
      Object.assign(a, { fileCq: none ? null : r.cq, analysed: r.analysed, rn: r.rn, drn: r.drn, fileThreshold: r.threshold ?? null });
      if (r.omit) w.omit = true;
      if (r.tm) a.tm = r.tm;
      if (r.melt) a.melt = r.melt;
      if (r.rq) a.fileRq = r.rq;
    }
    for (const r of meltResults) if (r.well >= 0 && r.well < count) Object.assign(assay(well(r.well), r.target), { tm: r.tm, ...(r.melt && { melt: r.melt }) });

    const passive = run.passive;
    for (const [i, s] of mc.wells) {
      if (i < 0 || i >= count) continue;
      const w = well(i), dyes = Object.keys(s.dyes), pick = (list, idx) => idx.map((k) => list[k] ?? NaN);
      const ref = dyes.find((d) => Eds.same(d, passive));
      w.dyes = Object.fromEntries(dyes.map((d) => [d, pick(s.dyes[d], amp)]));
      const others = dyes.filter((d) => d !== ref);
      if (!w.assays.length && !plate.wells.has(i)) continue;
      if (!w.assays.length) for (const d of others) if (w.sample || run.genotyping) w.assays.push({ target: d, dye: d, task: 'UNKNOWN', quantity: null });
      for (const a of w.assays) {
        const dye = others.find((d) => Eds.same(d, a.dye)) ?? (others.length === 1 ? others[0] : null);
        if (!dye) continue;
        a.dye = dye;
        const normal = (idx) => idx.map((k) => (ref ? s.dyes[dye][k] / s.dyes[ref][k] : s.dyes[dye][k]) ?? NaN);
        if (!a.rn?.length && amp.length) a.rn = normal(amp);
        if (!a.melt && melt.length > 4 && s.temps) a.melt = { t: pick(s.temps, melt), f: normal(melt) };
      }
      // Genotyping: the signal at the end minus the signal before the PCR, per allele. The software stores exactly this as RnX and RnY.
      for (const c of w.calls ?? []) {
        if (c.x !== undefined && c.x !== null) continue;
        const m = run.markers.find((x) => x.name === c.marker);
        [c.x, c.y] = m.dyes.map((name) => {
          const dye = others.find((d) => Eds.same(d, name)), at = (k) => (ref ? s.dyes[dye][k] / s.dyes[ref][k] : s.dyes[dye][k]) ?? NaN, end = post ?? amp[amp.length - 1];
          if (!dye || end === undefined) return null;
          const first = pre !== null ? at(pre) : amp.length >= 15 ? Calc.median(amp.slice(0, 5).map(at)) : NaN, v = at(end) - first;
          return Number.isFinite(v) ? v : null;
        });
      }
    }
    run.normalised = !!passive && [...mc.wells.values()].some((s) => Object.keys(s.dyes).some((d) => Eds.same(d, passive)));
    run.wells = [...wells.values()].filter((w) => w.index >= 0 && w.index < count && (w.sample || w.assays.length || w.calls)).sort((a, b) => a.index - b.index);
    const used = run.wells.flatMap((w) => w.assays);
    if (!run.cycleNumbers.length) run.cycleNumbers = Array.from({ length: Math.max(0, ...used.map((a) => a.rn?.length ?? 0)) }, (_, i) => i + 1);
    run.targets = [...new Map(used.map((a) => [a.target, { name: a.target, dye: a.dye, setting: settings.targets[a.target] ?? settings.targets[''] ?? null }])).values()];
    run.analysed = used.some((a) => a.analysed);
    if (!used.some((a) => a.rn?.length)) run.notes.push(run.wells.length ? 'noCurves' : 'empty');
    else if (!run.analysed && !run.genotyping) run.notes.push('noAnalysis');
    if (run.genotyping && !run.wells.some((w) => w.calls?.some((c) => Number.isFinite(c.x)))) run.notes.push('genotyping');
    return run;
  },

  same: (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase(),
  number: (s) => { const n = s === null || s === undefined || String(s).trim() === '' ? NaN : Number(s); return Number.isFinite(n) ? n : null; },
  // These files can hold NaN and Infinity, which JSON does not know.
  json(s) { return JSON.parse(s.replace(/^\uFEFF/, '').replace(/"(?:[^"\\]|\\.)*"|-?\bInfinity\b|\bNaN\b/g, (m) => (m[0] === '"' ? m : 'null'))); },
  size(kind) { // TYPE_16X24, BLOCK_384W
    const grid = /(\d+)X(\d+)/i.exec(kind), wells = Number(/(\d+)W/i.exec(kind)?.[1]);
    if (grid) return [Number(grid[1]), Number(grid[2])];
    return { 48: [6, 8], 96: [8, 12], 384: [16, 24], 3072: [48, 64] }[wells] ?? [8, 12];
  },

  // ---------- the plate ----------
  plateXml(x) {
    const out = { wells: new Map(), rows: 8, cols: 12, passive: '', genotyping: false, markers: [] };
    if (!x) return out;
    const rows = Number(Xml.text(x, 'Rows')), cols = Number(Xml.text(x, 'Columns'));
    [out.rows, out.cols] = rows > 0 && cols > 0 && rows * cols <= 3072 ? [rows, cols] : Eds.size(Xml.text(x, 'PlateKind/Type'));
    const passive = Xml.text(x, 'PassiveReferenceDye');
    out.passive = /^(null|none)?$/i.test(passive) ? '' : passive;
    const well = (i) => { if (!out.wells.has(i)) out.wells.set(i, { index: i, sample: '', omit: false, assays: [] }); return out.wells.get(i); };
    for (const map of Xml.all(x, 'FeatureMap')) {
      const id = Xml.text(map, 'Feature/Id'), values = Xml.all(map, 'FeatureValue');
      if (id === 'marker-task' && values.length) out.genotyping = true;
      for (const v of values) {
        const i = Number(Xml.text(v, 'Index'));
        if (id === 'sample') well(i).sample = Xml.text(v, 'Sample/Name');
        if (id === 'marker-task') for (const d of Xml.all(v, 'MarkerTask')) {
          const m = Xml.one(d, 'Marker'), alleles = ['Allele1', 'Allele2'].map((k) => m && Xml.one(m, k)), name = m?.kids.find((k) => k.name === 'Name')?.text.trim() ?? '', task = Eds.task(Xml.text(d, 'Task'));
          if (!out.markers.some((x) => x.name === name)) out.markers.push({ name, alleles: alleles.map((a, k) => Xml.text(a, 'Name') || String(k + 1)), dyes: alleles.map((a) => Xml.text(a, 'Reporter')) });
          (well(i).calls ??= []).push({ marker: name, task });
          const { alleles: names, dyes } = out.markers.find((x) => x.name === name);
          names.forEach((a, k) => well(i).assays.push({ target: `${name}-${a}`, dye: dyes[k], task, quantity: null }));
        }
        if (id === 'detector-task') for (const d of Xml.all(v, 'DetectorTask')) {
          well(i).assays.push({ target: Xml.text(d, 'Detector/Name'), dye: Xml.text(d, 'Detector/Reporter'), task: Eds.task(Xml.text(d, 'Task')), quantity: Eds.number(Xml.text(d, 'Concentration')) });
        }
      }
    }
    for (const w of Xml.all(Xml.one(x, 'Wells') ?? { kids: [] }, 'Well')) if (Xml.text(w, 'IsOmit') === 'true') { const i = Number(Xml.text(w, 'Index')); if (out.wells.has(i)) out.wells.get(i).omit = true; }
    return out;
  },
  plateJson(j) {
    const [rows, cols] = Eds.size(j.blockType ?? ''), dye = new Map((j.targets ?? []).map((t) => [t.name, t.reporter ?? '']));
    const quantity = new Map((j.samples ?? []).map((s) => [s.name, s.quantity]));
    return { rows, cols, passive: /^(null|none)?$/i.test(j.passiveReference ?? '') ? '' : j.passiveReference, genotyping: false,
      wells: new Map((j.wells ?? []).map((w) => [w.index, { index: w.index, sample: w.sampleName ?? '', omit: !!w.omitted,
        assays: (w.targetAssignments ?? []).map((t) => ({ target: t.targetName ?? '', dye: dye.get(t.targetName) ?? '', task: Eds.task(t.task), quantity: Eds.number(t.quantity) || Eds.number(quantity.get(w.sampleName)) || null })) }])) };
  },
  // how the software writes a genotype: homozygous allele 1, heterozygous, homozygous allele 2, negative control, undetermined
  CALLS: { 1: '11', 2: '12', 3: '22', 0: 'NTC', '-1': 'none' },
  task: (s) => { const k = String(s ?? '').toUpperCase(); return ['NTC', 'STANDARD'].includes(k) ? k : 'UNKNOWN'; },

  // ---------- the temperature program ----------
  methodXml(x) {
    const stages = x ? Xml.all(x, 'TCStage').map((s) => {
      const flag = Xml.text(s, 'StageFlag');
      return { kind: flag === 'CYCLING' ? 'cycling' : /DISSOC|MELT/.test(flag) ? 'melt' : 'hold', repeat: Number(Xml.text(s, 'NumOfRepetitions')) || 1,
        steps: Xml.all(s, 'TCStep').map((p) => ({ temp: Number(Xml.text(p, 'Temperature')), time: Number(Xml.text(p, 'HoldTime')), read: Number(Xml.text(p, 'CollectionFlag')) > 0 })) };
    }) : [];
    return { stages, volume: Eds.number(Xml.text(x, 'SampleVolume')), cycles: Eds.cycles(stages) };
  },
  methodJson(j) {
    const stages = (j.stages ?? []).map((s) => {
      const steps = (s.steps ?? []).map((p) => { const c = p.hold?.collectionProfile ?? p.ramp?.collectionProfile; return { temp: p.ramp?.temperature ?? NaN, time: p.hold?.duration ?? 0, read: !!c, melt: /MELT/.test(c?.processing ?? '') }; });
      const melt = /MELT|DISSOC/i.test(s.type ?? '') || steps.some((p) => p.melt);
      return { kind: melt ? 'melt' : (s.repeat ?? 1) > 1 ? 'cycling' : 'hold', repeat: s.repeat ?? 1, steps };
    });
    return { stages, volume: Eds.number(j.sampleVolume), cycles: Eds.cycles(stages) };
  },
  // the longest cycling stage in which the instrument reads
  cycles: (stages) => Math.max(0, ...stages.filter((s) => s.kind === 'cycling' && s.steps.some((p) => p.read)).map((s) => s.repeat)),

  // ---------- the signal ----------
  list: (s) => s.replace(/[[\]\s]+/g, ' ').trim().split(/[ ,]+/).map(Number),
  signalXml(text) {
    const x = Xml.parse(text), points = [...Xml.text(x, 'CollectionPoints').matchAll(/Stg:(\d+) Cyc:(\d+) Stp:(\d+) Pt:(\d+)/g)].map((m) => ({ stage: +m[1], cycle: +m[2], step: +m[3], point: +m[4] }));
    const n = points.length, wells = new Map(), temps = Xml.text(x, 'SampleTemperatures').split(/\s+/).map(Number);
    const names = new Map(Xml.all(x, 'DyeData').map((d) => [Number(d.attrs.WellIndex), Xml.text(d, 'DyeList').replace(/[[\]]/g, '').split(',').map((s) => s.trim()).filter(Boolean)]));
    for (const s of Xml.all(x, 'SignalData')) {
      const i = Number(s.attrs.WellIndex), rows = Xml.all(s, 'CycleData');
      wells.set(i, { dyes: Object.fromEntries((names.get(i) ?? []).flatMap((d, k) => (rows[k] ? [[d, Eds.list(rows[k].text)]] : []))), temps: temps.length >= (i + 1) * n ? temps.slice(i * n, (i + 1) * n) : null });
    }
    return { points, wells };
  },
  signalText(text, cycles) { // WELL CYCLE DYE MSE SIGNAL; the lines that start with a tab hold calibration values
    const wells = new Map();
    let last = -1;
    // After the dyes of a reading comes a total without a line end, so the next record can start halfway a line.
    for (const [, w, c, dye, signal] of text.matchAll(/(?:^|\t)(\d+)\t(\d+)\t([A-Za-z][^\t\r\n]*)\t[^\t\r\n]*\t([^\t\r\n]+)/gm)) {
      if (!wells.has(+w)) wells.set(+w, { dyes: {}, temps: null });
      (wells.get(+w).dyes[dye] ??= [])[+c] = Number(signal);
      last = Math.max(last, +c);
    }
    const n = cycles > 0 ? Math.min(cycles, last + 1) : last + 1; // readings after the last cycle belong to the melt curve
    return { points: Array.from({ length: n }, (_, i) => ({ stage: 0, cycle: i + 1, step: 1, point: 1 })), wells };
  },
  signalJson(j) {
    return { points: j.collectionPoints ?? [], wells: new Map((j.wellData ?? []).map((w) => [w.wellIndex, { temps: w.temperatures ?? null, dyes: Object.fromEntries((w.dyeData ?? []).map((d) => [d.dyeName, (d.fluorescences ?? []).map((n) => n ?? NaN)])) }])) };
  },
  // Which readings are the amplification curve, and which are the melt curve?
  choose(points, stages, settings) {
    const groups = new Map();
    points.forEach((p, i) => { if (stages[p.stage - 1]?.kind === 'melt') return; const k = `${p.stage}/${p.step}/${p.point}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
    const list = [...groups.values()].filter((g) => g.length > 1);
    const wanted = list.find((g) => { const p = points[g[0]]; return p.stage === settings.stage && (!settings.step || p.step === settings.step) && (!settings.point || p.point === settings.point); });
    const amp = wanted ?? list.sort((a, b) => b.length - a.length)[0] ?? [];
    const last = points.reduce((m, p) => (stages[p.stage - 1]?.kind === 'melt' ? Math.max(m, p.stage) : m), 0);
    // a single reading before and after the cycles, as in genotyping runs
    const alone = points.flatMap((p, i) => (stages[p.stage - 1]?.kind === 'hold' ? [i] : [])), from = points[amp[0]]?.stage ?? Infinity;
    const before = alone.filter((i) => points[i].stage < from), after = alone.filter((i) => points[i].stage > from);
    if (!amp.length) { after.push(...before.splice(-1)); } // only readings at rest: the last one is the end
    return { amp, pre: before.pop() ?? null, post: after.pop() ?? null, melt: points.flatMap((p, i) => (last && p.stage === last ? [i] : [])) };
  },

  // ---------- what the instrument software wrote ----------
  settings(x) { // thresholds that a person set by hand, and which stage was analysed
    const out = { targets: {}, stage: 0, step: 0, point: 0, reference: '', control: '' };
    for (const s of x ? Xml.all(x, 'JaxbAnalysisSettings') : []) {
      const type = Xml.text(s, 'Type').split('.').pop(), v = {};
      for (const p of Xml.all(s, 'JaxbSettingValue')) v[Xml.text(p, 'Name')] = Xml.one(p, 'JaxbValueItem')?.kids[0]?.text.trim() ?? '';
      if (type === 'IDataSelectSettings') Object.assign(out, { stage: +v.StageNum || 0, step: +v.StepNum || 0, point: +v.PointNum || 0 });
      if (type === 'IDDCtAnalysisSettings') Object.assign(out, { reference: v.EndogenousControl ?? '', control: v.Calibrator ?? '' });
      if (type === 'IDetectorSettings' && v.AutoCt === 'false' && Eds.number(v.Threshold) > 0) out.targets[!v.ObjectName || v.ObjectName.endsWith('DEFAULT_SETTINGS') ? '' : v.ObjectName] = Number(v.Threshold);
    }
    return out;
  },
  resultText(text) { // analysis_result.txt and meltcuve_result.txt: a line per well and target, followed by lines with its curve
    const out = [];
    let head = null, r = null;
    for (const line of text.split(/\r?\n/)) {
      const c = line.split('\t'), curve = () => c.slice(1).filter((s) => s.trim() !== '').map(Number);
      if (c[0] === 'Well') { head = new Map(c.map((n, i) => [n.trim(), i])); continue; }
      if (!head) continue;
      if (/^\d+$/.test(c[0])) {
        const get = (k) => c[head.get(k)]?.trim() ?? '';
        r = { well: +c[0], sample: get('Sample Name'), target: get('Detector'), cq: Eds.number(get('Ct')), analysed: head.has('Ct'), genotyping: head.has('Call'), tm: head.has('Tm') ? get('Tm').split(',').map(Eds.number).filter((n) => n !== null) : undefined };
        if (r.genotyping) Object.assign(r, { marker: get('Marker Name'), task: Eds.task(get('Task')), call: Eds.CALLS[get('Call')] ?? null, x: Eds.number(get('RnX')), y: Eds.number(get('RnY')), confidence: Eds.number(get('Confidence')), method: get('Method') });
        out.push(r);
      } else if (r) {
        const melt = () => (r.melt ??= { t: [], f: [] });
        if (c[0] === 'Rn values') { if (head.has('Tm')) melt().f = curve(); else r.rn = curve(); }
        if (c[0] === 'Delta Rn values') { if (head.has('Tm')) melt().d = curve(); else r.drn = curve(); }
        // the columns of this line have no names; these are ΔCt, RQ, the lowest and highest RQ, and ΔΔCt
        if (c[0] === 'DDCT Values' && Eds.number(c[12]) !== null) { const [dcq, rq, lo, hi, ddcq] = [8, 12, 13, 14, 16].map((k) => Eds.number(c[k])); r.rq = { dcq, rq, lo, hi, ddcq }; }
        if (c[0] === 'Sample Temperatures') melt().t = curve();
        if (c[0] === 'Delta Rn Sample Temperatures') melt().dt = curve();
      }
    }
    return out;
  },
  resultJson(j) {
    const nums = (a) => (Array.isArray(a) && a.length ? a.map((n) => n ?? NaN) : undefined);
    return (j.wellResults ?? []).flatMap((w) => (w.reactionResults ?? []).map((r) => {
      const a = r.amplificationResult, m = r.meltResult ?? r.meltCurveResult, tm = m?.tm ?? m?.tms ?? m?.meltTemperatures;
      return { well: w.wellIndex, sample: w.sampleName ?? '', target: r.targetName ?? '', omit: !!(w.omitted || r.omitted), cq: Eds.number(a?.cq ?? a?.ct), analysed: !!a, threshold: Eds.number(a?.ctThreshold), rn: nums(a?.rn), drn: nums(a?.deltaRn),
        tm: tm === undefined || tm === null ? undefined : [tm].flat().map((n) => Eds.number(n?.value ?? n)).filter((n) => n !== null) };
    }));
  },
};
globalThis.Eds = Eds;
globalThis.Zip = Zip;
