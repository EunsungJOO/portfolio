// 미리 그려 둔 그림과 영상을 화면에 띄운다. 3D 계산은 하지 않는다
// 첫 화면: 돌아가는 모형을 한 장씩 그려 둔 묶음(media/hero-*.bin)을 스크롤에 맞춰 넘긴다
// 아래 화면: 색(위 절반)과 투명도(아래 절반)를 함께 담은 영상(media/*.mp4)을 투명한 바탕으로 보여 준다
await window.first; // 첫 화면이 보인 뒤에 시작한다(index.html)
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches, thrift = !!(navigator.connection && navigator.connection.saveData);
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), RAD = Math.PI / 180;
const media = (n) => new URL('media/' + n, import.meta.url).href;
const idle = window.requestIdleCallback ? (f) => requestIdleCallback(f, { timeout: 1500 }) : (f) => setTimeout(f, 200);

/* ---------- 첫 화면 ---------- */
// 두 모형은 저마다 자기 크기만 한 화면(canvas)에 그린다. 화면 전체를 다시 그리지 않아 가볍고, 앞뒤 두 장을 섞을 때 가장자리가 튀지 않는다
const stage = $('.stage'), bots = $('.bots'), pics = { a: $('.bot.a'), b: $('.bot.b') }, deck = $('.deck');
const view = Object.fromEntries(['a', 'b'].map((k) => { const c = $('.gl.' + k); return [k, { c, pen: c.getContext('2d') }]; }));
const STEPS = 64, RANGE = [[0, 42], [10, STEPS]], ZOOM = 0.045; // RANGE: 밝은 그림과 스캔 그림이 있는 자리
const small = matchMedia('(max-width:900px)'), palm = matchMedia('(hover:none) and (max-height:500px)'), HANDS = small.matches ? 2 : 3; // palm: 가로로 눕힌 휴대폰, HANDS: 한 번에 푸는 그림의 수
const size = () => small.matches || palm.matches ? 'n' : 'w'; let kind = ''; // 받을 묶음. 큰 휴대폰은 눕혀도 작은 묶음을 그대로 쓴다
let resting = false, asleep = false, nap = 0; // 첫 화면에서 멀리 내려가 있는지, 그림을 놓아 주었는지
let frames = new Map(), box = null, ppm = 1, total = 0, edge = null, fit = 0, room = 0, jobs = 0; // fit: 그림을 줄여서 푸는 비율, room: 풀어 둘 수 있는 점의 수
let last = { p: 0, s: 0, gone: false }, cur = 0, seen = -1, moved = 0, queued = false, then = 0, dirty = true, W = 0, H = 0, ratio = 1, seat = {}, mx = 0, tx = 0;

