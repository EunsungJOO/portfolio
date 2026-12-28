// 미리 그려 둔 그림과 영상을 화면에 띄운다. 3D 계산은 하지 않는다
// 첫 화면: 돌아가는 모형을 한 장씩 그려 둔 묶음(media/hero-*.bin)을 스크롤에 맞춰 넘긴다
// 아래 화면: 색(위 절반)과 투명도(아래 절반)를 함께 담은 영상(media/*.mp4)을 투명한 바탕으로 보여 준다
await window.first; // 첫 화면이 보인 뒤에 시작한다(index.html)
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches, thrift = !!(navigator.connection && navigator.connection.saveData);
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), RAD = Math.PI / 180;
const media = (n) => new URL('media/' + n, import.meta.url).href;

/* ---------- 첫 화면 ---------- */
const stage = $('.stage'), bots = $('.bots'), canvas = $('#gl'), pen = canvas.getContext('2d'), pics = { a: $('.bot.a'), b: $('.bot.b') }, deck = $('.deck');
const STEPS = 64, RANGE = [[0, 42], [10, STEPS]]; // 밝은 그림과 스캔 그림이 있는 자리
const small = matchMedia('(max-width:900px)');
let frames = new Map(), box = null, ppm = 1, budget = 0, held = 0, jobs = 0; // held: 풀어 둔 그림의 점 수
let last = { p: 0, s: 0, gone: false }, cur = 0, way = 1, queued = false, then = 0, W = 0, H = 0, ratio = 1, seat = {}, mx = 0, tx = 0;

// 묶음을 받는 대로 앞에서부터 쓴다. 성긴 순서로 들어 있어 조금만 받아도 전체 움직임이 보인다
async function receive() {
  const kind = small.matches ? 'n' : 'w', res = await fetch(media(`hero-${kind}.bin`), { priority: 'low' }); if (!res.ok) throw new Error(res.status);
  budget = kind === 'n' ? 26e6 : 52e6; let head = null, at = 0, k = 0, parts = [], size = 0;
  // 앞의 n바이트를 떼어 낸다
  const take = (n) => { const out = new Uint8Array(n); let o = 0; while (o < n) { const c = parts[0], m = Math.min(c.length, n - o); out.set(c.subarray(0, m), o); o += m; if (m === c.length) parts.shift(); else parts[0] = c.subarray(m); } size -= n; return out; };
  const feed = () => {
    if (!head) { if (!at) { if (size < 4) return; at = new DataView(take(4).buffer).getUint32(0, true); } if (size < at) return; head = JSON.parse(new TextDecoder().decode(take(at))); box = head.box; ppm = head.ppm; }
    while (k < head.list.length && size >= head.list[k][5]) { const [id, x, y, w, h, n] = head.list[k++]; frames.set(id, { x, y, w, h, blob: new Blob([take(n)], { type: 'image/webp' }), bmp: null, busy: false }); }
    ask();
  };
  if (!res.body) { const b = new Uint8Array(await res.arrayBuffer()); parts.push(b); size = b.length; return feed(); }
  for (const r = res.body.getReader(); ;) { const { done, value } = await r.read(); if (done) return; parts.push(value); size += value.length; feed(); }
}
const key = (who, dark, i) => who + dark + i;
function open(f) {
  f.busy = true; jobs++;
  createImageBitmap(f.blob).then((b) => { f.bmp = b; held += b.width * b.height; trim(); }, () => { f.blob = null; }).finally(() => { f.busy = false; jobs--; ask(); });
}
// 많이 풀어 두면 메모리를 많이 쓰므로, 지금 자리에서 먼 그림부터 닫는다
function trim() {
  if (held <= budget) return; const L = []; for (const [id, f] of frames) if (f.bmp) L.push([Math.abs(+id.slice(2) - cur * STEPS), f]); L.sort((a, b) => b[0] - a[0]);
  for (const [d, f] of L) { if (held <= budget * 0.85 || d < 3) break; held -= f.bmp.width * f.bmp.height; f.bmp.close(); f.bmp = null; }
}
// 곧 쓸 그림을 미리 푼다. 가는 쪽을 먼저 푼다
function ahead(x, dark) {
  const [a, b] = RANGE[dark], i = Math.round(clamp(x, a, b)); for (let d = 0; d < 9 && jobs < 6; d++) for (const j of d ? [i + d * way, i - d * way] : [i]) for (const who of ['b', 'a']) { if (jobs >= 6 || (d > 4 && j === i - d * way)) continue; const f = frames.get(key(who, dark, j)); if (f && f.blob && !f.bmp && !f.busy) open(f); }
}
// i에 가장 가까운, 풀려 있는 그림
function nearest(who, dark, i) { const [a, b] = RANGE[dark]; i = clamp(i, a, b); for (let d = 0; d <= STEPS; d++) for (const j of d ? [i - d, i + d] : [i]) { if (j < a || j > b) continue; const f = frames.get(key(who, dark, j)); if (f && f.bmp) return [f, d]; } return null; }

