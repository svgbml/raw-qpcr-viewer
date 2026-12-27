'use strict';
// Makes an invented .eds file in the layout of QuantStudio software, so that the example goes through the same reader as a real file.
const Example = {
  name: 'voorbeeld.eds',
  targets: [{ name: 'ACTB', tm: 84.5, base: 1.97 }, { name: 'GAPDH', tm: 87, base: 1.93 }],
  // Every well is known exactly, so test.js can compare the program with the truth.
  plan() {
    const wells = [];
    Example.targets.forEach((g, half) => {
      for (let r = 0; r < 3; r++) {
        for (let k = 0; k < 5; k++) wells.push({ row: r + half * 4, col: k, g, sample: `ST${k + 1}`, task: 'STANDARD', quantity: 10 ** (5 - k), copies: 10 ** (5 - k) });
        [40000, 21000, 9000, 1500, 260, 30].forEach((copies, k) => wells.push({ row: r + half * 4, col: k + 5, g, sample: `S${k + 1}`, task: 'UNKNOWN', quantity: null, copies: half ? 15000 : copies }));
        wells.push({ row: r + half * 4, col: 11, g, sample: 'NTC', task: 'NTC', quantity: null, copies: 0, dimer: !half && r === 1 });
      }
    });
    return wells.map((w) => ({ ...w, index: w.row * 12 + w.col }));
  },
  eds() {
    let seed = 20261227;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }, noise = (sd) => sd * Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
    const cycles = 40, limit = 0.2, temps = Array.from({ length: 71 }, (_, i) => 60 + i / 2), out = [], melt = [], signal = [], dyes = [];
    for (const w of Example.plan()) {
      const top = 4.2 + noise(0.25), start = 0.8 + noise(0.03), tm = w.dimer ? 76 : w.g.tm;
      const mid = (w.dimer ? 40.5 : w.copies ? 39 - Math.log(w.copies) / Math.log(w.g.base) : Infinity) + noise(0.07); // where the curve is halfway
      const rise = Array.from({ length: cycles }, (_, i) => (mid === Infinity ? 0 : top / (1 + w.g.base ** (mid - i - 1))) + noise(0.003)), rn = rise.map((v, i) => v + start + 0.002 * i);
      const cq = mid - Math.log(top / limit - 1) / Math.log(w.g.base), at = `${w.index}\t${w.sample}\t${w.g.name}\t${w.task === 'UNKNOWN' ? 'Target' : w.task}`;
      out.push(`${at}\t${cq < cycles ? cq.toFixed(4) : '40.0'}\t\t\t\t${w.quantity ?? ''}\t\t\t${cq < cycles ? 1 : -1}\t${cq < cycles ? 0.98 : 0}`, `Rn values\t${rn.map((v) => v.toFixed(5)).join('\t')}`, `Delta Rn values\t${rise.map((v) => v.toFixed(5)).join('\t')}`);
      const amount = mid === Infinity ? 0.05 : top, part = (t) => 1 / (1 + Math.exp((t - tm) / 0.7)), f = temps.map((t) => 0.4 + amount * part(t) - 0.008 * (t - 60) + noise(0.002));
      const list = temps.join('\t');
      melt.push(`${at}\t${mid === Infinity ? '' : tm}`, `Sample Temperatures\t${list}`, `Rn values\t${f.map((v) => v.toFixed(5)).join('\t')}`, `Delta Rn Sample Temperatures\t${list}`, `Delta Rn values\t${temps.map((t) => (amount * part(t) * (1 - part(t)) / 0.7 + 0.008 + noise(0.004)).toFixed(5)).join('\t')}`);
      const rox = rn.map(() => 30000 * (1 + noise(0.01)));
      dyes.push(`<DyeData WellIndex="${w.index}"><DyeList>[SYBR, ROX]</DyeList></DyeData>`);
      signal.push(`<SignalData WellIndex="${w.index}"><CycleData>[${rn.map((v, i) => (v * rox[i]).toFixed(1)).join(', ')}]</CycleData><CycleData>[${rox.map((v) => v.toFixed(1)).join(', ')}]</CycleData></SignalData>`);
    }
    const x = (body) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${body}`, plan = Example.plan();
    const map = (id, item) => `<FeatureMap><Feature><Id>${id}</Id><Name>${id}</Name></Feature>${plan.map((w) => `<FeatureValue><Index>${w.index}</Index><FeatureItem>${item(w)}</FeatureItem></FeatureValue>`).join('')}</FeatureMap>`;
    const step = (temp, time, read) => `<TCStep><CollectionFlag>${read}</CollectionFlag><Temperature>${temp}</Temperature><HoldTime>${time}</HoldTime></TCStep>`;
    const stage = (flag, n, steps) => `<TCStage><StageFlag>${flag}</StageFlag><NumOfRepetitions>${n}</NumOfRepetitions>${steps}</TCStage>`;
    const parts = {
      'Manifest.mf': 'Manifest-Version: 1.0\nImplementation-Title: Invented example\nSpecification-Version: 1.3.2\n',
      'experiment.xml': x('<Experiment><Name>Voorbeeld / Example</Name><RunState>COMPLETE</RunState><RunStartTime>1798360200000</RunStartTime><RunEndTime>1798365600000</RunEndTime><Type><Id>Std</Id><Name>Standard Curve</Name></Type><InstrumentTypeId>-</InstrumentTypeId></Experiment>'),
      'plate_setup.xml': x(`<Plate><Rows>8</Rows><Columns>12</Columns>${map('sample', (w) => `<Sample><Name>${w.sample}</Name></Sample>`)}${map('detector-task', (w) => `<DetectorTaskList><DetectorTask><Task>${w.task}</Task><Concentration>${w.quantity ?? 1}</Concentration><Detector><Name>${w.g.name}</Name><Reporter>SYBR</Reporter></Detector></DetectorTask></DetectorTaskList>`)}<PassiveReferenceDye>ROX</PassiveReferenceDye></Plate>`),
      'tcprotocol.xml': x(`<TCProtocol><SampleVolume>20.0</SampleVolume>${stage('PRE_CYCLING', 1, step(95, 120, 0))}${stage('CYCLING', cycles, step(95, 5, 0) + step(60, 30, 1))}${stage('DISSOCIATION', 1, step(95, 15, 0) + step(60, 60, 0) + step(95, 15, 2))}</TCProtocol>`),
      'multicomponentdata.xml': x(`<MulticomponentData><CollectionPoints>[${Array.from({ length: cycles }, (_, i) => `[Stg:2 Cyc:${i + 1} Stp:2 Pt:1]`).join(', ')}]</CollectionPoints>${dyes.join('')}${signal.join('')}</MulticomponentData>`),
      'analysis_result.txt': `Session Name\t\nWell\tSample Name\tDetector\tTask\tCt\tAvg Ct\tCt SD\tDelta Ct\tQty\tAvg Qty\tQty SD\tAmp Status\tCq Conf\n${out.join('\n')}\n`,
      'meltcuve_result.txt': `Session Name\t\nWell\tSample Name\tDetector\tTask\tTm\n${melt.join('\n')}\n`,
    };
    return Example.zip(Object.entries(parts).map(([n, s]) => [`apldbio/sds/${n}`, s]));
  },
  zip(list) { // without compression
    const enc = new TextEncoder(), out = [], index = [];
    let at = 0;
    for (const [n, s] of list) {
      const name = enc.encode(n), data = enc.encode(s), h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
      const same = (v, o) => { v.setUint16(o, 20, true); v.setUint32(o + 10, Zip.sum(data), true); v.setUint32(o + 14, data.length, true); v.setUint32(o + 18, data.length, true); v.setUint16(o + 22, name.length, true); };
      h.setUint32(0, 0x04034b50, true); same(h, 4);
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); same(c, 6); c.setUint32(42, at, true);
      out.push(new Uint8Array(h.buffer), name, data);
      index.push(new Uint8Array(c.buffer), name);
      at += 30 + name.length + data.length;
    }
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, list.length, true); e.setUint16(10, list.length, true); e.setUint32(12, index.reduce((n, b) => n + b.length, 0), true); e.setUint32(16, at, true);
    const all = [...out, ...index, new Uint8Array(e.buffer)], bytes = new Uint8Array(all.reduce((n, b) => n + b.length, 0));
    let to = 0;
    for (const b of all) { bytes.set(b, to); to += b.length; }
    return bytes;
  },
};
globalThis.Example = Example;
