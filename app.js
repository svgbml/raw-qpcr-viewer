'use strict';
// The screen. kit.js supplies $, el, t, num, download, onFiles, seal, recall and remember.
let run = null, message = null, picked = new Set(), own = {}, cursor = 0, drawn = null;
let view = 'drn', colour = 'target', log = recall('log', false);
let marker = '', limits = {}, called = 'fileCall'; // genotyping: the marker on screen, limits typed by the person, calls from the file or our own
let rel = { refs: [], control: '', eff: {}, show: '' }, relRows = [];
const SLOTS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `var(--s${n})`), REST = 'var(--s0)';
const named = (list) => (name) => SLOTS[list.indexOf(name)] ?? REST;
const wellName = (i) => Calc.wellName(i, run.cols);
const assays = (wells) => wells.flatMap((w) => w.assays.map((a) => ({ w, a })));
const chosen = () => run.wells.filter((w) => picked.has(w.index));

// ---------- colours: each target, task or sample keeps its colour, whatever is selected ----------
const CALLS = ['11', '12', '22', 'none', 'NTC'], callColour = (c) => ({ 11: SLOTS[0], 12: SLOTS[2], 22: SLOTS[1] }[c] ?? REST);
const SHAPE = { none: 'ring', NTC: 'cross' };
const theMarker = () => run.markers.find((m) => m.name === marker);
const callOf = (w) => w.calls?.find((c) => c.marker === marker);
const callName = (m, k) => Calc.genotypeName(m, k) ?? t(k === 'NTC' ? 'NTC' : k === 'none' ? 'noCall' : 'none');
function painter() {
  if (view === 'dyes') { const names = [...new Set(run.wells.flatMap((w) => Object.keys(w.dyes ?? {})))]; return { names, of: named(names), key: null }; }
  if (colour === 'task') { const names = ['UNKNOWN', 'STANDARD', 'NTC']; return { names, of: named(names), key: (w, a) => a.task, label: (n) => t(n) }; }
  if (colour === 'sample') { const names = [...new Set(run.wells.map((w) => w.sample))]; return { names, of: named(names), key: (w) => w.sample }; }
  const names = run.targets.map((g) => g.name);
  return { names, of: named(names), key: (w, a) => a.target };
}

