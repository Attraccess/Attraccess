/* ---------- pan/zoom viewer ---------- */
const PX = 4; // px per mm of the image at scale 1
class Viewer {
  constructor(el) {
    this.el = el; this.kind = el.classList.contains('sch') ? 'sch' : 'brd';
    this.focus = (el.dataset.focus || '').split(',').map(s => s.trim()).filter(Boolean);
    el.innerHTML = `<div class="vbar"><span class="t">${esc(el.dataset.title || '')}</span><span class="lay"></span><span class="sp"></span>
      <button class="btn" data-a="pin" title="Then click a spot in the view to leave a comment pinned there">&#128205; Pin a comment</button>
      <button class="btn" data-a="fit">Focus</button><button class="btn" data-a="all">Whole ${this.kind==='sch'?'sheet':'board'}</button>
      <button class="btn" data-a="in">+</button><button class="btn" data-a="out">&minus;</button><a class="btn" data-a="open" target="_blank">Open SVG</a></div>
      <div class="stage ${this.kind==='brd'?'brdst':''}"><div class="pl"><img alt=""></div><div class="vhint">drag · scroll to zoom · double-click to refocus</div></div>`;
    this.stage = $('.stage', el); this.pl = $('.pl', el); this.img = $('img', el);
    this.s = 1; this.x = 0; this.y = 0;
    if (this.kind === 'sch') this.setSheet(el.dataset.sheet); else { this.buildLayers(); this.setLayer(el.dataset.layer || 'front'); }
    $$('.vbar button[data-a]', el).forEach(b => b.onclick = () => this.act(b.dataset.a));
    this.bind();
    this.ready = false;
    const go = () => { if (this.stage.clientWidth) { this.ready = true; this.fit(); } };
    if ('IntersectionObserver' in window) new IntersectionObserver((es, o) => { if (es[0].isIntersecting) { go(); o.disconnect(); } }).observe(el);
    else go();
  }
  setSheet(name) {
    const sh = D.sheets[name]; if (!sh) return;
    this.sheet = name; this.W = sh.w; this.H = sh.h;
    this.img.src = sh.file; this.img.style.width = (sh.w * PX) + 'px'; this.img.style.height = (sh.h * PX) + 'px';
    $('[data-a="open"]', this.el).href = sh.file;
    this.drawPins();
  }
  buildLayers() {
    const L = [['front','F.Cu'],['in1','In1 GND'],['in2','In2'],['in3','In3 3V3'],['in4','In4 GND'],['back','B.Cu (mirrored)'],['assembly','Fab']];
    const box = $('.lay', this.el);
    L.forEach(([k, t]) => { const b = document.createElement('button'); b.className = 'btn'; b.textContent = t; b.dataset.l = k;
      b.onclick = () => { this.setLayer(k); this.drawMarks(); }; box.appendChild(b); });
  }
  setLayer(k) {
    this.layer = k; this.W = D.board[0]; this.H = D.board[1];
    const f = 'guide/pcb/' + k + '.svg';
    this.img.src = f; this.img.style.width = (this.W * PX) + 'px'; this.img.style.height = (this.H * PX) + 'px';
    $('[data-a="open"]', this.el).href = f;
    $$('.lay .btn', this.el).forEach(b => b.classList.toggle('on', b.dataset.l === k));
    this.drawPins();
  }
  get page() { return this.kind === 'sch' ? this.sheet : this.layer; }
  drawPins() { if (window.__CM) window.__CM.drawPins(this); }
  showAt(pin) {
    if (this.kind === 'sch' && pin.page !== this.sheet) this.setSheet(pin.page);
    const x = this.kind === 'brd' && this.layer === 'back' ? this.W - pin.x : pin.x, z = this.kind === 'sch' ? 30 : 8;
    this.view([x - z, pin.y - z * .7, x + z, pin.y + z * .7]); this.drawMarks([]);
    this.el.scrollIntoView({behavior: 'smooth', block: 'center'});
  }
  pt(ref) {
    if (this.kind === 'sch') { const p = D.sch[ref]; return p && p.sheet === this.sheet ? [p.x, p.y] : null; }
    const p = D.pcb[ref]; if (!p) return null;
    return [this.layer === 'back' ? this.W - p.x : p.x, p.y];
  }
  bbox(refs) {
    const pts = refs.map(r => this.pt(r)).filter(Boolean);
    if (!pts.length) return null;
    const m = this.kind === 'sch' ? 22 : 6;
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return [Math.min(...xs) - m, Math.min(...ys) - m, Math.max(...xs) + m, Math.max(...ys) + m];
  }
  view(b) {
    const cw = this.stage.clientWidth, ch = this.stage.clientHeight;
    const bw = (b[2] - b[0]) * PX, bh = (b[3] - b[1]) * PX;
    this.s = Math.min(cw / bw, ch / bh, this.kind === 'sch' ? 1.6 : 6);
    this.x = cw / 2 - (b[0] + b[2]) / 2 * PX * this.s; this.y = ch / 2 - (b[1] + b[3]) / 2 * PX * this.s;
    this.apply();
  }
  fit() {
    const b = this.focus.length ? this.bbox(this.focus) : null;
    this.view(b || [0, 0, this.W, this.H]); this.drawMarks();
  }
  locate(ref) {
    const p = this.pt(ref); if (!p) return false;
    const z = this.kind === 'sch' ? 30 : 8;
    this.view([p[0] - z, p[1] - z * .7, p[0] + z, p[1] + z * .7]); this.drawMarks([ref]);
    this.el.scrollIntoView({behavior: 'smooth', block: 'center'}); return true;
  }
  drawMarks(refs) {
    $$('.mk,.hl', this.pl).forEach(n => n.remove());
    const list = refs || (this.kind === 'brd' ? this.focus : []);
    list.forEach(r => { const p = this.pt(r); if (!p) return;
      const m = document.createElement('div'); m.className = 'mk'; m.style.left = p[0] * PX + 'px'; m.style.top = p[1] * PX + 'px';
      m.innerHTML = `<i></i><b>${esc(r)}</b>`; this.pl.appendChild(m); });
    if (this.kind === 'sch' && refs) refs.forEach(r => { const p = this.pt(r); if (!p) return;
      const h = document.createElement('div'); h.className = 'hl';
      Object.assign(h.style, {left: (p[0]-14)*PX+'px', top: (p[1]-14)*PX+'px', width: 28*PX+'px', height: 28*PX+'px'}); this.pl.appendChild(h); });
    this.scaleMarks();
  }
  scaleMarks() { $$('.mk,.pinmk', this.pl).forEach(m => m.style.transform = `scale(${1 / this.s})`); }
  apply() { this.pl.style.transform = `translate(${this.x}px,${this.y}px) scale(${this.s})`; this.scaleMarks(); }
  zoomAt(f, cx, cy) {
    const ns = Math.max(0.03, Math.min(12, this.s * f)); f = ns / this.s;
    this.x = cx - (cx - this.x) * f; this.y = cy - (cy - this.y) * f; this.s = ns; this.apply();
  }
  act(a) {
    const cw = this.stage.clientWidth / 2, ch = this.stage.clientHeight / 2;
    if (a === 'pin') { this.pinMode = !this.pinMode; $('[data-a="pin"]', this.el).classList.toggle('on', this.pinMode);
      this.stage.classList.toggle('pinning', this.pinMode); return; }
    if (a === 'fit') this.fit(); else if (a === 'all') { this.view([0, 0, this.W, this.H]); }
    else if (a === 'in') this.zoomAt(1.4, cw, ch); else if (a === 'out') this.zoomAt(1 / 1.4, cw, ch);
  }
  bind() {
    const st = this.stage; let drag = null; const pts = new Map(); let pinch = null;
    st.addEventListener('wheel', e => { e.preventDefault(); const r = st.getBoundingClientRect();
      this.zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, {passive: false});
    let down = null;
    st.addEventListener('pointerdown', e => { try { st.setPointerCapture(e.pointerId); } catch (_) {} pts.set(e.pointerId, [e.clientX, e.clientY]); down = pts.size === 1 ? [e.clientX, e.clientY] : null;
      if (pts.size === 1) drag = [e.clientX - this.x, e.clientY - this.y];
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0]-b[0], a[1]-b[1]); drag = null; } });
    st.addEventListener('pointermove', e => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2 && pinch) { const [a, b] = [...pts.values()]; const d = Math.hypot(a[0]-b[0], a[1]-b[1]); const r = st.getBoundingClientRect();
        this.zoomAt(d / pinch, (a[0]+b[0])/2 - r.left, (a[1]+b[1])/2 - r.top); pinch = d; }
      else if (drag) { this.x = e.clientX - drag[0]; this.y = e.clientY - drag[1]; this.apply(); } });
    const up = e => {
      if (e.type === 'pointerup' && this.pinMode && down && pts.size === 1 && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5 && window.__CM) {
        const r = st.getBoundingClientRect(); let mx = (e.clientX - r.left - this.x) / (PX * this.s), my = (e.clientY - r.top - this.y) / (PX * this.s);
        if (mx >= 0 && my >= 0 && mx <= this.W && my <= this.H) {
          if (this.kind === 'brd' && this.layer === 'back') mx = this.W - mx;
          this.act('pin'); window.__CM.addPin(this, +mx.toFixed(2), +my.toFixed(2));
        }
      }
      pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) drag = null; };
    st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);
    st.addEventListener('dblclick', () => this.fit());
  }
}
const viewers = new Map();
$$('.viewer').forEach(el => viewers.set(el, new Viewer(el)));
addEventListener('resize', () => viewers.forEach(v => v.ready && v.fit()));

