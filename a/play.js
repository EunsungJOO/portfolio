// 미리 그려 둔 그림과 영상을 화면에 띄운다. 3D 계산은 하지 않는다
// .film: 그림(webp) 위에 같은 장면의 영상(mp4)을 얹은 상자. 자리와 크기는 index.html의 CSS가 정한다
import { $, $$, band, view, clock } from './page.js';
import { calm, clamp, mix, soft, phase } from '../3d/signal.js';

const thrift = !!(navigator.connection && navigator.connection.saveData), still = calm || thrift; // 움직임을 줄이거나 데이터를 아끼는 설정이면 그림만 보인다
const media = (n) => new URL('media/' + n, import.meta.url).href;
// 좁은 화면용 그림을 쓰는 조건. index.html의 <source>와 같아야 한다
const when = { tall: matchMedia('(max-aspect-ratio:5/6)'), slim: matchMedia('(max-width:900px) and (min-height:501px)'), phone: matchMedia('(max-width:620px)') };

/* ---------- 영상 ---------- */
// 영상 두 개가 한 화면에 함께 보이면 브라우저가 화면 전체를 초당 30장으로 낮춘다. 그래서 첫 화면 아래의 영상은 숨겨 두고, 새 장면이 나올 때마다 캔버스(.pane)에 옮겨 그린다
class Film {
  constructor(el) { this.el = el; this.id = el.dataset.film; this.fit = when[el.dataset.when] || null; this.len = +el.dataset.len; this.video = this.pane = null; this.solo = !!el.closest('.stage'); this.on = this.live = this.dead = false; this.nth = 0; this.each = null; }
  get kind() { return this.fit ? this.fit.matches ? '-n' : '-w' : ''; }
  prepare(force) {
    if (this.video || still && !force) return; const v = this.video = document.createElement('video');
    v.muted = v.defaultMuted = v.loop = v.playsInline = true; v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.preload = 'auto'; v.tabIndex = -1; v.setAttribute('aria-hidden', 'true'); v.disableRemotePlayback = true;
    v.src = media(`${this.id}${this.kind}.mp4`); v.addEventListener('error', () => { this.dead = true; });
    if (!this.solo) { v.className = 'src'; this.pane = document.createElement('canvas'); this.pane.className = 'pane'; this.el.append(this.pane); for (const k of ['loadeddata', 'seeked']) v.addEventListener(k, () => this.paint()); if (v.requestVideoFrameCallback) v.addEventListener('seeking', () => v.requestVideoFrameCallback(() => this.paint())); }
    this.el.append(v);
  }
  get side() { return this.id !== 'sensor' ? 0 : this.kind === '-n' ? 440 : 560; } // 센서 영상의 오른쪽에 붙여 둔 단면 그림의 너비
  paint() {
    const v = this.video, c = this.pane; if (!c || !v || v.readyState < 2) return; const w = v.videoWidth - this.side, h = v.videoHeight;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; this.pen = c.getContext('2d', { alpha: false }); } this.pen.drawImage(v, 0, 0, w, h, 0, 0, w, h);
  }
  time() { return this.video && this.live ? this.video.currentTime % this.len : 0; }
  play() {
    if (this.on) return; this.on = true; this.prepare(); const v = this.video, n = ++this.nth; if (!v) return;
    const p = v.play(); if (p) p.then(() => { this.dead = false; }, (e) => { if (e.name === 'NotAllowedError') this.dead = true; }); // 절전 상태의 휴대폰에서는 재생이 막힐 수 있다. 그때는 그림이 남는다
    const next = (_, m) => { if (n !== this.nth) return; this.paint(); if (!this.live && !v.seeking) { this.live = true; this.el.classList.add('live'); } if (this.each) this.each(m ? m.mediaTime % this.len : v.currentTime % this.len); wait(); }, wait = v.requestVideoFrameCallback ? () => v.requestVideoFrameCallback(next) : () => requestAnimationFrame(next); wait();
  }
  pause() { if (!this.on) return; this.on = false; this.nth++; if (this.video) this.video.pause(); }
  // 처음 자세로 되돌린다. 영상을 숨겨 밑에 있는 그림(처음 한 장)이 보이게 한다
  rewind() { this.pause(); this.live = false; this.el.classList.remove('live'); if (this.video && this.video.readyState && this.video.currentTime) this.video.currentTime = 0; }
  // 창 모양이 바뀌어 다른 영상을 써야 할 때
  reset() { const on = this.on, had = this.video; this.rewind(); if (had) { had.removeAttribute('src'); had.load(); had.remove(); if (this.pane) this.pane.remove(); this.video = this.pane = null; } if (on) this.play(); }
}
const films = Object.fromEntries($$('.film').map((e) => [e.dataset.film, new Film(e)])), hall = ['s0', 's1', 's2', 's3'].map((k) => films[k]), others = Object.values(films).filter((f) => !hall.includes(f));

