/* ---------- parts tables ---------- */
function partsTable(el, filter) {
  const m = el.dataset.match; const re = m && m !== '*' ? new RegExp(m) : null;
  let rows = D.parts.map(p => ({p, refs: re ? p.refs.filter(r => re.test(r)) : p.refs})).filter(o => o.refs.length);
  if (filter) rows = rows.filter(filter);
  const lc = s => s ? `<span title="${esc(s)}">${esc(s.length > 40 ? s.slice(0, 40) + '…' : s)}</span>` : '';
  el.innerHTML = `<details class="tbl" ${m === '*' ? 'open' : ''}><summary>Parts in this block (${rows.reduce((a, o) => a + o.refs.length, 0)} placements, ${rows.length} lines)</summary><div class="tw"><table>
    <tr><th>Refs</th><th>Value</th><th>Part</th><th>Description</th><th>Alternate</th><th>Lifecycle</th></tr>
    ${rows.map(({p, refs}) => `<tr data-ckey="part:${esc(p.refs[0])}"><td>${refs.map(r => `<button class="ref" data-ref="${esc(r)}">${esc(r)}</button>`).join(' ')}${p.lanOnly ? ' <span class="pill">lan only</span>' : ''}</td>
      <td>${esc(p.value)}</td><td>${esc(p.mfr)}<br><code>${esc(p.mpn)}</code>${p.lcsc ? `<br><a href="https://www.lcsc.com/product-detail/${esc(p.lcsc)}.html" target="_blank" rel="noopener">${esc(p.lcsc)}</a>` : ''}</td>
      <td>${esc(p.desc)}</td><td>${lc(p.alt)}</td><td>${lc(p.life)}</td></tr>`).join('')}
  </table></div></details>`;
  if (window.__CM) window.__CM.renderIn(el);
}
$$('.parts').forEach(el => partsTable(el));
const bomAll = $('#bomAll');
const refilter = () => {
  const q = $('#bomFilter').value.trim().toLowerCase(); const ic = $('#bomIc').checked;
  partsTable(bomAll, o => (!ic || o.refs.some(r => /^(U|J|Y|ANT|BZ)\d/.test(r))) &&
    (!q || [o.refs.join(' '), o.p.value, o.p.mfr, o.p.mpn, o.p.desc].join(' ').toLowerCase().includes(q)));
};
$('#bomFilter').oninput = refilter; $('#bomIc').onchange = refilter;

/* ---------- ref chips ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest('.ref'); if (!b) return;
  const ref = b.dataset.ref || b.textContent.trim();
  const sec = b.closest('section');
  let done = false;
  $$('.viewer', sec).forEach(el => { const v = viewers.get(el); if (v && v.ready && v.pt(ref) && !done) { v.locate(ref); done = v.kind === 'sch' ? done : done; } });
  if (!$$('.viewer', sec).some(el => viewers.get(el).pt(ref))) { find(ref); location.hash = '#finder'; }
});

/* ---------- part finder ---------- */
function find(ref) {
  ref = ref.toUpperCase(); $('#findRef').value = ref;
  const s = D.sch[ref], p = D.pcb[ref]; const line = D.parts.find(x => x.refs.includes(ref));
  $('#findInfo').innerHTML = s || p ? `${line ? esc(line.value) + ' · ' + esc(line.mfr) + ' ' + esc(line.mpn) + ' · ' : ''}sheet ${esc(s ? s.sheet : '?')}${p ? ` · board (${p.x}, ${p.y})` : ''}${line && line.lanOnly ? ' · lan only' : ''}` : 'not found';
  const vs = viewers.get($('#findSch')), vb = viewers.get($('#findBrd'));
  if (s) { vs.setSheet(s.sheet); vs.focus = [ref]; if (vs.ready) { vs.fit(); vs.drawMarks([ref]); } }
  if (p) { vb.focus = [ref]; if (vb.ready) vb.fit(); }
}
$('#findRef').addEventListener('keydown', e => { if (e.key === 'Enter') find(e.target.value.trim()); });
$('#findRef').addEventListener('change', e => find(e.target.value.trim()));

