/* ---------- charts ---------- */
const W = 760;
function axisTicks(lo, hi, n) {
  const span = hi - lo, step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(k => span / k <= n) || mag * 10;
  const t = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) t.push(+v.toFixed(10)); return t;
}
const fmt = v => Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1).replace(/\.0$/, '') : +v.toFixed(2) + '';
const tip = $('#tip');
function showTip(host, html, x, y) {
  tip.innerHTML = html; tip.style.display = 'block';
  const r = host.getBoundingClientRect(); const tw = tip.offsetWidth;
  let left = r.left + scrollX + x + 14; if (left + tw > scrollX + innerWidth - 8) left = r.left + scrollX + x - tw - 14;
  tip.style.left = left + 'px'; tip.style.top = (r.top + scrollY + y - 10) + 'px';
}
const hideTip = () => tip.style.display = 'none';
const COL = i => cssv(['--s1', '--s2', '--s3', '--s4'][i]);

function lineChart(host, o) {
  const H = 300, m = {l: 52, r: 18, t: 12, b: 40};
  const xs = o.x, iw = W - m.l - m.r, ih = H - m.t - m.b;
  const ally = o.series.flatMap(s => s.y).concat((o.rules || []).map(r => r.y));
  let ylo = o.ymin ?? Math.min(...ally), yhi = o.ymax ?? Math.max(...ally); const pad = (yhi - ylo) * 0.06; if (o.ymin == null) ylo -= pad; if (o.ymax == null) yhi += pad;
  const xlo = xs[0], xhi = xs[xs.length - 1];
  const X = v => m.l + (v - xlo) / (xhi - xlo) * iw, Y = v => m.t + (1 - (v - ylo) / (yhi - ylo)) * ih;
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.title)}">`;
  axisTicks(ylo, yhi, 6).forEach(t => s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--grid)"/><text x="${m.l - 8}" y="${Y(t) + 4}" text-anchor="end" font-size="11" fill="var(--mut)">${fmt(t)}</text>`);
  axisTicks(xlo, xhi, 8).forEach(t => s += `<text x="${X(t)}" y="${H - m.b + 18}" text-anchor="middle" font-size="11" fill="var(--mut)">${fmt(t)}</text>`);
  s += `<line x1="${m.l}" x2="${W - m.r}" y1="${m.t + ih}" y2="${m.t + ih}" stroke="var(--axis)"/>`;
  s += `<text x="${m.l + iw / 2}" y="${H - 4}" text-anchor="middle" font-size="11.5" fill="var(--mut)">${esc(o.xlabel)}</text>`;
  s += `<text transform="translate(12 ${m.t + ih / 2}) rotate(-90)" text-anchor="middle" font-size="11.5" fill="var(--mut)">${esc(o.ylabel)}</text>`;
  (o.bands || []).forEach(b => s += `<rect x="${X(b.x0)}" y="${m.t}" width="${X(b.x1) - X(b.x0)}" height="${ih}" fill="var(--acc-bg)"/><text x="${(X(b.x0) + X(b.x1)) / 2}" y="${m.t + 13}" text-anchor="middle" font-size="10.5" fill="var(--mut)">${esc(b.label)}</text>`);
  (o.rules || []).forEach(r => s += `<line x1="${m.l}" x2="${W - m.r}" y1="${Y(r.y)}" y2="${Y(r.y)}" stroke="var(--mut)" stroke-dasharray="5 4"/><text x="${W - m.r - 4}" y="${Y(r.y) - 5}" text-anchor="end" font-size="11" fill="var(--mut)">${esc(r.label)}</text>`);
  o.series.forEach((se, i) => {
    const d = se.y.map((v, k) => `${k ? 'L' : 'M'}${X(xs[k]).toFixed(1)},${Y(v).toFixed(1)}`).join('');
    s += `<path d="${d}" fill="none" stroke="${COL(se.c ?? i)}" stroke-width="2" stroke-linejoin="round" ${se.dash ? 'stroke-dasharray="6 4"' : ''}/>`;
  });
  s += `<line class="xh" x1="0" x2="0" y1="${m.t}" y2="${m.t + ih}" stroke="var(--mut)" stroke-width="1" visibility="hidden"/>`;
  o.series.forEach((se, i) => s += `<circle class="dot" r="4" fill="${COL(se.c ?? i)}" stroke="var(--bg)" stroke-width="2" visibility="hidden"/>`);
  s += `<rect x="${m.l}" y="${m.t}" width="${iw}" height="${ih}" fill="transparent" class="hit"/></svg>`;
  host.querySelector('.plot').innerHTML = s;
  const svg = host.querySelector('svg'), hit = svg.querySelector('.hit'), xh = svg.querySelector('.xh'), dots = svg.querySelectorAll('.dot');
  hit.addEventListener('pointermove', e => {
    const r = svg.getBoundingClientRect(), k0 = (e.clientX - r.left) * W / r.width;
    const xv = xlo + (k0 - m.l) / iw * (xhi - xlo); let k = 0, best = 1e99;
    xs.forEach((v, j) => { const d = Math.abs(v - xv); if (d < best) { best = d; k = j; } });
    xh.setAttribute('x1', X(xs[k])); xh.setAttribute('x2', X(xs[k])); xh.setAttribute('visibility', 'visible');
    dots.forEach((dt, i) => { dt.setAttribute('cx', X(xs[k])); dt.setAttribute('cy', Y(o.series[i].y[k])); dt.setAttribute('visibility', 'visible'); });
    showTip(host, `<b>${fmt(xs[k])} ${esc(o.xunit || '')}</b><br>` + o.series.map((se, i) => `<span class="sw" style="background:${COL(se.c ?? i)}"></span>${esc(se.name)}: <b>${fmt(se.y[k])} ${esc(o.yunit || '')}</b>`).join('<br>'),
      X(xs[k]) * r.width / W, Y(o.series[0].y[k]) * r.height / H);
  });
  hit.addEventListener('pointerleave', () => { hideTip(); xh.setAttribute('visibility', 'hidden'); dots.forEach(d => d.setAttribute('visibility', 'hidden')); });
}