/* ---------- 그림 묶음 ---------- */
// 여러 장의 그림을 파일 하나로 받아, 쓸 것만 풀어 둔다. 성긴 순서로 들어 있어 앞부분만 받아도 쓸 수 있다
class Pack {
  constructor(budget, wake) { this.budget = budget; this.wake = wake; this.frames = new Map(); this.head = null; this.held = 0; this.jobs = 0; this.asked = null; this.cur = 0; }
  load(name) { if (!this.asked) this.asked = this.receive(name).catch((e) => { console.warn(name, e); this.asked = null; }); return this.asked; }
  async receive(name) {
    const mine = this.frames, res = await fetch(media(name), { priority: 'low' }); if (!res.ok) throw new Error(res.status); let parts = [], size = 0, at = 0, k = 0;
    const take = (n) => { const out = new Uint8Array(n); let o = 0; while (o < n) { const c = parts[0], m = Math.min(c.length, n - o); out.set(c.subarray(0, m), o); o += m; if (m === c.length) parts.shift(); else parts[0] = c.subarray(m); } size -= n; return out; };
    const feed = (b) => {
      if (mine !== this.frames) return false; parts.push(b); size += b.length; if (!this.head) { if (!at) { if (size < 4) return true; at = new DataView(take(4).buffer).getUint32(0, true); } if (size < at) return true; this.head = JSON.parse(new TextDecoder().decode(take(at))); }
      const L = this.head.list; while (k < L.length && size >= L[k][5]) { const [id, x, y, w, h, n] = L[k++]; mine.set(id, { id, x, y, w, h, n: k, blob: new Blob([take(n)], { type: 'image/webp' }), bmp: null, busy: false }); } this.wake(); return true;
    };
    if (!res.body) return void feed(new Uint8Array(await res.arrayBuffer())); for (const r = res.body.getReader(); ;) { const { done, value } = await r.read(); if (done || !feed(value)) return; }
  }
  clear() { for (const f of this.frames.values()) if (f.bmp) f.bmp.close(); this.frames = new Map(); this.head = this.asked = null; this.held = 0; }
  // 앞으로 쓸 그림을 급한 순서대로 푼다. 오래된 것부터 닫아 메모리를 아낀다
  want(ids) {
    this.keep = new Set(ids); for (const id of ids) { if (this.jobs >= 5) break; const f = this.frames.get(id); if (!f || !f.blob || f.bmp || f.busy) continue; f.busy = true; this.jobs++; createImageBitmap(f.blob).then((b) => { if (this.frames.get(id) !== f) return b.close(); f.bmp = b; this.held += b.width * b.height; this.trim(); }, () => { f.blob = null; }).finally(() => { f.busy = false; this.jobs--; this.wake(); }); }
  }
  trim() { for (const f of this.frames.values()) { if (this.held <= this.budget) return; if (f.bmp && !this.keep.has(f.id)) { this.held -= f.bmp.width * f.bmp.height; f.bmp.close(); f.bmp = null; } } }
  get(id) { const f = this.frames.get(id); return f && f.bmp ? f : null; }
}

