// 3D 화면의 도구: 카메라, 무대, 배경, 창, 모형 준비
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';
import { calm, clamp, part, soft, mix } from './signal.js';
import { M, USED, load, walker, lifter, textile, worn, tug, warmth, lift, sense } from './model.js';
export { THREE };
export * from './signal.js';

export const RAD = Math.PI / 180;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/* ---------- 카메라 ---------- */
// at을 화면의 (fx, fy) 자리에 두고, 그 거리에서 세로로 span미터가 보이게 놓는다
export function aim(cam, w, h, { at = [0, 0.9, 0], span = 2, yaw = 0, pitch = 0, fov = 18, fx = 0.5, fy = 0.5 }) {
  const D = span / 2 / Math.tan(fov / 2 * RAD), y = yaw * RAD, p = pitch * RAD;
  cam.fov = fov; cam.aspect = w / h; cam.near = Math.max(0.05, D * 0.3); cam.far = D + 14; cam.up.set(0, 1, 0);
  cam.position.set(at[0] + D * Math.sin(y) * Math.cos(p), at[1] + D * Math.sin(p), at[2] + D * Math.cos(y) * Math.cos(p)); cam.lookAt(at[0], at[1], at[2]);
  cam.setViewOffset(w, h, (0.5 - fx) * w, (0.5 - fy) * h, w, h); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
}
const tmp = V(0, 0, 0);
export const spot = (cam, w, h, p, g) => { tmp.copy(p); if (g) g.localToWorld(tmp); tmp.project(cam); return [(tmp.x + 1) / 2 * w, (1 - tmp.y) / 2 * h]; };
// 여러 장면 사이를 잇는다. keys: [{p, ...숫자나 숫자 배열이나 색}]
export function between(keys, p) {
  let i = 0; while (i < keys.length - 2 && p > keys[i + 1].p) i++;
  const a = keys[i], b = keys[i + 1] || a, t = soft(part(p, a.p, b.p)), o = {};
  for (const k in a) o[k] = typeof a[k] === 'number' ? mix(a[k], b[k], t) : Array.isArray(a[k]) ? a[k].map((v, n) => mix(v, b[k][n], t)) : typeof a[k] === 'string' ? '#' + new THREE.Color(a[k]).lerp(new THREE.Color(b[k]), t).getHexString() : a[k];
  return o;
}

