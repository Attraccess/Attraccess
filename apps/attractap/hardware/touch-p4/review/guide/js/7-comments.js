/* ---------- comments on any element of the guide ---------- */
const CM = (function(){
  const CSEL = 'h1,h2,h3,p,li,figure,.card,.note,.why,.chart,.viewer,.blockdiag,pre.rep,tr';
  const CEXCL = '.review,.vbar,.cmts,.cmt-row,.cmt-li,.tools,aside,#tip,summary,.files,.stage,.chart details';
  const LAYER = {front: 'F.Cu', in1: 'In1', in2: 'In2', in3: 'In3', in4: 'In4', back: 'B.Cu', assembly: 'Fab'};
  const hash = t => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
  const squash = t => t.replace(/\s+/g, ' ').trim();
  const textOf = el => squash(el.matches('.viewer') ? (el.dataset.title || '') + ' ' + (el.dataset.sheet || el.dataset.layer || '') :
    el.matches('.chart') ? (el.dataset.chart || '') : el.textContent);
  const commentable = el => !!el && !!el.closest('section.step') && !el.closest(CEXCL) && !(el.tagName === 'TR' && !el.querySelector('td'));
  function targetOf(node) {
    let el = node && (node.nodeType === 1 ? node : node.parentElement);
    while (el) { el = el.closest(CSEL); if (!el) return null; if (commentable(el)) return el; el = el.parentElement; }
    return null;
  }
  function labelOf(el) {
    if (el.matches('.viewer')) return 'View "' + (el.dataset.title || '') + '"';
    if (el.matches('.chart')) return 'Chart "' + squash((el.querySelector('h4') || el).textContent) + '"';
    if (el.dataset.ckey && el.dataset.ckey.startsWith('part:')) return 'Parts list line ' + squash(el.cells[0].textContent);
    const t = textOf(el); return (el.tagName === 'TR' ? 'Table row: ' : '') + (t.length > 110 ? t.slice(0, 110) + '…' : t);
  }
  function assignKeys() {
    const seen = {};
    $$(CSEL).filter(commentable).forEach(el => {
      if (el.dataset.ckey) return;
      let k = el.closest('section.step').id + '|' + el.tagName.toLowerCase() + '|' + hash(textOf(el));
      const n = seen[k] = (seen[k] || 0) + 1; if (n > 1) k += '#' + n;
      el.dataset.ckey = k;
    });
  }
  const els = key => $$('[data-ckey]').filter(e => e.dataset.ckey === key);
  const live = c => (c.text || '').trim() || c.pin;

  function makeBox(el) {
    if (el.tagName === 'TR') { const tr = document.createElement('tr'); tr.className = 'cmt-row';
      tr.innerHTML = `<td colspan="${el.cells.length}"><div class="cmts"></div></td>`; el.after(tr); return tr; }
    if (el.tagName === 'LI') { const li = document.createElement('li'); li.className = 'cmt-li'; li.innerHTML = '<div class="cmts"></div>'; el.after(li); return li; }
    const d = document.createElement('div'); d.className = 'cmts';
    if (el.matches('.card,figure,.viewer')) el.appendChild(d); else el.after(d);
    return d;
  }
  function renderEl(el) {
    const key = el.dataset.ckey, list = R.c[key] || [];
    let box = el._cbox;
    if (!list.length) { if (box) { box.remove(); el._cbox = null; } el.classList.remove('has-cmt'); return; }
    if (!box || !box.isConnected) { box = el._cbox = makeBox(el); }
    el.classList.add('has-cmt');
    const inner = box.matches('.cmts') ? box : box.querySelector('.cmts');
    inner.textContent = '';
    list.forEach(c => inner.appendChild(node(key, c, el)));
  }
  function node(key, c, el) {
    const d = document.createElement('div'); d.className = 'cmt'; d.dataset.cid = c.id;
    const when = new Date(c.at); const ts = when.toLocaleDateString() + ' ' + when.toTimeString().slice(0, 5);
    d.innerHTML = (c.quote ? `<blockquote>${esc(c.quote)}</blockquote>` : '') +
      (c.pin ? `<div class="cpin">&#128205; <b>Pin ${c.pin.n}</b> · ${esc(c.pin.label)} at (${c.pin.x}, ${c.pin.y}) mm · <button class="lnk" data-show>show</button></div>` : '') +
      `<textarea placeholder="Your comment"></textarea><div class="cact"><span>${esc(ts)}</span><button class="lnk" data-del>Delete</button></div>`;
    const ta = $('textarea', d); ta.value = c.text || '';
    ta.oninput = () => { c.text = ta.value; save(); };
    // deferred: removing the box inside its own blur event re-enters the handler
    ta.onblur = () => setTimeout(() => { if (!live(c) && (R.c[key] || []).includes(c)) remove(key, c); }, 0);
    $('[data-del]', d).onclick = () => { if (!(c.text || '').trim() || confirm('Delete this comment?')) remove(key, c); };
    const sh = $('[data-show]', d); if (sh) sh.onclick = () => { const v = viewers.get(el); if (v) v.showAt(c.pin); };
    return d;
  }
  function renderKey(key) { els(key).forEach(renderEl); viewers.forEach(v => v.el.dataset.ckey === key && drawPins(v)); }
  function remove(key, c) {
    if (!(R.c[key] || []).includes(c)) return;
    R.c[key] = (R.c[key] || []).filter(x => x !== c); if (!R.c[key].length) delete R.c[key];
    save(); renderKey(key); renderOrphans();
  }
  function add(el, extra) {
    const key = el.dataset.ckey; if (!key) return;
    const c = Object.assign({id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      sec: el.closest('section.step').id, label: labelOf(el), text: '', at: new Date().toISOString()}, extra || {});
    (R.c[key] = R.c[key] || []).push(c);
    if (c.pin) save();
    renderKey(key);
    const t = el._cbox && el._cbox.querySelector(`[data-cid="${c.id}"] textarea`); if (t) { t.focus({preventScroll: true}); t.scrollIntoView({block: 'nearest', behavior: 'smooth'}); }
  }
  function addPin(v, x, y) {
    const key = v.el.dataset.ckey; if (!key) return;
    const n = (R.c[key] || []).filter(c => c.pin).reduce((m, c) => Math.max(m, c.pin.n), 0) + 1;
    const label = v.kind === 'sch' ? 'schematic sheet ' + v.sheet : 'board, ' + (LAYER[v.layer] || v.layer) + ' view';
    add(v.el, {pin: {kind: v.kind, page: v.page, x, y, n, label}});
  }
  function drawPins(v) {
    $$('.pinmk', v.pl).forEach(n => n.remove());
    const key = v.el.dataset.ckey; if (!key) return;
    (R.c[key] || []).filter(c => c.pin && (c.pin.kind === 'brd' || c.pin.page === v.sheet)).forEach(c => {
      const m = document.createElement('div'); m.className = 'pinmk';
      const x = v.kind === 'brd' && v.layer === 'back' ? v.W - c.pin.x : c.pin.x;
      m.style.left = x * PX + 'px'; m.style.top = c.pin.y * PX + 'px';
      m.innerHTML = `<b title="${esc(c.text || '')}">${c.pin.n}</b>`; v.pl.appendChild(m);
    });
    v.scaleMarks();
  }
  function orphans() {
    const keys = new Set($$('[data-ckey]').map(e => e.dataset.ckey));
    return Object.entries(R.c).filter(([k]) => !keys.has(k)).flatMap(([k, l]) => l.filter(live).map(c => [k, c]));
  }
  function renderOrphans() {
    const box = $('#orphans'); if (!box) return; const o = orphans();
    box.innerHTML = o.length ? '<h3>Comments on parts of the guide that have changed since</h3><div class="cmts"></div>' : '';
    if (o.length) o.forEach(([k, c]) => { const n = node(k, c, null); n.insertAdjacentHTML('afterbegin', `<div class="cpin">On: ${esc(c.label)}</div>`); $('.cmts', box).appendChild(n); });
  }
  function fmt(c) {
    const out = [`- On: “${c.label}”`];
    if (c.quote) out.push('  > ' + c.quote.replace(/\n/g, ' '));
    if (c.pin) out.push(`  Pin ${c.pin.n}: ${c.pin.label} at (${c.pin.x}, ${c.pin.y}) mm`);
    if ((c.text || '').trim()) out.push('  ' + c.text.trim().replace(/\n/g, '\n  '));
    return out.join('\n');
  }
  function exportSection(sec) {
    const order = $$('[data-ckey]'); const pos = new Map(); order.forEach((e, i) => { if (!pos.has(e.dataset.ckey)) pos.set(e.dataset.ckey, i); });
    return Object.entries(R.c).filter(([k]) => pos.has(k)).flatMap(([k, l]) => l.filter(c => live(c) && c.sec === sec).map(c => [pos.get(k), c]))
      .sort((a, b) => a[0] - b[0]).map(([, c]) => fmt(c));
  }
  const exportOrphans = () => orphans().map(([, c]) => fmt(c));
  const count = sec => Object.values(R.c).flat().filter(c => live(c) && (!sec || c.sec === sec)).length;
  function renderAll() {
    $$('[data-ckey]').forEach(e => { if (e._cbox) { e._cbox.remove(); e._cbox = null; } e.classList.remove('has-cmt'); });
    $$('[data-ckey]').forEach(renderEl); viewers.forEach(drawPins); renderOrphans();
  }
  const renderIn = root => $$('[data-ckey]', root).forEach(renderEl);

  /* hover button and selection button */
  const hb = document.createElement('button'); hb.className = 'cbtn'; hb.textContent = '✎ Comment'; document.body.appendChild(hb);
  const sb = document.createElement('button'); sb.className = 'cbtn'; sb.textContent = '✎ Comment on selection'; document.body.appendChild(sb);
  let hov = null, selT = null, selText = '';
  function setHover(t) {
    if (t === hov) return;
    if (hov) hov.classList.remove('chover');
    hov = t; if (!t) { hb.style.display = 'none'; return; }
    t.classList.add('chover'); hb.style.display = 'block';
    const r = t.getBoundingClientRect(), low = t.matches('.viewer,.chart');
    hb.style.top = (low ? r.bottom - hb.offsetHeight - 6 : r.top + 2) + scrollY + 'px';
    hb.style.left = (r.right - hb.offsetWidth - (low ? 8 : 2)) + scrollX + 'px';
  }
  const main = $('main');
  main.addEventListener('pointerover', e => { if (e.pointerType !== 'touch') setHover(targetOf(e.target)); });
  main.addEventListener('pointerleave', e => { if (e.relatedTarget !== hb) setHover(null); });
  main.addEventListener('pointerup', e => {
    if (e.pointerType === 'touch' && !e.target.closest('a,button,textarea,input,.stage')) setHover(targetOf(e.target));
    setTimeout(checkSel, 0);
  });
  document.addEventListener('keyup', () => setTimeout(checkSel, 0));
  addEventListener('scroll', () => { if (hov) { const t = hov; hov = null; setHover(t); } }, {passive: true});
  hb.onclick = () => { if (hov) { const t = hov; add(t); setHover(null); } };
  function checkSel() {
    const sel = getSelection(); const txt = sel && !sel.isCollapsed ? squash(sel.toString()) : '';
    if (txt.length < 2) { sb.style.display = 'none'; return; }
    const range = sel.getRangeAt(0);
    const t = targetOf(range.commonAncestorContainer) || targetOf(sel.anchorNode);
    if (!t) { sb.style.display = 'none'; return; }
    selT = t; selText = txt.slice(0, 600);
    const r = range.getBoundingClientRect(); sb.style.display = 'block';
    sb.style.top = r.bottom + scrollY + 6 + 'px'; sb.style.left = Math.max(8, Math.min(r.right + scrollX - sb.offsetWidth, scrollX + innerWidth - sb.offsetWidth - 12)) + 'px';
  }
  sb.addEventListener('mousedown', e => e.preventDefault());
  sb.onclick = () => { if (selT) add(selT, {quote: selText}); getSelection().removeAllRanges(); sb.style.display = 'none'; };

  assignKeys();
  return {add, addPin, drawPins, renderAll, renderIn, count, exportSection, exportOrphans};
})();
window.__CM = CM;
CM.renderAll();