// 묶음을 받는 대로 앞에서부터 쓴다. 성긴 순서로 들어 있어 조금만 받아도 전체 움직임이 보인다
async function receive(mine) {
  const res = await fetch(media(`hero-${kind}.bin`), { priority: 'low' }); if (!res.ok) throw new Error(res.status);
  let head = null, at = 0, k = 0, parts = [], size = 0;
  // 앞의 n바이트를 떼어 낸다
  const take = (n) => { const out = new Uint8Array(n); let o = 0; while (o < n) { const c = parts[0], m = Math.min(c.length, n - o); out.set(c.subarray(0, m), o); o += m; if (m === c.length) parts.shift(); else parts[0] = c.subarray(m); } size -= n; return out; };
  const feed = () => {
    if (!head) {
      if (!at) { if (size < 4) return; at = new DataView(take(4).buffer).getUint32(0, true); } if (size < at) return; head = JSON.parse(new TextDecoder().decode(take(at)));
      box = head.box; ppm = head.ppm; room = kind === 'n' ? 24e6 : 46e6; total = 0; edge = { a: [1e9, 1e9, 0, 0], b: [1e9, 1e9, 0, 0] }; dirty = true;
      for (const [id, x, y, w, h] of head.list) { const e = edge[id[0]]; total += w * h; e[0] = Math.min(e[0], x); e[1] = Math.min(e[1], y); e[2] = Math.max(e[2], x + w); e[3] = Math.max(e[3], y + h); }
      measure();
    }
    while (k < head.list.length && size >= head.list[k][5]) { const [id, x, y, w, h, n] = head.list[k++]; frames.set(id, { i: +id.slice(2), x, y, w, h, blob: new Blob([take(n)], { type: 'image/webp' }), bmp: null, s: 0, busy: false }); }
    pump();
  };
  if (!res.body) { const b = new Uint8Array(await res.arrayBuffer()); if (!mine()) return; parts.push(b); size = b.length; return feed(); }
  for (const r = res.body.getReader(); ;) { const { done, value } = await r.read(); if (!mine()) { r.cancel(); return; } if (done) return; parts.push(value); size += value.length; feed(); }
}
const key = (who, dark, i) => who + dark + i;
const decode = (f, s) => createImageBitmap(f.blob, ...(s < 0.97 ? [{ resizeWidth: Math.round(f.w * s), resizeHeight: Math.round(f.h * s), resizeQuality: 'high' }] : []));
// 받은 그림은 화면에 보이는 크기로 줄여서 모두 풀어 둔다. 스크롤하는 동안에는 풀 것이 없어서 빨리 넘겨도 끊기지 않는다.
// 네 칸에 한 장씩 먼저 풀어 전체 움직임을 갖춘 다음, 지금 자리에서 가까운 것부터 채운다
function pump() {
  while (fit && jobs < HANDS) {
    let best = null, low = 1e9; for (const f of frames.values()) { if (f.busy || !f.blob || (asleep && f.i % 8) || (f.bmp && Math.abs(f.s / fit - 1) < 0.15)) continue; const v = Math.abs(f.i - cur) + (f.bmp ? 400 : f.i % 8 === 0 ? 0 : f.i % 4 === 0 ? 100 : 200); if (v < low) { low = v; best = f; } }
    if (!best) return; const f = best, s = fit, all = frames; f.busy = true; jobs++;
    decode(f, s).then((b) => { if (all !== frames) { b.close(); return; } if (f.bmp) f.bmp.close(); f.bmp = b; f.s = s; if (!last.gone && last.p > 0 && Math.abs(f.i - cur) < 5) ask(); }, () => { f.blob = null; }).finally(() => { f.busy = false; jobs--; pump(); });
  }
}
// 첫 화면에서 멀리 내려가 10초가 지나면 여덟 칸에 한 장만 남기고 놓아 준다(휴대폰 약 96MB). 다시 가까워지면 채워 둔다
function doze() { asleep = true; clear(); for (const f of frames.values()) if (f.bmp && f.i % 8) { f.bmp.close(); f.bmp = null; f.s = 0; } }
function rest(v) { if (v === resting) return; resting = v; clearTimeout(nap); if (v) nap = setTimeout(doze, 10000); else if (asleep) { asleep = false; pump(); } }
// x를 사이에 둔, 풀려 있는 두 장과 섞는 정도. 두 장이 떨어져 있으면 가운데 한 칸에서만 섞는다
function pair(who, dark, x) {
  const [a, b] = RANGE[dark]; x = clamp(x, a, b); let lo = null, hi = null, f;
  for (let j = Math.floor(x); j >= a; j--) if ((f = frames.get(key(who, dark, j))) && f.bmp) { lo = f; break; }
  for (let j = Math.ceil(x); j <= b; j++) if ((f = frames.get(key(who, dark, j))) && f.bmp) { hi = f; break; }
  if (!lo || !hi || lo === hi) return lo || hi ? [lo || hi, null, 0] : null;
  const n = hi.i - lo.i, t = clamp(((x - lo.i) / n - 0.5) * n + 0.5); return t < 0.004 ? [lo, null, 0] : t > 0.996 ? [hi, null, 0] : [lo, hi, t];
}
// 화소가 촘촘한 화면에서는 멈춰 섰을 때만 그 자리의 그림을 제 크기로 한 번 더 풀어 덧그린다
let fine = { i: -1, map: new Map() }, fading = false;
function clear() { for (const s of fine.map.values()) s.bmp.close(); fine = { i: -1, map: new Map() }; }
function sharpen(i, darks) {
  const full = Math.min(1, seat.a[2] / 2.05 * ratio / ppm); if (full < fit * 1.08) return; if (fine.i !== i) { clear(); fine.i = i; } const mine = fine;
  for (const who of ['a', 'b']) for (const dark of darks) { const id = key(who, dark, i), f = frames.get(id); if (!f || !f.blob || mine.map.has(id) || mine[id]) continue; mine[id] = true; decode(f, full).then((bmp) => { if (fine !== mine) { bmp.close(); return; } mine.map.set(id, { bmp, t: 0 }); ask(); }, () => {}); }
}