function barChart(host, o) {
  // horizontal grouped bars; o.cats: [label], o.series: [{name, v:[]}], o.rules: [{v,label}] or per-cat marks o.marks:[v]
  const ns = o.series.length, bh = o.barH || (ns > 1 ? 10 : 16), gap = 2, gh = ns * bh + (ns - 1) * gap + 12;
  const m = {l: o.left || 170, r: 50, t: 8, b: 34}, H = m.t + m.b + gh * o.cats.length, iw = W - m.l - m.r;
  const all = o.series.flatMap(s => s.v).concat((o.marks || []).filter(v => v != null)).concat((o.rules || []).map(r => r.v));
  let lo = o.min ?? Math.min(0, ...all), hi = o.max ?? Math.max(0, ...all);
  const X = v => m.l + (v - lo) / (hi - lo) * iw;
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.title)}">`;
  axisTicks(lo, hi, 7).forEach(t => s += `<line x1="${X(t)}" x2="${X(t)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--grid)"/><text x="${X(t)}" y="${H - m.b + 16}" text-anchor="middle" font-size="11" fill="var(--mut)">${fmt(t)}</text>`);
  s += `<line x1="${X(0)}" x2="${X(0)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--axis)"/>`;
  s += `<text x="${m.l + iw / 2}" y="${H - 4}" text-anchor="middle" font-size="11.5" fill="var(--mut)">${esc(o.xlabel)}</text>`;
  o.cats.forEach((c, ci) => {
    const y0 = m.t + ci * gh + 6;
    s += `<text x="${m.l - 8}" y="${y0 + (gh - 12) / 2 + 4}" text-anchor="end" font-size="11.5" fill="var(--fg)">${esc(c)}</text>`;
    o.series.forEach((se, si) => {
      const v = se.v[ci]; if (v == null) return; const y = y0 + si * (bh + gap);
      const x0 = X(Math.min(0, v)), x1 = X(Math.max(0, v)), w = Math.max(1, x1 - x0);
      const rr = Math.min(4, w / 2, bh / 2), neg = v < 0;
      const path = neg ? `M${x1},${y}H${x0 + rr}Q${x0},${y} ${x0},${y + rr}V${y + bh - rr}Q${x0},${y + bh} ${x0 + rr},${y + bh}H${x1}Z`
                       : `M${x0},${y}H${x1 - rr}Q${x1},${y} ${x1},${y + rr}V${y + bh - rr}Q${x1},${y + bh} ${x1 - rr},${y + bh}H${x0}Z`;
      s += `<path d="${path}" fill="${COL(se.c ?? si)}" class="bar" data-c="${ci}" data-s="${si}"/>`;
      if (o.labels) s += `<text x="${neg ? x0 - 4 : x1 + 4}" y="${y + bh - 2}" text-anchor="${neg ? 'end' : 'start'}" font-size="10.5" fill="var(--mut)">${fmt(v)}</text>`;
    });
    if (o.marks && o.marks[ci] != null) { const xm = X(o.marks[ci]); s += `<line x1="${xm}" x2="${xm}" y1="${y0 - 3}" y2="${y0 + gh - 9}" stroke="var(--fg)" stroke-width="2"/>`; }
  });
  (o.rules || []).forEach(r => s += `<line x1="${X(r.v)}" x2="${X(r.v)}" y1="${m.t}" y2="${H - m.b}" stroke="var(--mut)" stroke-dasharray="5 4"/><text x="${X(r.v) > W - m.r - 140 ? X(r.v) - 4 : X(r.v) + 4}" text-anchor="${X(r.v) > W - m.r - 140 ? 'end' : 'start'}" y="${m.t + 10}" font-size="11" fill="var(--mut)">${esc(r.label)}</text>`);
  s += '</svg>';
  host.querySelector('.plot').innerHTML = s;
  host.querySelectorAll('.bar').forEach(b => {
    b.addEventListener('pointermove', e => { const ci = +b.dataset.c, r = host.getBoundingClientRect();
      showTip(host, `<b>${esc(o.cats[ci])}</b><br>` + o.series.map((se, i) => se.v[ci] == null ? '' : `<span class="sw" style="background:${COL(se.c ?? i)}"></span>${esc(se.name)}: <b>${fmt(se.v[ci])} ${esc(o.unit || '')}</b>`).filter(Boolean).join('<br>') + (o.marks && o.marks[ci] != null ? `<br>${esc(o.markName || 'target')}: <b>${fmt(o.marks[ci])} ${esc(o.unit || '')}</b>` : ''),
        e.clientX - r.left, e.clientY - r.top); });
    b.addEventListener('pointerleave', hideTip);
  });
}