/* ---------- 첫 화면: 네 자리에서는 영상이 돌고, 그 사이는 카메라가 걸어가는 그림을 스크롤에 맞춰 넘긴다 ---------- */
const stage = $('.stage'), walk = $('.walk'), pen = walk.getContext('2d'), WALK = [[0.12, 0.3, 36], [0.44, 0.58, 30], [0.7, 0.86, 34]];
// 자리마다 카메라가 보는 곳(film_v3.js와 같은 값). at: 바라보는 점(m), span: 화면 높이에 담는 길이(m), fx·fy: 그 점이 놓이는 자리
const STOPS = {
  w: [{ at: [0.5, 0.9], span: 2.28, fx: 0.7, fy: 0.51 }, { at: [0, 0.61], span: 1.4, fx: 0.62, fy: 0.5 }, { at: [0.02, 0.24], span: 0.65, fx: 0.68, fy: 0.55 }, { at: [2.4, 1.28], span: 1.09, fx: 0.3, fy: 0.5 }],
  n: [{ at: [0.34, 0.9], span: 3.52, fx: 0.5, fy: 0.53 }, { at: [0, 0.65], span: 2.17, fx: 0.36, fy: 0.42 }, { at: [0.02, 0.24], span: 1.01, fx: 0.46, fy: 0.44 }, { at: [2.4, 0.92], span: 2.71, fx: 0.36, fy: 0.36 }],
}, SIZE = { w: [2.4, 1.15, 1.62], n: [0.66, 1.06, 0.5] };
const kind = () => when.tall.matches ? 'n' : 'w', lens = (s, f) => { const [a, b] = STOPS[kind()].slice(s, s + 2), t = soft(f), m = (x, y) => mix(x, y, t); return { at: [m(a.at[0], b.at[0]), m(a.at[1], b.at[1])], span: m(a.span, b.span), fx: m(a.fx, b.fx), fy: m(a.fy, b.fy) }; };
let W = 0, H = 0, iw = 0, ih = 0, unit = 0, cur = 0, way = 1, then = 0, queued = false, here = -1, near = true; // iw·ih: 화면에 놓인 그림의 크기, here: 지금 머무는 자리
const pack = new Pack(matchMedia('(max-width:900px)').matches ? 24e6 : 44e6, () => ask());
function fit() { W = stage.clientWidth; H = stage.clientHeight; const [w, h, a] = SIZE[kind()], s = Math.min(H, W / a); iw = Math.max(w * s, W, H * w / h); ih = iw * h / w; unit = iw / w; }
const id = (s, i) => s + '-' + i;
// 자리 k 가까이에서 곧 쓸 그림
function ready(k) { const L = []; for (let i = 0; i < 7; i++) { if (k < 3) L.push(id(k, i)); if (k > 0) L.push(id(k - 1, WALK[k - 1][2] - i)); } pack.want(L); }
// 그림 한 장을 지금 카메라 c에 맞춰 놓는다. 두 장 사이에서도 크기와 자리가 이어진다
function seat(s, i, c) { const k = lens(s, i / WALK[s][2]), z = k.span / c.span, m = unit / c.span; return [W * c.fx + (k.at[0] - c.at[0]) * m - k.fx * z * iw, H * c.fy - (k.at[1] - c.at[1]) * m - k.fy * z * ih, z]; }
function step(s, f) {
  const n = WALK[s][2], x = f * n, i = Math.round(x), L = []; for (let d = 0; d < 11; d++) { if (i + d * way >= 0 && i + d * way <= n) L.push(id(s, i + d * way)); if (d && d < 5 && i - d * way >= 0 && i - d * way <= n) L.push(id(s, i - d * way)); } pack.want(L);
  let one = null, j = i; for (let d = 0; d <= n && !one; d++) for (const q of d ? [i - d, i + d] : [i]) if (!one && (one = pack.get(id(s, q)))) j = q; if (!one || Math.abs(j - x) > 9) return false;
  const c = lens(s, f), r = Math.min(devicePixelRatio || 1, 1.15 * one.bmp.width / iw), cw = Math.round(W * r), ch = Math.round(H * r); if (walk.width !== cw || walk.height !== ch) { walk.width = cw; walk.height = ch; pen.imageSmoothingQuality = 'medium'; }
  const [X, Y, z] = seat(s, j, c); pen.setTransform(cw / W, 0, 0, ch / H, 0, 0); if (X > 0 || Y > 0 || X + z * iw < W || Y + z * ih < H) pen.drawImage(one.bmp, (W - iw) * c.fx, (H - ih) * c.fy, iw, ih); pen.drawImage(one.bmp, X, Y, z * iw, z * ih);
  const o = Math.abs(x - j), k = j + (x > j ? 1 : -1), two = o > 0.02 && o < 1 && pack.get(id(s, k)); if (two) { const [x2, y2, z2] = seat(s, k, c); pen.globalAlpha = o; pen.drawImage(two.bmp, x2, y2, z2 * iw, z2 * ih); pen.globalAlpha = 1; }
  const m = pack.head.marks[one.id]; if (m) label(s === 2 ? { motor: m[0], fmg: m[1], motorName: m[2], fmgName: m[3] } : { pack: m[0], sma: m[1] }, ([u, v]) => [X + u * z * iw, Y + v * z * ih], 0); return true;
}
function settle(k) { // 자리 k에 머문다
  here = k; hall.forEach((f, i) => { f.el.classList.toggle('on', i === k); f.el.style.opacity = ''; f.rewind(); }); walk.classList.remove('on'); if (near) hall[k].play(); ready(k); if (hall[k + 1]) hall[k + 1].prepare(); pinned(k, 0);
}
function leave(s, f) { // 두 자리 사이를 걸어간다
  if (here >= 0) { hall[here].pause(); here = -1; } const a = hall[s], b = hall[s + 1];
  if (pack.head && step(s, f)) return walk.classList.add('on');
  walk.classList.remove('on'); a.el.classList.add('on'); b.el.classList.add('on'); a.el.style.opacity = ''; b.el.style.opacity = soft(f).toFixed(3); fade(); // 그림을 받기 전이거나 움직임을 줄인 설정: 두 자리를 겹쳐 바꾼다
}
function draw(now) {
  queued = false; if (!near || !W) return; let goal = view.p; const g = WALK.findIndex(([a, b]) => goal > a && goal < b); if (g >= 0 && !still) { const [a, b, n] = WALK[g]; goal = a + Math.round((goal - a) / (b - a) * n) / n * (b - a); }
  const gap = goal - cur, dt = Math.min(64, now - then || 16); then = now; if (gap) way = gap > 0 ? 1 : -1; cur = still || Math.abs(gap) < 0.0004 ? goal : cur + gap * (1 - Math.exp(-dt / 75));
  const s = WALK.findIndex(([a, b]) => cur > a + 1e-4 && cur < b - 1e-4); if (s >= 0) leave(s, (cur - WALK[s][0]) / (WALK[s][1] - WALK[s][0])); else { const k = cur < 0.2 ? 0 : cur < 0.5 ? 1 : cur < 0.78 ? 2 : 3; if (here !== k) settle(k); else { fade(); if (pack.head) ready(k); } } if (cur !== goal) ask();
}
function ask() { if (!queued) { queued = true; requestAnimationFrame(draw); } }