// ---------- the plate ----------
function plateSvg(r, paint, on) {
  const s = 40, W = r.cols * s + 48, H = r.rows * s + 44, peak = new Map();
  const curve = (a) => a.curve ?? a.rn;
  for (const w of r.wells) for (const a of w.assays) for (const v of curve(a) ?? []) if (Number.isFinite(v)) { const p = peak.get(a.target) ?? [0, 0]; peak.set(a.target, [Math.min(p[0], v), Math.max(p[1], v)]); }
  const byIndex = new Map(r.wells.map((w) => [w.index, w]));
  const typed = r === run && view === 'geno';
  let out = `<svg viewBox="0 0 ${W} ${H}"><path class="body" d="M20 1H${W - 11}a10 10 0 0 1 10 10V${H - 11}a10 10 0 0 1 -10 10H20L1 ${H - 20}V20Z"/>`;
  for (let c = 0; c < r.cols; c++) out += `<text data-col="${c}" x="${32 + c * s + s / 2}" y="21">${c + 1}</text>`;
  for (let y = 0; y < r.rows; y++) out += `<text data-row="${y}" x="19" y="${28 + y * s + s / 2 + 5}">${Calc.wellName(y * r.cols, r.cols).slice(0, -1)}</text>`;
  for (let i = 0; i < r.rows * r.cols; i++) {
    const w = byIndex.get(i), x = 32 + (i % r.cols) * s + s / 2, y = 28 + Math.floor(i / r.cols) * s + s / 2;
    if (typed && w && callOf(w)) {
      const k = callOf(w)[called] ?? 'none', real = !['none', 'NTC'].includes(k), name = real ? callName(theMarker(), k) : k === 'NTC' ? 'NTC' : '?';
      out += `<g class="w full call${real ? '' : ' open'}${on(i) ? ' on' : ''}" data-i="${i}" style="--c:${callColour(k)}" transform="translate(${x} ${y})"><circle r="17"/><text class="gt" y="4">${Figure.esc(name.length > 4 ? { 11: '1/1', 12: '1/2', 22: '2/2' }[k] : name)}</text>${w.omit ? '<path class="cross" d="M-11 -11L11 11M11 -11L-11 11"/>' : ''}</g>`;
      continue;
    }
    out += `<g class="w${w ? ' full' : ''}${w && on(i) ? ' on' : ''}" data-i="${i}" transform="translate(${x} ${y})"><circle r="17"/>`;
    for (const a of typed ? [] : w?.assays ?? []) {
      const v = curve(a), [lo, hi] = peak.get(a.target) ?? [0, 1];
      if (v?.length > 1) out += `<path d="${v.map((n, k) => (Number.isFinite(n) ? [(k / (v.length - 1) * 20 - 10).toFixed(1), (8 - (n - lo) / (hi - lo || 1) * 16).toFixed(1)].join(' ') : null)).filter(Boolean).map((p, k) => (k ? 'L' : 'M') + p).join('')}" stroke="${paint(w, a)}"/>`;
    }
    if (w?.omit) out += '<path class="cross" d="M-11 -11L11 11M11 -11L-11 11"/>';
    out += '</g>';
  }
  return out + '</svg>';
}
function showPlate() {
  if (view === 'geno') { $('plate').innerHTML = plateSvg(run, null, (i) => picked.has(i)); return markCursor(); }
  const p = view === 'dyes' ? named(run.targets.map((g) => g.name)) : painter().of, key = view === 'dyes' ? (w, a) => a.target : painter().key;
  $('plate').innerHTML = plateSvg(run, (w, a) => p(key(w, a)), (i) => picked.has(i));
  markCursor();
}
function markCursor() {
  const w = run.wells.find((x) => x.index === cursor);
  $('plate').setAttribute('aria-label', t('plate', { well: wellName(cursor), sample: w?.sample ?? '' }));
}
function light(i) { // points out one well on the plate and in the table
  document.querySelectorAll('.at').forEach((e) => e.classList.remove('at'));
  if (i === null || i === undefined) return;
  $('plate').querySelector(`[data-i="${i}"]`)?.classList.add('at');
  document.querySelectorAll(`#resultTable [data-i="${i}"]`).forEach((e) => e.classList.add('at'));
}
function pick(list, add) {
  const full = new Set(run.wells.map((w) => w.index)), wells = list.filter((i) => full.has(i));
  if (!add) picked = new Set(wells);
  else if (wells.length && wells.every((i) => picked.has(i))) wells.forEach((i) => picked.delete(i));
  else wells.forEach((i) => picked.add(i));
  $('plate').querySelectorAll('.w').forEach((e) => e.classList.toggle('on', picked.has(+e.dataset.i)));
  showSelection();
}
{
  const box = $('plate');
  let from = null, rect = null;
  const at = (e) => { const s = box.querySelector('svg'), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(s.getScreenCTM().inverse()); return [p.x, p.y]; };
  const cell = ([x, y]) => [Math.floor((y - 28) / 40), Math.floor((x - 32) / 40)];
  const inside = (a, b) => { const [r0, c0] = cell([Math.min(a[0], b[0]), Math.min(a[1], b[1])]), [r1, c1] = cell([Math.max(a[0], b[0]), Math.max(a[1], b[1])]), out = [];
    for (let r = Math.max(0, r0); r <= Math.min(run.rows - 1, r1); r++) for (let c = Math.max(0, c0); c <= Math.min(run.cols - 1, c1); c++) out.push(r * run.cols + c); return out; };
  const line = (n, m, f) => Array.from({ length: n }, (_, k) => f(k, m));
  box.onpointerdown = (e) => {
    if (e.button || !run) return;
    const add = e.ctrlKey || e.metaKey || e.shiftKey || e.pointerType === 'touch', { row, col } = e.target.dataset;
    if (row !== undefined) return pick(line(run.cols, +row, (k, r) => r * run.cols + k), add);
    if (col !== undefined) return pick(line(run.rows, +col, (k, c) => k * run.cols + c), add);
    from = { p: at(e), add, touch: e.pointerType === 'touch' };
    if (!from.touch) box.setPointerCapture(e.pointerId);
  };
  box.onpointermove = (e) => {
    if (!run) return;
    if (!from) { const i = e.target.closest?.('.w.full')?.dataset.i; return light(i === undefined ? null : +i); }
    if (from.touch) return;
    const p = at(e);
    if (!rect && Math.hypot(p[0] - from.p[0], p[1] - from.p[1]) < 8) return;
    if (!rect) box.querySelector('svg').append(rect = Object.assign(document.createElementNS('http://www.w3.org/2000/svg', 'rect'), {}));
    rect.setAttribute('class', 'drag');
    for (const [k, v] of Object.entries({ x: Math.min(p[0], from.p[0]), y: Math.min(p[1], from.p[1]), width: Math.abs(p[0] - from.p[0]), height: Math.abs(p[1] - from.p[1]) })) rect.setAttribute(k, v);
  };
  box.onpointerup = (e) => {
    if (!from) return;
    const p = at(e), list = inside(from.p, rect ? p : from.p), { add } = from;
    rect?.remove();
    from = rect = null;
    if (list.length === 1) cursor = list[0];
    if (list.length) pick(list, add);
    markCursor();
  };
  box.onpointercancel = () => { rect?.remove(); from = rect = null; };
  box.onpointerleave = () => { if (!from) light(null); };
  box.onkeydown = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -run.cols, ArrowDown: run.cols }[e.key];
    if (step) { e.preventDefault(); const to = cursor + step; if (to >= 0 && to < run.rows * run.cols && !(Math.abs(step) === 1 && Math.floor(to / run.cols) !== Math.floor(cursor / run.cols))) cursor = to; markCursor(); light(cursor); }
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); pick([cursor], true); light(cursor); }
  };
}

