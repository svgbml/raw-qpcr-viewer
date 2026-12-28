// node --test    (only invented data)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const TOOL = require('./tool.js');
for (const f of ['kit-text', 'kit', 'eds', 'calc', 'figure', 'example', 'text']) require(`./${f}.js`);
const read = (f) => fs.readFileSync(`${__dirname}/${f}`, 'utf8');

// ---------- the reader and the calculation ----------

const near = (a, b, d, why) => assert.ok(Math.abs(a - b) <= d, `${why ?? ''} ${a} should be ${b} ± ${d}`);
const file = (parts) => Eds.read(Example.zip(Object.entries(parts)));
const every = (run) => run.wells.flatMap((w) => w.assays.map((a) => ({ w, a })));

test('example: plate, program and the Cq of every well', async () => {
  const run = Calc.analyse(await Eds.read(Example.eds())), plan = Example.plan();
  assert.deepEqual([run.rows, run.cols, run.cycles, run.wells.length, run.analysed, run.notes.length], [8, 12, 40, plan.length, true, 0]);
  assert.deepEqual(run.stages.map((s) => s.kind), ['hold', 'cycling', 'melt']);
  for (const p of plan) {
    const w = run.wells.find((x) => x.index === p.index), [a] = w.assays;
    assert.deepEqual([w.sample, a.target, a.task, a.dye], [p.sample, p.g.name, p.task, 'SYBR']);
    assert.equal(a.cq === null, a.fileCq === null, Calc.wellName(w.index, 12));
    if (a.cq !== null) near(a.cq, a.fileCq, 0.1, Calc.wellName(w.index, 12));
    a.rn.forEach((v, i) => near(w.dyes.SYBR[i] / w.dyes.ROX[i], v, 1e-3));
  }
  for (const g of run.targets) { assert.equal(g.source, 'derived'); near(g.threshold, 0.2, 0.01); }
  near(run.targets[0].standard.efficiency, 97, 3);
  near(run.targets[1].standard.efficiency, 93, 3);
  assert.deepEqual(run.targets.map((g) => g.ntc), [1, 0]);
});

test('without results from the instrument: own baseline and threshold', async () => {
  const run = await Eds.read(Example.eds()), known = new Map(every(run).map(({ w, a }) => [w.index, a.fileCq]));
  for (const { a } of every(run)) a.drn = a.fileCq = undefined;
  run.analysed = false;
  Calc.analyse(run);
  assert.deepEqual(run.targets.map((g) => g.source), ['auto', 'auto']);
  near(run.targets[0].standard.efficiency, 97, 4);
  near(run.targets[1].standard.efficiency, 93, 4);
  for (const { w, a } of every(run)) assert.equal(a.cq === null, known.get(w.index) === null, Calc.wellName(w.index, 12));
  Calc.analyse(run, { ACTB: 0.2, GAPDH: 0.2 }); // the threshold with which the example was made
  for (const { w, a } of every(run)) if (a.cq !== null) near(a.cq, known.get(w.index), 0.2, Calc.wellName(w.index, 12)); // the own baseline takes in the first growth: up to 0.16 cycles late here
});

const plate = '<Plate><Rows>2</Rows><Columns>3</Columns><PassiveReferenceDye>ROX</PassiveReferenceDye><FeatureMap><Feature><Id>sample</Id></Feature><FeatureValue><Index>4</Index><FeatureItem><Sample><Name>A &amp; B</Name></Sample></FeatureItem></FeatureValue></FeatureMap><FeatureMap><Feature><Id>detector-task</Id></Feature><FeatureValue><Index>4</Index><FeatureItem><DetectorTaskList><DetectorTask><Task>UNKNOWN</Task><Detector><Name>G</Name><Reporter>FAM</Reporter></Detector></DetectorTask></DetectorTaskList></FeatureItem></FeatureValue></FeatureMap><Wells><Well><Index>4</Index><IsOmit>true</IsOmit></Well></Wells></Plate>';
const cycling = '<TCProtocol><TCStage><StageFlag>CYCLING</StageFlag><NumOfRepetitions>3</NumOfRepetitions><TCStep><CollectionFlag>1</CollectionFlag><Temperature>60</Temperature><HoldTime>30</HoldTime></TCStep></TCStage></TCProtocol>';