function frame(host, o, kind) {
  const leg = o.series.length > 1 || o.markName ? `<div class="leg">${o.series.map((se, i) => `<span><i class="${kind === 'bar' ? 'sq' : ''}" style="background:${COL(se.c ?? i)}"></i>${esc(se.name)}</span>`).join('')}${o.markName ? `<span><i style="background:var(--fg);width:2px;height:12px"></i>${esc(o.markName)}</span>` : ''}</div>` : '';
  const rows = kind === 'bar' ? o.cats.map((c, ci) => `<tr><td>${esc(c)}</td>${o.series.map(se => `<td class="num">${se.v[ci] == null ? '' : fmt(se.v[ci])}</td>`).join('')}${o.marks ? `<td class="num">${o.marks[ci] ?? ''}</td>` : ''}</tr>`).join('') : '';
  const table = kind === 'bar' ? `<details class="tbl"><summary>Table</summary><div class="tw"><table><tr><th></th>${o.series.map(se => `<th class="num">${esc(se.name)}</th>`).join('')}${o.marks ? `<th class="num">${esc(o.markName)}</th>` : ''}</tr>${rows}</table></div></details>` : '';
  host.innerHTML = `<h4>${esc(o.title)}</h4><div class="cs">${o.sub || ''}</div>${leg}<div class="plot"></div>${table}`;
  (kind === 'bar' ? barChart : lineChart)(host, o);
}