// 크기와 자리는 CSS가 정한 그림(img)의 자리를 그대로 따른다. 창의 크기가 바뀔 때만 다시 잰다
function measure() {
  if (!dirty) return W > 0; const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return false;
  for (const k of ['a', 'b']) { const e = pics[k]; seat[k] = [e.offsetLeft, e.offsetTop, e.offsetWidth]; } W = w; H = h; dirty = false; if (!box) return true;
  const M = seat.a[2] / 2.05, g = seat.a[1] + 1.95 * M; ratio = Math.min(devicePixelRatio || 1, 2);
  for (const k of ['a', 'b']) {
    const v = view[k], [l, t, wide] = seat[k], u = wide / ((box[1] - box[0]) * ppm), e = edge[k], out = (x, c, s) => s * Math.max(s * x, s * (c + (x - c) * (1 + ZOOM))) + s * 2; // 가장 크게 다가갔을 때까지 담는다
    const x0 = Math.floor(clamp(out(l + e[0] * u, W / 2, -1), -12, W) * ratio), x1 = Math.ceil(clamp(out(l + e[2] * u, W / 2, 1), x0 / ratio + 1, W + 12) * ratio), y0 = Math.floor(clamp(out(t + e[1] * u, g, -1), 0, H) * ratio), y1 = Math.ceil(clamp(out(t + e[3] * u, g, 1), y0 / ratio + 1, H) * ratio);
    Object.assign(v, { l: x0 / ratio, t: y0 / ratio, w: (x1 - x0) / ratio, h: (y1 - y0) / ratio }); v.c.width = x1 - x0; v.c.height = y1 - y0; Object.assign(v.c.style, { left: v.l + 'px', top: v.t + 'px', width: v.w + 'px', height: v.h + 'px' });
  }
  const best = Math.min(1, M * ratio / ppm * 1.02, Math.sqrt(room / total)); if (!fit || Math.abs(best / fit - 1) > 0.15) { fit = best; clear(); pump(); } return true;
}
function robot(q, who, dark, x, now) {
  const P = pair(who, dark, x); if (!P) return false; const [f, h, t] = P, [l, top, w] = seat[who], k = w / ((box[1] - box[0]) * ppm), put = (p, bmp, a) => { q.globalAlpha = a; q.drawImage(bmp, l + p.x * k, top + p.y * k, p.w * k, p.h * k); };
  q.globalCompositeOperation = 'lighter'; // 1-t와 t로 더해서 두 장의 가운데를 정확히 만든다
  if (h) { put(f, f.bmp, 1 - t); put(h, h.bmp, t); } else {
    const s = fine.i === f.i && fine.map.get(key(who, dark, f.i)); if (!s) put(f, f.bmp, 1); else { if (!s.t) s.t = now; const a = calm ? 1 : clamp((now - s.t) / 180); if (a < 1) { fading = true; put(f, f.bmp, 1 - a); } put(f, s.bmp, a); }
  }
  q.globalAlpha = 1; q.globalCompositeOperation = 'source-over'; return true;
}
function draw(now) {
  queued = false; if (last.gone || !measure()) return; const dt = clamp(now - then, 0, 64) || 16; then = now;
  // 넘기는 동안에는 두 장 사이도 이어서 돌리고, 손을 멈추면 가장 가까운 한 장에 선다
  if (last.p !== seen) { seen = last.p; moved = now; } const want = Math.min(1, last.p / 0.62) * STEPS, stopped = now - moved > 120, goal = calm || stopped ? Math.round(want) : want, gap = goal - cur;
  cur = calm || Math.abs(gap) < 0.01 ? goal : cur + gap * (1 - Math.exp(-dt / (stopped ? 90 : 45))); mx += (tx - mx) * (1 - Math.exp(-dt / 160)); if (Math.abs(tx - mx) < 0.003) mx = tx;
  bots.style.transform = mx ? `translate3d(${(mx * 9).toFixed(2)}px,0,0)` : '';
  const cut = Math.round(H * last.s), x = cur, z = 1 + ZOOM * Math.min(1, last.p / 0.52), M = seat.a[2] / 2.05, g = seat.a[1] + 1.95 * M; let busy = cur !== goal || mx !== tx || !stopped; // M: 화면에서 1미터의 크기
  deck.style.transform = `scale(${z.toFixed(4)})`;
  // 맨 위에서는 처음 받은 그림(img)을 그대로 둔다. 화질이 가장 좋고 기다릴 것이 없다
  let ok = !!box && !(x === 0 && cut === 0 && z < 1.0005); if (ok) {
    fading = false; if (fine.i >= 0 && fine.i !== x) clear(); if (stopped && cur === goal) sharpen(x, cut >= H ? [1] : cut > 0 ? [0, 1] : [0]);
    for (const who of ['b', 'a']) {
      const v = view[who], q = v.pen, set = () => q.setTransform(ratio, 0, 0, ratio, -v.l * ratio, -v.t * ratio); set(); q.clearRect(v.l, v.t, v.w, v.h); q.imageSmoothingQuality = 'medium';
      const half = (y0, y1, dark) => {
        if (y1 <= v.t || y0 >= v.t + v.h) return; q.save(); set(); q.beginPath(); q.rect(v.l, y0, v.w, y1 - y0); q.clip(); q.translate(W / 2, g); q.scale(z, z); q.translate(-W / 2, -g);
        let full = robot(q, who, dark, x, now); if (!full && !(dark && robot(q, who, 0, x, now))) ok = false;
        if (dark) { q.globalCompositeOperation = 'source-atop'; if (!full) { q.fillStyle = 'rgba(16,7,8,.82)'; q.fillRect(-W, -H, W * 3, H * 3); } sweep(q, now, M, g, (y1 - g) / z + g, cut < H); } q.restore();
      };
      if (cut < H) half(cut, H, 0); if (cut > 0) half(0, cut, 1);
    }
    if ((cut > 0 && !calm) || fading) busy = true;
  }
  bots.classList.toggle('live', ok); names.style.visibility = ok ? 'visible' : 'hidden'; if (ok) label(M, g, z); if (busy) ask(); // 도는 그림이 없으면 부품 이름이 엉뚱한 자리를 가리키므로 숨긴다
}
// 스캔 빛: 모형 위로 붉은 띠가 천천히 올라가고, 스캔 선이 지나는 자리가 빛난다
function sweep(q, now, M, g, end, on) {
  const t = calm ? 2 : now / 1000, y = g - (t * 0.32 % 2.6 - 0.3) * M, b = q.createLinearGradient(0, y - 0.09 * M, 0, y + 0.42 * M); for (const [k, a] of [[0, 0], [0.12, 0.14], [0.176, 0.5], [0.24, 0.2], [0.45, 0.08], [1, 0]]) b.addColorStop(k, `rgba(255,72,48,${a})`); q.fillStyle = b; q.fillRect(-W, y - 0.09 * M, W * 3, 0.51 * M);
  if (on) { const l = q.createLinearGradient(0, end - 46, 0, end); l.addColorStop(0, 'rgba(255,60,44,0)'); l.addColorStop(1, 'rgba(255,60,44,.75)'); q.fillStyle = l; q.fillRect(-W, end - 46, W * 3, 46); }
}
// 스캔 화면의 부품 이름: 모형이 도는 대로 따라다닌다. 값은 부품의 자리(m)
const NOTE = { motor: [0.3573, 1.4179, -0.0034], fmg: [0.2386, 1.2889, -0.0493], pack: [-0.0977, 1.0117, -0.178], sma: [-0.1809, 0.561, -0.1028] }, notes = $$('.note'), names = $('.notes');
function label(M, g, z) {
  if (small.matches || last.p < 0.3 || last.p > 0.7) return; const c = cur / STEPS;
  for (const e of notes) {
    const b = e.dataset.of === 'b', [x, y, d] = NOTE[e.dataset.at], a = (b ? -56 - 104 * c : 122 + 72 * c) * RAD, X = x * Math.cos(a) + d * Math.sin(a), Z = d * Math.cos(a) - x * Math.sin(a), at = b ? -0.475 : 0.347, k = 8.785 / (8.785 - Z), [l, , w] = seat[b ? 'b' : 'a'];
    const sx = l + w * 0.75 / 2.05 + ((at + 0.07 + X) * k - at - 0.07) * M, sy = g - (1.37 + (y - 1.37) * k) * M, px = (sx - W / 2) * z + W / 2; e.style.transform = `translate(${px.toFixed(1)}px,${((sy - g) * z + g).toFixed(1)}px)`;
    e.style.setProperty('--w', Math.max(36, (b ? px - 0.2 * W : 0.77 * W - px) - 24).toFixed(1)); // 글은 제자리에 두고 선의 길이만 바꾼다
  }
}
function ask() { if (!queued) { queued = true; requestAnimationFrame(draw); } }
if (!calm && matchMedia('(hover:hover)').matches) addEventListener('pointermove', (e) => { tx = e.clientX / innerWidth * 2 - 1; if (!last.gone) ask(); }, { passive: true });
const resized = () => { if (box && stage.clientWidth === W && stage.clientHeight === H && Math.min(devicePixelRatio || 1, 2) === ratio) return; dirty = true; ask(); }; addEventListener('resize', resized); // 휴대폰 주소창만 접혔을 때는 다시 만들지 않는다 if (window.ResizeObserver) new ResizeObserver(resized).observe(stage);
// 창의 크기가 휴대폰과 PC 사이를 넘어가면 맞는 묶음을 다시 받는다
let wave = 0, again = 0; const load = () => { const n = ++wave; kind = size(); for (const f of frames.values()) if (f.bmp) f.bmp.close(); frames = new Map(); clear(); box = null; fit = 0; dirty = true; ask(); receive(() => n === wave).catch((e) => { if (n !== wave) return; console.warn('첫 화면의 움직임을 받지 못했습니다.', e); if (again++ < 2) setTimeout(() => { if (n === wave) load(); }, 4000 * again); }); }; // 못 받으면 두 번까지 다시 받는다
for (const m of [small, palm]) m.addEventListener('change', () => { if (kind && size() !== kind) load(); });

