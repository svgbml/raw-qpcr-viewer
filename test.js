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
