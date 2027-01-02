
function progress() {
  const qs = $$('div.q[data-q]'); let done = 0;
  steps.forEach(s => { const mine = $$('div.q[data-q]', s); const d = mine.filter(q => R.q[q.closest('.review').dataset.sec + '/' + q.dataset.q]).length; done += d;
    const st = $(`[data-st="${s.id}"]`); const nc = CM.count(s.id); if (st) { st.textContent = (mine.length ? `${d}/${mine.length}` : '') + (nc ? ` · ${nc} ✎` : ''); st.classList.toggle('done', mine.length && d === mine.length); } });
  $('#progtxt').textContent = `${done} of ${qs.length} questions answered · ${CM.count()} comments`;
  $('#progbar').style.width = (100 * done / qs.length) + '%';
}
progress();

function toMarkdown() {
  const out = ['# Attractap Touch P4 rev A: review feedback', ''];
  if (R.f.reviewer) out.push('Reviewer: ' + R.f.reviewer.trim());
  { const d = new Date(); out.push('Exported: ' + d.toLocaleDateString() + ' ' + d.toTimeString().slice(0, 5), ''); }
  if (R.f.scope) out.push('## Scope', '', R.f.scope.trim(), '');
  steps.forEach(s => {
    const qs = $$('div.q[data-q]', s);
    const lines = [];
    qs.forEach(q => { const id = q.closest('.review').dataset.sec + '/' + q.dataset.q; const v = R.q[id], n = (R.n[id] || '').trim();
      if (!v && !n) return; lines.push(`- **[${v ? LBL[v] : 'No answer'}]** ${q.querySelector('.qt').textContent.trim()}`); if (n) lines.push('  ' + n.replace(/\n/g, '\n  ')); });
    if (lines.length) out.push('## ' + s.dataset.title, '', ...lines, '');
    const cm = CM.exportSection(s.id); if (cm.length) { if (!lines.length) out.push('## ' + s.dataset.title, ''); out.push('### Comments on the guide', '', ...cm, ''); }
  });
  const orph = CM.exportOrphans(); if (orph.length) out.push('## Comments on parts of the guide that have changed since', '', ...orph, '');
  if (R.f.top3) out.push('## Top three changes', '', R.f.top3.trim(), '');
  if (R.f.other) out.push('## Other notes', '', R.f.other.trim(), '');
  // the full state, so this same file can be loaded back into the guide to continue
  const raw = btoa(unescape(encodeURIComponent(JSON.stringify(R))));
  out.push('', '<!-- p4review-state (load this file with "Continue from file" in guide.html to keep working on it)',
    raw.replace(/(.{100})/g, '$1\n'), '-->', '');
  return out.join('\n');
}
function exportMd() {
  const blob = new Blob([toMarkdown()], {type: 'text/markdown'}); const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'touch-p4-review' + (R.f.reviewer ? '-' + R.f.reviewer.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') : '') + '.md';
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  dirty = false;
}
function loadFile(file) {
  file.text().then(text => {
    const m = text.match(/<!-- p4review-state[^\n]*\n([\s\S]*?)-->/);
    if (!m) { alert('This file has no saved review state. Pick a file saved with "Save progress file" or "Export feedback".'); return; }
    let S;
    try { S = JSON.parse(decodeURIComponent(escape(atob(m[1].replace(/\s+/g, ''))))); } catch (e) { alert('Could not read the review state in this file.'); return; }
    const filled = CM.count() + Object.values(R.q).filter(Boolean).length + Object.values(R.n).filter(Boolean).length + Object.values(R.f).filter(Boolean).length;
    if (filled && !confirm('Replace the answers and notes in this browser with the ones from "' + file.name + '"' + (S.saved ? ' (saved ' + S.saved.slice(0, 16).replace('T', ' ') + ')' : '') + '?')) return;
    R = {q: S.q || {}, n: S.n || {}, f: S.f || {}, c: S.c || {}, saved: S.saved};
    store.set(KEY, R); dirty = false;
    applyState();
  });
}
function applyState() {
  $$('div.q[data-q]').forEach(q => { const id = q.closest('.review').dataset.sec + '/' + q.dataset.q;
    $$('.qa button', q).forEach(b => b.classList.toggle('on', R.q[id] === b.dataset.v)); $('textarea', q).value = R.n[id] || ''; });
  $$('[data-free]').forEach(t => t.value = R.f[t.dataset.free] || '');
  CM.renderAll(); progress(); saveState(canStore);
}
$$('.exportBtn').forEach(b => b.onclick = exportMd);
$$('.loadBtn').forEach(b => b.onclick = () => $('#loadInput').click());
$('#loadInput').onchange = e => { const f = e.target.files[0]; if (f) loadFile(f); e.target.value = ''; };
$('#copyBtn').onclick = async () => { try { await navigator.clipboard.writeText(toMarkdown()); $('#copyBtn').textContent = 'Copied'; } catch (e) { exportMd(); } };
$('#resetBtn').onclick = () => { if (confirm('Clear all your answers and notes in this browser?')) { R = {q: {}, n: {}, f: {}, c: {}}; save(); dirty = false; applyState(); } };
// if notes cannot be kept in this browser, warn before closing with unsaved work
addEventListener('beforeunload', e => { if (!canStore && dirty) { e.preventDefault(); e.returnValue = ''; } });
if (R.saved) saveState(canStore); else if (!canStore) saveState(false);