/* ---------- 아래 화면의 영상 ---------- */
const VS = 'attribute vec2 p;varying vec2 u;void main(){u=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';
// 위 절반은 색(어두운 천의 결을 지키려고 밝혀 둔 것을 1.3제곱으로 되돌린다), 아래 절반은 투명도
const FS = 'precision highp float;varying vec2 u;uniform sampler2D t;uniform vec2 s;uniform float one;void main(){if(one>.5){float a=clamp((texture2D(t,u).r-.02)/.96,0.,1.);gl_FragColor=vec4(a);return;}float y=clamp(u.y,s.y,1.-s.y)*.5,x=u.x*s.x;float a=clamp((texture2D(t,vec2(x,y+.5)).r-.012)/.976,0.,1.);vec3 c=pow(texture2D(t,vec2(x,y)).rgb,vec3(1.3));gl_FragColor=vec4(min(c,vec3(a)),a);}';
const tall = matchMedia('(max-width:900px) and (orientation:portrait)'); // index.html의 <source>와 같은 조건
class Clip {
  constructor(el) { this.el = el; this.id = el.dataset.clip; this.on = this.fed = this.still = this.dead = this.sized = false; this.video = this.canvas = this.g = null; this.turn = 0; this.lens = this.id === 'sensor' ? $('.lens canvas') : null; this.measure(); }
  measure() { this.len = +(tall.matches && this.el.dataset.slow || this.el.dataset.len); }
  // 한 바퀴 중 어디인지(0~1). 영상을 기다리는 동안은 처음에 머문다. 재생할 수 없으면 걷는 카드는 절반 걸은 그림으로 바꾸고 그래프도 그 순간에 세운다
  phase() { if (this.fed) return this.video.currentTime / this.len % 1; if (!this.still && !this.dead && !thrift) return 0; if (this.id === 'walk' && !this.half) { this.half = true; for (const e of $$('source', this.el)) e.remove(); $('img', this.el).src = media('walk-half.webp'); } return 0.5; }
  prepare() {
    if (this.video || calm || thrift) return; const v = this.video = document.createElement('video');
    v.muted = v.defaultMuted = v.loop = v.playsInline = true; v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.preload = 'auto'; v.tabIndex = -1; v.setAttribute('aria-hidden', 'true'); v.disableRemotePlayback = true; v.className = 'src'; v.src = media(`${this.id}-${tall.matches ? 'n' : 'w'}.mp4`);
    v.addEventListener('error', () => { this.still = true; }); v.addEventListener('loadeddata', () => this.warm(v), { once: true }); this.el.append(v);
  }
  // 휴대폰을 돌려서 맞는 영상이 바뀌면 처음부터 다시 받는다
  reset() { this.measure(); const had = this.video, g = this.g; this.turn++; this.fed = this.still = this.sized = false; this.el.classList.remove('live'); if (this.lens) this.lens.parentNode.classList.remove('live'); if (had) { had.removeAttribute('src'); had.load(); had.remove(); } if (this.canvas) this.canvas.remove(); this.video = this.canvas = this.g = null; if (g) { const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } if (this.on) { this.prepare(); this.run(); } else if (had) soon.observe(this.el); }
  // 투명한 바탕으로 바꿔 주는 셰이더를 준비한다. 만드는 동안 다른 일을 막지 않도록 다 된 뒤에 이어 간다. 다 되면 this.g가 생긴다
  build() {
    if (this.canvas || this.dead) return; const c = document.createElement('canvas'), g = c.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' }); if (!g) { this.dead = true; return; } this.canvas = c;
    const P = g.createProgram(), X = g.getExtension('KHR_parallel_shader_compile'); for (const [k, s] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, FS]]) { const o = g.createShader(k); g.shaderSource(o, s); g.compileShader(o); g.attachShader(P, o); } g.bindAttribLocation(P, 0, 'p'); g.linkProgram(P);
    c.addEventListener('webglcontextlost', () => { if (this.canvas !== c) return; this.g = this.canvas = null; this.fed = this.sized = false; this.el.classList.remove('live'); c.remove(); }); // 다음 장에서 다시 만든다
    const done = () => {
      if (this.canvas !== c) return; if (X && !g.isContextLost() && !g.getProgramParameter(P, X.COMPLETION_STATUS_KHR)) { setTimeout(done, 16); return; } g.useProgram(P);
      g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
      g.bindTexture(g.TEXTURE_2D, g.createTexture()); for (const [k, x] of [[g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE], [g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR]]) g.texParameteri(g.TEXTURE_2D, k, x);
      this.spot = [g.getUniformLocation(P, 's'), g.getUniformLocation(P, 'one')]; this.g = g;
    };
    if (X) setTimeout(done, 16); else done();
  }
  // 화면에 나오기 전에 첫 장을 한 번 그려 본다. 처음 그릴 때 드는 준비가 미리 끝나서, 카드가 들어올 때 멈칫하지 않는다. 보이는 것은 아직 정지 그림이다
  warm(v) { if (this.video !== v || this.on || this.fed || this.dead) return; if (!this.g) { this.build(); setTimeout(() => this.warm(v), 80); return; } idle(() => { if (this.video === v && !this.on && !this.fed) this.paint(true); }); }
  cell() { return this.video.videoWidth > 1300 ? 560 : 380; } // 센서 영상의 오른쪽 위에 붙여 둔 단면 그림의 크기
  paint(trial) {
    const v = this.video; if (!v || v.readyState < 2 || this.dead || (this.still && !trial)) return; if (!this.g) { this.build(); return; } const g = this.g, c = this.canvas;
    if (!this.sized) { this.sized = true; const one = this.id === 'line', body = this.id === 'sensor' ? v.videoWidth - this.cell() : v.videoWidth; c.width = body; c.height = one ? v.videoHeight : v.videoHeight / 2; g.viewport(0, 0, c.width, c.height); g.uniform2f(this.spot[0], body / v.videoWidth, 1 / v.videoHeight); g.uniform1f(this.spot[1], one ? 1 : 0); c.style.visibility = 'hidden'; this.el.append(c); }
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, v); g.drawArrays(g.TRIANGLES, 0, 3); if (trial) return;
    if (this.lens) { const n = this.cell(), o = this.lens; if (o.width !== n) o.width = o.height = n; o.getContext('2d').drawImage(v, v.videoWidth - n, 0, n, n, 0, 0, n, n); o.parentNode.classList.add('live'); tether(v.currentTime % this.len); if (window.sense) window.sense((v.currentTime / this.len + 0.17) % 1); }
    if (!this.fed) { this.fed = true; c.style.visibility = ''; this.el.classList.add('live'); }
  }
  run() {
    const v = this.video, n = ++this.turn; if (!v) return; const p = v.play();
    if (p) p.then(() => { this.still = false; }, (e) => { if (e.name !== 'NotAllowedError') return; this.still = true; if (this.fed && !v.currentTime) { this.fed = false; this.canvas.style.visibility = 'hidden'; this.el.classList.remove('live'); } }); // 절전 상태의 휴대폰에서는 재생이 막힐 수 있다. 그때는 정지 그림이 남는다
    const next = () => { if (n !== this.turn) return; this.paint(); wait(); }, wait = v.requestVideoFrameCallback ? () => v.requestVideoFrameCallback(next) : () => requestAnimationFrame(next); wait();
  }
  show(on) { if (on === this.on) return; this.on = on; if (on) { this.prepare(); this.run(); } else { this.turn++; if (this.video) this.video.pause(); } }
}
// 센서 카드: 확대한 원과 팔의 센서를 잇는 선. SPOT은 0.2초마다의 센서 자리(m)다
const SPOT = [[-0.032, 1.26], [-0.025, 1.263], [-0.007, 1.272], [0.019, 1.287], [0.048, 1.31], [0.075, 1.34], [0.096, 1.374], [0.113, 1.406], [0.123, 1.432], [0.131, 1.446], [0.137, 1.448], [0.143, 1.448], [0.149, 1.448], [0.155, 1.448], [0.161, 1.448], [0.166, 1.448], [0.171, 1.448], [0.175, 1.448], [0.179, 1.448], [0.182, 1.448], [0.184, 1.448], [0.185, 1.448], [0.184, 1.435], [0.179, 1.411], [0.167, 1.38], [0.148, 1.346], [0.121, 1.314], [0.09, 1.291], [0.06, 1.274], [0.036, 1.264], [0.023, 1.26], [0.018, 1.26], [0.013, 1.26], [0.008, 1.26], [0.003, 1.26], [-0.002, 1.26], [-0.007, 1.26], [-0.011, 1.26], [-0.016, 1.26], [-0.02, 1.26], [-0.023, 1.26], [-0.026, 1.26], [-0.029, 1.26], [-0.03, 1.26], [-0.031, 1.26]];
let tie = null, tied = 0; const twine = $('.tie path'), knot = $('.tie circle'); // 자리는 창 크기가 바뀔 때만 다시 잰다
function tether(t) {
  tied = t; if (!tie) { const e = $('.c3 .clip'), L = $('.lens'); if (!e.offsetWidth) return; tie = [e.offsetLeft, e.offsetTop, e.offsetWidth, e.offsetHeight, L.offsetLeft, L.offsetTop, L.offsetWidth / 2]; }
  const [l, u, w, h, lx, ly, R] = tie, x = t * 5, i = Math.floor(x), k = x - i, a = SPOT[i % SPOT.length], b = SPOT[(i + 1) % SPOT.length], X = l + (a[0] + (b[0] - a[0]) * k + 0.5) / 1.3 * w, Y = u + (1.86 - a[1] - (b[1] - a[1]) * k) / 1.22 * h, cx = lx + R, cy = ly + R, m = Math.max(9, R * 0.075), d = Math.atan2(Y - cy, X - cx), g = Math.acos(clamp((R - m) / Math.hypot(X - cx, Y - cy), -1, 1));
  const line = (s) => { const c = Math.cos(d + s), e = Math.sin(d + s); return `M${(cx + c * R).toFixed(1)} ${(cy + e * R).toFixed(1)}L${(X + c * m).toFixed(1)} ${(Y + e * m).toFixed(1)}`; };
  twine.setAttribute('d', line(g) + line(-g)); knot.setAttribute('cx', X.toFixed(1)); knot.setAttribute('cy', Y.toFixed(1)); knot.setAttribute('r', m.toFixed(1));
}
tether(0); addEventListener('resize', () => { tie = null; tether(tied); });
const clips = Object.fromEntries($$('.clip').map((e) => [e.dataset.clip, new Clip(e)])), find = (e) => clips[e.dataset.clip];
const all = Object.values(clips), later = all.filter((c) => c.id !== 'front');
// 화면에 가까워지면 받기 시작한다. 재생은 index.html이 보이는 카드를 알려 줄 때만 한다(play.see)
const soon = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { find(e.target).prepare(); soon.unobserve(e.target); } }, { rootMargin: '160% 0px' });
for (const c of later) soon.observe(c.el);
const resume = () => { for (const c of all) if (c.on && c.video && c.video.paused) c.run(); };
addEventListener('touchend', resume, { passive: true }); document.addEventListener('visibilitychange', () => { if (!document.hidden) { resume(); ask(); } });
tall.addEventListener('change', () => { for (const c of all) c.reset(); });

