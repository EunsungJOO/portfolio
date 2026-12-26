// v4 "볼드 팝": 마네킹을 바탕과 같은 색으로 칠해 로봇만 튀어나와 보이게 한다
import { THREE, RAD, calm, clamp, part, soft, mix, Stage, aim, spot, cyclorama, contact, robots, magnify, gait, force, phase } from '../3d/rig.js';
import { profile, steps as stepList, traces } from '../3d/chart.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)], root = document.documentElement;
const color = (k) => getComputedStyle(root).getPropertyValue(k).trim();
let C = {}; const read = () => { C = { ankle: color('--ankle'), upper: color('--upper'), upper2: color('--upper2'), white: '#eef0f3' }; }; read();

// 끌어서 돌리기: 놓으면 조금 더 돌다가 천천히 제자리로 온다
function grab(el, touch) {
  const s = { a: 0, v: 0, held: false }; let x = 0, y = 0, id = null, last = 0;
  el.addEventListener('pointerdown', (e) => { if (e.button) return; id = e.pointerId; x = e.clientX; y = e.clientY; s.held = true; s.v = 0; el.classList.add('held'); el.setPointerCapture(id); });
  el.addEventListener('pointermove', (e) => { if (e.pointerId !== id || !s.held) return; const d = (e.clientX - x) * 0.45; x = e.clientX; s.a += d; s.v = d; touch(); });
  const up = (e) => { if (e.pointerId !== id) return; s.held = false; el.classList.remove('held'); touch(); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  s.step = (t) => { const d = Math.min(0.06, Math.max(0, t - last)); last = t; if (s.held) return; s.a += s.v * d * 26; s.v *= Math.exp(-3.4 * d); const home = Math.round(s.a / 360) * 360; s.a += (home - s.a) * (1 - Math.exp(-0.9 * d)); if (Math.abs(s.a - home) < 0.05 && Math.abs(s.v) < 0.02) s.a = s.v = 0; };
  return s;
}

async function start() {
  const stage = new Stage({ exposure: 1.04 }), gl = stage.gl;
  const lamps = [[5, 6, [-6, 5, 4], 6], [1.4, 7, [6, 2.5, 2], 7], [7, 7, [0, 9, 0], 2.6], [1.2, 6, [-3, 3, -7], 6], [14, 14, [0, -5, 0], 0.9]], env = () => stage.sky(0.7, lamps);
  const look = (M) => {
    M.skin.metalness = 0; M.skin.roughness = 0.62; M.skin.clearcoat = 0.1; if (M.skin.sheen) M.skin.sheen = 0;
    for (const [k, c] of [['pants', '#1b1d21'], ['shorts', '#24272c'], ['tee', '#1d1f24'], ['vest', '#33373e']]) M[k].color.set(c);
  };
  const S = new THREE.Scene(); S.environment = env(); S.environmentIntensity = 0.95; const blob = contact(0.5);
  // 바닥과 벽에는 그림자만 남는다. 색은 CSS가 칠한다
  const floor = cyclorama({ width: 20, back: -2.6, bend: 1.2 }); floor.material = new THREE.ShadowMaterial({ opacity: 0.17, side: THREE.DoubleSide }); S.add(floor);
  const key = new THREE.DirectionalLight('#fff', 2.5); key.castShadow = true; const big = innerWidth < 700 ? 2048 : 4096; key.shadow.mapSize.set(Math.min(big, gl.capabilities.maxTextureSize), Math.min(big, gl.capabilities.maxTextureSize)); key.shadow.bias = -0.0003; key.shadow.normalBias = 0.006; key.shadow.radius = 1.6; Object.assign(key.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6, near: 1, far: 14 }); S.add(key, key.target);
  const lit = (x = 0, y = 0.9) => { key.target.position.set(x, y, 0); key.position.set(x - 3.6, y + 4.6, 4.4); key.target.updateMatrixWorld(); };

  const { A, B, M, tug, warmth, person, strip } = await robots({ blob, look }); S.add(A, B);
  const cam = new THREE.PerspectiveCamera(), tone = new THREE.Color(), tone2 = new THREE.Color();
  const pull = (t) => { A.userData.pull(tug(t)); A.userData.heat(1.25 * warmth(t)); };
  const show = (a, b, c) => { A.visible = a; B.visible = b; M.skin.color.set(c); };

  /* ---------- 첫 화면: 로봇 바꾸기 ---------- */
  const hero = $('.hero'), H = grab($('#hero'), () => stage.touch($('#hero'))), BASE = [212, 176];
  const small = () => innerWidth <= 700 || innerWidth <= 900 && innerHeight > 500; // 글과 그림을 위아래로 쌓는 화면 (index.html의 @media와 같은 조건)
  let cur = 0, from = 0, dir = 1, at = -1e9;
  const names = $$('.who span');
  const swap = (d, e) => {
    if (performance.now() - at < 700) return; const b = (e || $('.arr')).getBoundingClientRect(), r = hero.getBoundingClientRect();
    from = cur; cur = 1 - cur; dir = d; at = performance.now(); H.a = H.v = 0;
    hero.style.setProperty('--x', b.left + b.width / 2 - r.left + 'px'); hero.style.setProperty('--y', b.top + b.height / 2 - r.top + 'px'); hero.classList.toggle('b', cur === 1);
    names.forEach((n, i) => n.setAttribute('aria-hidden', i !== cur)); stage.touch($('#hero'));
  };
  for (const b of $$('.arr')) b.addEventListener('click', () => swap(+b.dataset.go, b));
  const pins = $$('.pin').map((e) => { const i = e.dataset.of === 'A' ? 0 : 1, g = [A, B][i], q = g.userData.anchors[e.dataset.at].clone(); if (i) q.x *= -1; return { e, i, g, q }; });
  // 좁은 화면: 위쪽 글과 아래쪽 글 사이의 빈자리에 전신이 들어가게 맞춘다
  const gapFit = (w, h, el, over, under, fx) => {
    const y = el.getBoundingClientRect().top, a = over.getBoundingClientRect().bottom - y + 14, b = under ? under.getBoundingClientRect().top - y - 16 : h - 26, tall = Math.min(Math.max(b - a, 270), w * 1.7);
    return { at: [0, 0.9, 0], span: 1.86 * h / tall, fx, fy: (b - tall / 2) / h, pitch: 5 };
  };
  const quint = (x) => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  let born = 0;
  stage.view($('#hero'), ({ w, h, t, v }) => {
    const s = calm ? 1 : clamp((performance.now() - at) / 1150), k = quint(s), slim = small(), sway = calm ? 0 : 9 * Math.sin(t * 0.55), up = calm ? 1 : quint(clamp((performance.now() - born) / 1100)); H.step(t); pull(t);
    const far = slim ? 2.2 : 3.4, gone = (i) => i === cur ? (from === cur ? 0 : dir * far * (1 - k)) : -dir * far * k;
    [A, B].forEach((g, i) => { g.visible = i === cur || s < 1; g.position.set(gone(i), 0, 0); g.rotation.y = (BASE[i] + sway + H.a + dir * 360 * (i === cur ? k - 1 : k) * (from === cur ? 0 : 1) + (1 - up) * 200) * RAD; });
    M.skin.color.copy(tone.set(cur ? C.ankle : C.upper).lerp(tone2.set(cur ? C.upper : C.ankle), from === cur ? 1 : k)); lit();
    aim(cam, w, h, slim ? gapFit(w, h, v.el, $('.hero .btn'), $('.who'), 0.43) : { at: [0, 0.9, 0], span: 2.14, fx: Math.min(0.74, 1 - 330 / w), fy: 0.525, pitch: 5 });
    v.render(S, cam, { shadow: stage.shade(v, sway, H.a, k, up, w, h) }); if (s < 1 || up < 1) v.dirty = true;
    const o = part(s, 0.86, 1) * part(up, 0.9, 1) * (1 - part(Math.abs(H.a - Math.round(H.a / 360) * 360), 14, 30));
    for (const { e, i, g, q } of pins) { e.style.opacity = i === cur ? o : 0; if (i === cur && o > 0) { const [x, y] = spot(cam, w, h, q, g); e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; } }
  });

  /* ---------- 스크롤하면 열리는 창 ---------- */
  const open = $('.open'), win = $('.win'), sides = $$('.open h2 span'), line = $('.open p');
  function spread() {
    const r = open.getBoundingClientRect(), W = innerWidth, H = innerHeight; if (r.top > H || r.bottom < 0) return;
    const p = clamp(-r.top / (r.height - H)), k = calm ? 1 : quint(part(p, 0.08, 0.62)), slim = small(), y0 = slim ? 0.28 : 0.26, x0 = slim ? 0.09 : 0.357, x1 = slim ? 0.09 : 0.387, R = parseFloat(getComputedStyle(root).getPropertyValue('--r')) || 0;
    const Y = (H * y0 * (1 - k)).toFixed(1); win.style.clipPath = `inset(${Y}px ${(W * x1 * (1 - k)).toFixed(1)}px ${Y}px ${(W * x0 * (1 - k)).toFixed(1)}px round ${(R * (1 - k)).toFixed(1)}px)`;
    const move = k * (slim ? H * 0.32 : W * 0.36); sides.forEach((e, i) => { e.style.transform = slim ? `translateY(${(i ? move : -move).toFixed(1)}px)` : `translateX(${(i ? move : -move).toFixed(1)}px)`; });
    const o = calm ? 1 : part(p, 0.6, 0.76); line.style.opacity = o; line.style.transform = `translateY(${((1 - o) * 40).toFixed(1)}px)`;
  }
  const near = (el) => { const r = el.getBoundingClientRect(); return clamp(-r.top / Math.max(1, r.height - innerHeight)); };
  stage.view($('#heel'), ({ w, h, t, v }) => {
    const p = near(open), slim = small(); pull(t); show(true, false, C.ankle); A.position.set(0, 0, 0); A.rotation.y = (120 + 46 * p) * RAD; lit(0, 0.4);
    aim(cam, w, h, slim ? { at: [0.02, 0.2, -0.02], span: 0.98, fx: 0.5, fy: 0.5, pitch: 7 } : { at: [0.02, 0.2, -0.02], span: mix(0.92, 0.6, soft(part(p, 0.1, 0.7))), fx: mix(0.5, 0.6, soft(part(p, 0.2, 0.7))), fy: 0.51, pitch: 7 }); v.render(S, cam, { shadow: stage.shade(v, p, w, h) });
  });

  /* ---------- 연구 카드 ---------- */
  const cards = $$('.card'), next = new Map(cards.map((c, i) => [c, cards[i + 1] || $('#publications')]));
  const seen = (c) => () => next.get(c).getBoundingClientRect().top > 8; // 다음 카드에 다 덮이면 그리지 않는다
  const enter = (c) => clamp(1 - c.getBoundingClientRect().top / innerHeight), leave = (c) => clamp(1 - next.get(c).getBoundingClientRect().top / innerHeight);
  const [c1, c2, c3, c4, c5] = cards, G1 = grab($('#robot'), () => stage.touch($('#robot'))), G4 = grab($('#exo'), () => stage.touch($('#exo')));

  stage.view($('#robot'), ({ w, h, t, v }) => {
    const q = enter(c1) + leave(c1), slim = small(); G1.step(t); pull(t); show(true, false, C.ankle); A.position.set(0, 0, 0); A.rotation.y = (-150 + 52 * q + (calm ? 0 : 5 * Math.sin(t * 0.5)) + G1.a) * RAD; lit(0, 0.6);
    aim(cam, w, h, slim ? gapFit(w, h, v.el, $('.c1 .txt'), null, 0.5) : { at: [0, 0.6, 0], span: Math.max(1.36, 2.3 * h / w), fx: 0.26, fy: 0.53, pitch: 5 }); v.render(S, cam);
  }, { ready: seen(c1) });

  let g = 0, laps = 0, held = false, was = 0; const list = stepList($('.steps')), tell = () => { chart(g); list(g); };
  const chart = profile($('.graph'), { onscrub: (v, on) => { held = on; if (v !== null) { g = v; tell(); } stage.touch($('#legs')); } }); if (calm) g = 50; tell();
  stage.view($('#legs'), ({ w, h, t, v }) => {
    const dt = Math.min(0.1, Math.max(0, t - was)); was = t; if (!held && !calm) { g += dt / 6.4 * 100; if (g >= 100) { g -= 100; laps++; } tell(); }
    show(true, false, C.white); A.position.set(0, 0, 0); A.rotation.y = 114 * RAD; A.userData.pose(gait, g, laps); A.userData.heat(1.25 * force(g)); lit(0, 0.4);
    aim(cam, w, h, { at: [0, 0.27, 0], span: 0.71, fx: 0.5, fy: 0.5, pitch: 5 }); v.render(S, cam);
  }, { ready: seen(c2) });

  stage.view($('#exo'), ({ w, h, t, v }) => {
    const q = enter(c4) + leave(c4), slim = small(); G4.step(t); show(false, true, C.upper); B.position.set(0, 0, 0); B.rotation.y = (130 + 38 * q + (calm ? 0 : 5 * Math.sin(t * 0.5)) + G4.a) * RAD; lit(0, 1.2);
    aim(cam, w, h, slim ? { at: [0, 1.8, 0], span: 1.0 * h / Math.min(w, 560), fx: 0.5, fy: ($('.c4 .txt').getBoundingClientRect().bottom - v.el.getBoundingClientRect().top + 14) / h, pitch: 3 } : { at: [0, 1.24, 0], span: 1.2, fx: 0.71, fy: 0.55, pitch: 3 }); v.render(S, cam);
  }, { ready: seen(c4) });

  /* ---------- 연락: 메일 주소 위에 선 두 로봇 ---------- */
  stage.view($('#both'), ({ w, h, t, v }) => {
    const m = $('.mail').getBoundingClientRect(), b = v.el.getBoundingClientRect(), foot = m.top + m.height * 0.13 - b.top, slim = small(), q = clamp(1 - b.top / innerHeight); pull(t); show(true, true, C.ankle);
    const gap = slim ? 0.82 : 1.0, tall = slim ? Math.min(Math.max(240, foot + b.top - $('.contact .p').getBoundingClientRect().bottom - 20), w * 0.92) : Math.min(foot * 0.84, w * 0.8); A.position.set(-gap / 2, 0, 0); B.position.set(gap / 2, 0, -0.1); A.rotation.y = (40 + 30 * q) * RAD; B.rotation.y = (-70 + 34 * q) * RAD; lit(0);
    aim(cam, w, h, { at: [0, 0, 0], span: 1.8 * h / tall, fx: slim ? 0.56 : 0.56, fy: foot / h, pitch: 3 }); v.render(S, cam, { shadow: stage.shade(v, q, w, h) });
  });

  born = performance.now(); root.classList.remove('wait'); root.classList.add('gl');
  const scroll = () => { spread(); for (const v of stage.views) if (v.on) v.dirty = true; stage.ask(); };
  addEventListener('scroll', scroll, { passive: true }); addEventListener('resize', scroll); scroll();
  stage.onback = () => { S.environment = env(); };
  addEventListener('tweak', () => { read(); if (P) P.paint(); scroll(); });
  window.lab = { stage, S, key, A, B, M, floor, swap }; // 조정할 때 콘솔에서 쓴다

  /* ---------- 나머지 장면은 첫 화면이 뜬 뒤에 준비한다 ---------- */
  let P = null; await new Promise((r) => setTimeout(r, 1200));
  const T = await strip(S.environment); T.S.background = null; T.S.environmentIntensity = 1.1; T.sun.intensity = 3.6; T.sun.shadow.radius = 1.6;
  T.S.traverse((o) => { const m = o.material; if (!m) return; if (m.isShadowMaterial) m.opacity = 0.2; if (m.emissive && m.emissive.getHex() === 0xff3a1c) m.emissive.set('#ffd23a'); }); // 빨간 바탕에서는 달아오른 와이어를 노랗게
  stage.view($('#sma'), ({ w, h, t, v }) => {
    const slim = small(); T.set(clamp(0.5 * (enter(c3) + leave(c3))), t, w, h); aim(T.cam, w, h, { at: [0.7, 0, 0], span: slim ? 9.4 : 7.4, fov: 20, fx: slim ? 0.42 : 0.5, fy: slim ? 0.34 : 0.4 }); v.render(T.S, T.cam);
  }, { ready: seen(c3) });

  P = await person(S.environment); const say = traces($('.sense')), wall = cyclorama({ back: -1.6 }); wall.material = new THREE.ShadowMaterial({ opacity: 0.16, side: THREE.DoubleSide }); P.S.add(wall); P.S.background = null; P.S.environmentIntensity = 0.95;
  { const L = P.S.children.filter((o) => o.isDirectionalLight); L[0].intensity = 2.5; L[0].color.set('#fff'); L[1].intensity = 0.8; L[2].intensity = 0; L[0].shadow.radius = 1.6; }
  P.paint = () => P.skin.color.set(C.upper2); P.paint();
  stage.view($('#sensor'), ({ w, h, t, v }) => {
    const q = clamp(0.5 * (enter(c5) + leave(c5))), box = $('.sense').getBoundingClientRect(), me = v.el.getBoundingClientRect(), H = Math.max(200, box.top - me.top - 16), slim = small(); say(phase(t)); P.set(q, t, w, h);
    aim(P.cam, w, h, { at: [0, 1.36, 0], span: (slim ? 1.12 : 1.04) * h / H, fov: 16, fx: slim ? 0.65 : 0.7, fy: H * (slim ? 0.56 : 0.62) / h, pitch: 3 }); v.render(P.S, P.cam);
    const r = Math.min(w * (slim ? 0.23 : 0.215), H * 0.3); magnify(stage, v, P, { x: w * 0.04 + r + 6, y: H * (slim ? 0.3 : 0.46), r }, q, { inside: ['#2b6be6', '#0f3c9c'], ring: '#14161a', line: '#14161a', hide: [wall], width: 5 });
    v.ctx.setTransform(1, 0, 0, 1, 0, 0); v.ctx.clearRect(0, Math.round((H + 44) * v.r), v.W, v.H); // 모형은 허벅지에서 끝나므로 신호 판 아래로는 보이지 않게 한다
  }, { ready: seen(c5) });
  window.lab.T = T; window.lab.P = P; scroll();
}
start().catch((e) => { console.warn('3D 화면을 만들지 못했습니다.', e); root.classList.remove('wait'); root.classList.add('no3d'); });