// 크기와 자리는 CSS가 정한 그림(img)의 자리를 그대로 따른다
function size() {
  const w = stage.clientWidth, h = stage.clientHeight, r = Math.min(devicePixelRatio || 1, 2, Math.sqrt(5e6 / (w * h || 1))); if (!w || !h) return false;
  for (const k of ['a', 'b']) { const e = pics[k]; seat[k] = [e.offsetLeft, e.offsetTop, e.offsetWidth]; }
  if (w === W && h === H && r === ratio) return true; W = w; H = h; ratio = r; canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); return true;
}
function robot(who, dark, x, z) {
  const [a, b] = RANGE[dark], i = clamp(x, a, b), i0 = Math.floor(i), t = i - i0, one = nearest(who, dark, t > 0.5 ? i0 + 1 : i0); if (!one) return false;
  const [l, top, w] = seat[who], k = w / ((box[1] - box[0]) * ppm), put = (f) => pen.drawImage(f.bmp, l + f.x * k, top + f.y * k, f.w * k, f.h * k), two = one[1] === 0 && t > 0.02 && t < 0.98 && frames.get(key(who, dark, t > 0.5 ? i0 : i0 + 1));
  void z; put(one[0]); if (two && two.bmp) { pen.globalAlpha = clamp((t > 0.5 ? 1 - t : t) * 1.0); put(two); pen.globalAlpha = 1; } return true; // 두 장 사이를 살짝 섞어 부드럽게 넘긴다
}
const px = () => seat.a[2] / 2.05; // 화면에서 1미터의 크기
function draw(now) {
  queued = false; if (last.gone || !size()) return; const dt = Math.min(64, now - then || 16); then = now;
  const r = Math.min(1, last.p / 0.64), goal = Math.round(r * STEPS) / STEPS, gap = goal - cur; if (gap) way = gap > 0 ? 1 : -1;
  cur = calm || Math.abs(gap) < 0.002 ? goal : cur + gap * (1 - Math.exp(-dt / 70)); mx += (tx - mx) * (1 - Math.exp(-dt / 160)); if (Math.abs(tx - mx) < 0.003) mx = tx;
  bots.style.transform = mx ? `translate3d(${(mx * 9).toFixed(2)}px,0,0)` : '';
  const cut = Math.round(H * last.s), x = cur * STEPS, z = 1 + 0.045 * Math.min(1, last.p / 0.52), M = px(), g = seat.a[1] + 1.95 * M; let busy = cur !== goal || mx !== tx;
  deck.style.transform = `scale(${z.toFixed(4)})`; deck.style.transformOrigin = `50% ${g}px`;
  // 맨 위에서는 처음 받은 그림(img)을 그대로 둔다. 화질이 가장 좋고 기다릴 것이 없다
  const rest = x === 0 && cut === 0 && z < 1.0005; if (!rest && box) { if (cut < H) ahead(x, 0); if (cut > 0 || last.p > 0.04) ahead(x, 1); } else if (box) ahead(1, 0);
  let ok = !rest && !!box; if (ok) {
    pen.setTransform(ratio, 0, 0, ratio, 0, 0); pen.clearRect(0, 0, W, H); pen.imageSmoothingQuality = 'medium'; pen.translate(W / 2, g); pen.scale(z, z); pen.translate(-W / 2, -g);
    const part = (y0, y1, dark) => {
      pen.save(); pen.beginPath(); const inv = (y) => (y - g) / z + g; pen.rect(-W, inv(y0), W * 3, inv(y1) - inv(y0)); pen.clip(); let full = true; for (const who of ['b', 'a']) if (!robot(who, dark, x, z)) { if (dark) { robot(who, 0, x, z); full = false; } else ok = false; }
      if (dark) { pen.globalCompositeOperation = 'source-atop'; if (!full) { pen.fillStyle = 'rgba(16,7,8,.82)'; pen.fillRect(0, -H, W, H * 3); } sweep(now, M, g, inv(y1), cut < H); pen.globalCompositeOperation = 'source-over'; } pen.restore();
    };
    if (cut < H) part(cut, H, 0); if (cut > 0) { part(0, cut, 1); if (!calm) busy = true; }
  }
  bots.classList.toggle('live', ok); label(M, g, z); if (busy) ask();
}
// 스캔 빛: 모형 위로 붉은 띠가 천천히 올라가고, 스캔 선이 지나는 자리가 빛난다
function sweep(now, M, g, edge, on) {
  const t = calm ? 2 : now / 1000, y = g - (t * 0.32 % 2.6 - 0.3) * M, b = pen.createLinearGradient(0, y - 0.09 * M, 0, y + 0.42 * M); for (const [k, a] of [[0, 0], [0.12, 0.14], [0.176, 0.5], [0.24, 0.2], [0.45, 0.08], [1, 0]]) b.addColorStop(k, `rgba(255,72,48,${a})`); pen.fillStyle = b; pen.fillRect(0, y - 0.09 * M, W, 0.51 * M);
  if (on) { const l = pen.createLinearGradient(0, edge - 46, 0, edge); l.addColorStop(0, 'rgba(255,60,44,0)'); l.addColorStop(1, 'rgba(255,60,44,.75)'); pen.fillStyle = l; pen.fillRect(0, edge - 46, W, 46); }
}
// 스캔 화면의 부품 이름: 모형이 도는 대로 따라다닌다. 값은 부품의 자리(m)
const NOTE = { motor: [0.3573, 1.4179, -0.0034], fmg: [0.2386, 1.2889, -0.0493], pack: [-0.0977, 1.0117, -0.178], sma: [-0.1809, 0.561, -0.1028] }, notes = $$('.note');
function label(M, g, z) {
  if (last.p < 0.3 || last.p > 0.7) return;
  for (const e of notes) {
    const b = e.dataset.of === 'b', [x, y, d] = NOTE[e.dataset.at], a = (b ? -56 - 104 * cur : 122 + 72 * cur) * RAD, X = x * Math.cos(a) + d * Math.sin(a), Z = d * Math.cos(a) - x * Math.sin(a), at = b ? -0.475 : 0.347, k = 8.785 / (8.785 - Z), [l, , w] = seat[b ? 'b' : 'a'];
    const sx = l + w * 0.75 / 2.05 + ((at + 0.07 + X) * k - at - 0.07) * M, sy = g - (1.37 + (y - 1.37) * k) * M; e.style.transform = `translate(${((sx - W / 2) * z + W / 2).toFixed(1)}px,${((sy - g) * z + g).toFixed(1)}px)`;
  }
}
function ask() { if (!queued) { queued = true; requestAnimationFrame(draw); } }
if (!calm && matchMedia('(hover:hover)').matches) addEventListener('pointermove', (e) => { tx = e.clientX / innerWidth * 2 - 1; if (!last.gone) ask(); }, { passive: true });
addEventListener('resize', ask);
// 창의 크기가 휴대폰과 PC 사이를 넘어가면 맞는 묶음을 다시 받는다
let wave = 0; const load = () => { const n = ++wave; for (const f of frames.values()) if (f.bmp) f.bmp.close(); frames = new Map(); box = null; held = 0; receive().catch((e) => { if (n === wave) console.warn('첫 화면의 움직임을 받지 못했습니다.', e); }); };
small.addEventListener('change', load);

