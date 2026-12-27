'use strict';
// The screen. kit.js supplies $, el, t, num, download, onFiles, seal, recall and remember.
let run = null, message = null, picked = new Set(), own = {}, cursor = 0, drawn = null;
let view = 'drn', colour = 'target', log = recall('log', false);
const SLOTS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `var(--s${n})`), REST = 'var(--s0)';
const named = (list) => (name) => SLOTS[list.indexOf(name)] ?? REST;
const wellName = (i) => Calc.wellName(i, run.cols);
const assays = (wells) => wells.flatMap((w) => w.assays.map((a) => ({ w, a })));
const chosen = () => run.wells.filter((w) => picked.has(w.index));

// ---------- colours: each target, task or sample keeps its colour, whatever is selected ----------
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
  let out = `<svg viewBox="0 0 ${W} ${H}"><path class="body" d="M20 1H${W - 11}a10 10 0 0 1 10 10V${H - 11}a10 10 0 0 1 -10 10H20L1 ${H - 20}V20Z"/>`;
  for (let c = 0; c < r.cols; c++) out += `<text data-col="${c}" x="${32 + c * s + s / 2}" y="21">${c + 1}</text>`;
  for (let y = 0; y < r.rows; y++) out += `<text data-row="${y}" x="19" y="${28 + y * s + s / 2 + 5}">${Calc.wellName(y * r.cols, r.cols).slice(0, -1)}</text>`;
  for (let i = 0; i < r.rows * r.cols; i++) {
    const w = byIndex.get(i), x = 32 + (i % r.cols) * s + s / 2, y = 28 + Math.floor(i / r.cols) * s + s / 2;
    out += `<g class="w${w ? ' full' : ''}${w && on(i) ? ' on' : ''}" data-i="${i}" transform="translate(${x} ${y})"><circle r="17"/>`;
    for (const a of w?.assays ?? []) {
      const v = curve(a), [lo, hi] = peak.get(a.target) ?? [0, 1];
      if (v?.length > 1) out += `<path d="${v.map((n, k) => (Number.isFinite(n) ? [(k / (v.length - 1) * 20 - 10).toFixed(1), (8 - (n - lo) / (hi - lo || 1) * 16).toFixed(1)].join(' ') : null)).filter(Boolean).map((p, k) => (k ? 'L' : 'M') + p).join('')}" stroke="${paint(w, a)}"/>`;
    }
    if (w?.omit) out += '<path class="cross" d="M-11 -11L11 11M11 -11L-11 11"/>';
    out += '</g>';
  }
  return out + '</svg>';
}
function showPlate() {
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
  return [['drn', has((a) => a.curve?.length)], ['rn', has((a) => a.rn?.length)], ['dyes', run.wells.some((w) => Object.keys(w.dyes ?? {}).length && run.cycleNumbers.length)], ['melt', has((a) => a.melt)]].filter((v) => v[1]).map((v) => v[0]);
};
function curves() { // the lines of the current view: { w, a, dye, x, y }
  const x = run.cycleNumbers;
  if (view === 'dyes') return chosen().flatMap((w) => Object.entries(w.dyes ?? {}).map(([dye, y]) => ({ w, dye, x, y })));
  return assays(chosen()).flatMap(({ w, a }) => {
    if (view === 'melt') { if (!a.melt) return []; const m = Calc.derivative(a.melt); return m.t.length ? [{ w, a, x: m.t, y: m.d }] : []; }
    const y = view === 'drn' ? a.curve : a.rn;
    return y?.length ? [{ w, a, x, y }] : [];
  });
}
const short = (v) => (v === 0 ? '0' : Math.abs(v) < 0.001 ? v.toExponential(0) : v.toLocaleString(lang === 'nl' ? 'nl-NL' : 'en-GB', { maximumSignificantDigits: 4, notation: Math.abs(v) >= 1e6 ? 'compact' : 'standard' }));
function figure(width, height, solid) { // solid: a function that turns a colour name into a fixed colour, for a saved figure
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
    colors: Object.fromEntries(Object.entries({ surface: '--plate', ink: '--ink', dim: '--dim', grid: '--grid' }).map(([k, v]) => [k, c(`var(${v})`)])), font: '"Segoe UI", system-ui, sans-serif', format: short }) };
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
  tip.textContent = [`${wellName(l.w.index)} ${l.w.sample}`, l.a?.target ?? l.dye, view === 'melt' ? `${num(x, 1)} °C: ${num(y, 3)}` : `${t('cycle')} ${x}: ${short(y)}`,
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
function showResults() {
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
  $('colour').replaceChildren(...['target', 'task', 'sample'].map((v) => el('option', { value: v }, t('colour_' + v))));
  $('colour').value = colour;
  $('log').checked = log;
  showView();
  showTargets();
  showSelection();
}
function showView() {
  $('colour').parentElement.hidden = view === 'dyes';
  $('logBox').hidden = view === 'melt';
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
    [run, own, view, colour, cursor] = [next, {}, 'drn', 'target', next.wells[0]?.index ?? 0];
    if (next.targets.length < 2 && next.wells.some((w) => w.assays.some((a) => a.task !== 'UNKNOWN'))) colour = 'task'; // one target: its name says nothing about a curve
    picked = new Set(next.wells.map((w) => w.index));
    message = ['opened', { name }];
  } catch (e) { message = e.message === 'zip' ? ['notZip', { name }] : e.message === 'eds' ? ['notEds', { name }] : ['failed', { name, why: e.message }]; }
  render();
}
const fileName = () => (run.name || 'qpcr').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'qpcr';
function solidFigure() { // light colours, also when the screen is dark
  const probe = el('i');
  probe.style.colorScheme = 'light';
  document.body.append(probe);
  const f = figure(1000, 620, (v) => { probe.style.color = v; const [r, g, b] = getComputedStyle(probe).color.match(/[\d.]+/g).map(Number); return `#${[r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`; });
  probe.remove();
  return f.svg;
}
$('example').onclick = () => open(Example.name, Example.eds());
$('all').onclick = () => pick(run.wells.map((w) => w.index));
$('view').onchange = () => { view = $('view').value; showView(); showFigure(); };
$('colour').onchange = () => { colour = $('colour').value; showPlate(); showFigure(); };
$('log').onchange = () => { log = $('log').checked; remember('log', log); showFigure(); };
$('saveSvg').onclick = () => download(`${t('outFigure', { name: fileName() })}.svg`, solidFigure(), 'image/svg+xml');
$('savePng').onclick = async () => {
  const img = new Image(), canvas = el('canvas', { width: 2000, height: 1240 });
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(solidFigure());
  await img.decode();
  canvas.getContext('2d').drawImage(img, 0, 0, 2000, 1240);
  canvas.toBlob((b) => download(`${t('outFigure', { name: fileName() })}.png`, b, 'image/png'));
};
$('saveCurves').onclick = () => download(t('outCurves', { name: fileName() }), Kit.toCsv([[t('well'), t('sample'), t(view === 'dyes' ? 'dye' : 'target'), t(view === 'melt' ? 'temperature' : 'cycle'), t({ drn: 'drn', rn: 'rn', dyes: 'signal', melt: 'melt' }[view])],
  ...curves().flatMap((l) => l.x.map((x, i) => [wellName(l.w.index), l.w.sample, l.a?.target ?? l.dye, x, Number.isFinite(l.y[i]) ? l.y[i] : '']))], lang));
$('save').onclick = () => download(t('outResults', { name: fileName() }), Kit.toCsv([['well', 'sample', 'target', 'dye', 'task', 'quantity', 'fileCq', 'cq', 'mean', 'sd', 'count', 'tm', 'threshold', 'omitted'].map((k) => t(k)),
  ...assays(chosen()).map(({ w, a }) => [wellName(w.index), w.sample, a.target, a.dye, t(a.task), a.task === 'STANDARD' ? a.quantity : '', a.fileCq, a.cq, a.mean, a.spread, a.n, (a.tm ?? []).map((v) => fixed(v, 1)).join(' / '), run.targets.find((g) => g.name === a.target).threshold, t(w.omit ? 'yes' : 'no')])], lang));
onFiles(async ([file]) => { $('status').textContent = t('busy', { name: file.name }); await open(file.name, new Uint8Array(await file.arrayBuffer())); });
start();