// ---------- the graph ----------
const views = () => {
  const has = (f) => run.wells.some((w) => w.assays.some(f));
  return [['geno', run.wells.some((w) => w.calls?.some((c) => Number.isFinite(c.x)))], ['drn', has((a) => a.curve?.length)], ['rn', has((a) => a.rn?.length)], ['dyes', run.wells.some((w) => Object.keys(w.dyes ?? {}).length && run.cycleNumbers.length)], ['melt', has((a) => a.melt)]].filter((v) => v[1]).map((v) => v[0]);
};
function curves() { // the lines of the current view: { w, a, dye, x, y }
  const x = run.cycleNumbers;
  if (view === 'geno') return chosen().flatMap((w) => { const c = callOf(w); return Number.isFinite(c?.x) && Number.isFinite(c.y) ? [{ w, c, x: [c.x], y: [c.y] }] : []; });
  if (view === 'dyes') return chosen().flatMap((w) => Object.entries(w.dyes ?? {}).map(([dye, y]) => ({ w, dye, x, y })));
  return assays(chosen()).flatMap(({ w, a }) => {
    if (view === 'melt') { if (!a.melt) return []; const m = Calc.derivative(a.melt); return m.t.length ? [{ w, a, x: m.t, y: m.d }] : []; }
    const y = view === 'drn' ? a.curve : a.rn;
    return y?.length ? [{ w, a, x, y }] : [];
  });
}
const short = (v) => (v === 0 ? '0' : Math.abs(v) < 0.001 ? v.toExponential(0) : v.toLocaleString(lang === 'nl' ? 'nl-NL' : 'en-GB', { maximumSignificantDigits: 4, notation: Math.abs(v) >= 1e6 ? 'compact' : 'standard' }));
const FONT = '"Segoe UI", system-ui, sans-serif';
const inks = (c) => Object.fromEntries(Object.entries({ surface: '--plate', ink: '--ink', dim: '--dim', grid: '--grid' }).map(([k, v]) => [k, c(`var(${v})`)]));
function typesFigure(width, height, c) {
  const m = theMarker(), list = curves(), seen = new Set(list.map((l) => l.c[called] ?? 'none'));
  return { list, ...Figure.scatter({ width, height, rays: [m.low, m.high], cut: m.cut, points: list.map((l) => { const k = l.c[called] ?? 'none'; return { x: l.c.x, y: l.c.y, color: c(callColour(k)), shape: SHAPE[k] }; }),
    legend: CALLS.filter((k) => seen.has(k)).map((k) => [c(callColour(k)), callName(m, k), SHAPE[k]]), xName: t('allele', { name: m.alleles[0], dye: m.dyes[0] || '1' }), yName: t('allele', { name: m.alleles[1], dye: m.dyes[1] || '2' }), colors: inks(c), font: FONT, format: short }) };
}
function figure(width, height, solid) { // solid: a function that turns a colour name into a fixed colour, for a saved figure
  if (view === 'geno') return typesFigure(width, height, solid ?? ((v) => v));
  const paint = painter(), list = curves(), c = (v) => (solid ? solid(v) : v), nameOf = (l) => (view === 'dyes' ? l.dye : paint.key(l.w, l.a));
  const present = new Set(list.map(nameOf)), legend = paint.names.filter((n) => present.has(n) && paint.of(n) !== REST).map((n) => [c(paint.of(n)), (paint.label ? paint.label(n) : n) || t('none')]);
  if ([...present].some((n) => paint.of(n) === REST)) legend.push([c(REST), t('rest')]);
  const targets = new Set(list.map((l) => l.a?.target)), lines = list.map((l, i) => ({ x: l.x, y: l.y, id: i, color: c(paint.of(nameOf(l))) }));
  const used = view === 'drn' ? run.targets.filter((g) => g.threshold && targets.has(g.name)).sort((p, q) => q.threshold - p.threshold) : [], marks = [];
  for (const g of used) { // thresholds at nearly the same height share one label
    const label = `${g.name} ${num(g.threshold, g.threshold < 10 ? 3 : 0)}`, last = marks.findLast((m) => m.text);
    if (last && last.y / g.threshold < 1.25) last.text += `; ${label}`; else marks.push({ text: `${t('threshold')} ${label}` });
    if (last && last.y / g.threshold < 1.25) marks.push({ text: '' });
    Object.assign(marks[marks.length - 1], { y: g.threshold, color: c(colour === 'target' ? paint.of(g.name) : 'var(--dim)') });
  }
  const top = marks.length ? Math.min(...marks.map((m) => m.y)) : null;
  return { list, ...Figure.draw({ width, height, lines, marks, legend, log: log && view !== 'melt', floor: top ? top / 50 : null, whole: view !== 'melt',
    xName: t(view === 'melt' ? 'temperature' : 'cycle'), yName: t({ drn: 'drn', rn: run.normalised || run.analysed ? 'rn' : 'signal', dyes: 'signal', melt: 'melt' }[view]),
    colors: inks(c), font: FONT, format: short }) };
}
function showFigure() {
  const width = Math.floor($('figure').clientWidth), height = Math.max(300, Math.min(480, Math.round(width * 0.72)));
  $('tip').hidden = true;
  if (!width) return;
  drawn = figure(width, height);
  const empty = !drawn.list.length;
  if (empty) $('drawing').replaceChildren(el('p', { className: 'dim' }, t('nothing'))); else $('drawing').innerHTML = drawn.svg;
  $('drawing').setAttribute('aria-label', t('figure', { n: drawn.list.length, view: t('view_' + view) }));
  for (const id of ['saveSvg', 'savePng', 'saveCurves']) $(id).disabled = empty;
}
$('drawing').onpointermove = (e) => {
  const svg = $('drawing').querySelector('svg');
  if (!svg) return;
  const b = svg.getBoundingClientRect(), hit = drawn.near(e.clientX - b.left, e.clientY - b.top), tip = $('tip');
  svg.querySelector('.focus')?.remove();
  tip.hidden = !hit;
  if (!hit) return light(null);
  const l = drawn.list[hit.line], x = l.x[hit.point], y = l.y[hit.point];
  const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.setAttribute('class', 'focus');
  g.setAttribute('pointer-events', 'none');
  g.innerHTML = `<path d="${drawn.path(hit.line)}" fill="none" stroke="var(--ink)" stroke-width="3" clip-path="url(#area)"/><circle cx="${hit.x}" cy="${hit.y}" r="5" fill="var(--ink)" stroke="var(--plate)" stroke-width="2"/>`;
  svg.append(g);
  tip.textContent = view === 'geno' ? [`${wellName(l.w.index)} ${l.w.sample}`, ...(theMarker().stored ? [`${t('fileCall')}: ${callName(theMarker(), l.c.fileCall)}`] : []), `${t('call')}: ${callName(theMarker(), l.c.call)}`, t('angle', { n: num(l.c.angle, 1), s: num(l.c.signal, 2) })].join('\n') : [`${wellName(l.w.index)} ${l.w.sample}`, l.a?.target ?? l.dye, view === 'melt' ? `${num(x, 1)} °C: ${num(y, 3)}` : `${t('cycle')} ${x}: ${short(y)}`,
    l.a && view !== 'melt' ? `Cq ${num((run.analysed ? l.a.fileCq : l.a.cq) ?? null) || t('none')}` : '', view === 'melt' && l.a.tm?.length ? `Tm ${l.a.tm.map((v) => num(v, 1)).join(' / ')} °C` : ''].filter(Boolean).join('\n');
  tip.style.top = `${Math.max(0, hit.y - 20)}px`;
  const right = hit.x > b.width / 2;
  tip.style.left = right ? 'auto' : `${hit.x + 14}px`;
  tip.style.right = right ? `${$('figure').clientWidth - hit.x + 14}px` : 'auto';
  light(l.w.index);
};
$('drawing').onpointerleave = () => { $('drawing').querySelector('.focus')?.remove(); $('tip').hidden = true; light(null); };
new ResizeObserver(() => { if (run) showFigure(); }).observe($('figure'));

