// 마네킹의 몸: 공개 인체 모형(MakeHuman, CC0)을 불러와 자세를 잡고 표면을 매끈하게 다듬는다.
// 얼굴은 만들지 않는다. 이마, 턱, 뒤통수, 목으로 이어지는 옆선만 남기고 이목구비는 지운다.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';

const DATA = 'https://cdn.jsdelivr.net/gh/makehumancommunity/makehuman@v1.3.0/makehuman/data/';
const V = (x, y, z) => new THREE.Vector3(x, y, z), RAD = Math.PI / 180, I = new THREE.Quaternion(), EAR = 0.85; // EAR: 귀를 남기는 정도
const step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const turn = (axis, deg) => new THREE.Quaternion().setFromAxisAngle(axis, deg * RAD);
const take = async (p) => { const r = await fetch(DATA + p); if (!r.ok) throw new Error(p + ' ' + r.status); return r; };

// 화면 쪽에서 한 번만 받아 두 작업 스레드에 넘긴다 (index.html의 preload 주소와 같아야 한다)
export const files = () => Promise.all(['3dobjs/base.obj', 'rigs/default.mhskel', 'rigs/default_weights.mhw', 'targets/macrodetails/caucasian-male-young.target',
  'targets/macrodetails/universal-male-young-maxmuscle-averageweight.target', 'targets/macrodetails/proportions/male-young-averagemuscle-averageweight-idealproportions.target'].map((p) => take(p).then((r) => r.arrayBuffer())));

export function load(raw, height = 1.8) {
  const [obj, a, b, ...morphs] = raw, skel = JSON.parse(a), skin = JSON.parse(b);
  const P = [], faces = []; let on = false;
  for (const l of obj.split('\n')) {
    if (l[0] === 'v' && l[1] === ' ') { const a = l.split(' '); P.push(+a[1], +a[2], +a[3]); }
    else if (l[0] === 'g') on = l.slice(2).trim() === 'body';
    else if (on && l[0] === 'f') faces.push(l.slice(2).trim().split(' ').map((s) => parseInt(s, 10) - 1));
  }
  [1, 0.85, 0.7].forEach((w, n) => { for (const l of morphs[n].split('\n')) { if (!l || l[0] === '#') continue; const a = l.trim().split(/\s+/), i = a[0] * 3; P[i] += a[1] * w; P[i + 1] += a[2] * w; P[i + 2] += a[3] * w; } });
  // 몸에 쓰는 점만 골라 미터로 바꾸고 발바닥을 0에 둔다
  let lo = 1e9, hi = -1e9; for (const f of faces) for (const i of f) { lo = Math.min(lo, P[i * 3 + 1]); hi = Math.max(hi, P[i * 3 + 1]); }
  const k = height / (hi - lo), mean = (ids) => { const v = V(0, 0, 0); for (const i of ids) v.add(V(P[i * 3], P[i * 3 + 1], P[i * 3 + 2])); return v.multiplyScalar(1 / ids.length); };
  const at = (j) => { const v = mean(skel.joints[j]); v.y -= lo; return v.multiplyScalar(k); };
  const names = Object.keys(skel.bones), bones = {}; for (const n of names) { const b = skel.bones[n]; bones[n] = { parent: b.parent, head: at(b.head), tail: at(b.tail) }; }
  const oz = (bones['upperleg01.L'].head.z + bones['foot.L'].head.z) / 2; for (const n of names) { bones[n].head.z -= oz; bones[n].tail.z -= oz; }
  const order = [], walk = (p) => { for (const n of names) if ((bones[n].parent || null) === p) { order.push(n); walk(n); } }; walk(null);
  const map = new Int32Array(P.length / 3).fill(-1), used = []; for (const f of faces) for (let c = 0; c < f.length; c++) { if (map[f[c]] < 0) { map[f[c]] = used.length; used.push(f[c]); } f[c] = map[f[c]]; }
  const rest = new Float32Array(used.length * 3); used.forEach((i, n) => { rest[n * 3] = P[i * 3] * k; rest[n * 3 + 1] = (P[i * 3 + 1] - lo) * k; rest[n * 3 + 2] = P[i * 3 + 2] * k - oz; });
  const weights = {}; for (const [b, l] of Object.entries(skin.weights)) { const o = []; for (const [i, w] of l) if (map[i] >= 0) o.push(map[i], w); if (o.length) weights[b] = o; }
  return { rest, faces, bones, order, weights };
}