/* ---------- 무대: 그리는 장치 하나로 여러 자리를 그린다 ---------- */
export class Stage {
  constructor({ exposure = 1, tone = THREE.NeutralToneMapping } = {}) {
    const c = document.createElement('canvas'); this.canvas = c;
    // 그래픽 장치 없이 CPU로 그리는 PC(원격 접속 등)는 한 장이 1초 가까이 걸리므로, 여기서 실패시켜 정지 그림을 쓰게 한다
    const gl = this.gl = new THREE.WebGLRenderer({ canvas: c, alpha: true, antialias: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true });
    gl.setPixelRatio(1); gl.setClearColor(0, 0); gl.toneMapping = tone; gl.toneMappingExposure = exposure; gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFShadowMap; gl.shadowMap.autoUpdate = false; gl.autoClear = false;
    this.views = []; this.live = false; this.turn = 0; this.lost = false; this.W = this.H = 0;
    this.scale = 1; this.gaps = []; this.prev = 0; this.last = 0; this.check = Infinity; this.rest = 4000; // check: 다음에 속도를 잴 시각
    // 그리는 장치를 잃어도 화면에는 마지막 그림이 남아 있으므로 그대로 두고, 돌아오면 이어서 그린다
    c.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
    c.addEventListener('webglcontextrestored', () => { this.lost = false; this.owner = null; if (this.onback) this.onback(); this.touch(); });
    this.io = new IntersectionObserver((es) => { for (const e of es) { const v = this.views.find((v) => v.el === e.target); if (v) { v.on = e.isIntersecting; v.dirty = true; } } this.ask(); }, { rootMargin: '8% 0px' });
    this.ro = new ResizeObserver((es) => { for (const e of es) { const v = this.views.find((v) => v.el === e.target); if (v) this.fit(v); } this.W = this.H = 0; this.ask(); });
    const wake = () => { if (!document.hidden) this.touch(); }; document.addEventListener('visibilitychange', wake); addEventListener('pageshow', wake);
  }
  // draw({w, h, t, v}): 화면 크기(CSS px)와 시각을 받아 v.render를 부른다. loop: 스크롤하지 않아도 움직이는 자리
  view(el, draw, { loop = true } = {}) {
    const v = { el, draw, loop, on: false, dirty: true, bad: 0, w: 0, h: 0, r: 1, ctx: el.getContext('2d') };
    v.render = (scene, cam, o) => this.paint(v, scene, cam, o); this.views.push(v); this.fit(v); this.io.observe(el); this.ro.observe(el); return v;
  }
  // 크기는 기억만 해 두고, 실제로 바꾸는 일은 그리기 바로 앞에서 한다(그림이 잠깐 비는 것을 막는다)
  fit(v) {
    const w = v.el.clientWidth, h = v.el.clientHeight; if (!w || !h) { v.w = 0; return; }
    const r = Math.min(devicePixelRatio || 1, 2, Math.sqrt(4.6e6 / (w * h))) * this.scale; v.w = w; v.h = h; v.r = r; v.W = Math.round(w * r); v.H = Math.round(h * r); v.dirty = true;
  }
  size(v) {
    if (v.W > this.W || v.H > this.H) { for (const o of this.views) if (o.w) { this.W = Math.max(this.W, o.W); this.H = Math.max(this.H, o.H); } if (this.canvas.width !== this.W || this.canvas.height !== this.H) this.gl.setSize(this.W, this.H, false); }
    if (v.el.width !== v.W || v.el.height !== v.H) { v.el.width = v.W; v.el.height = v.H; }
  }
  draw(v, now) { this.size(v); v.draw({ w: v.w, h: v.h, t: calm ? 1.7 : now / 1000, v }); }
  // 한 장을 끝까지 그리는 데 걸린 시간(ms)
  cost(v, now) { const c = this.gl.getContext(), px = this.px || (this.px = new Uint8Array(4)), end = () => c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, px); end(); const t = performance.now(); this.draw(v, now); end(); return performance.now() - t; }
  // 자세나 카메라가 바뀌지 않는 동안에는 그림자를 두 번에 한 번만 다시 그린다
  shade(v, ...key) { const k = key.map((x) => x.toFixed(4)).join(), hit = v.key !== k || this.owner !== v || (v.nth = (v.nth || 0) + 1) % 2 === 0; v.key = k; return hit; }
  paint(v, scene, cam, { shadow = true, box = null, copy = true } = {}) {
    const gl = this.gl; if (shadow) gl.shadowMap.needsUpdate = true; this.owner = v;
    gl.info.render.frame++; // 그림자를 건너뛰어도 뼈대 자세는 늘 새로 읽게 한다
    gl.setViewport(0, 0, v.W, v.H); gl.setScissorTest(true); if (box) gl.setScissor(...box); else gl.setScissor(0, 0, v.W, v.H);
    gl.clear(); gl.render(scene, cam); if (copy) this.copy(v);
  }
  copy(v) { v.ctx.setTransform(1, 0, 0, 1, 0, 0); v.ctx.clearRect(0, 0, v.W, v.H); v.ctx.drawImage(this.canvas, 0, this.H - v.H, v.W, v.H, 0, 0, v.W, v.H); }
  // 모형을 받는 동안 셰이더부터 만들기 시작한다. 처음 온 사람이 기다리는 시간이 줄어든다. 빛과 배경을 다 놓은 뒤에 부른다
  early(scene, cam) {
    const g = new THREE.BufferGeometry(), G = new THREE.Group(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    USED.forEach((L, i) => { for (const m of L) G.add(i ? new THREE.Mesh(g, m) : new THREE.SkinnedMesh(g, m)); }); scene.add(G); this.gl.compile(scene, cam); scene.remove(G);
  }
  // 화면에 나오기 전에 셰이더를 만들고 모형을 그래픽 장치에 올려 둔다. 첫 장에서 멈추지 않게 한다
  async warm(scene, cam) {
    if (this.lost) return; const gl = this.gl; await Promise.race([gl.compileAsync(scene, cam), new Promise((r) => setTimeout(r, 8000))]); if (this.lost) return; // 장치를 잃으면 끝나지 않을 수 있어 8초까지만 기다린다
    gl.setViewport(0, 0, 2, 2); gl.setScissorTest(true); gl.setScissor(0, 0, 1, 1); gl.shadowMap.needsUpdate = true; gl.render(scene, cam); this.owner = null;
  }
  ask() { if (!this.live) { this.live = true; requestAnimationFrame((t) => this.frame(t)); } }
  touch(el) { for (const v of this.views) if (!el || v.el === el) v.dirty = true; this.ask(); }
  frame(now) {
    this.live = false; if (this.lost || document.hidden) return;
    const due = (v) => v.on && v.w && v.bad < 3 && (v.dirty || (v.loop && !calm)), L = this.views.filter(due); if (!L.length) return;
    const hot = L.filter((v) => v.dirty); if (!hot.length && now - this.last < 10) return this.ask(); // 화면 주사율이 높아도 1초에 60장 안팎만 그린다
    this.last = now;
    // 급한 자리(크기나 스크롤이 바뀐 곳)는 두 곳까지, 나머지는 한 곳씩 돌아가며 그린다
    const from = hot.length ? hot : L, n = Math.min(hot.length ? 2 : 1, from.length), pick = Array.from({ length: n }, (_, i) => from[(this.turn + i) % from.length]); this.turn += n;
    for (const v of pick) { v.dirty = false; try { this.draw(v, now); v.bad = 0; v.el.classList.add('on'); } catch (e) { console.warn(e); v.bad++; } }
    if (this.views.some(due)) this.ask();
    // 계속 느린 기기에서는 해상도를 조금 낮춘다
    const d = now - this.prev; this.prev = now; if (now < this.check || d > 1000 || hot.length) return; this.gaps.push(d); if (this.gaps.length < (d > 100 ? 8 : 60)) return; // 아주 느리면 몇 장만 보고 정한다
    const m = this.gaps.sort((a, b) => a - b)[this.gaps.length >> 1]; this.gaps.length = 0; if (m < 27 || this.scale < 0.6) { this.check = now + 4000; return; }
    // 창이 가려졌거나 절전 중이라 느린 것인지, 기기가 정말 느린 것인지 한 장을 재 보고 정한다
    if (this.cost(pick[0], now) > 21) { if (this.onslow) this.onslow(); this.owner = null; this.scale *= 0.82; this.W = this.H = 0; for (const v of this.views) this.fit(v); this.check = now + 1500; } else { this.rest *= 2; this.check = now + this.rest; }
  }
  // 둘레 전체에서 오는 부드러운 빛. lamps: [너비, 높이, 위치, 밝기]
  sky(level, lamps) {
    const room = new THREE.Scene(), add = (g, e, p) => { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(e), side: THREE.DoubleSide })); if (p) { m.position.set(...p); m.lookAt(0, 1, 0); } room.add(m); };
    add(new THREE.SphereGeometry(12, 32, 16), level); for (const [w, h, p, e] of lamps) add(new THREE.PlaneGeometry(w, h), e, p);
    const pm = new THREE.PMREMGenerator(this.gl), t = pm.fromScene(room, 0.03).texture; pm.dispose(); room.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); return t;
  }
}