/* ---------- 이름표 ---------- */
// 부품의 자리(그림 안에서 0~1). sma와 fmg는 0.2초마다의 자리다. 이름은 제자리에 있고 선만 부품을 따라간다
const PIN = {
  w: { pack: [0.6728, 0.2655], motor: [0.4033, 0.3967], motorName: [0.4391, 0.1143], fmgName: [0.5157, 0.2356],
    sma: [[0.6921, 0.5418], [0.6921, 0.5418], [0.6921, 0.5418], [0.6918, 0.5421], [0.6882, 0.5446], [0.6835, 0.5471], [0.6793, 0.5484], [0.6763, 0.5488], [0.6748, 0.5489], [0.6747, 0.5489], [0.6747, 0.5489], [0.6747, 0.5489], [0.6752, 0.5489], [0.6767, 0.5488], [0.6791, 0.5484], [0.6822, 0.5476], [0.6857, 0.5461], [0.6893, 0.5439], [0.6918, 0.5421]],
    fmg: [[0.3927, 0.489], [0.3927, 0.489], [0.3927, 0.489], [0.3945, 0.4838], [0.3982, 0.4707], [0.4023, 0.451], [0.4055, 0.427], [0.407, 0.4028], [0.4071, 0.383], [0.4067, 0.3714], [0.4067, 0.3698], [0.4067, 0.3698], [0.4068, 0.3721], [0.4072, 0.3846], [0.4069, 0.4051], [0.4053, 0.4295], [0.402, 0.4532], [0.3978, 0.4724], [0.3942, 0.4847], ...Array(19).fill([0.3927, 0.489])] },
  n: { pack: [0.4823, 0.2754], motor: [0.504, 0.1875], motorName: [0.5627, 0.0663], fmgName: [0.6749, 0.119],
    fmg: [[0.4933, 0.2283], [0.4933, 0.2283], [0.4933, 0.2283], [0.496, 0.2261], [0.5016, 0.2206], [0.5078, 0.2122], [0.5125, 0.2019], [0.5147, 0.1915], [0.5149, 0.1829], [0.5142, 0.1779], [0.5141, 0.1772], [0.5141, 0.1772], [0.5143, 0.1782], [0.5149, 0.1837], [0.5146, 0.1925], [0.5121, 0.203], [0.5072, 0.2132], [0.501, 0.2213], [0.4955, 0.2265], ...Array(19).fill([0.4933, 0.2283])],
    sma: [[0.5284, 0.4666], [0.5284, 0.4666], [0.5284, 0.4666], [0.5277, 0.4668], [0.5195, 0.4686], [0.5088, 0.4703], [0.4993, 0.4712], [0.4923, 0.4715], [0.4888, 0.4716], [0.4885, 0.4716], [0.4885, 0.4716], [0.4885, 0.4716], [0.4897, 0.4716], [0.4932, 0.4715], [0.4987, 0.4712], [0.5057, 0.4706], [0.5138, 0.4696], [0.5219, 0.4681], [0.5277, 0.4668]] },
};
const pins = $$('.pin').map((e) => ({ e, k: e.dataset.at, r: e.dataset.of === 'A' ? [0.24, 0.3, 0.43, 0.48] : [0.8, 0.87, 2, 3], word: $('span', e), o: -1 })), tags = $$('.tag');
const ease = (a, b, x) => soft(clamp((x - a) / (b - a))), busy = { motor: (t) => { const u = t / 7.6 % 1, k = ease(0.05, 0.25, u) * (1 - ease(0.3, 0.5, u)); return k > 0.02 && k < 0.985; }, fmg: (t) => { const u = t / 7.6 % 1; return ease(0.005, 0.09, u) * (1 - ease(0.27, 0.4, u)) > 0.4; } };
function fade() { for (const p of pins) { const o = band(cur, p.r); if (o !== p.o) { p.o = o; p.e.style.opacity = o.toFixed(3); } } }
function label(at, to, t) {
  fade(); for (const { e, k, word, o } of pins) {
    if (!at[k] || !o && here < 0) continue; const [x, y] = to(at[k]); e.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; if (!at[k + 'Name']) continue;
    const [X, Y] = to(at[k + 'Name']), dx = Math.min(X, W - (word.wide || (word.wide = word.offsetWidth)) - 20) - x, dy = Math.max(Y, 22) - y; for (const [n, v] of [['--x', dx.toFixed(1) + 'px'], ['--y', dy.toFixed(1) + 'px'], ['--w', Math.max(0, Math.hypot(dx, dy) - 9).toFixed(1) + 'px'], ['--a', Math.atan2(dy, dx).toFixed(4) + 'rad']]) e.style.setProperty(n, v); e.classList.toggle('on', !still && busy[k](t));
  }
}
const spot = (L, t) => { const x = t * 5, i = Math.floor(x), k = x - i, a = L[i % L.length], b = L[(i + 1) % L.length]; return [mix(a[0], b[0], k), mix(a[1], b[1], k)]; };
function pinned(k, t) {
  const P = PIN[kind()], c = STOPS[kind()][k], to = ([u, v]) => [(W - iw) * c.fx + u * iw, (H - ih) * c.fy + v * ih];
  if (k === 1) label({ pack: P.pack, sma: spot(P.sma, t) }, to, t); else if (k === 3) label({ motor: P.motor, motorName: P.motorName, fmg: spot(P.fmg, t), fmgName: P.fmgName }, to, t); else fade();
}
hall[1].each = (t) => { if (here === 1) pinned(1, t); }; hall[3].each = (t) => { if (here === 3) pinned(3, t); };
const shade = () => { const o = 1 - clamp((view.p - 0.06) / 0.06); for (const e of tags) e.style.opacity = o; };