// 자세 잡기. arms: 위팔·아래팔 방향, 손목 돌림, 손가락 굽힘 / legs: 엉덩이·무릎·발 각도
export function pose(m, { arms, legs, neck = 0, sole }) {
  const { bones, order, rest } = m, Q = {}, H = {}, plan = {};
  for (const s of ['L', 'R']) {
    const a = arms[s], dir = (b, c) => bones[c].head.clone().sub(bones[b].head).normalize(), ru = dir('upperarm01.' + s, 'lowerarm01.' + s), rf = dir('lowerarm01.' + s, 'wrist.' + s);
    const tu = a.u.clone().normalize(), tf = a.f.clone().normalize(), swing = new THREE.Quaternion().setFromUnitVectors(ru, tu);
    // 팔꿈치가 굽는 축을 새 방향에 맞춘다
    const n0 = V(0, 0, 0).crossVectors(ru, rf).normalize().applyQuaternion(swing), n1 = V(0, 0, 0).crossVectors(tu, tf).normalize();
    let g = Math.atan2(V(0, 0, 0).crossVectors(n0, n1).dot(tu), n0.dot(n1)) / RAD + (a.roll || 0); if (g > 180) g -= 360; if (g < -180) g += 360;
    const up = turn(tu, g).multiply(swing), fw = new THREE.Quaternion().setFromUnitVectors(rf.clone().applyQuaternion(up), tf).multiply(up);
    plan['clavicle.' + s] = () => I.clone().slerp(swing, 0.08); plan['shoulder01.' + s] = () => I.clone().slerp(swing, 0.35);
    plan['upperarm01.' + s] = () => turn(tu, g * 0.45).multiply(swing); plan['upperarm02.' + s] = () => up;
    const pr = (a.pron || 0) * (s === 'L' ? -1 : 1); // 0: 손바닥이 뒤(아래), 90: 엄지가 앞(위)
    plan['lowerarm01.' + s] = () => turn(tf, pr * 0.2).multiply(fw); plan['lowerarm02.' + s] = () => turn(tf, pr * 0.65).multiply(fw);
    const w = bones['wrist.' + s].head, k2 = bones['finger2-1.' + s].head, k5 = bones['finger5-1.' + s].head, ax = k2.clone().sub(k5).normalize(), out = V(0, 0, 0).crossVectors(k2.clone().sub(w), k5.clone().sub(w)).normalize(), sg = s === 'L' ? 1 : -1;
    plan['wrist.' + s] = () => turn(tf, pr).multiply(fw).multiply(turn(ax, (a.wrist || 0) * -sg)).multiply(turn(out, (a.dev || 0) * sg));
    for (let f = 1; f <= 5; f++) for (let j = 1; j <= 3; j++) {
      const c = a.curl[f - 1], v = (Array.isArray(c) ? c : [c * 0.75, c, c * 0.6])[j - 1];
      if (f === 1) { // 엄지: 뿌리는 검지 쪽으로 모으고, 마디는 손바닥 쪽으로 굽힌다
        const b = bones[`finger1-${j}.${s}`], d = b.tail.clone().sub(b.head).normalize(), hd = k2.clone().sub(w).normalize(), palm = V(0, 0, 0).crossVectors(ax, hd).multiplyScalar(-sg);
        const to = j === 1 ? hd.clone().addScaledVector(palm, 0.55) : ax.clone().multiplyScalar(-0.5).addScaledVector(palm, 0.6).add(hd), t = V(0, 0, 0).crossVectors(d, to).normalize(); plan[`finger1-${j}.${s}`] = (q) => q.multiply(turn(t, v)); }
      else plan[`finger${f}-${j}.${s}`] = (q) => (j === 1 ? q.multiply(turn(out, [0, 0, 7, 1, -5, -12][f] * (a.close ?? 1) * sg)) : q).multiply(turn(ax, v * -sg)); }
    const l = legs[s], X = V(1, 0, 0), Z = V(0, 0, 1), side = turn(Z, l.abd || 0);
    plan['upperleg01.' + s] = plan['upperleg02.' + s] = () => side.clone().multiply(turn(X, -l.hip));
    plan['lowerleg01.' + s] = plan['lowerleg02.' + s] = () => side.clone().multiply(turn(X, l.knee - l.hip));
    plan['foot.' + s] = () => turn(V(0, 1, 0), l.yaw || 0).multiply(turn(X, l.foot || 0));
    if (l.toe) for (let t = 1; t <= 5; t++) plan[`toe${t}-1.${s}`] = (q) => q.multiply(turn(X, l.toe));
  }
  plan.neck02 = plan.head = (q) => q.multiply(turn(V(0, 1, 0), neck / 2));
  for (const n of order) {
    const b = bones[n], p = b.parent; H[n] = p ? b.head.clone().sub(bones[p].head).applyQuaternion(Q[p]).add(H[p]) : b.head.clone();
    const q = p ? Q[p].clone() : I.clone(); Q[n] = plan[n] ? plan[n](q) : q;
  }
  // 밑창에서 가장 낮은 점이 바닥에 닿게 몸 전체를 내린다
  if (sole) { let y = 9; for (const s of ['L', 'R']) for (const p of sole) y = Math.min(y, V(...p).applyQuaternion(turn(V(1, 0, 0), legs[s].foot || 0)).y + H['foot.' + s].y); for (const n of order) H[n].y -= y; }
  const N = rest.length / 3, pos = new Float32Array(rest.length), sum = new Float32Array(N), tag = new Float32Array(N * 3), M = new THREE.Matrix4(), t = V(0, 0, 0);
  for (const [n, l] of Object.entries(m.weights)) {
    M.compose(t.copy(bones[n].head).negate().applyQuaternion(Q[n]).add(H[n]), Q[n], V(1, 1, 1)); const e = M.elements;
    const kind = /arm0|wrist|finger|metac/.test(n) ? 1 : /neck|spine|clav|should|breast|pelvis|root|leg|foot|toe/.test(n) ? (/foot|toe/.test(n) ? 2 : -1) : 0;
    for (let c = 0; c < l.length; c += 2) {
      const i = l[c] * 3, w = l[c + 1], x = rest[i], y = rest[i + 1], z = rest[i + 2];
      pos[i] += w * (e[0] * x + e[4] * y + e[8] * z + e[12]); pos[i + 1] += w * (e[1] * x + e[5] * y + e[9] * z + e[13]); pos[i + 2] += w * (e[2] * x + e[6] * y + e[10] * z + e[14]);
      sum[l[c]] += w; if (kind >= 0) tag[i + kind] += w;
    }
  }
  for (let i = 0; i < N; i++) { const w = sum[i] || 1; for (let c = 0; c < 3; c++) { pos[i * 3 + c] /= w; tag[i * 3 + c] /= w; } }
  const J = (n) => H[n], tail = (n) => bones[n].tail.clone().sub(bones[n].head).applyQuaternion(Q[n]).add(H[n]);
  return finish(subdivide(m.faces, pos, tag), J, tail, Q);
}

