// 보조력 프로파일과 센서 신호 그래프. 모양(색, 굵기, 글꼴)은 페이지의 CSS가 정한다
import { force, angle, muscle, intent, part, calm } from './signal.js';

/* ---------- 보조력 프로파일 ---------- */
// box: svg를 담은 상자. 돌려주는 함수 show(g)는 보행 주기 g(%)까지 곡선을 그린다
export function profile(box, { onscrub } = {}) {
  const svg = box.querySelector('svg'), PH = [[0, '뒤꿈치 닿기'], [30, '딛기'], [53, '밀어내기'], [81, '발 옮기기']];
  let o = null, last = 0;
  function build() {
    const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return;
    const s = w < 520, x0 = s ? 26 : 34, x1 = w - 6, top = s ? 74 : 86, bot = h - (s ? 44 : 52), X = (g) => x0 + (x1 - x0) * g / 100, Y = (f) => bot - (bot - top) * f, n = (v) => v.toFixed(1);
    const path = (a, b) => { let d = ''; for (let g = a; g <= b + 1e-6; g += 0.5) d += (d ? 'L' : 'M') + n(X(g)) + ' ' + n(Y(force(g))); return d; }, up = path(25, 52), dn = path(52, 67);
    const L = (x, y, X2, Y2, c, e = '') => `<path class="${c}" d="M${n(x)} ${n(y)}L${n(X2)} ${n(Y2)}" ${e}/>`, T = (x, y, t, c, a = 'middle') => `<text class="${c}" x="${n(x)}" y="${n(y)}" text-anchor="${a}">${t}</text>`, A = 'marker-start="url(#pa)" marker-end="url(#pa)"';
    let t = `<defs><marker id="pa" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="tip" d="M0 1 9 5 0 9z"/></marker><clipPath id="pc"><rect x="${x0 - 12}" y="0" width="0" height="${h}"/></clipPath></defs>`;
    PH.forEach(([g, k], i) => { t += T(X(g), s ? 16 : 18, k, 'step', i ? 'middle' : 'start'); });
    t += L(x0, top - 14, x0, bot, 'axis') + L(x0, bot, x1, bot, 'axis');
    for (let i = 0; i <= 100; i += 20) t += L(X(i), bot, X(i), bot + 6, 'axis') + T(X(i), bot + (s ? 19 : 22), i, 'num');
    t += T((x0 + x1) / 2, h - 3, '보행 주기 (%)', 'name') + `<text class="name" transform="translate(${s ? 12 : 14} ${n((top + bot) / 2)}) rotate(-90)" text-anchor="middle">보조력</text>`;
    t += `<path class="ghost" d="${up}"/><path class="ghost dash" d="${dn}"/><g clip-path="url(#pc)" class="live"><path class="fill" d="${up}${dn.replace('M', 'L')}Z"/><path class="curve" d="${up}"/><path class="curve dash" d="${dn}"/></g>`;
    const pk = X(52), py = top - (s ? 20 : 26);
    t += L(pk, py - 6, pk, bot, 'guide') + L(X(25), top - 6, X(25), bot, 'guide') + L(pk, top, X(77), top, 'guide');
    t += L(x0 + 3, py, pk - 3, py, 'size', A) + T(X(14), py - 8, 'Peak time', 'dim') + L(X(25) + 3, top + 4, pk - 5, top + 4, 'size', A) + T(X(25) - 7, top + 9, 'Rise time', 'dim', 'end') + L(X(75), top + 4, X(75), bot - 3, 'size', A) + T(X(75) + 10, (top + bot) / 2 + 5, 'Peak force', 'dim', 'start');
    t += `<path class="head" d=""/><circle class="dot" r="${s ? 7 : 9}"/>`;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.innerHTML = t;
    o = { w, X, Y, x0, x1, bot, clip: svg.querySelector('#pc rect'), dot: svg.querySelector('.dot'), head: svg.querySelector('.head'), live: svg.querySelector('.live'), step: [...svg.querySelectorAll('.step')] }; show(last);
  }
  function show(g) {
    last = g; if (!o) return; const x = o.X(g), y = o.Y(force(g));
    o.clip.setAttribute('width', (x - o.x0 + 12).toFixed(1)); o.dot.setAttribute('cx', x.toFixed(1)); o.dot.setAttribute('cy', y.toFixed(1)); o.head.setAttribute('d', `M${x.toFixed(1)} 28V${o.bot}`);
    o.live.style.opacity = (1 - part(g, 94, 100)).toFixed(2); o.step.forEach((e, i) => e.classList.toggle('on', g >= [0, 12, 42, 62][i] && g < [12, 42, 62, 101][i]));
  }
  new ResizeObserver(build).observe(box); build();
  // 그래프를 끌면 다리가 그 구간의 자세를 취한다
  if (onscrub) {
    let held = false; const at = (e) => { const r = box.getBoundingClientRect(); if (o) onscrub(Math.max(0, Math.min(99.9, (e.clientX - r.left - o.x0) / (o.x1 - o.x0) * 100)), true); };
    box.addEventListener('pointerdown', (e) => { held = true; box.setPointerCapture(e.pointerId); at(e); }); box.addEventListener('pointermove', (e) => { if (held) at(e); });
    for (const k of ['pointerup', 'pointercancel']) box.addEventListener(k, () => { if (held) { held = false; onscrub(null, false); } });
  }
  return show;
}
// 단계 목록: 보행 주기에 맞춰 켜지고 막대가 찬다
export function steps(list) {
  const S = [[0, 25], [25, 52], [52, 100]], L = [...list.children];
  return (g) => L.forEach((e, i) => { const [a, b] = S[i]; e.style.setProperty('--p', part(g, a, b).toFixed(3)); e.classList.toggle('on', calm || (g >= a && (g < b || i === 2))); });
}