test('relative expression of the example against the copies it was made with', async () => {
  const run = Calc.analyse(await Eds.read(Example.eds())), copies = { S1: 40000, S2: 21000, S3: 9000, S4: 1500, S5: 260, S6: 30 };
  assert.deepEqual([run.reference, run.control], ['GAPDH', 'S1']);
  const list = Calc.expression(run, ['GAPDH'], 'S1', { ACTB: 97, GAPDH: 93 });
  assert.deepEqual(list.map((r) => [r.sample, r.target, r.n]), Object.keys(copies).map((s) => [s, 'ACTB', 3]));
  assert.equal(list[0].rq, 1);
  for (const r of list) { near(Math.log2(r.rq), Math.log2(copies[r.sample] / 40000), 0.25, r.sample); assert.ok(r.lo < r.rq && r.rq < r.hi); }
});

// a run with only names and Cq values
const bare = (rows) => ({ analysed: true, targets: [...new Set(rows.map((r) => r[1]))].map((name) => ({ name })), wells: rows.map(([sample, target, fileCq, task = 'UNKNOWN', omit = false], index) => ({ index, sample, omit, assays: [{ target, task, fileCq }] })) });

test('relative expression: worked by hand', () => {
  // ΔCq control 24 - 20 = 4, treated 21.5 - 20.2 = 1.3; ΔΔCq -2.7
  const run = bare([['C', 'T', 24], ['C', 'R', 20], ['B', 'T', 21.5], ['B', 'R', 20.2]]);
  const b = Calc.expression(run, ['R'], 'C').find((r) => r.sample === 'B');
  near(b.ddcq, -2.7, 1e-9);
  near(b.rq, 2 ** 2.7, 1e-9);
  assert.equal(b.lo, null); // no replicates
  // Pfaffl: 1.92^(24 - 21.5) / 1.98^(20 - 20.2)
  near(Calc.expression(run, ['R'], 'C', { T: 92, R: 98 }).find((r) => r.sample === 'B').rq, 1.92 ** 2.5 / 1.98 ** -0.2, 1e-9);
  // the interval: SD² 0.01 + 0.04, SE² (0.01 + 0.04) / 3, four degrees of freedom
  const three = bare([['C', 'T', 23.9], ['C', 'T', 24], ['C', 'T', 24.1], ['C', 'R', 19.8], ['C', 'R', 20], ['C', 'R', 20.2]]), c = Calc.expression(three, ['R'], 'C')[0];
  near(c.sd, Math.sqrt(0.05), 1e-9);
  near(Math.log2(c.hi), 2.776445 * Math.sqrt(0.05 / 3), 1e-5);
  for (const [df, t] of [[1, 12.7062], [2, 4.3027], [3, 3.1824], [10, 2.2281], [30, 2.0423]]) near(Calc.student(df), t, 1e-4);
});

test('relative expression: what does not count, and what cannot be calculated', () => {
  const run = bare([['C', 'T', 24], ['C', 'T', 99, 'UNKNOWN', true], ['C', 'R', 20], ['C', 'Q', 22], ['B', 'T', null], ['B', 'T', 25], ['B', 'R', 20], ['B', 'Q', 24], ['D', 'T', null], ['D', 'R', 20], ['D', 'Q', 22], ['E', 'T', 20], ['C', 'T', 5, 'NTC'], ['C', 'T', 5, 'STANDARD']]);
  const of = (refs, control = 'C') => Object.fromEntries(Calc.expression(run, refs, control).filter((r) => r.target === 'T').map((r) => [r.sample, r]));
  const one = of(['R']);
  assert.deepEqual([one.C.n, one.C.all, one.B.n, one.B.all, one.B.rq], [1, 1, 1, 2, 0.5]);
  assert.deepEqual([one.D.why, one.D.rq, one.E.why, one.E.rq], ['noCq', null, 'noRef', null]);
  assert.equal(of(['R', 'Q']).B.rq, 1); // two references: the mean of 20 and 24 against that of 20 and 22
  assert.equal(of(['R'], 'D').B.why, 'noControl');
  assert.equal(of([]).B.why, 'noRef');
});

