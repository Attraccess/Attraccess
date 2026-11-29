'use strict';
const D = window.P4;
const $ = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const cssv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

/* ---------- theme ---------- */
const store = {get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}},
               set(k,v){try{localStorage.setItem(k,JSON.stringify(v));return JSON.stringify(v)===localStorage.getItem(k)}catch(e){return false}}};
const th = store.get('p4theme', null); if (th) document.documentElement.dataset.theme = th;
$('#themeBtn').onclick = () => {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  const cur = document.documentElement.dataset.theme || (dark ? 'dark' : 'light');
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next; store.set('p4theme', next); redrawCharts();
};

/* ---------- table of contents ---------- */
const steps = $$('section.step');
const toc = $('#toc');
steps.forEach((s, i) => {
  const li = document.createElement('li');
  li.innerHTML = `<a href="#${s.id}"><span class="n">${(m => m ? m[1] : '•')(s.querySelector('.eyebrow').textContent.match(/^Step (\d+)/))}</span>${esc(s.dataset.title)}<span class="st" data-st="${s.id}"></span></a>`;
  toc.appendChild(li);
});
const io = new IntersectionObserver(es => {
  es.forEach(e => { if (e.isIntersecting) {
    $$('#toc a').forEach(a => a.classList.toggle('active', a.getAttribute('href') === '#' + e.target.id));
  }});
}, {rootMargin: '-30% 0px -65% 0px'});
steps.forEach(s => io.observe(s));