/* ---------- 아래 화면의 영상 ---------- */
const VS = 'attribute vec2 p;varying vec2 u;void main(){u=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';
// 위 절반은 색(어두운 천의 결을 지키려고 밝혀 둔 것을 1.3제곱으로 되돌린다), 아래 절반은 투명도
const FS = 'precision highp float;varying vec2 u;uniform sampler2D t;uniform vec2 s;uniform float one;void main(){if(one>.5){float a=clamp((texture2D(t,u).r-.02)/.96,0.,1.);gl_FragColor=vec4(a);return;}float y=clamp(u.y,s.y,1.-s.y)*.5,x=u.x*s.x;float a=clamp((texture2D(t,vec2(x,y+.5)).r-.012)/.976,0.,1.);vec3 c=pow(texture2D(t,vec2(x,y)).rgb,vec3(1.3));gl_FragColor=vec4(min(c,vec3(a)),a);}';
const tall = matchMedia('(max-width:900px) and (orientation:portrait)'); // index.html의 <source>와 같은 조건
class Clip {
  constructor(el) { this.el = el; this.id = el.dataset.clip; this.on = this.fed = this.still = false; this.video = null; this.turn = 0; this.lens = this.id === 'sensor' ? $('.lens canvas') : null; this.measure(); }
  measure() { this.len = +(tall.matches && this.el.dataset.slow || this.el.dataset.len); }
  // 한 바퀴 중 어디인지(0~1). 영상을 기다리는 동안은 처음에 머물고, 재생할 수 없으면 시계로 대신한다
  phase() { const v = this.video; if (this.fed && !this.still) return v.currentTime / this.len % 1; if (!this.still && !thrift) return 0; if (!this.t0) this.t0 = performance.now(); return (performance.now() - this.t0) / 1000 / this.len % 1; }
  prepare() {
    if (this.video || calm || thrift) return; const v = this.video = document.createElement('video');
    v.muted = v.defaultMuted = v.loop = v.playsInline = true; v.setAttribute('muted', ''); v.setAttribute('playsinline', ''); v.preload = 'auto'; v.tabIndex = -1; v.setAttribute('aria-hidden', 'true'); v.disableRemotePlayback = true; v.className = 'src'; v.src = media(`${this.id}-${tall.matches ? 'n' : 'w'}.mp4`);
    v.addEventListener('error', () => { this.still = true; }); this.el.append(v);
  }
  // 휴대폰을 돌려서 맞는 영상이 바뀌면 처음부터 다시 받는다
  reset() { this.measure(); const had = this.video; this.turn++; this.fed = this.still = false; this.el.classList.remove('live'); if (this.lens) this.lens.parentNode.classList.remove('live'); if (had) { had.removeAttribute('src'); had.load(); had.remove(); } if (this.canvas) this.canvas.remove(); this.video = this.canvas = this.g = null; if (this.on) { this.prepare(); this.run(); } else if (had) soon.observe(this.el); }
  shader() {
    const c = this.canvas = document.createElement('canvas'), v = this.video, one = this.id === 'line', body = this.id === 'sensor' ? v.videoWidth - this.cell() : v.videoWidth; c.width = body; c.height = one ? v.videoHeight : v.videoHeight / 2;
    const g = this.g = c.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' }); if (!g) return false;
    const P = g.createProgram(); for (const [k, s] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, FS]]) { const o = g.createShader(k); g.shaderSource(o, s); g.compileShader(o); g.attachShader(P, o); } g.bindAttribLocation(P, 0, 'p'); g.linkProgram(P); g.useProgram(P);
    g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
    g.bindTexture(g.TEXTURE_2D, g.createTexture()); for (const [k, x] of [[g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE], [g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR]]) g.texParameteri(g.TEXTURE_2D, k, x);
    g.uniform2f(g.getUniformLocation(P, 's'), body / v.videoWidth, 1 / v.videoHeight); g.uniform1f(g.getUniformLocation(P, 'one'), one ? 1 : 0); g.viewport(0, 0, c.width, c.height);
    c.addEventListener('webglcontextlost', () => { if (this.canvas !== c) return; this.g = this.canvas = null; this.fed = false; this.el.classList.remove('live'); c.remove(); }); this.el.append(c); return true; // 다음 장에서 다시 만든다
  }
  cell() { return this.video.videoWidth > 1300 ? 560 : 380; } // 센서 영상의 오른쪽 위에 붙여 둔 단면 그림의 크기
  paint() {
    const v = this.video; if (!v || v.readyState < 2) return; if (!this.g && (this.dead || !this.shader())) { this.dead = true; return; }
    const g = this.g; g.texImage2D(g.TEXTURE_2D, 0, g.RGB, g.RGB, g.UNSIGNED_BYTE, v); g.drawArrays(g.TRIANGLES, 0, 3);
    if (this.lens) { const n = this.cell(), c = this.lens; if (c.width !== n) c.width = c.height = n; c.getContext('2d').drawImage(v, v.videoWidth - n, 0, n, n, 0, 0, n, n); c.parentNode.classList.add('live'); tether(v.currentTime % this.len); if (window.sense) window.sense((v.currentTime / this.len + 0.17) % 1); }
    if (!this.fed) { this.fed = true; this.el.classList.add('live'); }
  }
  run() {
    const v = this.video, n = ++this.turn; if (!v) return; const p = v.play();
    if (p) p.then(() => { this.still = false; }, (e) => { if (e.name === 'NotAllowedError') this.still = true; }); // 절전 상태의 휴대폰에서는 재생이 막힐 수 있다. 그때는 정지 그림이 남는다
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
const soon = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { find(e.target).prepare(); soon.unobserve(e.target); } }, { rootMargin: '130% 0px' });
for (const c of later) soon.observe(c.el);
const resume = () => { for (const c of all) if (c.on && c.video && c.video.paused) c.run(); };
addEventListener('touchend', resume, { passive: true }); document.addEventListener('visibilitychange', () => { if (!document.hidden) { resume(); ask(); } });
tall.addEventListener('change', () => { for (const c of all) c.reset(); });

