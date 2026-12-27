// 방 하나에 창으로 햇빛이 들고, 그 안에 로봇을 입은 마네킹이 선다
import { THREE, RAD, calm, clamp, part, mix, Stage, aim, spot, between, cyclorama, windowpane, contact, robots, magnify, gait, force } from '../3d/rig.js';
import { $, $$, band, view, clock, follow } from './page.js';

const root = document.documentElement;
// 방의 색. 발목 연구는 초록, 상지 연구는 파랑, 첫 화면은 밝은 방
const ROOM = { bright: '#e0dfd8', ankle: '#b0bcac', pale: '#cad2c6', upper: '#a9c0d1', dusk: '#e6d2bd' };
// 창과 해: az·el 해의 방향(도), win 창 크기(가로, 세로), hit 창빛이 닿는 자리, sun 햇빛, fill 그늘의 밝기
const DAY = { az: -52, el: 36, win: [1.9, 2.5], hit: [0.3, 1.0, -0.4], sun: 3, fill: 1.02, tint: '#fff3e8' };
// 세로로 긴 화면. index.html의 첫 화면 그림도 같은 조건으로 고른다
const TALL = matchMedia('(max-aspect-ratio:24/25),(max-width:900px) and (min-height:501px)');
const rest = (ms) => new Promise((r) => setTimeout(() => window.requestIdleCallback ? requestIdleCallback(r, { timeout: 1200 }) : r(), ms));
export const parts = {}; // 장면을 조정할 때 쓴다