/* ---------- 끌어서 돌려 보기 ---------- */
// 옆으로 끈 만큼 로봇이 돌고, 놓으면 조금 더 돌다가 멈춘다. 잠시 뒤 처음 방향으로 돌아와 다시 움직인다
class Turn {
  constructor(film) {
    this.film = film; this.box = film.el.closest('.panel'); this.a = this.speed = 0; this.held = this.live = false; this.back = null; this.c = $('.turn', film.el); this.pen = this.c.getContext('2d'); this.pack = new Pack(18e6, () => { if (this.live || this.held) this.ask(); }); const b = this.box; let x = 0, was = 0; b.classList.add('grab');
    b.addEventListener('pointerdown', (e) => { if (e.button || e.target.closest('h3,p')) return; this.load(); this.held = true; this.speed = 0; this.back = null; clearTimeout(this.idle); x = e.clientX; was = e.timeStamp; b.setPointerCapture(e.pointerId); b.classList.add('held'); this.look(); });
    b.addEventListener('pointermove', (e) => { if (!this.held) return; const d = (e.clientX - x) * 0.42, dt = Math.max(8, e.timeStamp - was); x = e.clientX; was = e.timeStamp; this.a += d; this.speed = mix(this.speed, d / dt, 0.4); if (Math.abs(this.a) > 4) b.classList.add('used'); this.live = true; this.film.pause(); this.ask(); });
    for (const k of ['pointerup', 'pointercancel']) b.addEventListener(k, (e) => { if (!this.held) return; this.held = false; b.classList.remove('held'); if (calm || e.timeStamp - was > 90) this.speed = 0; this.ask(); });
  }
  load() { this.pack.load(`${this.film.id}-turn${this.film.kind}.bin`); }
  look() { const h = this.pack.head, n = h ? h.count : 60, i = Math.round(this.a / 360 * n), L = []; for (let d = 0; d < 8; d++) for (const j of d ? [i + d, i - d] : [i]) L.push(String((j % n + n) % n)); this.pack.want(L); return n; }
  ask() { if (!this.q) { this.q = true; requestAnimationFrame((t) => { this.q = false; this.draw(t); }); } }
  draw(now) {
    const dt = Math.min(50, now - (this.last || now)); this.last = now; if (!this.live) return;
    if (this.back) { const t = clamp((now - this.back.at) / 900); this.a = mix(this.back.from, this.back.to, soft(t)); if (t === 1) { this.a = 0; this.live = false; this.back = null; this.c.classList.remove('on'); this.film.rewind(); if (this.film.seen) this.film.play(); return; } this.ask(); }
    else if (!this.held && Math.abs(this.speed) > 0.002) { this.a += this.speed * dt; this.speed *= Math.exp(-dt / 340); this.ask(); }
    else if (!this.held) { this.speed = 0; clearTimeout(this.idle); this.idle = setTimeout(() => { if (this.held || !this.live) return; this.back = { at: performance.now(), from: this.a, to: Math.round(this.a / 360) * 360 }; this.ask(); }, 2600); }
    const n = this.look(), h = this.pack.head; if (!h) return; let x = this.a / 360 * n; if (!this.held && !this.back && !this.speed) x = Math.round(x); const i = Math.round(x), at = (j) => this.pack.get(String((j % n + n) % n)); let one = null; for (let d = 0; d < 6 && !one; d++) one = at(i + d) || at(i - d); if (!one) return;
    const c = this.c, p = this.pen; if (c.width !== one.w || c.height !== one.h) { c.width = one.w; c.height = one.h; const [x0, y0, x1, y1] = h.box; c.style.cssText = `left:${x0 * 100}%;top:${y0 * 100}%;width:${(x1 - x0) * 100}%;height:${(y1 - y0) * 100}%`; }
    p.drawImage(one.bmp, 0, 0); const o = Math.abs(x - i), two = o > 0.03 && at(i + (x > i ? 1 : -1)); if (two) { p.globalAlpha = o; p.drawImage(two.bmp, 0, 0); p.globalAlpha = 1; } c.classList.add('on');
  }
  reset() { clearTimeout(this.idle); this.pack.clear(); this.live = false; this.back = null; this.a = this.speed = 0; this.c.classList.remove('on'); this.c.width = 0; }
}
const turns = ['robot', 'exo'].map((k) => new Turn(films[k]));