window.play = {
  clips, phase: (id) => clips[id].phase(),
  // 첫 화면. p: 스크롤한 정도, s: 내려온 스캔 화면의 높이, gone: 다 가려짐, close: 확대 장면이 보임
  frame(p, s, gone, close) { last = { p, s, gone }; if (p > 0.3) clips.front.prepare(); clips.front.show(close); if (!gone) ask(); },
  see(list) { for (const c of later) c.show(list.some((e) => e.contains(c.el))); }, // 지금 보이는 구역
};
// 화소가 촘촘한 큰 화면에서는 첫 그림을 더 큰 것으로 바꾼다. 다 받아서 풀어 둔 뒤에 바꾸므로 깜빡이지 않는다
const finer = () => { if (small.matches || thrift) return; for (const e of $$('.bot img[data-big]')) if (e.offsetWidth * devicePixelRatio > e.naturalWidth * 1.08) { const b = new Image(); b.src = e.dataset.big; e.removeAttribute('data-big'); b.decode().then(() => { e.src = b.src; }, () => {}); } };
addEventListener('resize', finer); finer();
// 첫 화면이 다 보인 다음에 묶음을 받는다
if (thrift) console.info('데이터 절약 모드라서 움직임을 받지 않습니다.'); else if (document.readyState === 'complete') load(); else addEventListener('load', load);
dispatchEvent(new Event('scroll')); ask();