async function start() {
  const stage = new Stage({ exposure: 1.02 }), gl = stage.gl, blob = contact(0.42);
  // 모형을 받는 동안 방을 만든다
  const coming = robots({ blob, look: (M) => {
    // 마네킹은 석고처럼 무광으로, 옷은 햇빛에서 결이 보이게 조금 밝힌다
    M.skin.color.set('#dcd8d1'); M.skin.metalness = 0; M.skin.roughness = 0.78; M.skin.clearcoat = 0.05;
    for (const [k, c] of [['pants', '#24272b'], ['shorts', '#2f3237'], ['tee', '#26292d'], ['vest', '#3f4349']]) M[k].color.set(c);
  } }); coming.catch(() => {});
  const env = () => stage.sky(0.55, [[6, 7, [-7, 5, 4], 3.2], [7, 7, [0, 9, 0], 2.4], [1.6, 7, [7, 2.5, 1], 3.6], [14, 14, [0, -5, 0], 0.55]]);

  // 방
  const S = new THREE.Scene(), more = []; S.environment = env();
  stage.onback = () => { const e = env(); for (const s of [S, ...more]) s.environment = e; }; // 그리는 장치를 잃었다가 되찾으면 둘레의 빛을 다시 만든다
  const room = cyclorama({ width: 20, back: -1.35 }); S.add(room);
  const hemi = new THREE.HemisphereLight('#ffffff', '#ffffff', 0.5); S.add(hemi);
  const sun = new THREE.DirectionalLight('#fff', 4), small = Math.min(innerWidth, innerHeight) < 500 || matchMedia('(pointer:coarse)').matches, big = Math.min(gl.capabilities.maxTextureSize, small ? 2048 : 4096); /* small: 휴대폰과 태블릿 */ sun.castShadow = true; sun.shadow.mapSize.set(big, big); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.007; sun.shadow.radius = 5; S.add(sun, sun.target);
  // 느린 기기에서는 그림자의 촘촘함도 낮춘다
  stage.onslow = () => { const m = sun.shadow.mapSize; if (m.x < 2048) return; m.multiplyScalar(0.5); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } };
  const panes = new Map(), pane = (w, h) => { const k = w.toFixed(2) + h.toFixed(2); if (!panes.has(k)) panes.set(k, windowpane({ w, h })); return panes.get(k); };
  let win = null;
  // 해를 두고, 해와 방 사이에 창을 세운다
  function light(o, reach = 3.3) {
    const d = new THREE.Vector3(Math.sin(o.az * RAD) * Math.cos(o.el * RAD), Math.sin(o.el * RAD), Math.cos(o.az * RAD) * Math.cos(o.el * RAD)), at = new THREE.Vector3(...o.hit);
    sun.color.set(o.tint); sun.intensity = o.sun; sun.target.position.copy(at); sun.position.copy(at).addScaledVector(d, 8); sun.target.updateMatrixWorld();
    const c = sun.shadow.camera; if (c.right !== reach) { Object.assign(c, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 15 }); c.updateProjectionMatrix(); }
    const w = pane(...o.win); if (w.parent !== S) S.add(w); w.position.copy(at).addScaledVector(d, 5.6); w.lookAt(sun.position); w.visible = true; if (win && win !== w) win.visible = false; win = w;
  }
  const paint = (c, fill = DAY.fill) => { room.material.color.set(c); hemi.groundColor.set(c); hemi.intensity = 0.9 * fill; S.environmentIntensity = 0.85 * fill; };

  const cam = new THREE.PerspectiveCamera(); stage.early(S, cam);
  // 연결이 멈추면 끝없이 기다리지 않고 정지 그림으로 넘어간다
  const { A, B, tug, warmth, lift, sense, person, strip } = await Promise.race([coming, new Promise((_, no) => setTimeout(() => no(new Error('모형을 받지 못했습니다(40초)')), 40000))]); S.add(A, B);
  let born = 0; // 화면이 나타난 시각(초). 첫 장의 자세를 미리 보인 그림과 맞춘다
  const since = (t) => calm ? t : Math.max(0, t - born);
  const reach = (t) => { t = since(t); B.userData.raise([lift(t, 0), lift(t, 1)], [sense(t, 0), sense(t, 1)]); }; // 상지 로봇: 두 팔을 번갈아 든다
  const pull = (t) => { reach(t); t = since(t); A.userData.pull(tug(t)); A.userData.heat(warmth(t)); };

  /* ---------- 첫 화면: 한 방 안에서 카메라가 다가간다 ---------- */
  const FAR = 2.4; // 발목 로봇을 볼 때 상지 로봇은 옆으로 비켜 선다
  // room: 화면이 좁아도 가로로 꼭 담을 길이(m)
  const all = (o) => ({ color: ROOM.bright, pitch: 3, ya: 62, yb: -38, bx: 0.98, room: 3.694, hit: [0.55, 1.0, -0.4], ...o });
  const leg = (o) => ({ color: ROOM.ankle, pitch: 4, ya: 205, yb: -120, bx: FAR, room: 0, hit: [0.1, 0.8, -0.4], ...o }), heel = (o) => leg({ at: [0.02, 0.24, 0], pitch: 7, hit: [0, 0.5, -0.3], yb: 186, ...o });
  // 상지 로봇은 등 뒤의 프레임과 어깨 모터가 보이고 팔을 글 쪽으로 드는 방향에서 본다
  const arm = (o) => ({ color: ROOM.upper, at: [FAR, 1.28, -0.25], pitch: 4, ya: 154, yb: 146, bx: FAR, room: 0, hit: [FAR - 0.1, 1.2, -0.4], ...o });
  // p 0의 at·span·fx·fy·room은 index.html의 .still 규칙과 같은 값이어야 한다
  const wide = [
    all({ p: 0, at: [0.5, 0.9, 0], span: 2.28, fx: 0.7, fy: 0.51 }), all({ p: 0.12, at: [0.5, 0.9, 0], span: 2.28, fx: 0.7, fy: 0.51 }),
    leg({ p: 0.3, at: [0, 0.62, 0], span: 1.42, fx: 0.62, fy: 0.5 }), leg({ p: 0.44, at: [0, 0.6, 0], span: 1.38, fx: 0.62, fy: 0.5, ya: 214 }),
    heel({ p: 0.58, span: 0.66, fx: 0.68, fy: 0.55, ya: 142 }), heel({ p: 0.7, span: 0.64, fx: 0.68, fy: 0.55, ya: 154 }),
    arm({ p: 0.86, span: 1.12, fx: 0.3, fy: 0.5 }), arm({ p: 1, span: 1.06, fx: 0.3, fy: 0.5, yb: 116 }),
  ];
  const tall = [
    all({ p: 0, at: [0.34, 0.9, 0], span: 3.52, fx: 0.5, fy: 0.53, bx: 0.8, room: 1.76 }), all({ p: 0.12, at: [0.34, 0.9, 0], span: 3.52, fx: 0.5, fy: 0.53, bx: 0.8, room: 1.76 }),
    leg({ p: 0.3, at: [0, 0.66, 0], span: 2.2, fx: 0.36, fy: 0.42 }), leg({ p: 0.44, at: [0, 0.64, 0], span: 2.14, fx: 0.36, fy: 0.42, ya: 214 }),
    heel({ p: 0.58, span: 1.02, fx: 0.46, fy: 0.44, ya: 142 }), heel({ p: 0.7, span: 1.0, fx: 0.46, fy: 0.44, ya: 154 }),
    arm({ p: 0.86, at: [FAR, 0.92, -0.25], span: 2.74, fx: 0.36, fy: 0.36 }), arm({ p: 1, at: [FAR, 0.92, -0.25], span: 2.68, fx: 0.36, fy: 0.36, yb: 116 }),
  ];
  // 좁은 화면: 위쪽 글 아래의 빈자리에 전신이 들어가게 맞춘다
  const gapFit = (w, h, el, over, fx) => {
    const a = over.getBoundingClientRect().bottom - el.getBoundingClientRect().top + 16, b = h - 78, tall = Math.min(Math.max(b - a, 270), w * 1.7);
    return { at: [0, 0.9, 0], span: 1.86 * h / tall, fx, fy: (b - tall / 2) / h, pitch: 4 };
  };
  // 이름표가 가리키는 자리는 자세를 따라 움직인다
  // 상지 로봇의 이름은 제자리에 두고(name: 몸 가운데에서 옆으로, 바닥에서 위로 몇 미터) 선만 움직이는 부품을 따라간다
  const NAME = { motor: [0.36, 1.76], fmg: [0.56, 1.61] }, busy = { motor: (t) => { const k = lift(t, 0); return k > 0.02 && k < 0.985; }, fmg: (t) => sense(t, 0) > 0.4 };
  const pins = $$('.pin').map((e) => { const g = e.dataset.of === 'A' ? A : B, k = e.dataset.at; return { e, g, p: g.userData.anchors[k], r: g === A ? [0.24, 0.3, 0.43, 0.48] : [0.8, 0.87, 2, 3], name: g === B && NAME[k], busy: busy[k], word: $('span', e) }; });
  const tags = $$('.tag').map((e) => ({ e, g: e.dataset.of === 'A' ? A : B })), foot = new THREE.Vector3();
  let seen = 0, then = 0, side = 0, sideTo = 0; // 화면이 보이는 자리, 마지막으로 그린 시각, 마우스를 따라 옆으로 비켜 본 정도
  if (!calm && matchMedia('(hover:hover) and (pointer:fine)').matches) addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') sideTo = e.clientX / innerWidth * 2 - 1; }, { passive: true });
  // reach: 그림자를 계산하는 넓이(m). 옆으로 긴 화면에서는 넓혀야 벽 끝에 그늘이 끊기지 않는다
  const pose = (k, t, reach) => { pull(t); A.position.set(0, 0, 0); B.position.set(k.bx, 0, -0.25); A.rotation.y = k.ya * RAD; B.rotation.y = k.yb * RAD; paint(k.color); light({ ...DAY, hit: k.hit }, reach); };
  const opening = ({ w, h, t, v }) => {
    // 스크롤을 부드럽게 따라간다. 지난 시간으로 계산해 느린 기기에서도 늦지 않게 한다
    const p = view.p, now = performance.now(); seen = calm || Math.abs(p - seen) < 0.0004 ? p : mix(seen, p, 1 - Math.exp((then - now) / 75)); side = mix(side, sideTo, 1 - Math.exp((then - now) / 380)); then = now; const slim = TALL.matches, k = between(slim ? tall : wide, seen);
    pose(k, t, w > h * 2.9 ? 6.2 : w > h * 2.1 ? 4.6 : 3.3); A.visible = seen < 0.86; B.visible = seen < 0.3 || seen > 0.7;
    aim(cam, w, h, { ...k, yaw: -2.2 * side, span: Math.max(k.span * (slim ? 1 : Math.max(1, 1.62 * h / w)), k.room * h / w) }); v.render(S, cam, { shadow: stage.shade(v, seen, w, h) }); if (seen !== p) v.dirty = true;
    for (const { e, g } of tags) { const o = 1 - part(seen, 0.06, 0.12); e.style.opacity = o; if (o > 0) { const [x, y] = spot(cam, w, h, foot.set(g.position.x, 0, g.position.z + 0.3)); e.style.transform = `translate(${x.toFixed(1)}px,${Math.min(y + (slim ? 14 : 18), h - 38).toFixed(1)}px) translateX(-50%)`; } }
    for (const { e, g, p: q, r, name, busy, word } of pins) {
      const o = band(seen, r); e.style.opacity = o; if (!o) continue; const [x, y] = spot(cam, w, h, q, g); e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
      if (name) { const [X, Y] = spot(cam, w, h, foot.set(g.position.x + name[0], name[1], g.position.z)), dx = Math.min(X, w - word.offsetWidth - 20) - x, dy = Math.max(Y, 22) - y; for (const [k, v] of [['--x', dx.toFixed(1) + 'px'], ['--y', dy.toFixed(1) + 'px'], ['--w', Math.max(0, Math.hypot(dx, dy) - 9).toFixed(1) + 'px'], ['--a', Math.atan2(dy, dx).toFixed(4) + 'rad']]) e.style.setProperty(k, v); e.classList.toggle('on', busy(since(t))); }
    }
  };
  Object.assign(parts, { stage, S, cam, wide, tall, pose, A, B });

  // 셰이더와 모형을 미리 올려 둔 다음 화면을 연다
  A.userData.pose(gait, 0, 0); // 걷는 자세에 쓰는 표를 미리 만든다
  pose((TALL.matches ? tall : wide)[0], 0); aim(cam, 16, 9, wide[0]); await stage.warm(S, cam);
  born = performance.now() / 1000; root.classList.add('gl'); follow(); seen = view.p;
  stage.view($('#hero'), opening); stage.check = performance.now() + 1500; // 이때부터 느린 기기인지 살핀다
  // 화면을 지나가는 정도: 아래에서 들어올 때 0, 위로 나갈 때 1
  const pass = (v) => { const r = v.el.getBoundingClientRect(); return clamp(1 - (r.top + r.height / 2) / innerHeight); };
  const scroll = () => { for (const v of stage.views) if (v.on && !v.still) v.dirty = true; stage.ask(); };
  addEventListener('scroll', scroll, { passive: true });

  // 끌어서 돌려 보기: 옆으로 끈 만큼 로봇이 돌고, 놓으면 조금 더 돌다가 멈춘다. 돌려주는 함수는 지금까지 돌린 각도(도)를 준다
  const grip = (el) => {
    const box = el.closest('.panel'); let a = 0, speed = 0, held = false, x = 0, was = 0, last = 0; box.classList.add('grab');
    box.addEventListener('pointerdown', (e) => { if (e.button || e.target.closest('h3,p')) return; held = true; speed = 0; x = e.clientX; was = e.timeStamp; box.setPointerCapture(e.pointerId); box.classList.add('held'); });
    box.addEventListener('pointermove', (e) => { if (!held) return; const d = (e.clientX - x) * 0.42, dt = Math.max(8, e.timeStamp - was); x = e.clientX; was = e.timeStamp; a += d; speed = mix(speed, d / dt, 0.4); if (Math.abs(a) > 4) box.classList.add('used'); stage.touch(el); });
    for (const k of ['pointerup', 'pointercancel']) box.addEventListener(k, (e) => { if (!held) return; held = false; box.classList.remove('held'); if (calm || e.timeStamp - was > 90) speed = 0; });
    return () => { const now = performance.now(), dt = Math.min(50, now - last); last = now; if (!held && Math.abs(speed) > 0.002) { a += speed * dt; speed *= Math.exp(-dt / 340); } return a; };
  };

  /* ---------- 발목 로봇 ---------- */
  const turnA = grip($('#robot')), turnB = grip($('#exo'));
  stage.view($('#robot'), ({ w, h, t, v }) => {
    const q = pass(v), a = turnA(), slim = innerWidth <= 900 && innerHeight > 500; pull(t); A.visible = true; B.visible = false; A.position.set(0, 0, 0); A.rotation.y = (96 + 60 * q + a) * RAD;
    paint(ROOM.ankle); light({ ...DAY, az: -46, el: 33, hit: [0.25, 0.7, -0.5] }, w > h * 2.6 ? 4.6 : 3.3);
    aim(cam, w, h, slim ? gapFit(w, h, v.el, $('.w1 .txt'), 0.5) : { at: [0, 0.66, 0], span: 1.62 * Math.max(1, 1.6 * h / w), fx: 0.72, fy: 0.5, pitch: 4 }); v.render(S, cam, { shadow: stage.shade(v, q, a, w, h) });
  });

  /* ---------- 걷는 다리: 그래프와 같은 보행 주기로 걷는다 ---------- */
  stage.view($('#legs'), ({ w, h, v }) => {
    A.visible = true; B.visible = false; A.position.set(0, 0, 0); A.rotation.y = 114 * RAD; A.userData.pose(gait, clock.g, clock.laps); A.userData.heat(force(clock.g));
    paint(ROOM.pale); light({ ...DAY, az: -38, el: 40, win: [1.5, 1.9], hit: [0.1, 0.25, 0] });
    const span = Math.max(0.7, 1.08 * h / w); aim(cam, w, h, { at: [0, 0.28, 0], span, fx: 0.5, fy: 1 - 0.35 / span, pitch: 5 }); v.render(S, cam); // 좁은 화면에서도 두 발이 다 보이게 한다
  }).still = true; // 스크롤한 정도를 쓰지 않는다
  clock.touch = () => stage.touch($('#legs'));

  /* ---------- 상지 외골격 ---------- */
  // 좁은 화면: 글 아래에 허리 위 모습이 들어가게 맞춘다
  const bustFit = (w, h, el) => {
    const a = $('.u1 .txt').getBoundingClientRect().bottom - el.getBoundingClientRect().top + 14, m = Math.max(1.24 * h / Math.max(h - a, 200), 1.2 * h / w); // m: 화면 높이가 몇 미터인지
    return { at: [0, 0.62, 0], span: m, fx: 0.36, fy: 1, pitch: 4 };
  };
  stage.view($('#exo'), ({ w, h, t, v }) => {
    const q = pass(v), a = turnB(), slim = innerWidth <= 900 && innerHeight > 500; reach(t); A.visible = false; B.visible = true; B.position.set(0, 0, 0); B.rotation.y = (126 - 68 * q + a) * RAD; B.userData.dial.userData.face(B.rotation.y);
    paint(ROOM.upper); light({ ...DAY, az: -48, el: 34, hit: [0.25, 1.15, -0.5] }, w > h * 2.6 ? 4.6 : 3.3);
    aim(cam, w, h, slim ? bustFit(w, h, v.el) : { at: [0, 1.24, 0], span: 1.36 * Math.max(1, 1.6 * h / w), fx: 0.29, fy: 0.5, pitch: 4 }); v.render(S, cam, { shadow: stage.shade(v, q, a, w, h) }); B.userData.dial.visible = false;
  });

  /* ---------- 연락: 저녁 햇빛 ---------- */
  // 좁은 화면: 글과 이메일 사이의 빈자리에 두 사람이 들어가게 맞춘다
  const duskFit = (w, h, el) => {
    const top = el.getBoundingClientRect().top, a = $('.contact .txt').getBoundingClientRect().bottom - top + 14, b = $('.mail').getBoundingClientRect().top - top - 10, tall = Math.min(Math.max(b - a, 130), w * 1.02);
    return { at: [0.4, 0.9, 0], span: 1.92 * h / tall, fx: 0.5, fy: (b - tall / 2) / h, pitch: 3 };
  };
  stage.view($('#dusk'), ({ w, h, t, v }) => {
    const q = pass(v), slim = w < h || (innerWidth <= 900 && innerHeight > 500); pull(t); A.visible = B.visible = true; A.position.set(0, 0, 0.1); B.position.set(slim ? 0.8 : 0.95, 0, -0.2); A.rotation.y = (18 + 22 * q) * RAD; B.rotation.y = (-30 - 16 * q) * RAD;
    paint(ROOM.dusk, 1); light({ ...DAY, az: -66, el: 15, win: [2.1, 1.7], hit: [0.5, 1.0, -0.5], sun: 3.6, tint: '#ffd3a4' });
    aim(cam, w, h, slim ? duskFit(w, h, v.el) : { at: [0.48, 0.9, 0], span: Math.max(2.2, 3.8 * h / w), fx: 0.745, fy: 0.52, pitch: 3 }); v.render(S, cam, { shadow: stage.shade(v, q, w, h) });
  });

  /* ---------- 나머지 두 장면은 첫 화면이 뜬 뒤에 준비한다 ---------- */
  const later = async (id, make) => { try { await make(); } catch (e) { console.warn(e); $(id).closest('article').classList.add('no3d'); } }; // 하나가 실패하면 그 자리만 정지 그림으로 바꾼다
  await rest(700);
  await later('#sma', async () => {
    const T = await strip(S.environment, innerWidth < 700 ? 0.7 : 1); T.S.background = new THREE.Color('#cdd9c5'); T.S.environmentIntensity = 1.1; T.sun.intensity = 4.4; T.sun.color.set(DAY.tint); more.push(T.S); parts.T = T;
    const d = T.sun.position.clone().normalize(), w = windowpane({ w: 10, h: 6.4, cols: 2, rows: 2, bar: 0.32, size: 60 }); w.position.set(0.6, 2.2, 0).addScaledVector(d, 6); w.lookAt(w.position.clone().add(d)); T.S.add(w); T.S.traverse((o) => { if (o.material && o.material.isShadowMaterial) o.material.opacity = 0.2; });
    const look = (w, h) => aim(T.cam, w, h, { at: [0.9, 0.05, 0], span: w > h * 1.6 ? 6.2 : 8.4, fov: 20, fx: 0.5, fy: 0.5 });
    T.set(0, 0, innerWidth); look(16, 9); await stage.warm(T.S, T.cam); let drawn = -1, size = '';
    stage.view($('#sma'), ({ w, h, t, v }) => {
      const now = v.W + 'x' + v.H; if (small && !calm && now === size && t - drawn < 0.03) return; drawn = t; size = now; // 점 수만 개를 다시 계산하는 장면이라 휴대폰에서는 1초에 30장만 그린다
      T.set(pass(v), t, w); look(w, h); v.render(T.S, T.cam);
    });
  });
  await later('#sensor', async () => {
    const P = await person(S.environment), wall = cyclorama({ back: -0.9 }), card = $('.sense'); wall.material.color.set(ROOM.upper); P.S.add(wall, new THREE.HemisphereLight('#ffffff', ROOM.upper, 0.95)); P.S.background = new THREE.Color(ROOM.upper); more.push(P.S); parts.P = P;
    P.sun.intensity = 2.8; P.sun.color.set(DAY.tint); P.sun.position.set(-2.6, 3.4, 3);
    let low = card.offsetHeight + 24; new ResizeObserver(() => { low = card.offsetHeight + 24; stage.touch($('#sensor')); }).observe(card);
    const look = (w, h) => { const H = h - low; aim(P.cam, w, h, { at: [0, 1.32, 0], span: 1.2 * h / H, fov: 16, fx: w > H * 1.15 ? 0.57 : 0.62, fy: (H * 0.58) / h, pitch: 3 }); };
    P.set(0, 0); look(600, 800); await stage.warm(P.S, P.cam);
    stage.view($('#sensor'), ({ w, h, t, v }) => {
      const q = pass(v), r = Math.min(w * 0.21, (h - low) * 0.27), x = Math.max(24, w * 0.05) + r; P.set(q, t); look(w, h); v.render(P.S, P.cam);
      magnify(stage, v, P, { x, y: x, r }, q, { inside: ['#51697c', '#26394a'], hide: [wall], width: 2.5 });
    });
  });
  stage.check = performance.now() + 2500; // 준비가 끝난 뒤부터 느린지 살핀다
}
start().catch((e) => { console.warn('3D 화면을 만들지 못했습니다.', e); root.classList.add('no3d'); follow(); });