test('results of the software: ΔΔCt line and genotypes', () => {
  const [r] = Eds.resultText('Well\tSample Name\tDetector\tTask\tCt\n3\tA\tT\tTarget\t27.4\nDDCT Values\t3\t\tA\tT\tTarget\t27.4\t\t19.53\t0.26\t0.15\t0\t1.13\t0.85\t1.51\tfalse\t-0.18\n');
  assert.deepEqual(r.rq, { dcq: 19.53, rq: 1.13, lo: 0.85, hi: 1.51, ddcq: -0.18 });
  assert.deepEqual([...'1230'].map((c) => Eds.CALLS[c]), ['11', '12', '22', 'NTC']);
});

test('genotypes of the example, with and without what the software stored', async () => {
  const run = Calc.genotypes(Calc.analyse(await Eds.read(Example.types()))), plan = Example.typesPlan(), want = ['11', '12', '22'];
  assert.deepEqual([run.markers.map((m) => [m.name, m.alleles.join(''), m.dyes.join()]), run.notes], [[['SNP-1', 'AG', 'VIC,FAM'], ['SNP-2', 'CT', 'VIC,FAM']], []]);
  const check = () => {
    for (const p of plan) {
      const [c] = run.wells.find((w) => w.index === p.index).calls;
      assert.equal(c.call, p.task === 'NTC' ? 'NTC' : p.odd ? (p.odd === 'shift' ? '11' : 'none') : want[p.truth], `${p.index}`);
    }
    assert.deepEqual([...new Set(run.wells.filter((w) => w.calls[0].clash).map((w) => w.sample))], ['DNA07']);
  };
  check();
  const stored = run.wells.map((w) => ({ ...w.calls[0] }));
  // the same file without results: the signal must come out of the dyes
  const files = await Promise.all([...Zip.open(Example.types())].filter(([n]) => !n.includes('analysis_result')).map(async ([n, f]) => [n, await f()]));
  Object.assign(run, Calc.genotypes(Calc.analyse(await Eds.read(Example.zip(files)))));
  run.wells.forEach((w, i) => { near(w.calls[0].x, stored[i].x, 2e-4); near(w.calls[0].y, stored[i].y, 2e-4); assert.equal(w.calls[0].fileCall, undefined); });
  check();
});

test('genotypes: limits, failed assay and contamination', () => {
  const at = (deg, r, task = 'UNKNOWN', sample = `s${deg}`) => ({ sample, omit: false, calls: [{ marker: 'M', task, x: r * Math.cos(deg * Math.PI / 180), y: r * Math.sin(deg * Math.PI / 180) }] });
  const types = (wells, own) => { const run = Calc.genotypes({ markers: [{ name: 'M', alleles: ['A', 'T'], dyes: [] }], wells }, own); return [run.wells.map((w) => w.calls[0].call), run.markers[0]]; };
  const blank = at(45, 0.1, 'NTC');
  assert.deepEqual(types([at(10, 2), at(21, 2), at(45, 2), at(80, 2), at(45, 0.2), blank])[0], ['11', 'none', '12', '22', 'none', 'NTC']);
  assert.deepEqual(types([at(10, 2), at(35, 2)], { M: { low: 40 } })[0], ['11', '11']);
  assert.deepEqual([types([at(10, 0.2), at(80, 0.25), blank])[1].weak, types([at(10, 2), blank])[1].weak], [true, false]);
  assert.equal(types([at(10, 2), at(80, 2), blank, blank, at(45, 1.5, 'NTC')])[1].dirty, 1);
  assert.equal(Calc.genotypeName({ alleles: ['A', 'T'] }, '12'), 'A/T');
});