const WV = D.waves || {};
const ms = a => a.map(v => +(v * 1e3).toFixed(4)), us = a => a.map(v => +(v * 1e6).toFixed(3));
function thin(o, n) { // keep chart responsive
  const k = Math.max(1, Math.floor(o.x.length / n)); if (k === 1) return o;
  const idx = o.x.map((_, i) => i).filter(i => i % k === 0);
  return {...o, x: idx.map(i => o.x[i]), series: o.series.map(s => ({...s, y: idx.map(i => s.y[i])}))};
}
const CH = {
  hotplug: () => WV.hotplug24 && ['line', {title: 'Live plug-in of a DC supply: voltage at the converter input', sub: 'dc_hotplug.cir · 1.5 m of thin cable (worst case of the four cables), TVS at the top of its range, C120 with R120 (worst of new −20 %, new +20 % and end of life). Converter limit 40 V for 0.4 s; target ≥ 5 V below.',
    x: us(WV.hotplug24.t), xlabel: 'time (µs)', xunit: 'µs', ylabel: 'V at converter (V)', yunit: 'V', ymin: 0,
    series: [{name: '24 V supply', y: WV.hotplug24['v(vdc)']}, {name: '26.4 V supply (+10 %)', y: WV.hotplug264['v(vdc)']}],
    rules: [{y: 40, label: 'converter limit 40 V'}, {y: 35, label: '35 V continuous'}]}],
  surge: () => WV.surge28p && ['line', {title: 'EN 50130-4 surge (+1 kV, 1.2/50 µs behind 42 Ω) across the DC input at 28 V', sub: 'dc_surge.cir · both TVS at the top of their range, C120 with R120 at its worst corner, L103 saturated and not. The worst case of all 48 runs (+1 kV at 28 V, 38.3 V). The converter must stay below 40 V.',
    x: us(WV.surge28p.t), xlabel: 'time (µs)', xunit: 'µs', ylabel: 'V at converter (V)', yunit: 'V', ymin: 0,
    series: [{name: '28 V supply, +1 kV', y: WV.surge28p['v(vdc)']}],
    rules: [{y: 40, label: 'converter limit 40 V'}]}],
  switchover: () => WV.switchover && ['line', {title: 'Changing supplies while running: DC first, USB plugged in at 2 ms, DC pulled at 6 ms', sub: 'switchover.cir · 0.9 A on +5V, 0.6 A at 3.3 V. Supervisor resets below 2.99 V; the C5 module needs 3.0 V.',
    x: ms(WV.switchover.t), xlabel: 'time (ms)', xunit: 'ms', ylabel: 'V', yunit: 'V', ymin: 0,
    series: [{name: '+5V rail', y: WV.switchover['v(v5)']}, {name: '+3V3', y: WV.switchover['v(v33)']}, {name: '+3V3_WIFI', y: WV.switchover['v(v33w)']}, {name: 'VBUS after cable', y: WV.switchover['v(usb5)'], dash: 1}],
    rules: [{y: 2.99, label: 'supervisor 2.99 V'}]}],
  powerup: () => WV.powerup && ['line', {title: 'Power-up from USB', sub: 'powerup.cir · good port. Reset (CHIP_PU) must stay low until +3V3 has been steady; supervisor delay shortened to 2 ms in the model.',
    x: ms(WV.powerup.t), xlabel: 'time (ms)', xunit: 'ms', ylabel: 'V', yunit: 'V', ymin: 0,
    series: [{name: '+5V rail', y: WV.powerup['v(v5)']}, {name: '+3V3', y: WV.powerup['v(v33)']}, {name: '+3V3_WIFI', y: WV.powerup['v(v33w)']}, {name: 'CHIP_PU (P4 reset)', y: WV.powerup['v(chip_pu)']}]}],
  nfc: () => WV.nfc && ['line', {title: 'NFC transmitter current against loop inductance', sub: 'nfc_match.py with the fitted matching. "99 in 100 boards" spreads capacitors and filter inductors over 5 %, driver 2–5 Ω, supply 2.7–3.4 V. Simulated loop (copy of the red PN532 module's): 0.695 µH (metal wall) to 0.728 µH (wood/stone).',
    x: WV.nfc.L, xlabel: 'loop inductance (µH)', xunit: 'µH', ylabel: 'transmitter current (mA)', yunit: 'mA', ymin: 0,
    series: [{name: 'nominal parts', y: WV.nfc.i}, {name: '99 in 100 boards stay below', y: WV.nfc.p99i, dash: 1}],
    rules: [{y: 100, label: 'operating limit 100 mA'}], bands: [{x0: 0.695, x1: 0.728, label: 'this board'}]}],
  budget: () => ['bar', {title: '5 V rail: maximum current by load, with firmware limits', sub: 'Makers\' maximum figures (design notes, power budget). Total 1.05 A against USB eFuse 1.8 A, DC converter 2 A, PoE module 1.8 A (1.2 A at 85 °C).',
    cats: ['Wi-Fi rail (U302)', '3.3 V rail (U103)', '16 LEDs (firmware ≤ 192 mA)', 'Backlight', 'PN532', 'Buzzer (not with NFC on)', 'Total'],
    series: [{name: 'maximum', v: [0.34, 0.25, 0.21, 0.13, 0.12, 0, 1.05]}, {name: 'sizing', v: [0.47, 0.70, 0.33, 0.13, 0.12, 0.10, 1.85]}],
    unit: 'A', xlabel: 'current at 5 V (A)', labels: 1, rules: [{v: 1.8, label: 'eFuse / PoE 1.8 A'}, {v: 1.2, label: 'PoE at 85 °C'}]}],
  decoupling: () => ['bar', {title: 'ESP32-P4 supply pins: copper path to the nearest capacitor', sub: 'scripts/layout_report.py on the routed board. Target 3 mm on core/memory/regulator/analog pins, 5 mm on 3.3 V IO pins.',
    cats: ['VDD_HP_3 (91)', 'VDD_IO_6 (96)', 'VDD_DCDCC (77)', 'VDDO_PSRAM (72)', 'VDD_BAT (102)', 'VDDO_3 (73)', 'VDDO_FLASH (71)', 'VDD_USBPHY (51)', 'VDDO_4 (74)', 'VDD_LDO (75)', 'VDD_ANA (101)', 'VDD_HP_1 (54)', 'VDD_IO_5 (85)', 'VDD_LP (9)', 'VDD_HP_2 (76)', 'VDD_FLASHIO (30)', 'VDD_IO_0 (21)', 'VDD_IO_4 (62)', 'VDD_HP_0 (26)', 'VDD_PSRAM_1 (67)', 'VDD_PSRAM_0 (59)'],
    series: [{name: 'path (mm)', v: [1.4, 1.3, 2.0, 3.3, 3.4, 3.5, 3.6, 4.4, 4.6, 5.8, 6.1, 6.9, 7.0, 8.0, 9.1, 9.2, 9.4, 9.7, 10.2, 10.9, 13.7]}],
    marks: [3, 5, 3, 3, 3, 5, 3, 3, 3, 3, 3, 3, 5, 3, 3, 3, 5, 5, 3, 3, 3], markName: 'target', barH: 11, left: 150, unit: 'mm', xlabel: 'copper path pin → capacitor (mm)', labels: 1}],
  antenna: () => ['bar', {title: 'Wi-Fi: share of fed power radiated (stand-in antenna, full-wave model)', sub: 'sim/wifi_antenna.py (openEMS). Closer to 0 dB is better. "Position 3" is Espressif\'s recommended top-right corner with the antenna out over the edge.',
    cats: ['2.4 GHz ch 1', '2.4 GHz ch 7', '2.4 GHz ch 13', '5.18 GHz', '5.50 GHz', '5.70 GHz'],
    series: [{name: 'this board, in case, with display', v: [-3.0, -3.5, -4.1, -3.8, -2.5, -4.0]}, {name: 'position 3, in case', v: [-1.1, -1.1, -1.2, -9.3, -5.0, -3.2]}, {name: 'this board, metal wall behind', v: [-4.7, -4.9, -5.2, -4.3, -3.0, -4.6]}],
    unit: 'dB', xlabel: 'radiated / fed (dB)', min: -10, max: 0, left: 110, labels: 1}],
  thermal: () => ['bar', {title: 'Temperature rise over the room in typical use, closed case', sub: 'sim/thermal.py, estimate ±40 %. Add the room temperature (40 °C design case).',
    cats: ['USB (2.5 W)', 'DC 12 V (2.9 W)', 'PoE (3.5 W)'],
    series: [{name: 'board mean', v: [23, 26, 31]}, {name: 'warmest spot', v: [30, 35, 39]}, {name: 'display', v: [18, 21, 24]}, {name: 'board under Wi-Fi module', v: [29, 32, 37]}],
    unit: 'K', xlabel: 'rise over room (K)', left: 110, labels: 1, rules: [{v: 30, label: 'display: 70 °C limit in a 40 °C room'}]}],
  cost: () => ['bar', {title: 'Cost per board (lan version, without display, shipping, VAT)', sub: 'JLCPCB quote 26 Nov 2026, USD; includes buying in the parts JLCPCB lacks (ESP32-P4 etc).',
    cats: ['5 boards', '10 boards', '100 boards', '1000 boards'], series: [{name: 'USD per board', v: [106.97, 74.60, 41.12, 34.18]}],
    unit: 'USD', xlabel: 'USD per board', left: 90, labels: 1}],
};
function redrawCharts() { $$('.chart').forEach(h => { const f = CH[h.dataset.chart]; const r = f && f(); if (!r) { h.innerHTML = '<div class="cs">Chart data not available.</div>'; return; }
  const [k, o] = r; frame(h, k === 'line' ? thin(o, 400) : o, k); }); }
redrawCharts();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redrawCharts);