/* ---------- 걷는 다리: 그래프와 같은 보행 주기로 걷는다 ---------- */
const legs = films.legs; clock.time = () => still || legs.dead ? null : legs.time();
clock.touch = () => { // 그래프를 끌면 다리가 그 구간의 자세를 취한다. 움직임을 줄인 설정에서는 영상을 틀지 않고 자세만 맞춘다
  if (clock.held || calm) { legs.pause(); legs.prepare(!thrift); const v = legs.video; if (!v) return; if (v.readyState < 2) { v.onloadeddata = clock.touch; return; } if (!legs.live) { legs.live = true; legs.el.classList.add('live'); } if (v.seeking) { v.onseeked = clock.touch; return; } v.onseeked = null; const t = Math.min(legs.len - 0.02, clock.g / 100 * legs.len); if (Math.abs(v.currentTime - t) > 0.01) v.currentTime = t; }
  else if (legs.seen) legs.play();
};

/* ---------- 센서: 확대한 원과 팔의 센서를 잇는 선 ---------- */
const eye = $('.lens canvas'), dip = eye.getContext('2d'), twine = $('.tie path'), knot = $('.tie circle'); let tie = null, tied = 0;
// 0.2초마다의 센서 자리(사람 그림 안에서 0~1)
const SPOT = {
  w: [[0.5538, 0.4158], [0.5564, 0.4139], [0.5635, 0.4089], [0.5735, 0.4004], [0.5847, 0.3874], [0.5949, 0.37], [0.6032, 0.351], [0.6096, 0.333], [0.6134, 0.3184], [0.6167, 0.3104], [0.6191, 0.3095], [0.6214, 0.3096], [0.6237, 0.3096], [0.6259, 0.3097], [0.6281, 0.3097], [0.6301, 0.3098], [0.6319, 0.3098], [0.6335, 0.3099], [0.6349, 0.3099], [0.6361, 0.31], [0.6369, 0.31], [0.6374, 0.3104], [0.6368, 0.3172], [0.635, 0.3309], [0.6304, 0.3485], [0.6231, 0.3675], [0.6129, 0.3851], [0.6007, 0.3985], [0.5891, 0.4078], [0.5799, 0.4133], [0.5748, 0.4157], [0.573, 0.4158], [0.5711, 0.4158], [0.5692, 0.4158], [0.5673, 0.4158], [0.5653, 0.4158], [0.5635, 0.4158], [0.5616, 0.4158], [0.56, 0.4158], [0.5584, 0.4158], [0.5571, 0.4158], [0.5559, 0.4158], [0.555, 0.4158], [0.5544, 0.4158], [0.554, 0.4158]],
  n: [[0.5498, 0.4069], [0.5537, 0.405], [0.5643, 0.4001], [0.5794, 0.3918], [0.5962, 0.3791], [0.6115, 0.3621], [0.6242, 0.3435], [0.6337, 0.3259], [0.6395, 0.3116], [0.6443, 0.3038], [0.6479, 0.3029], [0.6514, 0.303], [0.6549, 0.303], [0.6583, 0.3031], [0.6615, 0.3031], [0.6645, 0.3032], [0.6673, 0.3032], [0.6697, 0.3033], [0.6718, 0.3033], [0.6735, 0.3033], [0.6748, 0.3034], [0.6756, 0.3038], [0.6747, 0.3105], [0.6719, 0.3238], [0.665, 0.341], [0.654, 0.3597], [0.6386, 0.3769], [0.6204, 0.39], [0.6029, 0.3991], [0.589, 0.4045], [0.5814, 0.4068], [0.5787, 0.4069], [0.5759, 0.4069], [0.573, 0.4069], [0.5701, 0.4069], [0.5671, 0.4069], [0.5643, 0.4069], [0.5616, 0.4069], [0.559, 0.4069], [0.5567, 0.4069], [0.5547, 0.4069], [0.553, 0.4069], [0.5516, 0.4069], [0.5506, 0.4069], [0.55, 0.4069]],
};
function tether(t) {
  tied = t; const e = films.sensor.el, L = $('.lens'); if (!tie) { if (!e.offsetWidth) return; tie = [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight, L.offsetLeft, L.offsetTop, L.offsetWidth / 2]; }
  const [l, u, w, h, lx, ly, R] = tie, [a, b] = spot(SPOT[when.phone.matches ? 'n' : 'w'], t), X = l + a * w, Y = u + b * h, cx = lx + R, cy = ly + R, m = Math.max(9, R * 0.075), d = Math.atan2(Y - cy, X - cx), g = Math.acos(clamp((R - m) / Math.hypot(X - cx, Y - cy), -1, 1));
  const line = (s) => { const c = Math.cos(d + s), e = Math.sin(d + s); return `M${(cx + c * R).toFixed(1)} ${(cy + e * R).toFixed(1)}L${(X + c * m).toFixed(1)} ${(Y + e * m).toFixed(1)}`; };
  twine.setAttribute('d', line(g) + line(-g)); knot.setAttribute('cx', X.toFixed(1)); knot.setAttribute('cy', Y.toFixed(1)); knot.setAttribute('r', m.toFixed(1));
}
films.sensor.each = (t) => { const v = films.sensor.video, n = films.sensor.side; if (eye.width !== n) eye.width = eye.height = n; dip.drawImage(v, v.videoWidth - n, 0, n, n, 0, 0, n, n); eye.parentNode.classList.add('live'); tether(t); };
clock.sense = () => still || films.sensor.dead ? null : phase(films.sensor.time());

