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
};
globalThis.Figure = Figure;