test('layout of the 7500 and StepOne: a record can start halfway a line, and extra readings are not cycles', async () => {
  const mc = 'StepOne v2.0 MulticomponentData\r\n\r\nWELL\tCYCLE\tDYE LIST\tMSE\tSIGNAL DATA\tPURE_DYE_DATA\r\n4\t0\tFAM\t1\t10\t1.0\r\n\t\t\t\t\t0.1\r\n4\t0\tROX\t1\t5\t0.1\r\n\t\t\t\t\t1.0\r\n4\t0\t1\t4\t1\tFAM\t1\t20\t1.0\r\n4\t1\tROX\t1\t5\t0.1\r\n4\t1\t1\t4\t2\tFAM\t1\t40\t1.0\r\n4\t2\tROX\t1\t5\t0.1\r\n4\t2\t1\t4\t3\tFAM\t1\t9\t1.0\r\n4\t3\tROX\t1\t5\t0.1\r\n';
  const run = Calc.analyse(await file({ 'apldbio\\sds\\plate_setup.xml': plate, 'apldbio/sds/tcprotocol.xml': cycling, 'apldbio/sds/multicomponent_data.txt': mc })), [w] = run.wells;
  assert.deepEqual([w.index, w.sample, w.omit, w.dyes, w.assays[0].rn], [4, 'A & B', true, { FAM: [10, 20, 40], ROX: [5, 5, 5] }, [2, 4, 8]]);
  assert.equal(Calc.wellName(4, 3), 'B2');
  assert.deepEqual(run.notes, ['noAnalysis']);
});

test('a Ct equal to the number of cycles means there is none', async () => {
  const result = 'Session Name\t\nWell\tSample Name\tDetector\tTask\tCt\n4\tA & B\tG\tTarget\t3.0\nRn values\t1\t1\t1\nDelta Rn values\t0\t0\t0\n';
  const run = Calc.analyse(await file({ 'apldbio/sds/plate_setup.xml': plate, 'apldbio/sds/tcprotocol.xml': cycling, 'apldbio/sds/analysis_result.txt': result }));
  assert.equal(run.wells[0].assays[0].fileCq, null);
  assert.equal(run.analysed, true);
});

test('layout of Design & Analysis 2, with NaN in the JSON', async () => {
  const run = Calc.analyse(await file({
    'summary.json': '{"name":"NaN run","instrumentType":"QS7PRO"}',
    'setup/plate_setup.json': '{"blockType":"BLOCK_384W","passiveReference":"ROX","targets":[{"name":"G","reporter":"FAM"}],"wells":[{"index":25,"sampleName":"S1","targetAssignments":[{"targetName":"G","task":"STANDARD","quantity":10}]}]}',
    'setup/run_method.json': '{"stages":[{"repeat":4,"steps":[{"ramp":{"temperature":60},"hold":{"duration":30,"collectionProfile":{"processing":"QUANT"}}}]}]}',
    'primary/multicomponent_data.json': '{"collectionPoints":[{"stage":1,"cycle":1,"step":1,"point":1},{"stage":1,"cycle":2,"step":1,"point":1},{"stage":1,"cycle":3,"step":1,"point":1},{"stage":1,"cycle":4,"step":1,"point":1}],"wellData":[{"wellIndex":25,"dyeData":[{"dyeName":"FAM","fluorescences":[1,2,8,NaN]},{"dyeName":"ROX","fluorescences":[1,1,1,1]}]}]}',
    'primary/analysis_result.json': '{"wellResults":[{"wellIndex":25,"sampleName":"S1","reactionResults":[{"targetName":"G","amplificationResult":{"rn":[1,2,8,9],"deltaRn":[-Infinity,1,4,8],"cq":2.5,"ctThreshold":2}}]}]}',
  })), [w] = run.wells, [a] = w.assays;
  assert.deepEqual([run.name, run.rows, run.cols, Calc.wellName(w.index, run.cols), a.task, a.quantity, a.fileCq, run.targets[0].source], ['NaN run', 16, 24, 'B2', 'STANDARD', 10, 2.5, 'file']);
  near(a.cq, 2.5, 1e-9);
  assert.ok(Number.isNaN(w.dyes.FAM[3]));
});

test('damaged and other files are refused', async () => {
  const good = Example.eds(), bad = good.slice();
  bad[2000] ^= 1;
  await assert.rejects(Eds.read(bad), /^Error: zip$/);
  await assert.rejects(Eds.read(good.slice(0, 5000)), /^Error: zip$/);
  await assert.rejects(Eds.read(new Uint8Array(3)), /^Error: zip$/);
  await assert.rejects(file({ 'word/document.xml': '<a/>' }), /^Error: eds$/);
});