// 한 번 잘게 나눠 매끈하게 만든다 (Catmull-Clark)
function subdivide(faces, pos, tag) {
  const N = pos.length / 3, F = faces.length, edges = new Map(), E = [], K = 6, get = (o, i) => { for (let c = 0; c < 3; c++) { o[c] = pos[i * 3 + c]; o[c + 3] = tag[i * 3 + c]; } return o; };
  const src = new Float32Array(N * K), a = new Float32Array(K); for (let i = 0; i < N; i++) src.set(get(a, i), i * K);
  const fp = new Float32Array(F * K), quads = [];
  faces.forEach((f, n) => { for (const i of f) for (let c = 0; c < K; c++) fp[n * K + c] += src[i * K + c] / f.length; });
  const edge = (i, j, n) => { const key = i < j ? i * N + j : j * N + i; let e = edges.get(key); if (e === undefined) { edges.set(key, e = E.length); E.push([i, j, n, -1]); } else E[e][3] = n; return e; };
  const fe = faces.map((f, n) => f.map((i, c) => edge(i, f[(c + 1) % f.length], n)));
  const T = N + E.length + F, out = new Float32Array(T * K), sf = new Float32Array(N * K), se = new Float32Array(N * K), nf = new Uint8Array(N), ne = new Uint8Array(N), rim = new Uint8Array(N);
  faces.forEach((f, n) => { for (const i of f) { nf[i]++; for (let c = 0; c < K; c++) sf[i * K + c] += fp[n * K + c]; } });
  E.forEach(([i, j, p, q], n) => { if (q < 0) rim[i] = rim[j] = 1; for (let c = 0; c < K; c++) { const m = (src[i * K + c] + src[j * K + c]) / 2; se[i * K + c] += m; se[j * K + c] += m; out[(N + n) * K + c] = q < 0 ? m : m / 2 + (fp[p * K + c] + fp[q * K + c]) / 4; } ne[i]++; ne[j]++; });
  for (let i = 0; i < N; i++) for (let c = 0; c < K; c++) { const n = nf[i], s = src[i * K + c]; out[i * K + c] = rim[i] || !n ? s : (sf[i * K + c] / n + 2 * se[i * K + c] / ne[i] + (n - 3) * s) / n; }
  out.set(fp, (N + E.length) * K);
  faces.forEach((f, n) => f.forEach((i, c) => quads.push(i, N + fe[n][c], N + E.length + n, N + fe[n][(c + f.length - 1) % f.length])));
  const P = new Float32Array(T * 3), G = new Float32Array(T * 3); for (let i = 0; i < T; i++) for (let c = 0; c < 3; c++) { P[i * 3 + c] = out[i * K + c]; G[i * 3 + c] = out[i * K + 3 + c]; }
  return { P, G, quads };
}