// ---------- the tables ----------
const fixed = (v, d = 2) => (v === null || v === undefined ? '' : v.toLocaleString(lang === 'nl' ? 'nl-NL' : 'en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }));
const head = (id, keys) => $(id).tHead.replaceChildren(el('tr', {}, ...keys.map(([k, n]) => el('th', { scope: 'col', className: n ? 'n' : '' }, k ? t(k) : ''))));
const row = (cells) => cells.map(([v, n]) => el('td', { className: n ? 'n' : '' }, v));
function showTargets() {
  const paint = named(run.targets.map((g) => g.name)), std = run.targets.some((g) => g.standard), ntc = run.wells.some((w) => w.assays.some((a) => a.task === 'NTC'));
  head('targetTable', [['target'], ['dye'], ['wellCount', 1], ['threshold', 1], ['source'], ...(std ? [['slope', 1], ['efficiency', 1], ['r2', 1]] : []), ...(ntc ? [['ntc', 1]] : [])]);
  $('targetTable').tBodies[0].replaceChildren(...run.targets.map((g) => {
    const input = el('input', { type: 'text', inputMode: 'decimal', value: g.threshold ? num(g.threshold, 4).replace(/[.\s](?=\d{3}(\D|$))/g, (m) => (lang === 'nl' ? '' : m)) : '', ariaLabel: `${t('threshold')} ${g.name}` });
    input.onchange = () => { const v = Kit.number(input.value); if (v > 0) own[g.name] = v; else delete own[g.name]; Calc.analyse(run, own); showRun(); $('targetTable').querySelectorAll('input')[run.targets.indexOf(g)]?.focus(); };
    const dot = el('span', { className: 'dot' });
    dot.style.background = paint(g.name);
    const back = own[g.name] ? [' ', el('button', { type: 'button', onclick: () => { delete own[g.name]; Calc.analyse(run, own); showRun(); } }, t('reset'))] : [];
    const from = el('td', {}, t('source_' + g.source), ...back), s = g.standard;
    return el('tr', {}, el('td', {}, dot, g.name || t('none')), ...row([[g.dye], [String(g.wells), 1]]), el('td', { className: 'n' }, input), from,
      ...row([...(std ? [[fixed(s?.slope), 1], [s?.efficiency ? `${fixed(s.efficiency, 1)}%` : '', 1], [fixed(s?.r2, 4), 1]] : []), ...(ntc ? [[String(g.ntc), 1]] : [])]));
  }));
  $('targetNote').textContent = t(run.analysed ? 'noteFile' : 'noteOwn');
}
function showTypes() { // the table for genotyping runs
  const list = chosen().flatMap((w) => (w.calls ?? []).map((c) => ({ w, c }))), stored = run.markers.some((m) => m.stored);
  head('resultTable', [['well'], ['sample'], ['marker'], ...(stored ? [['fileCall'], ['confidence', 1]] : []), ['call'], ['signal1', 1], ['signal2', 1], ['angleShort', 1], ['remark']]);
  $('resultTable').tBodies[0].replaceChildren(...list.map(({ w, c }) => {
    const m = run.markers.find((x) => x.name === c.marker), r = el('tr', { className: w.omit ? 'omit' : '' }, ...row([[wellName(w.index)], [w.sample], [c.marker], ...(stored ? [[c.fileCall ? callName(m, c.fileCall) : ''], [fixed(c.confidence, 3), 1]] : []), [callName(m, c.call)], [fixed(c.x, 3), 1], [fixed(c.y, 3), 1], [c.angle === null ? '' : `${fixed(c.angle, 1)}°`, 1]]), el('td', { className: 'flag' }, remark(m, c)));
    r.dataset.i = w.index;
    r.onpointerenter = () => light(w.index);
    return r;
  }));
}
const remark = (m, c) => [c.task === 'NTC' && c.signal >= m.cut && t('ntcSignal'), c.fileClash && t('clashFile'), c.clash && t('clashOwn')].filter(Boolean).join('; ');
function showCalls() { // below the cluster plot
  $('callBox').hidden = $('markerBox').hidden = view !== 'geno';
  if (view !== 'geno') return;
  const m = theMarker(), list = run.wells.filter((w) => !w.omit).map(callOf).filter(Boolean), n = Object.fromEntries(CALLS.map((k) => [k, list.filter((c) => (c[called] ?? 'none') === k).length]));
  $('marker').replaceChildren(...run.markers.map((x) => el('option', { value: x.name }, x.name || t('none'))));
  $('marker').value = marker;
  $('callCount').textContent = CALLS.filter((k) => n[k]).map((k) => `${callName(m, k)}: ${n[k]}`).join(', ');
  const names = (key) => [...new Set(run.wells.filter((w) => callOf(w)?.[key]).map((w) => w.sample))].join(', '), notes = [];
  if (m.weak) notes.push(t(m.blank === null ? 'weakNoBlank' : 'weak'));
  if (m.blank === null) notes.push(t('noBlank'));
  if (m.dirty) notes.push(t('dirty', { n: m.dirty }));
  if (names('fileClash')) notes.push(t('clashFileList', { list: names('fileClash') }));
  if (names('clash')) notes.push(t('clashOwnList', { list: names('clash') }));
  $('callNotes').replaceChildren(...notes.map((s) => el('li', {}, s)));
  const plain = (v, d) => v.toFixed(d).replace('.', lang === 'nl' ? ',' : '.');
  $('limitLow').value = plain(m.low, 1);
  $('limitHigh').value = plain(m.high, 1);
  $('limitCut').value = plain(m.cut, 3);
  $('limitReset').disabled = !limits[marker];
}
function setLimits() {
  const [low, high, cut] = ['limitLow', 'limitHigh', 'limitCut'].map((id) => Kit.number($(id).value));
  if (low > 0 && high > low && high < 90 && cut >= 0 && cut !== null) { const m = theMarker(); limits[marker] = { low, high, cut: Math.abs(cut - m.cut) < 6e-4 ? limits[marker]?.cut ?? m.auto : cut }; called = 'call'; }
  retype();
}
function retype() { Calc.genotypes(run, limits); showColour(); showCalls(); showPlate(); showSelection(); }
for (const id of ['limitLow', 'limitHigh', 'limitCut']) $(id).onchange = setLimits;
$('limitReset').onclick = () => { delete limits[marker]; retype(); };
$('marker').onchange = () => { marker = $('marker').value; showColour(); showCalls(); showPlate(); showFigure(); };

// ---------- relative expression ----------
const usable = () => { const list = assays(run.wells).filter(({ w, a }) => w.sample && !w.omit && a.task === 'UNKNOWN'); return { targets: run.targets.map((g) => g.name).filter((n) => list.some(({ a }) => a.target === n)), samples: [...new Set(list.map(({ w }) => w.sample))] }; };
function startExpression() { // the choices from the file, if they fit the plate
  const { targets, samples } = usable();
  rel = { refs: targets.includes(run.reference) ? [run.reference] : [], control: samples.includes(run.control) ? run.control : '', eff: {}, show: '' };
  if (targets.length * samples.length > 60) rel.show = targets.find((n) => !rel.refs.includes(n)) ?? '';
}
const asFile = () => rel.refs.length === 1 && rel.refs[0] === run.reference && rel.control === run.control && !Object.values(rel.eff).some((v) => v !== 100); // the choices with which the software calculated
function showExpression() {
  const { targets, samples } = usable(), on = !run.markers.length && targets.length > 1 && samples.length > 1 && run.wells.some((w) => w.assays.some((a) => a.curve || a.fileCq));
  $('expression').hidden = !on;
  relRows = [];
  if (!on) return;
  $('control').replaceChildren(...(rel.control ? [] : [el('option', { value: '' }, t('choice'))]), ...samples.map((s) => el('option', { value: s }, s)));
  $('control').value = rel.control;
  const others = targets.filter((n) => !rel.refs.includes(n));
  if (!others.includes(rel.show)) rel.show = '';
  $('showTarget').replaceChildren(el('option', { value: '' }, t('allTargets')), ...others.map((n) => el('option', { value: n }, n || t('none'))));
  $('showTarget').value = rel.show;
  $('references').replaceChildren(...targets.map((n) => {
    const box = el('input', { type: 'checkbox', checked: rel.refs.includes(n) }), eff = el('input', { type: 'text', inputMode: 'decimal', value: String(rel.eff[n] ?? 100).replace('.', lang === 'nl' ? ',' : '.'), ariaLabel: `${t('efficiency')} ${n}` });
    box.onchange = () => { rel.refs = targets.filter((x) => (x === n ? box.checked : rel.refs.includes(x))); showExpression(); $('references').querySelectorAll('input[type=checkbox]')[targets.indexOf(n)].focus(); };
    eff.onchange = () => { const v = Kit.number(eff.value); if (v >= 10 && v <= 200) rel.eff[n] = v; else delete rel.eff[n]; showExpression(); };
    return el('div', {}, el('label', { className: 'check' }, box, el('span', {}, n || t('none'))), el('label', { className: 'pick' }, el('span', { className: 'dim small' }, t('efficiency')), eff, '%'));
  }));
  $('fromCurve').hidden = !run.targets.some((g) => targets.includes(g.name) && g.standard?.efficiency);
  const ready = rel.refs.length && rel.control && others.length;
  if (ready) relRows = Calc.expression(run, rel.refs, rel.control, rel.eff);
  const same = rel.refs.length === 1 && rel.refs[0] === run.reference && rel.control === run.control, file = asFile() && relRows.some((r) => r.file);
  $('expressionNote').textContent = !ready ? t('expressionAsk') : [t(Object.values(rel.eff).some((v) => v !== 100) ? 'withEff' : 'livak'), t(same ? 'choiceFile' : 'choiceOwn'), t('technical')].join(' ');
  const list = relRows.filter((r) => !rel.show || r.target === rel.show);
  for (const id of ['saveBarsSvg', 'saveBarsPng', 'saveExpression']) $(id).disabled = !list.some((r) => r.rq !== null);
  $('barBox').hidden = !list.some((r) => r.rq !== null);
  $('expressionTable').parentElement.hidden = !list.length;
  showBars();
  head('expressionTable', [['sample'], ['target'], ['used', 1], ['dcq', 1], ['sd', 1], ['ddcq', 1], ['rq', 1], ['low', 1], ['high', 1], ...(file ? [['fileRq', 1]] : []), ['remark']]);
  $('expressionTable').tBodies[0].replaceChildren(...list.map((r) => el('tr', {}, ...row([[r.sample], [r.target], [t('nOf', { n: r.n, all: r.all }), 1], [fixed(r.dcq), 1], [fixed(r.sd), 1], [fixed(r.ddcq), 1], [ratio(r.rq), 1], [ratio(r.lo), 1], [ratio(r.hi), 1], ...(file ? [[ratio(r.file?.rq), 1]] : [])]), el('td', { className: 'flag' }, r.why ? t(r.why) : r.sd === null ? t('noSpread') : ''))));
}
const ratio = (v) => (v === null || v === undefined ? '' : v.toLocaleString(lang === 'nl' ? 'nl-NL' : 'en-GB', { maximumSignificantDigits: 3, notation: v >= 1e6 || v < 1e-4 ? 'scientific' : 'standard' }));
function barsFigure(width, height, c) {
  const list = relRows.filter((r) => !rel.show || r.target === rel.show), paint = named(run.targets.map((g) => g.name)), targets = [...new Set(list.map((r) => r.target))], samples = [...new Set(list.map((r) => r.sample))];
  return Figure.bars({ width, height, legend: targets.map((n) => [c(paint(n)), n || t('none')]), yName: t('rqAxis', { name: rel.control.length > 20 ? rel.control.slice(0, 19) + '…' : rel.control }), colors: inks(c), font: FONT, format: ratio,
    groups: samples.map((s) => ({ name: s, bars: targets.flatMap((n) => list.filter((r) => r.sample === s && r.target === n).map((r) => ({ v: r.rq, lo: r.lo, hi: r.hi, color: c(paint(n)) }))) })) });
}
function showBars() {
  if ($('expression').hidden || $('barBox').hidden) return;
  const s = getComputedStyle($('barBox')), width = Math.floor($('barBox').clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight));
  $('bars').innerHTML = width > 0 ? barsFigure(width, 360, (v) => v).svg : '';
  $('bars').setAttribute('aria-label', t('expression'));
}
$('control').onchange = () => { rel.control = $('control').value; showExpression(); };
$('showTarget').onchange = () => { rel.show = $('showTarget').value; showExpression(); };
$('fromCurve').onclick = () => { for (const g of run.targets) if (g.standard?.efficiency) rel.eff[g.name] = Math.round(g.standard.efficiency * 10) / 10; showExpression(); };
new ResizeObserver(() => { if (run) showBars(); }).observe($('barBox').parentElement);
function showResults() {
  if (run.markers.length && run.wells.some((w) => w.calls)) return showTypes();
  const list = assays(chosen()), tm = run.wells.some((w) => w.assays.some((a) => a.tm?.length)), qty = run.wells.some((w) => w.assays.some((a) => a.task === 'STANDARD'));
  head('resultTable', [['well'], ['sample'], ['target'], ['task'], ...(qty ? [['quantity', 1]] : []), ...(run.analysed ? [['fileCq', 1]] : []), ['cq', 1], ['mean', 1], ['sd', 1], ['count', 1], ...(tm ? [['tm', 1]] : [])]);
  $('resultTable').tBodies[0].replaceChildren(...list.map(({ w, a }) => {
    const r = el('tr', { className: w.omit ? 'omit' : '' }, ...row([[wellName(w.index)], [w.sample], [a.target], [t(a.task)], ...(qty ? [[a.task === 'STANDARD' ? num(a.quantity, 6) : '', 1]] : []),
      ...(run.analysed ? [[a.fileCq === undefined ? '' : a.fileCq === null ? t('none') : fixed(a.fileCq), 1]] : []), [a.curve ? (a.cq === null ? t('none') : fixed(a.cq)) : '', 1], [fixed(a.mean), 1], [fixed(a.spread), 1], [a.n ? String(a.n) : '', 1], ...(tm ? [[(a.tm ?? []).map((v) => fixed(v, 1)).join(' / '), 1]] : [])]));
    r.dataset.i = w.index;
    r.onpointerenter = () => light(w.index);
    return r;
  }));
}

// ---------- everything together ----------
function time(s) { return s >= 60 && s % 60 === 0 ? t('minutes', { m: num(s / 60) }) : s >= 60 ? `${t('minutes', { m: Math.floor(s / 60) })} ${t('hold', { s: s % 60 })}` : t('hold', { s: num(s) }); }
function showRun() {
  const list = views();
  if (!list.includes(view)) view = list[0] ?? 'drn';
  $('runName').textContent = run.name || t('unnamed');
  const date = run.started > 0 ? new Date(run.started).toLocaleString(lang === 'nl' ? 'nl-NL' : 'en-GB', { dateStyle: 'long', timeStyle: 'short' }) : '';
  $('facts').textContent = [date, run.instrument, run.software, run.type, run.operator, t('wells', { n: run.wells.length, total: run.rows * run.cols }), run.volume ? t('volume', { n: num(run.volume) }) : ''].filter((s) => s && s !== '-').join(', ');
  $('program').textContent = run.stages.map((s) => { const steps = s.steps.map((p) => [Number.isFinite(p.temp) ? t('at', { t: num(p.temp, 1) }) : '', p.time ? time(p.time) : '', p.read ? `(${t('reading')})` : ''].filter(Boolean).join(' ')).join(', '); return s.repeat > 1 ? `${s.repeat} × [${steps}]` : steps; }).join('; ');
  $('notes').replaceChildren(...run.notes.map((n) => el('li', {}, t(n))));
  $('view').replaceChildren(...list.map((v) => el('option', { value: v }, t('view_' + v))));
  $('view').value = view;
  $('view').disabled = $('colour').disabled = !list.length;
  $('log').checked = log;
  showView();
  showTargets();
  showExpression();
  showSelection();
}
function showColour() { // in the cluster plot this list chooses between the genotypes in the file and our own
  const types = view === 'geno', stored = types && theMarker().stored;
  if (types && !stored) called = 'call';
  $('colour').replaceChildren(...(types ? [...(stored ? ['fileCall'] : []), 'call'] : ['target', 'task', 'sample']).map((v) => el('option', { value: v }, t(types ? v : 'colour_' + v))));
  $('colour').value = types ? called : colour;
}
function showView() {
  showColour();
  showCalls();
  $('colour').parentElement.hidden = view === 'dyes';
  $('logBox').hidden = view === 'melt' || view === 'geno';
  showPlate();
}
function showSelection() {
  $('chosen').textContent = t('chosen', { n: picked.size, total: run.wells.length });
  showFigure();
  showResults();
  $('save').disabled = !picked.size;
}
function render() { // called at the start and after a change of language
  $('start').hidden = !!run;
  $('work').hidden = !run;
  $('clear').disabled = !run;
  $('status').textContent = message ? t(...message) : '';
  if (run) return showRun();
  if (!$('startPlate').firstChild) Eds.read(Example.eds()).then((r) => { Calc.analyse(r); const p = named(r.targets.map((g) => g.name)); $('startPlate').innerHTML = plateSvg(r, (w, a) => p(a.target), () => true); });
}
async function open(name, bytes) {
  try {
    const next = Calc.analyse(await Eds.read(bytes));
    Calc.genotypes(next);
    [run, own, view, colour, cursor, limits, called, marker] = [next, {}, next.markers.length ? 'geno' : 'drn', 'target', next.wells[0]?.index ?? 0, {}, 'fileCall', next.markers[0]?.name ?? ''];
    startExpression();
    if (next.targets.length < 2 && next.wells.some((w) => w.assays.some((a) => a.task !== 'UNKNOWN'))) colour = 'task'; // one target: its name says nothing about a curve
    picked = new Set(next.wells.map((w) => w.index));
    message = ['opened', { name }];
  } catch (e) { message = e.message === 'zip' ? ['notZip', { name }] : e.message === 'eds' ? ['notEds', { name }] : ['failed', { name, why: e.message }]; }
  render();
}
const fileName = () => (run.name || 'qpcr').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'qpcr';
function solidFigure(make) { // light colours, also when the screen is dark
  const probe = el('i');
  probe.style.colorScheme = 'light';
  document.body.append(probe);
  const f = make((v) => { probe.style.color = v; const [r, g, b] = getComputedStyle(probe).color.match(/[\d.]+/g).map(Number); return `#${[r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`; });
  probe.remove();
  return f;
}
const mainFigure = () => ({ width: 1000, height: 620, svg: solidFigure((c) => figure(1000, 620, c)).svg }), barsOut = () => { const f = solidFigure((c) => barsFigure(1000, 460, c)); return { width: f.width, height: 460, svg: f.svg }; };
async function savePng({ width, height, svg }, name) {
  const img = new Image(), canvas = el('canvas', { width: Math.round(width * 2), height: height * 2 });
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await img.decode();
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  canvas.toBlob((b) => download(`${name}.png`, b, 'image/png'));
}
$('example').onclick = () => open(Example.name, Example.eds());
$('exampleTypes').onclick = () => open(Example.typesName, Example.types());
$('all').onclick = () => pick(run.wells.map((w) => w.index));
$('view').onchange = () => { view = $('view').value; showView(); showFigure(); };
$('colour').onchange = () => { if (view === 'geno') { called = $('colour').value; showCalls(); } else colour = $('colour').value; showPlate(); showFigure(); };
$('log').onchange = () => { log = $('log').checked; remember('log', log); showFigure(); };
$('saveSvg').onclick = () => download(`${t('outFigure', { name: fileName() })}.svg`, mainFigure().svg, 'image/svg+xml');
$('savePng').onclick = () => savePng(mainFigure(), t('outFigure', { name: fileName() }));
$('saveBarsSvg').onclick = () => download(`${t('outExpression', { name: fileName() })}.svg`, barsOut().svg, 'image/svg+xml');
$('saveBarsPng').onclick = () => savePng(barsOut(), t('outExpression', { name: fileName() }));
$('saveExpression').onclick = () => download(`${t('outExpression', { name: fileName() })}.csv`, Kit.toCsv([['sample', 'target', 'used', 'dcq', 'sd', 'ddcq', 'rq', 'low', 'high', 'fileRq', 'control', 'reference', 'remark'].map((k) => t(k)),
  ...relRows.filter((r) => !rel.show || r.target === rel.show).map((r) => [r.sample, r.target, r.n, r.dcq, r.sd, r.ddcq, r.rq, r.lo, r.hi, asFile() ? r.file?.rq : '', rel.control, rel.refs.join(' + '), r.why ? t(r.why) : ''])], lang));
$('saveCurves').onclick = () => view === 'geno' ? $('save').click() : download(t('outCurves', { name: fileName() }), Kit.toCsv([[t('well'), t('sample'), t(view === 'dyes' ? 'dye' : 'target'), t(view === 'melt' ? 'temperature' : 'cycle'), t({ drn: 'drn', rn: 'rn', dyes: 'signal', melt: 'melt' }[view])],
  ...curves().flatMap((l) => l.x.map((x, i) => [wellName(l.w.index), l.w.sample, l.a?.target ?? l.dye, x, Number.isFinite(l.y[i]) ? l.y[i] : '']))], lang));
$('save').onclick = () => download(t('outResults', { name: fileName() }), Kit.toCsv(run.wells.some((w) => w.calls) ? [['well', 'sample', 'marker', 'fileCall', 'confidence', 'call', 'signal1', 'signal2', 'angleShort', 'remark', 'omitted'].map((k) => t(k)),
  ...chosen().flatMap((w) => (w.calls ?? []).map((c) => { const m = run.markers.find((x) => x.name === c.marker); return [wellName(w.index), w.sample, c.marker, c.fileCall ? callName(m, c.fileCall) : '', c.confidence, callName(m, c.call), c.x, c.y, c.angle, remark(m, c), t(w.omit ? 'yes' : 'no')]; }))] : [['well', 'sample', 'target', 'dye', 'task', 'quantity', 'fileCq', 'cq', 'mean', 'sd', 'count', 'tm', 'threshold', 'omitted'].map((k) => t(k)),
  ...assays(chosen()).map(({ w, a }) => [wellName(w.index), w.sample, a.target, a.dye, t(a.task), a.task === 'STANDARD' ? a.quantity : '', a.fileCq, a.cq, a.mean, a.spread, a.n, (a.tm ?? []).map((v) => fixed(v, 1)).join(' / '), run.targets.find((g) => g.name === a.target).threshold, t(w.omit ? 'yes' : 'no')])], lang));
onFiles(async ([file]) => { $('status').textContent = t('busy', { name: file.name }); await open(file.name, new Uint8Array(await file.arrayBuffer())); });
start();