test('crossing, melt curve and names of wells', () => {
  assert.equal(Calc.crossing([1, 2, 3, 4], [0.1, 5, 0.1, 0.2], 1), null); // a spike is not growth
  near(Calc.crossing([1, 2, 3, 4], [5, 0.5, 2, 9], 1), 2.5, 1e-9);
  const t = Array.from({ length: 71 }, (_, i) => 60 + i / 2), m = Calc.derivative({ t, f: t.map((v) => 1 / (1 + Math.exp((v - 82) / 0.8))) });
  assert.equal(m.t[m.d.indexOf(Math.max(...m.d))], 82);
  assert.deepEqual([Calc.wellName(0, 12), Calc.wellName(383, 24), Calc.wellName(26 * 64, 64)], ['A1', 'P24', 'AA1']);
});

test('names from a file cannot become markup in the figure', () => {
  const colors = { surface: '#fff', ink: '#000', dim: '#666', grid: '#eee' }, name = '<img src=x onerror=alert(1)>';
  const { svg } = Figure.draw({ width: 500, height: 300, lines: [{ x: [1, 2], y: [1, 2], color: '#000', id: 0 }], marks: [{ y: 1, color: '#000', text: name }], legend: [['#000', name]], xName: 'x', yName: 'y', colors, font: 'sans-serif', format: String });
  assert.doesNotMatch(svg, /<img/);
  assert.doesNotMatch(Figure.scatter({ width: 500, height: 300, points: [{ x: 1, y: 1, color: '#000' }], rays: [22], cut: 0.5, legend: [['#000', name]], xName: name, yName: name, colors, font: 'sans-serif', format: String }).svg, /<img/);
  assert.doesNotMatch(Figure.bars({ width: 500, height: 300, groups: [{ name, bars: [{ v: 2, lo: 1, hi: 3, color: '#000' }] }], legend: [['#000', name]], yName: name, colors, font: 'sans-serif', format: String }).svg, /<img/);
});

// ---------- the same in every tool: keep these ----------

test('tables: separators, quotes and numbers', () => {
  assert.deepEqual(Kit.parseCsv('\uFEFFa;b\r\n"x;1";"say ""hi"""\r\n\r\n'), [['a', 'b'], ['x;1', 'say "hi"']]);
  assert.deepEqual(Kit.parseCsv('a,b\n1,\n'), [['a', 'b'], ['1', '']]);
  assert.deepEqual(['12,4', '1.234,5', '1,234.5', '1.234.567', '-0.5', '1e-3', 'A1', '', '1,2,3'].map(Kit.number), [12.4, 1234.5, 1234.5, 1234567, -0.5, 0.001, null, null, null]);
  assert.equal(Kit.toCsv([['a;b', 1.5, '=1+1', '-3', null]], 'nl'), `\uFEFF"a;b";1,5;'=1+1;-3;\r\n`);
  assert.ok(Kit.isNewer('1.10.0', '1.9.3') && !Kit.isNewer('1.0.0', '1.0.0') && !Kit.isNewer('0.9.9', '1.0.0'));
});

test('Dutch and English have the same texts, and every text that is used exists', () => {
  const gaps = (s) => [...JSON.stringify(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const T of [TEXT, KIT_TEXT]) {
    assert.deepEqual(Object.keys(T.nl).sort(), Object.keys(T.en).sort());
    for (const k of Object.keys(T.nl)) {
      assert.deepEqual(gaps(T.nl[k]), gaps(T.en[k]), k);
      assert.equal(Array.isArray(T.nl[k]) && T.nl[k].length, Array.isArray(T.en[k]) && T.en[k].length, k);
    }
  }
  const source = read('index.html') + read('app.js') + read('kit.js');
  for (const [, k] of source.matchAll(/(?:data-t="|\bt\(')(\w+)["']/g)) if (!k.endsWith('_')) assert.ok(k in TEXT.nl || k in KIT_TEXT.nl, k);
});

test('every element that the code asks for is on the page', () => {
  const html = read('index.html');
  for (const [, id] of (read('app.js') + read('kit.js')).matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(html.includes(`id="${id}"`), id);
});

test('the build is one file that loads nothing from elsewhere', () => {
  execFileSync(process.execPath, [`${__dirname}/build.js`]);
  const html = read(`dist/${TOOL.file}`);
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href="(?!data:)|@import/);
});
