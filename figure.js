'use strict';
// Draws the graph as SVG text, for the screen as well as for a saved figure.
const Figure = {
  esc: (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''),
  ticks(lo, hi, n) {
    const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].find((m) => m * p >= raw * 0.999) * p, out = [];
    for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + step * 1e-9; i++) out.push(i * step);
    return out;
  },
  // lines: [{ x, y, color, id }]   marks: [{ y, color, text }] horizontal dashed lines   legend: [[color, name]]
  // colors: { surface, ink, dim, grid }   format: number to text
  draw({ width, height, lines, marks = [], legend = [], xName, yName, log = false, floor = null, colors, font, format, whole = false }) {
    const { esc } = Figure, rows = [[]];
    let used = 0;
    for (const [color, name] of legend) { // names next to each other, on a new line when the line is full
      const label = name.length > 28 ? name.slice(0, 27) + '…' : name, w = 44 + label.length * 8;
      if (used + w > width - 70 && rows[rows.length - 1].length) { rows.push([]); used = 0; }
      rows[rows.length - 1].push([color, label, used]);
      used += w;
    }
    const top = (legend.length ? rows.length * 20 + 12 : 14), left = 64, right = width - 16, bottom = height - 46;
    const xs = lines.flatMap((l) => l.x).filter(Number.isFinite), ys = [...lines.flatMap((l) => l.y), ...marks.map((m) => m.y)].filter((v) => Number.isFinite(v) && (!log || v > 0));
    let x0 = 0, x1 = 1, y0 = 0, y1 = 1;
    for (const [i, v] of xs.entries()) { x0 = i ? Math.min(x0, v) : v; x1 = i ? Math.max(x1, v) : v; }
    for (const [i, v] of ys.entries()) { y0 = i ? Math.min(y0, v) : v; y1 = i ? Math.max(y1, v) : v; }
    if (x1 <= x0) x1 = x0 + 1;
    if (y1 <= y0) y1 = y0 + (Math.abs(y0) || 1);
    if (log) { y0 = Math.max(y0, floor ?? y1 / 1e4); y1 *= 1.3; if (y1 / y0 < 10) y0 = y1 / 10; } else { const pad = (y1 - y0) * 0.05; y1 += pad; y0 = y0 >= 0 && y0 < y1 * 0.3 ? 0 : y0 - pad; }
    const u = log ? Math.log10 : (v) => v, X = (v) => left + (v - x0) / (x1 - x0) * (right - left), Y = (v) => bottom - (u(v) - u(y0)) / (u(y1) - u(y0)) * (bottom - top);
    const yt = log ? Array.from({ length: Math.floor(Math.log10(y1)) - Math.ceil(Math.log10(y0)) + 1 }, (_, i) => 10 ** (Math.ceil(Math.log10(y0)) + i)) : Figure.ticks(y0, y1, 6);
    const xt = Figure.ticks(x0, x1, Math.max(3, Math.min(10, (right - left) / 60))).filter((v) => !whole || Number.isInteger(v));
    const points = lines.map((l) => l.x.map((v, i) => (Number.isFinite(v) && Number.isFinite(l.y[i]) && (!log || l.y[i] > 0) ? [X(v), Y(l.y[i])] : null)));
    const path = (p) => { let s = '', on = false; for (const q of p) { if (q) s += `${on ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`; on = !!q; } return s; };
    const text = (x, y, s, more = '') => `<text x="${x}" y="${y}" fill="${colors.dim}" ${more}>${esc(s)}</text>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${esc(font)}" font-size="13">
<rect width="${width}" height="${height}" fill="${colors.surface}"/><defs><clipPath id="area"><rect x="${left}" y="${top - 4}" width="${right - left}" height="${bottom - top + 4}"/></clipPath></defs>
${rows.flatMap((r, k) => r.map(([c, s, x]) => `<path d="M${left + x} ${13 + k * 20}h18" stroke="${c}" stroke-width="3"/><text x="${left + x + 24}" y="${17.5 + k * 20}" fill="${colors.ink}">${esc(s)}</text>`)).join('')}
${yt.map((v) => `<path d="M${left} ${Y(v).toFixed(1)}H${right}" stroke="${colors.grid}"/>${text(left - 8, (Y(v) + 4.5).toFixed(1), format(v), 'text-anchor="end"')}`).join('')}
${xt.map((v) => text(X(v).toFixed(1), bottom + 19, format(v), 'text-anchor="middle"')).join('')}
<path d="M${left} ${bottom}H${right}" stroke="${colors.dim}"/>${text((left + right) / 2, height - 7, xName, 'text-anchor="middle"')}${text(0, 0, yName, `text-anchor="middle" transform="translate(14 ${(top + bottom) / 2}) rotate(-90)"`)}
<g clip-path="url(#area)" fill="none" stroke-linejoin="round" stroke-width="${lines.length > 150 ? 1.2 : 2}">${lines.map((l, i) => `<path data-id="${l.id}" d="${path(points[i])}" stroke="${l.color}"/>`).join('')}</g>
${marks.map((m) => `<path d="M${left} ${Y(m.y).toFixed(1)}H${right}" stroke="${m.color}" stroke-width="1.5" stroke-dasharray="7 5"/><text x="${left + 6}" y="${(Y(m.y) - 6).toFixed(1)}" fill="${colors.ink}">${esc(m.text)}</text>`).join('')}
</svg>`;
    // the point closest to the pointer
    const near = (px, py) => { let best = null, d = 900; points.forEach((p, i) => p.forEach((q, k) => { if (!q) return; const e = (q[0] - px) ** 2 + (q[1] - py) ** 2; if (e < d) { d = e; best = { line: i, point: k, x: q[0], y: q[1] }; } })); return best; };
    return { svg, near, path: (i) => path(points[i]) };
  },
  open: (width, height, colors, font) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${Figure.esc(font)}" font-size="13"><rect width="${width}" height="${height}" fill="${colors.surface}"/>`,
  // a filled dot, a ring for 'ring' and a cross for 'cross'
  spot: (x, y, color, shape, colors) => (shape === 'cross' ? `<path d="M${(x - 4.5).toFixed(1)} ${(y - 4.5).toFixed(1)}l9 9m0 -9l-9 9" stroke="${color}" stroke-width="2.2" fill="none"/>`
    : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" fill="${shape ? colors.surface : color}" stroke="${shape ? color : colors.surface}" stroke-width="${shape ? 2 : 1}"/>`),
  legend(list, left, width, colors) { // dots with names, on a new line when the line is full
    let x = 0, y = 0, svg = '';
    for (const [color, name, shape] of list) {
      const label = name.length > 28 ? name.slice(0, 27) + '…' : name, w = 36 + label.length * 8;
      if (x && x + w > width - left - 10) { x = 0; y++; }
      svg += `${Figure.spot(left + x + 6, 13 + y * 20, color, shape, colors)}<text x="${left + x + 17}" y="${17.5 + y * 20}" fill="${colors.ink}">${Figure.esc(label)}</text>`;
      x += w;
    }
    return { svg, height: list.length ? y * 20 + 34 : 14 };
  },
  // Genotyping: a point per well. points: [{ x, y, color, shape }]   rays: angles in degrees   cut: the least signal
  scatter({ width, height, points, rays, cut, legend, xName, yName, colors, font, format }) {
    const { esc } = Figure, names = Figure.legend(legend, 64, width, colors), top = names.height, left = 64, right = width - 16, bottom = height - 46;
    const lim = (k) => { const v = points.map((p) => p[k]).filter(Number.isFinite), hi = Math.max(cut || 0, ...v) * 1.06 || 1; return [Math.min(0, ...v) * 1.06, hi]; };
    const [x0, x1] = lim('x'), [y0, y1] = lim('y'), X = (v) => left + (v - x0) / (x1 - x0) * (right - left), Y = (v) => bottom - (v - y0) / (y1 - y0) * (bottom - top);
    const text = (x, y, s, more = '') => `<text x="${x}" y="${y}" fill="${colors.dim}" ${more}>${esc(s)}</text>`, far = Math.hypot(x1, y1), at = (r, deg) => `${X(r * Math.cos(deg * Math.PI / 180)).toFixed(1)} ${Y(r * Math.sin(deg * Math.PI / 180)).toFixed(1)}`;
    const dash = `fill="none" stroke="${colors.dim}" stroke-width="1.3" stroke-dasharray="6 5"`, spots = points.map((p) => (Number.isFinite(p.x) && Number.isFinite(p.y) ? [X(p.x), Y(p.y)] : null));
    const svg = `${Figure.open(width, height, colors, font)}<defs><clipPath id="area"><rect x="${left}" y="${top - 6}" width="${right - left + 6}" height="${bottom - top + 12}"/></clipPath></defs>${names.svg}
${Figure.ticks(y0, y1, 6).map((v) => `<path d="M${left} ${Y(v).toFixed(1)}H${right}" stroke="${colors.grid}"/>${text(left - 8, (Y(v) + 4.5).toFixed(1), format(v), 'text-anchor="end"')}`).join('')}
${Figure.ticks(x0, x1, 6).map((v) => `<path d="M${X(v).toFixed(1)} ${top}V${bottom}" stroke="${colors.grid}"/>${text(X(v).toFixed(1), bottom + 19, format(v), 'text-anchor="middle"')}`).join('')}
${text((left + right) / 2, height - 7, xName, 'text-anchor="middle"')}${text(0, 0, yName, `text-anchor="middle" transform="translate(14 ${(top + bottom) / 2}) rotate(-90)"`)}
<g clip-path="url(#area)">${rays.map((a) => `<path d="M${at(cut, a)}L${at(far, a)}" ${dash}/>`).join('')}<path d="${Array.from({ length: 31 }, (_, i) => (i ? 'L' : 'M') + at(cut, i * 3)).join('')}" ${dash}/>
${points.map((p, i) => (spots[i] ? Figure.spot(...spots[i], p.color, p.shape, colors) : '')).join('')}</g></svg>`;
    const near = (px, py) => { let best = null, d = 400; spots.forEach((q, i) => { if (!q) return; const e = (q[0] - px) ** 2 + (q[1] - py) ** 2; if (e < d) { d = e; best = { line: i, point: 0, x: q[0], y: q[1] }; } }); return best; };
    return { svg, near, path: () => '' };
  },
  // Relative expression: bars that start at 1 on a scale of doublings. groups: [{ name, bars: [{ v, lo, hi, color }] }]
  bars({ width, height, groups, legend, yName, colors, font, format }) {
    const { esc } = Figure, left = 84, names = Figure.legend(legend, left, width, colors), n = Math.max(1, ...groups.map((g) => g.bars.length)), step = Math.max(n * 14 + 14, 34);
    width = Math.max(width, left + 16 + groups.length * step);
    const long = Math.max(0, ...groups.map((g) => Math.min(18, g.name.length))), slot = (width - left - 16) / groups.length, tilt = long * 7.5 > slot - 6;
    const top = names.height, bottom = height - (tilt ? 22 + long * 5.2 : 34), all = groups.flatMap((g) => g.bars.map((b) => b.v)).filter((v) => v > 0), l2 = all.map(Math.log2);
    // An uncertain result can have a range of thousands; that must not flatten the bars, so a range may run off the scale.
    const ends = groups.flatMap((g) => g.bars.flatMap((b) => [b.lo, b.hi])).filter((v) => v > 0).map(Math.log2), lo0 = Math.min(-1, ...l2), hi0 = Math.max(1, ...l2);
    const lo = Math.floor(Math.max(lo0 - 2, Math.min(lo0, ...ends))), hi = Math.ceil(Math.min(hi0 + 2, Math.max(hi0, ...ends))), Y = (e) => bottom - (Math.min(hi, Math.max(lo, e)) - lo) / (hi - lo) * (bottom - top);
    const every = Math.ceil((hi - lo) / 9), ticks = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i).filter((e) => e % every === 0), w = Math.min(34, (slot - 12) / n - 2), spots = [];
    const body = groups.map((g, i) => {
      const mid = left + slot * (i + 0.5), from = mid - (g.bars.length * (w + 2) - 2) / 2, label = g.name.length > 18 ? g.name.slice(0, 17) + '…' : g.name;
      return g.bars.map((b, k) => {
        const x = from + k * (w + 2), c = x + w / 2;
        if (!(b.v > 0)) { spots.push([c, Y(0)]); return ''; }
        const e = Math.log2(b.v), a = Y(0), y = Y(e), h = Math.abs(a - y), r = Math.min(3, h, w / 2), s = e >= 0 ? -1 : 1;
        spots.push([c, y]);
        const bar = h < 1 ? `<path d="M${x.toFixed(1)} ${a.toFixed(1)}h${w.toFixed(1)}" stroke="${b.color}" stroke-width="3"/>` : `<path d="M${x.toFixed(1)} ${a.toFixed(1)}V${(y - s * r).toFixed(1)}q0 ${s * r} ${r} ${s * r}h${(w - 2 * r).toFixed(1)}q${r} 0 ${r} ${-s * r}V${a.toFixed(1)}Z" fill="${b.color}"/>`;
        if (!(b.lo > 0)) return bar;
        const [p, q] = [Math.log2(b.lo), Math.log2(b.hi)], cap = (v) => (v > lo && v < hi ? `M${(c - 4).toFixed(1)} ${Y(v).toFixed(1)}h8` : '');
        return `${bar}<path d="M${c.toFixed(1)} ${Y(p).toFixed(1)}V${Y(q).toFixed(1)}${cap(p)}${cap(q)}" stroke="${colors.ink}" stroke-width="1.5" fill="none"/>`;
      }).join('') + `<text fill="${colors.ink}" ${tilt ? `text-anchor="end" transform="translate(${(mid + 5).toFixed(1)} ${bottom + 15}) rotate(-40)"` : `x="${mid.toFixed(1)}" y="${bottom + 20}" text-anchor="middle"`}>${esc(label)}</text>`;
    });
    const svg = `${Figure.open(width, height, colors, font)}${names.svg}
${ticks.map((e) => `<path d="M${left} ${Y(e).toFixed(1)}H${width - 16}" stroke="${e ? colors.grid : colors.dim}"/><text x="${left - 8}" y="${(Y(e) + 4.5).toFixed(1)}" fill="${colors.dim}" text-anchor="end">${esc(format(2 ** e))}</text>`).join('')}
<text fill="${colors.dim}" text-anchor="middle" transform="translate(14 ${(top + bottom) / 2}) rotate(-90)">${esc(yName)}</text>${body.join('')}</svg>`;
    return { svg, width };
  },
};
globalThis.Figure = Figure;