/* ---------- 무대 장치 ---------- */
// 바닥에서 벽으로 둥글게 이어지는 배경
export function cyclorama({ width = 16, front = 5, back = -1.5, bend = 0.9, top = 6 } = {}) {
  const P = [[front, 0]], n = 24; for (let i = 0; i <= n; i++) { const a = i / n * Math.PI / 2; P.push([back + bend - bend * Math.sin(a), bend - bend * Math.cos(a)]); } P.push([back, top]);
  const pos = [], idx = []; for (const [z, y] of P) pos.push(-width / 2, y, z, width / 2, y, z);
  for (let i = 0; i < P.length - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#fff', roughness: 1, side: THREE.DoubleSide })); m.receiveShadow = true; m.position.y = -0.0006; return m;
}
// 창: 그림자만 만드는 큰 판에 창살을 남기고 구멍을 뚫는다. 빛과 target 사이에 빛을 바라보게 둔다
export function windowpane({ w = 1.9, h = 2.4, cols = 2, rows = 3, bar = 0.07, size = 14 } = {}) {
  const s = new THREE.Shape([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => new THREE.Vector2(x * size / 2, y * size / 2)));
  const cw = (w - bar * (cols - 1)) / cols, ch = (h - bar * (rows - 1)) / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const x = -w / 2 + i * (cw + bar), y = -h / 2 + j * (ch + bar), p = new THREE.Path(); p.moveTo(x, y); p.lineTo(x, y + ch); p.lineTo(x + cw, y + ch); p.lineTo(x + cw, y); p.closePath(); s.holes.push(p); }
  const m = new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide })); m.castShadow = true; m.frustumCulled = false; return m;
}
// 발이 닿는 자리의 그늘
export function contact(opacity = 0.5) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 4, 64, 64, 64); g.addColorStop(0, 'rgba(0,0,0,.85)'); g.addColorStop(0.45, 'rgba(0,0,0,.36)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity, depthWrite: false, toneMapped: false });
  return (o, px, pz, w, d) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat); m.rotation.x = -Math.PI / 2; m.position.set(px, 0.0008, pz); m.userData.blob = true; m.renderOrder = -1; o.add(m); return m; };
}
export function glowMap() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,120,95,1)'); g.addColorStop(0.18, 'rgba(255,60,40,.6)'); g.addColorStop(1, 'rgba(255,30,20,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}