/* ---------- 받는 순서와 재생 ---------- */
const by = new Map(others.map((f) => [f.el, f]));
const soon = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { by.get(e.target).prepare(); soon.unobserve(e.target); } }, { rootMargin: '110% 0px' });
const now = new IntersectionObserver((es) => { for (const e of es) { const f = by.get(e.target), t = turns.find((t) => t.film === f); f.seen = e.isIntersecting; if (!f.seen) f.pause(); else if (calm && f === legs) clock.touch(); else if (!(t && t.live) && !(f === legs && clock.held)) f.play(); if (t) { clearTimeout(t.soon); if (f.seen && !thrift) t.soon = setTimeout(() => t.load(), 1600); } } }, { threshold: 0.08 });
for (const f of others) { soon.observe(f.el.closest('.panel')); now.observe(f.el.closest('.panel')); by.set(f.el.closest('.panel'), f); }
new IntersectionObserver(([e]) => { near = e.isIntersecting; if (here >= 0) near ? hall[here].play() : hall[here].pause(); if (near) ask(); }).observe(stage);
addEventListener('scroll', () => { if (near) { shade(); ask(); } }, { passive: true });
let last = ''; const refit = () => { fit(); tie = null; tether(tied); for (const p of pins) p.word.wide = 0; const k = kind(); if (k !== last && last) { pack.clear(); for (const f of hall) f.reset(); if (!still) pack.load(`walkin-${k}.bin`); } last = k; if (here >= 0) pinned(here, hall[here].time()); ask(); };
new ResizeObserver(refit).observe(stage); new ResizeObserver(() => { tie = null; tether(tied); }).observe($('.view'));
for (const q of ['slim', 'phone']) when[q].addEventListener('change', () => { for (const f of others) if (f.fit === when[q]) f.reset(); if (q === 'slim') for (const t of turns) t.reset(); });
const resume = () => { for (const f of Object.values(films)) if (f.on && f.video && f.video.paused) { f.on = false; f.play(); } };
addEventListener('touchend', resume, { passive: true }); document.addEventListener('visibilitychange', () => { if (!document.hidden) resume(); });
if (document.fonts) document.fonts.ready.then(refit); refit(); shade();
// 화소가 촘촘하거나 큰 화면에서는 첫 그림을 더 큰 것으로 바꾼다. 다 받아서 풀어 둔 뒤에 바꾸므로 깜빡이지 않는다
const finer = () => { const e = when.tall.matches ? $('.s0f source') : $('.s0f img'), at = e.dataset.big; if (!at || thrift || iw * devicePixelRatio <= $('.s0f img').naturalWidth * 1.08) return; const b = new Image(); b.src = at; e.removeAttribute('data-big'); b.decode().then(() => { e[e.tagName === 'IMG' ? 'src' : 'srcset'] = b.src; }, () => {}); };
addEventListener('resize', finer); finer();
// 첫 화면이 다 보인 다음에 나머지 자리의 그림과 영상을 받는다
const rest = () => { for (const e of $$('[data-srcset]')) { e.srcset = e.dataset.srcset; e.removeAttribute('data-srcset'); } for (const e of $$('[data-src]')) { e.src = e.dataset.src; e.removeAttribute('data-src'); } if (!still) { hall[0].prepare(); if (here === 0) { hall[0].on = false; hall[0].play(); } pack.load(`walkin-${kind()}.bin`); } };
if (document.readyState === 'complete') rest(); else addEventListener('load', rest);
export const parts = { films, hall, pack, turns }; // 확인할 때 쓴다
