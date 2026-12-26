// v3 "햇빛 드는 스튜디오": 방 하나에 창으로 햇빛이 들고, 그 안에 로봇을 입은 마네킹이 선다
import { THREE, RAD, calm, clamp, part, soft, mix, Stage, aim, spot, between, cyclorama, windowpane, contact, robots, magnify, gait, force, phase } from '../3d/rig.js';
import { profile, steps as stepList, traces } from '../3d/chart.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)], root = document.documentElement;

// 방의 색. 발목 연구는 초록, 상지 연구는 파랑, 첫 화면은 밝은 방
const ROOM = { bright: '#e0dfd8', ankle: '#b0bcac', pale: '#cad2c6', upper: '#a9c0d1', dusk: '#e6d2bd' };
// 창과 해: az·el 해의 방향(도), win 창 크기(가로, 세로), hit 창빛이 닿는 자리, sun 햇빛, fill 그늘의 밝기
const DAY = { az: -52, el: 36, win: [1.9, 2.5], hit: [0.3, 1.0, -0.4], sun: 3, fill: 1.02, tint: '#fff3e8' };

async function start() {
  const stage = new Stage({ exposure: 1.02 }), gl = stage.gl;
  const lamps = [[6, 7, [-7, 5, 4], 3.2], [7, 7, [0, 9, 0], 2.4], [1.6, 7, [7, 2.5, 1], 3.6], [14, 14, [0, -5, 0], 0.55]], env = () => stage.sky(0.55, lamps);
  const look = (M) => {
    // 마네킹은 석고처럼 무광으로, 옷은 햇빛에서 결이 보이게 조금 밝힌다
    M.skin.color.set('#dcd8d1'); M.skin.metalness = 0; M.skin.roughness = 0.78; M.skin.clearcoat = 0.05;
    for (const [k, c] of [['pants', '#24272b'], ['shorts', '#2f3237'], ['tee', '#26292d'], ['vest', '#3f4349']]) M[k].color.set(c);
  };

  // 방
  const S = new THREE.Scene(); S.environment = env(); const blob = contact(0.42);
  const room = cyclorama({ width: 20, back: -1.35 }); S.add(room);
  const hemi = new THREE.HemisphereLight('#ffffff', '#ffffff', 0.5); S.add(hemi);
  const sun = new THREE.DirectionalLight('#fff', 4); sun.castShadow = true; const big = Math.min(gl.capabilities.maxTextureSize, innerWidth < 700 ? 2048 : 4096); sun.shadow.mapSize.set(big, big); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.007; sun.shadow.radius = 5; S.add(sun, sun.target);
  const panes = new Map(), pane = (w, h) => { const k = w.toFixed(2) + h.toFixed(2); if (!panes.has(k)) panes.set(k, windowpane({ w, h })); return panes.get(k); };
  let win = null;
  // 해를 두고, 해와 방 사이에 창을 세운다
  function light(o, reach = 3.3) {
    const d = new THREE.Vector3(Math.sin(o.az * RAD) * Math.cos(o.el * RAD), Math.sin(o.el * RAD), Math.cos(o.az * RAD) * Math.cos(o.el * RAD)), at = new THREE.Vector3(...o.hit);
    sun.color.set(o.tint); sun.intensity = o.sun; sun.target.position.copy(at); sun.position.copy(at).addScaledVector(d, 8); sun.target.updateMatrixWorld();
    const c = sun.shadow.camera; if (c.right !== reach) { Object.assign(c, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 15 }); c.updateProjectionMatrix(); }
    const w = pane(...o.win); if (w.parent !== S) S.add(w); w.position.copy(at).addScaledVector(d, 5.6); w.lookAt(sun.position); w.visible = true; if (win && win !== w) win.visible = false; win = w;
  }
  const paintRoom = (c, fill = DAY.fill) => { room.material.color.set(c); hemi.groundColor.set(c); hemi.intensity = 0.9 * fill; S.environmentIntensity = 0.85 * fill; };

  const { A, B, M, tug, warmth, person, strip } = await robots({ blob, look }); S.add(A, B); A.visible = B.visible = true;
  const cam = new THREE.PerspectiveCamera();
  const pull = (t) => { A.userData.pull(tug(t)); A.userData.heat(warmth(t)); };

  /* ---------- 첫 화면: 한 방 안에서 카메라가 다가간다 ---------- */
  const hero = $('.hero'), box = $('.stage'), FAR = 2.4; // 발목 로봇을 볼 때 상지 로봇은 옆으로 비켜 선다
  const all = (o) => ({ color: ROOM.bright, pitch: 3, ya: 62, yb: -38, bx: 0.98, hit: [0.55, 1.0, -0.4], ...o });
  const leg = (o) => ({ color: ROOM.ankle, pitch: 4, ya: 205, yb: -120, bx: FAR, hit: [0.1, 0.8, -0.4], ...o }), heel = (o) => leg({ at: [0.02, 0.24, 0], pitch: 7, hit: [0, 0.5, -0.3], ...o });
  const arm = (o) => ({ color: ROOM.upper, at: [FAR, 1.28, -0.25], pitch: 2, ya: 154, yb: -158, bx: FAR, hit: [FAR - 0.1, 1.2, -0.4], ...o });
  const wide = [
    all({ p: 0, at: [0.5, 0.9, 0], span: 2.28, fx: 0.7, fy: 0.51 }), all({ p: 0.12, at: [0.5, 0.9, 0], span: 2.28, fx: 0.7, fy: 0.51 }),
    leg({ p: 0.3, at: [0, 0.62, 0], span: 1.42, fx: 0.62, fy: 0.5 }), leg({ p: 0.44, at: [0, 0.6, 0], span: 1.38, fx: 0.62, fy: 0.5, ya: 214 }),
    heel({ p: 0.58, span: 0.66, fx: 0.68, fy: 0.55, ya: 142 }), heel({ p: 0.7, span: 0.64, fx: 0.68, fy: 0.55, ya: 154 }),
    arm({ p: 0.86, span: 1.02, fx: 0.33, fy: 0.5 }), arm({ p: 1, span: 0.98, fx: 0.33, fy: 0.5, yb: -172 }),
  ];
  const tall = [
    all({ p: 0, at: [0.42, 0.9, 0], span: 3.52, fx: 0.53, fy: 0.53, bx: 0.84 }), all({ p: 0.12, at: [0.42, 0.9, 0], span: 3.52, fx: 0.53, fy: 0.53, bx: 0.84 }),
    leg({ p: 0.3, at: [0, 0.66, 0], span: 2.2, fx: 0.36, fy: 0.42 }), leg({ p: 0.44, at: [0, 0.64, 0], span: 2.14, fx: 0.36, fy: 0.42, ya: 214 }),
    heel({ p: 0.58, span: 1.02, fx: 0.46, fy: 0.44, ya: 142 }), heel({ p: 0.7, span: 1.0, fx: 0.46, fy: 0.44, ya: 154 }),
    arm({ p: 0.86, at: [FAR, 0.9, -0.25], span: 2.9, fx: 0.34, fy: 0.45 }), arm({ p: 1, at: [FAR, 0.9, -0.25], span: 2.84, fx: 0.34, fy: 0.45, yb: -166 }),
  ];
  // 좁은 화면: 위쪽 글 아래의 빈자리에 전신이 들어가게 맞춘다
  const gapFit = (w, h, el, over, fx) => {
    const a = over.getBoundingClientRect().bottom - el.getBoundingClientRect().top + 16, b = h - 30, tall = Math.min(Math.max(b - a, 270), w * 1.7);
    return { at: [0, 0.9, 0], span: 1.86 * h / tall, fx, fy: (b - tall / 2) / h, pitch: 4 };
  };
  const says = [['.s0', -1, 0, 0.1, 0.16], ['.s1', 0.22, 0.29, 0.44, 0.49], ['.s2', 0.52, 0.58, 0.7, 0.75], ['.s3', 0.8, 0.86, 2, 3]].map(([k, ...r]) => [$$('.hero ' + k), r]);
  // 상지 로봇은 뒷모습이라, 이름이 빈 벽 쪽으로 나오도록 반대쪽 팔의 같은 부품을 가리킨다
  const pins = $$('.pin').map((e) => { const g = e.dataset.of === 'A' ? A : B, q = g.userData.anchors[e.dataset.at].clone(); if (g === B) q.x *= -1; return { e, g, p: q, r: g === A ? [0.24, 0.3, 0.43, 0.48] : [0.8, 0.87, 2, 3] }; });
  const tags = $$('.tag').map((e) => ({ e, g: e.dataset.of === 'A' ? A : B })), foot = new THREE.Vector3();
  const band = (p, [a, b, c, d]) => part(p, a, b) * (1 - part(p, c, d));
  let p = 0, seen = 0, born = 0;
  const progress = () => { const r = hero.getBoundingClientRect(); return clamp(-r.top / (r.height - box.offsetHeight - 88 || 1)); };
  function words() {
    for (const [L, r] of says) { const o = r[0] < 0 ? 1 - part(p, r[2], r[3]) : band(p, r); for (const e of L) { e.style.opacity = o.toFixed(3); e.style.visibility = o < 0.01 ? 'hidden' : 'visible'; e.style.transform = o < 1 ? `translateY(${((1 - o) * 14).toFixed(1)}px)` : ''; } }
  }
  const vHero = stage.view($('#hero'), ({ w, h, t, v }) => {
    seen = calm ? p : Math.abs(p - seen) < 0.0004 ? p : mix(seen, p, 0.2); const slim = w < h * 1.05, k = between(slim ? tall : wide, seen), up = calm ? 1 : soft(clamp((performance.now() - born) / 1800));
    pull(t); A.position.set(0, 0, 0); B.position.set(k.bx, 0, -0.25); A.rotation.y = k.ya * RAD; B.rotation.y = k.yb * RAD; A.visible = seen < 0.86; B.visible = seen < 0.3 || seen > 0.7;
    paintRoom(k.color, DAY.fill * (0.8 + 0.2 * up)); light({ ...DAY, sun: DAY.sun * up, hit: k.hit });
    aim(cam, w, h, slim ? k : { ...k, span: k.span * Math.max(1, 1.62 * h / w) }); v.render(S, cam, { shadow: stage.shade(v, seen, up, w, h) }); if (seen !== p) v.dirty = true;
    for (const { e, g } of tags) { const o = 1 - part(seen, 0.06, 0.12); e.style.opacity = o * up; if (o > 0) { const [x, y] = spot(cam, w, h, foot.set(g.position.x, 0, g.position.z + 0.3)); e.style.transform = `translate(${x.toFixed(1)}px,${(y + (slim ? 14 : 18)).toFixed(1)}px) translateX(-50%)`; } }
    for (const { e, g, p: q, r } of pins) { const o = band(seen, r); e.style.opacity = o; if (o > 0) { const [x, y] = spot(cam, w, h, q, g); e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; } }
  });
  const scroll = () => { p = progress(); words(); for (const v of stage.views) if (v.on) v.dirty = true; stage.ask(); };
  addEventListener('scroll', scroll, { passive: true }); addEventListener('resize', scroll);
  // 화면을 지나가는 정도: 아래에서 들어올 때 0, 위로 나갈 때 1
  const pass = (v) => { const r = v.el.getBoundingClientRect(); return clamp(1 - (r.top + r.height / 2) / innerHeight); };

  /* ---------- 발목 로봇 ---------- */
  stage.view($('#robot'), ({ w, h, t, v }) => {
    const q = pass(v), slim = innerWidth <= 900 && innerHeight > 500; pull(t); A.visible = true; B.visible = false; A.position.set(0, 0, 0); A.rotation.y = (96 + 60 * q) * RAD;
    paintRoom(ROOM.ankle); light({ ...DAY, az: -46, el: 33, hit: [0.25, 0.7, -0.5] });
    aim(cam, w, h, slim ? gapFit(w, h, v.el, $('.w1 .txt'), 0.5) : { at: [0, 0.66, 0], span: 1.62, fx: 0.72, fy: 0.5, pitch: 4 }); v.render(S, cam, { shadow: stage.shade(v, q, w, h) });
  });

  /* ---------- 걷는 다리와 보조력 곡선 ---------- */
  let g = 0, laps = 0, held = false, was = 0; const tell = () => { chart(g); list(g); }, list = stepList($('.steps'));
  const chart = profile($('.graph'), { onscrub: (v, on) => { held = on; if (v !== null) { g = v; tell(); } stage.touch($('#legs')); } });
  if (calm) g = 50; tell();
  stage.view($('#legs'), ({ w, h, t, v }) => {
    const dt = Math.min(0.1, Math.max(0, t - was)); was = t; if (!held && !calm) { g += dt / 6.4 * 100; if (g >= 100) { g -= 100; laps++; } tell(); }
    A.visible = true; B.visible = false; A.position.set(0, 0, 0); A.rotation.y = 114 * RAD; A.userData.pose(gait, g, laps); A.userData.heat(force(g));
    paintRoom(ROOM.pale); light({ ...DAY, az: -38, el: 40, win: [1.5, 1.9], hit: [0.1, 0.25, 0] });
    aim(cam, w, h, { at: [0, 0.28, 0], span: 0.7, fx: 0.5, fy: 0.5, pitch: 5 }); v.render(S, cam);
  });

  /* ---------- 상지 외골격 ---------- */
  stage.view($('#exo'), ({ w, h, v }) => {
    const q = pass(v); A.visible = false; B.visible = true; B.position.set(0, 0, 0); B.rotation.y = (-150 - 70 * q) * RAD;
    paintRoom(ROOM.upper); light({ ...DAY, az: -48, el: 34, hit: [0.1, 1.2, -0.4] });
    aim(cam, w, h, { at: [0, 1.22, 0], span: 1.5 * Math.max(1, h / w * 0.86), fx: 0.5, fy: 0.46, pitch: 2 }); v.render(S, cam);
  }, { loop: false });

  /* ---------- 연락: 저녁 햇빛 ---------- */
  stage.view($('#dusk'), ({ w, h, t, v }) => {
    const q = pass(v), slim = w < h; pull(t); A.visible = B.visible = true; A.position.set(0, 0, 0.1); B.position.set(slim ? 0.8 : 0.95, 0, -0.2); A.rotation.y = (18 + 22 * q) * RAD; B.rotation.y = (-30 - 16 * q) * RAD;
    paintRoom(ROOM.dusk, 1); light({ ...DAY, az: -66, el: 15, win: [2.1, 1.7], hit: [0.5, 1.0, -0.5], sun: 3.6, tint: '#ffd3a4' });
    aim(cam, w, h, slim ? { at: [0.4, 0.9, 0], span: 3.5, fx: 0.5, fy: 0.62, pitch: 3 } : { at: [0.48, 0.9, 0], span: Math.max(2.2, 3.8 * h / w), fx: 0.745, fy: 0.52, pitch: 3 }); v.render(S, cam, { shadow: stage.shade(v, q, w, h) });
  });

  born = performance.now(); root.classList.remove('wait'); root.classList.add('gl'); p = seen = progress(); scroll();
  stage.onback = () => { S.environment = env(); };
  window.lab = { stage, wide, tall, S, sun, room, A, B, M, DAY, ROOM }; // 조정할 때 콘솔에서 쓴다

  /* ---------- 나머지 장면은 첫 화면이 뜬 뒤에 준비한다 ---------- */
  await new Promise((r) => setTimeout(r, 1200));
  const T = await strip(S.environment); T.S.background = new THREE.Color('#cdd9c5'); T.S.environmentIntensity = 1.1; T.sun.intensity = 4.4; T.sun.color.set(DAY.tint);
  { const d = T.sun.position.clone().normalize(), w = windowpane({ w: 10, h: 6.4, cols: 2, rows: 2, bar: 0.32, size: 60 }); w.position.set(0.6, 2.2, 0).addScaledVector(d, 6); w.lookAt(w.position.clone().add(d)); T.S.add(w); T.S.traverse((o) => { if (o.material && o.material.isShadowMaterial) o.material.opacity = 0.2; }); }
  stage.view($('#sma'), ({ w, h, t, v }) => {
    T.set(pass(v), t, w, h); const span = w > h * 1.6 ? 6.2 : 8.4; aim(T.cam, w, h, { at: [0.9, 0.05, 0], span, fov: 20, fx: 0.5, fy: 0.5 }); v.render(T.S, T.cam);
  });
  const P = await person(S.environment), wall = cyclorama({ back: -0.9 }), say = traces($('.sense')); wall.material.color.set(ROOM.upper); P.S.add(wall, new THREE.HemisphereLight('#ffffff', ROOM.upper, 0.95)); P.S.environmentIntensity = 0.85; P.S.background = new THREE.Color(ROOM.upper);
  { const L = P.S.children.filter((o) => o.isDirectionalLight); L[0].intensity = 2.8; L[0].color.set(DAY.tint); L[0].position.set(-2.6, 3.4, 3); L[1].intensity = 1; L[2].intensity = 0; Object.assign(L[0].shadow.camera, { left: -1.8, right: 1.8, top: 1.8, bottom: -1.8, far: 9 }); L[0].shadow.camera.updateProjectionMatrix(); L[0].shadow.radius = 5; }
  stage.view($('#sensor'), ({ w, h, t, v }) => {
    const q = pass(v), low = $('.sense').offsetHeight + 24, H = h - low; say(phase(t)); P.set(q, t, w, h);
    aim(P.cam, w, h, { at: [0, 1.32, 0], span: 1.2 * h / H, fov: 16, fx: 0.62, fy: (H * 0.58) / h, pitch: 3 }); v.render(P.S, P.cam);
    const r = Math.min(w * 0.23, H * 0.25); magnify(stage, v, P, { x: Math.max(24, w * 0.05) + r, y: Math.max(24, w * 0.05) + r, r }, q, { inside: ['#51697c', '#26394a'], hide: [wall], width: 2.5 });
  });
  window.lab.T = T; window.lab.P = P; scroll();
}
start().catch((e) => { console.warn('3D 화면을 만들지 못했습니다.', e); root.classList.remove('wait'); root.classList.add('no3d'); });