/* ---------- 모형 ---------- */
const file = (n) => new URL('model/' + n + '.bin', import.meta.url).href;
// 돌려주는 것: A 발목 로봇(뒤꿈치를 당기고 걷는 모형), B 상지 외골격, person·strip은 나중에 준비되는 장면
export async function robots({ blob = contact(), look = () => {} } = {}) {
  look(M); const [body, B] = await load(file('hero'));
  for (const m of B.userData.feet) blob(B, m.x, m.z + 0.06, 0.2, 0.4);
  const A = await walker(body, blob); await lifter(B, glowMap());
  return { M, A, B, tug, warmth, lift, sense, strip: (env, f) => textile(env, f), person: async (env) => worn((await load(file('person')))[0], env, glowMap()) };
}

/* ---------- 센서를 확대해 보이는 원 ---------- */
// 사람을 그린 뒤에 부른다. L: {x, y, r} 원의 자리, hide: 확대할 때 숨길 배경
export function magnify(stage, v, person, L, q, { inside = ['#4a4f56', '#1d2024'], ring = '#fff', line = 'rgba(255,255,255,.6)', width = 2, hide = [] } = {}) {
  const { w: W, h: H, r, ctx: p } = v, [x, y] = person.spot(W, H), m = Math.max(9, L.r * 0.075), P2 = Math.PI * 2, bg = person.S.background, seen = hide.map((o) => o.visible);
  person.zoom(true, W, H, L, q); person.S.background = null; for (const o of hide) o.visible = false;
  const box = [Math.max(0, Math.floor((L.x - L.r) * r) - 2), Math.max(0, Math.floor((H - L.y - L.r) * r) - 2), Math.ceil(L.r * 2 * r) + 4, Math.ceil(L.r * 2 * r) + 4];
  stage.paint(v, person.S, person.eye, { box, copy: false }); person.zoom(false); person.S.background = bg; hide.forEach((o, i) => { o.visible = seen[i]; });
  p.save(); p.setTransform(r, 0, 0, r, 0, 0);
  const dx = x - L.x, dy = y - L.y, d = Math.hypot(dx, dy), a0 = Math.atan2(dy, dx), k = Math.acos(clamp((L.r - m) / d, -1, 1));
  p.lineWidth = width * 0.7; p.strokeStyle = line; p.beginPath(); for (const g of [k, -k]) { const c = Math.cos(a0 + g), e = Math.sin(a0 + g); p.moveTo(L.x + c * L.r, L.y + e * L.r); p.lineTo(x + c * m, y + e * m); } p.stroke();
  p.lineWidth = width; p.strokeStyle = ring; p.beginPath(); p.arc(x, y, m, 0, P2); p.stroke();
  p.save(); p.beginPath(); p.arc(L.x, L.y, L.r, 0, P2); p.clip(); const g = p.createRadialGradient(L.x, L.y, 0, L.x, L.y, L.r); g.addColorStop(0, inside[0]); g.addColorStop(1, inside[1]); p.fillStyle = g; p.fillRect(L.x - L.r, L.y - L.r, L.r * 2, L.r * 2);
  p.drawImage(stage.canvas, 0, stage.H - v.H, v.W, v.H, 0, 0, W, H); person.signal(p, W, H, L); p.restore();
  p.beginPath(); p.arc(L.x, L.y, L.r, 0, P2); p.stroke(); p.restore();
}