window.play = {
  clips, rest, phase: (id) => clips[id].phase(),
  // 첫 화면. p: 스크롤한 정도, s: 내려온 스캔 화면의 높이, gone: 다 가려짐, close: 확대 장면이 보임
  frame(p, s, gone, close) { last = { p, s, gone }; if (p > 0.12) clips.front.prepare(); clips.front.show(close); if (!gone) ask(); },
  see(list) { for (const c of later) c.show(list.some((e) => e.contains(c.el))); }, // 지금 보이는 구역
};
// 화소가 촘촘한 큰 화면에서는 첫 그림을 더 큰 것으로 바꾼다. 다 받아서 풀어 둔 뒤에 바꾸므로 깜빡이지 않는다
const finer = () => { if (small.matches || thrift) return; for (const e of $$('.bot img[data-big]')) if (e.offsetWidth * devicePixelRatio > e.naturalWidth * 1.08) { const b = new Image(); b.src = e.dataset.big; e.removeAttribute('data-big'); b.decode().then(() => { e.src = b.src; }, () => {}); } };
addEventListener('resize', finer); finer();
// 첫 화면이 다 보인 다음에 묶음을 받고, 쉬는 틈에 영상의 셰이더를 하나씩 미리 만든다
const start = () => { load(); let k = 0; const next = () => { const c = all[k++]; if (c && !calm) idle(() => { c.build(); setTimeout(next, 120); }); }; setTimeout(next, 1200); };
if (thrift) console.info('데이터 절약 모드라서 움직임을 받지 않습니다.'); else if (document.readyState === 'complete') start(); else addEventListener('load', start);
dispatchEvent(new Event('scroll')); ask();
