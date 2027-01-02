/* ---------- review state ---------- */
const KEY = 'p4review-v1';
let R = store.get(KEY, {q: {}, n: {}, f: {}}); R.c = R.c || {};
let canStore = store.set(KEY + '-probe', 1);
let dirty = false; // changes not yet in a progress file
function saveState(ok) {
  const el = $('#saveState'); const d = R.saved ? new Date(R.saved) : new Date();
  const t = (d.toDateString() === new Date().toDateString() ? '' : d.toLocaleDateString() + ' ') + d.toTimeString().slice(0, 5);
  if (!canStore) { el.className = 'savest warn'; el.textContent = 'This browser does not keep notes for local files. Use "Save progress file" before closing.'; return; }
  el.className = 'savest ' + (ok ? 'ok' : 'warn');
  el.textContent = ok ? `Saved in this browser at ${t}` : 'Could not save in this browser. Use "Save progress file".';
}
const save = () => { R.saved = new Date().toISOString(); saveState(store.set(KEY, R)); dirty = true; progress(); };
const LBL = {ok: 'Looks good', q: 'Question', bad: 'Issue', na: 'Skip'};
$$('div.q[data-q]').forEach(q => {
  const id = q.closest('.review').dataset.sec + '/' + q.dataset.q;
  const qa = document.createElement('div'); qa.className = 'qa';
  qa.innerHTML = Object.entries(LBL).map(([k, t]) => `<button data-v="${k}">${t}</button>`).join('');
  const ta = document.createElement('textarea'); ta.placeholder = 'Notes (optional)'; ta.value = R.n[id] || '';
  q.appendChild(qa); q.appendChild(ta);
  const paint = () => $$('button', qa).forEach(b => b.classList.toggle('on', R.q[id] === b.dataset.v));
  $$('button', qa).forEach(b => b.onclick = () => { R.q[id] = R.q[id] === b.dataset.v ? undefined : b.dataset.v; paint(); save(); });
  ta.oninput = () => { R.n[id] = ta.value; save(); };
  paint();
});
$$('[data-free]').forEach(t => { t.value = R.f[t.dataset.free] || ''; t.oninput = () => { R.f[t.dataset.free] = t.value; save(); }; });