// 격자 한 줄에서, 이웃 칸이 찾은 가장 가까운 점이 나에게도 더 가까운지 본다. 가장 많이 도는 계산이라 풀어서 쓴다. far: 이보다 먼 칸은 건너뛴다(거리의 제곱)
function sweep(P, id, D, nx, nl, row, g, x0, y, z, h, far) {
  const a = -g, b = -g * nx, c = -g * nl, f3 = a + b, f4 = b - a, f5 = b + c, f6 = c - b, end = g > 0 ? nx - 1 : 0;
  for (let i = g > 0 ? 1 : nx - 2; i !== end; i += g) {
    const o = row + i, old = id[o]; let d = D[o], v = old; if (d > far) continue;
    const x = x0 + i * h; let n = id[o + a], q = 0, X = 0, Y = 0, Z = 0, r = 0;
    if (n >= 0 && n !== v) { q = n * 3; X = x - P[q]; Y = y - P[q + 1]; Z = z - P[q + 2]; r = X * X + Y * Y + Z * Z; if (r < d) { d = r; v = n; } }
    n = id[o + b]; if (n >= 0 && n !== v) { q = n * 3; X = x - P[q]; Y = y - P[q + 1]; Z = z - P[q + 2]; r = X * X + Y * Y + Z * Z; if (r < d) { d = r; v = n; } }
    n = id[o + c]; if (n >= 0 && n !== v) { q = n * 3; X = x - P[q]; Y = y - P[q + 1]; Z = z - P[q + 2]; r = X * X + Y * Y + Z * Z; if (r < d) { d = r; v = n; } }
    n = id[o + f3]; if (n >= 0 && n !== v) { q = n * 3; X = x - P[q]; Y = y - P[q + 1]; Z = z - P[q + 2]; r = X * X + Y * Y + Z * Z; if (r < d) { d = r; v = n; } }
    n = id[o + f4]; if (n >= 0 && n !== v) { q = n * 3; X = x - P[q]; Y = y - P[q + 1]; Z = z - P[q + 2]; r = X * X + Y * Y + Z * Z; if (r < d) { d = r; v = n; } }
    n = id[o + f5]; if (n >= 0 && n !== v) { q = n * 3; X = x - P[q]; Y = y - P[q + 1]; Z = z - P[q + 2]; r = X * X + Y * Y + Z * Z; if (r < d) { d = r; v = n; } }
    n = id[o + f6]; if (n >= 0 && n !== v) { q = n * 3; X = x - P[q]; Y = y - P[q + 1]; Z = z - P[q + 2]; r = X * X + Y * Y + Z * Z; if (r < d) { d = r; v = n; } }
    if (v !== old) { id[o] = v; D[o] = d; }
  }
}