/* ---------- 근육 압력, 팔 각도, 의도 ---------- */
const SPAN = 0.62;
export function traces(box) {
  const gs = [...box.querySelectorAll('g')], dot = box.querySelector('i'), words = [...box.querySelectorAll('li')]; let was = -1;
  const path = (f, lo, hi) => { let d = ''; for (let t = -0.7; t <= 1.0001; t += 0.005) { const u = ((t % 1) + 1) % 1; d += (d ? 'L' : 'M') + (t / SPAN * 100).toFixed(2) + ' ' + (hi - (hi - lo) * f(u)).toFixed(2); } return d; };
  // 굵은 선은 확대 화면의 센서(위팔 앞)
  gs[0].innerHTML = [0, 2, 3, 1].map((k) => `<path class="${k === 1 ? 'main' : 'sub'}" d="${path((u) => muscle(u)[k] + 0.014 * Math.sin(u * 314 + k * 2) + 0.01 * Math.sin(u * 817 + k), 6, 94)}"/>`).join('');
  gs[1].innerHTML = `<path class="arm" d="${path(angle, 8, 92)}"/>`;
  gs[2].innerHTML = [-1, 0].map((n) => [[0, 0.17, 0], [0.17, 0.38, 1], [0.38, 0.63, 0], [0.63, 0.84, 2], [0.84, 1, 0]].map(([a, b, k]) => `<rect class="k${k}" x="${((a + n) / SPAN * 100).toFixed(2)}" width="${((b - a) / SPAN * 100 + 0.2).toFixed(2)}" height="100"/>`).join('')).join('');
  return (u) => {
    const x = `translate(${(100 - u / SPAN * 100).toFixed(2)} 0)`; for (const g of gs) g.setAttribute('transform', x);
    dot.style.top = `calc(${(92 - 84 * angle(u)).toFixed(1)}% - 5px)`; const k = intent(u); if (k !== was) { was = k; words.forEach((e, i) => e.classList.toggle('on', i === k)); }
  };
}