function finish({ P, G, quads }, J, tail, Q) {
  const T = P.length / 3, idx = [], N = new Float32Array(P.length), n = V(0, 0, 0), a = V(0, 0, 0), b = V(0, 0, 0);
  for (let i = 0; i < quads.length; i += 4) idx.push(quads[i], quads[i + 1], quads[i + 2], quads[i], quads[i + 2], quads[i + 3]);
  // 가슴 앞면은 마네킹처럼 밋밋하게 다듬는다
  {
    const ys = J('upperarm01.L').y, zs = J('upperarm01.L').z, g = 0.008, nx = 56, ny = 66, A = new Float32Array(nx * ny), B = new Float32Array(nx * ny), list = [];
    for (let i = 0; i < T; i++) { const x = P[i * 3], y = P[i * 3 + 1] - ys, z = P[i * 3 + 2] - zs; if (z < 0.02 || G[i * 3 + 1] > 0.3 || Math.abs(x) > 0.2 || y < -0.42 || y > 0.08) continue; const u = Math.round(x / g + nx / 2), v = Math.round((y + 0.44) / g); A[u + nx * v] += z; B[u + nx * v]++; list.push(i); }
    for (let q = 0; q < A.length; q++) if (B[q]) { A[q] /= B[q]; B[q] = 1; }
    const R = 7, blur = (X, d) => { const Y = new Float32Array(X.length); for (let v = 0; v < ny; v++) for (let u = 0; u < nx; u++) { let r = 0; for (let o = -R; o <= R; o++) { const q = d === 1 ? u + o : v + o; if (q >= 0 && q < (d === 1 ? nx : ny)) r += Math.exp(-o * o / 11) * X[u + nx * v + o * d]; } Y[u + nx * v] = r; } return Y; };
    const a2 = blur(blur(A, 1), nx), b2 = blur(blur(B, 1), nx), at = (u, v) => a2[u + nx * v] / (b2[u + nx * v] || 1);
    for (const i of list) { const x = P[i * 3], y = P[i * 3 + 1] - ys, u = x / g + nx / 2, v = (y + 0.44) / g, i0 = u | 0, j0 = v | 0, p = u - i0, q = v - j0, z = (at(i0, j0) * (1 - p) + at(i0 + 1, j0) * p) * (1 - q) + (at(i0, j0 + 1) * (1 - p) + at(i0 + 1, j0 + 1) * p) * q; P[i * 3 + 2] += (z + zs - P[i * 3 + 2]) * step(0.17, 0.13, Math.abs(x)) * step(-0.36, -0.24, y) * step(0.04, -0.03, y) * step(0.02, 0.05, P[i * 3 + 2] - zs) * step(0.3, 0.04, G[i * 3 + 1]); }
  }
  // 머리: 가운데에서 바깥까지의 거리를 방향별로 재고 넓게 평균 내어, 옆선은 남기고 눈, 코, 입은 지운다
  const hs = new Float32Array(T), hn = new Float32Array(T * 3);
  {
    const c = J('head').clone().add(V(0, 0.046, 0.016)), A = 64, B = 32, far = new Float32Array(A * B), near = new Float32Array(A * B).fill(9), list = [];
    for (let i = 0; i < T; i++) {
      if (G[i * 3] < 0.3) continue; const x = P[i * 3] - c.x, y = P[i * 3 + 1] - c.y, z = P[i * 3 + 2] - c.z, r = Math.hypot(x, y, z) || 1e-6;
      const q = Math.min(A - 1, (Math.atan2(x, z) / Math.PI + 1) / 2 * A | 0) + A * Math.min(B - 1, (Math.asin(y / r) / Math.PI + 0.5) * B | 0); far[q] = Math.max(far[q], r); near[q] = Math.min(near[q], r); list.push(i, x / r, y / r, z / r, r);
    }
    const S = []; for (let q = 0; q < A * B; q++) if (far[q]) { const o = ((q % A + 0.5) / A * 2 - 1) * Math.PI, l = ((q / A | 0) + 0.5) / B * Math.PI - Math.PI / 2, x = Math.sin(o) * Math.cos(l); S.push(x, Math.sin(l), Math.cos(o) * Math.cos(l), Math.abs(x) > 0.72 ? near[q] : far[q], Math.cos(l)); }
    for (let m = 0; m < list.length; m += 5) {
      const i = list[m], x = list[m + 1], y = list[m + 2], z = list[m + 3], r = list[m + 4], K = 42 + 110 * step(-0.5, -0.7, y) * step(-0.1, 0.25, z); let w = 0, // 턱선은 덜 뭉갠다
 wr = 0, ax = 0, ay = 0, az = 0, bx = 0, by = 0, bz = 0;
      for (let q = 0; q < S.length; q += 5) { const e = S[q] * x + S[q + 1] * y + S[q + 2] * z; if (e < 0.84) continue; const g = S[q + 4] * Math.exp(K * (e - 1)), h = g * S[q + 3]; w += g; wr += h; ax += h * S[q]; ay += h * S[q + 1]; az += h * S[q + 2]; bx += g * S[q]; by += g * S[q + 1]; bz += g * S[q + 2]; }
      const R = wr / w, k = K / w; a.set((ax - R * bx) * k, (ay - R * by) * k, (az - R * bz) * k); n.set(x, y, z); a.addScaledVector(n, -a.dot(n)); n.addScaledVector(a, -1 / R).normalize();
      const s = step(0.3, 0.92, G[i * 3]) * (1 - EAR * step(0.74, 0.86, Math.abs(x)) * step(0.002, 0.009, r - R)), d = (R - r) * s;
      P[i * 3] += x * d; P[i * 3 + 1] += y * d; P[i * 3 + 2] += z * d; hs[i] = s; hn[i * 3] = n.x; hn[i * 3 + 1] = n.y; hn[i * 3 + 2] = n.z;
    }
  }
  for (let i = 0; i < idx.length; i += 3) {
    const [p, q, r] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3]; a.set(P[q] - P[p], P[q + 1] - P[p + 1], P[q + 2] - P[p + 2]); b.set(P[r] - P[p], P[r + 1] - P[p + 1], P[r + 2] - P[p + 2]); n.crossVectors(a, b);
    for (const o of [p, q, r]) { N[o] += n.x; N[o + 1] += n.y; N[o + 2] += n.z; }
  }
  for (let i = 0; i < T; i++) {
    const o = i * 3; n.set(N[o], N[o + 1], N[o + 2]).normalize();
    if (hs[i] > 0.4) n.lerp(a.set(hn[o], hn[o + 1], hn[o + 2]), step(0.4, 0.97, hs[i])).normalize();
    N[o] = n.x; N[o + 1] = n.y; N[o + 2] = n.z;
  }
  return { P, N, G, idx, J, tail, Q,
    // 필요한 부분만 골라 화면용 도형으로 만든다
    geo(keep) {
      const map = new Int32Array(T).fill(-1), pos = [], nor = [], ix = [], ok = new Int8Array(T).fill(-1), test = (i) => ok[i] >= 0 ? ok[i] : ok[i] = keep(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], G, i * 3) ? 1 : 0;
      for (let i = 0; i < idx.length; i += 3) { if (!(test(idx[i]) || test(idx[i + 1]) || test(idx[i + 2]))) continue; for (let q = 0; q < 3; q++) { const v = idx[i + q]; if (map[v] < 0) { map[v] = pos.length / 3; pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); nor.push(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]); } ix.push(map[v]); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(ix); return g;
    },
    // 표면까지의 거리를 격자에 적어 둔다 (옷과 끈이 몸을 따라가게 하는 데 쓴다)
    field(use = () => true, h = 0.01) {
      const mn = V(9, 9, 9), mx = V(-9, -9, -9), pick = []; for (let i = 0; i < T; i++) if (use(G, i * 3)) { pick.push(i); a.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); mn.min(a); mx.max(a); }
      mn.addScalar(-0.09); mx.addScalar(0.09); const nx = Math.ceil((mx.x - mn.x) / h) + 1, ny = Math.ceil((mx.y - mn.y) / h) + 1, nz = Math.ceil((mx.z - mn.z) / h) + 1, S = nx * ny * nz, id = new Int32Array(S).fill(-1), D = new Float32Array(S).fill(1e9);
      const tryAt = (o, x, y, z, v) => { const q = v * 3, X = x - P[q], Y = y - P[q + 1], Z = z - P[q + 2], r = X * X + Y * Y + Z * Z; if (r < D[o]) { D[o] = r; id[o] = v; } };
      for (const v of pick) { const i = (P[v * 3] - mn.x) / h | 0, j = (P[v * 3 + 1] - mn.y) / h | 0, k = (P[v * 3 + 2] - mn.z) / h | 0; for (let q = 0; q < 8; q++) { const I1 = i + (q & 1), J1 = j + (q >> 1 & 1), K1 = k + (q >> 2); tryAt(I1 + nx * (J1 + ny * K1), mn.x + I1 * h, mn.y + J1 * h, mn.z + K1 * h, v); } }
      for (let pass = 0; pass < 4; pass++) { const g = pass % 2 ? -1 : 1; for (let kk = 1; kk < nz - 1; kk++) { const k = g > 0 ? kk : nz - 1 - kk; for (let jj = 1; jj < ny - 1; jj++) { const j = g > 0 ? jj : ny - 1 - jj; sweep(P, id, D, nx, nx * ny, nx * (j + ny * k), g, mn.x, mn.y + j * h, mn.z + k * h, h, pass > 1 ? 0.0036 : 2e9); } } }
      const val = new Float32Array(S); for (let k = 0, o = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, o++) { const v = id[o] * 3; if (v < 0) { val[o] = 0.09; continue; } const r = Math.sqrt(D[o]), p = (mn.x + i * h - P[v]) * N[v] + (mn.y + j * h - P[v + 1]) * N[v + 1] + (mn.z + k * h - P[v + 2]) * N[v + 2], w = step(0.012, 0.024, r); val[o] = p + (Math.sign(p) * r - p) * w; }
      const f = (x, y, z) => {
        let u = (x - mn.x) / h, v = (y - mn.y) / h, w = (z - mn.z) / h, far = 0; const U = Math.max(1, Math.min(nx - 2.001, u)), W = Math.max(1, Math.min(nz - 2.001, w)), Y = Math.max(1, Math.min(ny - 2.001, v));
        if (U !== u || W !== w || Y !== v) far = Math.hypot(U - u, W - w, Y - v) * h; u = U; v = Y; w = W;
        const i = u | 0, j = v | 0, k = w | 0, q = i + nx * (j + ny * k), l = nx * ny; u -= i; v -= j; w -= k;
        const A = val[q] + (val[q + 1] - val[q]) * u, B = val[q + nx] + (val[q + nx + 1] - val[q + nx]) * u, C = val[q + l] + (val[q + l + 1] - val[q + l]) * u, E = val[q + l + nx] + (val[q + l + nx + 1] - val[q + l + nx]) * u, M = A + (B - A) * v; return M + (C + (E - C) * v - M) * w + far;
      };
      f.e = 0.007; return f;
    } };
}
