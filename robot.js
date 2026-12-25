// 첫 화면의 3D 모형: 상지 외골격(B)과 발목 보조 소프트 웨어러블 로봇(A)
// 몸은 body.js가 공개 인체 모형으로 만들고, 옷과 로봇 부품은 여기서 코드로 만들어 three.js로 스튜디오 조명을 입힌다.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';
import { files, load, pose } from './body.js';

// 이 파일은 화면과 작업 스레드 두 곳에서 돈다. 작업 스레드(WORK)는 모형 하나를 계산해 넘기기만 한다
const WORK = typeof document === 'undefined';
const canvas = WORK ? null : document.querySelector('#gl');
const root = WORK ? null : document.documentElement;
const small = WORK ? self.location.search.includes('small=1') : Math.min(innerWidth, innerHeight) < 600;
const calm = !WORK && matchMedia('(prefers-reduced-motion:reduce)').matches;
const tick = () => WORK ? null : new Promise((r) => setTimeout(r, 0));
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const RAD = Math.PI / 180;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));

/* ---------- 1. 거리 함수: 옷, 신발, 커프의 모양 ---------- */
// 굵기가 변하는 막대
function rc(a, b, r1, r2, k = 0.02) {
  const bx = b.x - a.x, by = b.y - a.y, bz = b.z - a.z, l2 = bx * bx + by * by + bz * bz, rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  return { k, f(x, y, z) {
    const px = x - a.x, py = y - a.y, pz = z - a.z, t = px * bx + py * by + pz * bz, u = t - l2;
    const qx = px * l2 - bx * t, qy = py * l2 - by * t, qz = pz * l2 - bz * t;
    const x2 = qx * qx + qy * qy + qz * qz, y2 = t * t * l2, z2 = u * u * l2, s = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(u) * a2 * z2 > s) return Math.sqrt(x2 + z2) * il2 - r2;
    if (Math.sign(t) * a2 * y2 < s) return Math.sqrt(x2 + y2) * il2 - r1;
    return (Math.sqrt(x2 * a2 * il2) + t * rr) * il2 - r1;
  } };
}
// 타원체
function el(c, rx, ry, rz, k = 0.03) {
  return { k, f(x, y, z) {
    const a = (x - c.x) / rx, b = (y - c.y) / ry, d = (z - c.z) / rz, k0 = Math.sqrt(a * a + b * b + d * d), k1 = Math.sqrt(a * a / (rx * rx) + b * b / (ry * ry) + d * d / (rz * rz));
    return k1 < 1e-9 ? -Math.min(rx, ry, rz) : k0 * (k0 - 1) / k1;
  } };
}
const dig = (p) => Object.assign(p, { neg: true });
// 여러 부위를 부드럽게 잇고, dig로 표시한 부위는 파낸다
const blend = (L) => (x, y, z) => {
  let d = 9;
  for (const p of L) {
    const e = p.f(x, y, z);
    if (p.neg) { const c = p.k - Math.abs(d + e); d = Math.max(d, -e); if (c > 0) d += c * c / p.k * 0.25; continue; }
    const g = p.k - Math.abs(d - e); if (e < d) d = e; if (g > 0) d -= g * g / p.k * 0.25;
  }
  return d;
};
// 여러 조건의 겹침. 모서리를 k만큼 둥글린다
const smax = (k, ...L) => L.reduce((a, b) => { const g = Math.max(0, k - Math.abs(a - b)); return Math.max(a, b) + g * g / k * 0.25; });
const F = (f, e = 0.006) => Object.assign(f, { e }); // e: 기울기를 재는 간격
const grad = (f, x, y, z, out, e = f.e || 0.0015) => {
  const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), d = f(x + e, y + e, z + e);
  out.set(a - b - c + d, -a - b + c + d, -a + b - c + d);
  return out.multiplyScalar(1 / (out.length() || 1));
};

// 거리 함수의 표면을 삼각형으로 바꾼다 (표면 근처 칸만 계산)
function surf(f, min, max, h) {
  const B = 8, bx = Math.ceil((max.x - min.x) / h / B), by = Math.ceil((max.y - min.y) / h / B), bz = Math.ceil((max.z - min.z) / h / B);
  const nx = bx * B + 1, ny = by * B + 1, nz = bz * B + 1, val = new Float32Array(nx * ny * nz).fill(NaN), vid = new Int32Array(nx * ny * nz).fill(-1);
  const at = (i, j, k) => i + nx * (j + ny * k), reach = B * h * 0.87 * 1.5, act = [], pos = [], idx = [];
  for (let c = 0; c < bz; c++) for (let b = 0; b < by; b++) for (let a = 0; a < bx; a++) {
    if (Math.abs(f(min.x + (a + 0.5) * B * h, min.y + (b + 0.5) * B * h, min.z + (c + 0.5) * B * h)) > reach) continue;
    act.push([a * B, b * B, c * B]);
    for (let k = c * B; k <= c * B + B; k++) for (let j = b * B; j <= b * B + B; j++) for (let i = a * B; i <= a * B + B; i++) {
      const q = at(i, j, k);
      if (val[q] !== val[q]) val[q] = f(min.x + i * h, min.y + j * h, min.z + k * h);
    }
  }
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], v = new Float32Array(8), g = V(0, 0, 0);
  const cells = [];
  for (const [ox, oy, oz] of act) for (let k = oz; k < oz + B; k++) for (let j = oy; j < oy + B; j++) for (let i = ox; i < ox + B; i++) {
    let m = 0;
    for (let c = 0; c < 8; c++) { v[c] = val[at(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2))]; if (v[c] < 0) m |= 1 << c; }
    if (m === 0 || m === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [p, q] of E) {
      if ((m >> p & 1) === (m >> q & 1)) continue;
      const t = v[p] / (v[p] - v[q]);
      sx += (p & 1) + t * ((q & 1) - (p & 1)); sy += (p >> 1 & 1) + t * ((q >> 1 & 1) - (p >> 1 & 1)); sz += (p >> 2) + t * ((q >> 2) - (p >> 2)); n++;
    }
    const x = min.x + (i + sx / n) * h, y = min.y + (j + sy / n) * h, z = min.z + (k + sz / n) * h;
    grad(f, x, y, z, g);
    const d = clamp(f(x, y, z), -h * 0.5, h * 0.5);
    vid[at(i, j, k)] = pos.length / 3;
    pos.push(x - g.x * d, y - g.y * d, z - g.z * d);
    cells.push(i, j, k);
  }
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; flip ? idx.push(a, c, b, a, d, c) : idx.push(a, b, c, a, c, d); };
  for (let c = 0; c < cells.length; c += 3) {
    const i = cells[c], j = cells[c + 1], k = cells[c + 2], s = val[at(i, j, k)] < 0;
    if (j && k && (val[at(i + 1, j, k)] < 0) !== s) quad(vid[at(i, j - 1, k - 1)], vid[at(i, j, k - 1)], vid[at(i, j, k)], vid[at(i, j - 1, k)], !s);
    if (i && k && (val[at(i, j + 1, k)] < 0) !== s) quad(vid[at(i - 1, j, k - 1)], vid[at(i - 1, j, k)], vid[at(i, j, k)], vid[at(i, j, k - 1)], !s);
    if (i && j && (val[at(i, j, k + 1)] < 0) !== s) quad(vid[at(i - 1, j - 1, k)], vid[at(i, j - 1, k)], vid[at(i, j, k)], vid[at(i - 1, j, k)], !s);
  }
  const geo = new THREE.BufferGeometry(), nor = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) { grad(f, pos[i], pos[i + 1], pos[i + 2], g, f.e || 0.0022); nor[i] = g.x; nor[i + 1] = g.y; nor[i + 2] = g.z; }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setIndex(idx);
  return geo;
}
// 겨드랑이, 다리 사이처럼 빛이 덜 드는 곳을 어둡게 한다. skin: 몸 전체의 거리 함수, off: 옷이 몸에서 떨어진 두께
function bake(geo, skin, power = 1, off = 0) {
  const P = geo.attributes.position.array, N = geo.attributes.normal.array, C = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 3) {
    let o = 0;
    for (const [d, w] of [[0.012, 0.3], [0.035, 0.34], [0.08, 0.3], [0.15, 0.22]]) {
      const y = P[i + 1] + N[i + 1] * d, e = Math.min(skin(P[i] + N[i] * d, y, P[i + 2] + N[i + 2] * d) - off, y + 0.02);
      o += w * clamp(1 - e / d);
    }
    C[i] = C[i + 1] = C[i + 2] = Math.max(0.12, 1 - o * 1.05 * power);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(C, 3));
  return geo;
}

/* ---------- 2. 표면을 따라가는 끈과 선 ---------- */
const tmp = V(0, 0, 0);
function press(p, f, off) {
  for (let i = 0; i < 12; i++) { const d = f(p.x, p.y, p.z) - off; if (Math.abs(d) < 2e-4) break; grad(f, p.x, p.y, p.z, tmp); p.addScaledVector(tmp, -d * 0.95); }
  return p;
}
function onSurface(pts, f, off, closed, n) {
  const c = new THREE.CatmullRomCurve3(pts, closed, 'centripetal'), out = [];
  for (let i = 0; i < (closed ? n : n + 1); i++) out.push(press(c.getPoint(i / n), f, off));
  return out;
}
const relax = (P, times) => { for (let q = 0; q < times; q++) P = P.map((p, i) => i && i < P.length - 1 ? p.clone().multiplyScalar(2).add(P[i - 1]).add(P[i + 1]).multiplyScalar(0.25) : p); return P; };
// 몸통, 팔, 다리를 한 바퀴 두르는 띠. 중심에서 바깥으로 단면을 재고, 팽팽하게 당긴 것처럼 볼록한 윤곽만 따라간다
// U: 폭 방향으로 점을 놓는 자리, HS: 단면을 재는 자리(-1~1). 안에 든 센서의 볼록함을 살리려면 촘촘하게 준다
function bandGeo(f, c, d, { w = 0.035, t = 0.004, n = 96, M = 72, tilt = 0, HS = [-1, 0, 1], U = [-1, -1, -0.92, -0.5, 0, 0.5, 0.92, 1, 1] } = {}) {
  d = d.clone().normalize(); const u = V(1, 0, 0).addScaledVector(d, -d.x).normalize(), v = V(0, 0, 0).crossVectors(d, u), pos = [], idx = [], rows = [];
  const ring = (h) => {
    const p = []; for (let i = 0; i < M; i++) { const a = i / M * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), k = h + tilt * y, X = u.x * x + v.x * y, Y = u.y * x + v.y * y, Z = u.z * x + v.z * y, F0 = (r) => f(c.x + X * r + d.x * k, c.y + Y * r + d.y * k, c.z + Z * r + d.z * k); let r = 0.012, a0 = F0(r); for (; r < 0.3; r += 0.004) { const b = F0(r + 0.004); if (b >= 0) { r += 0.004 * clamp(a0 / (a0 - b || 1)); break; } a0 = b; } p.push([x * r, y * r]); }
    p.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = (L) => { const H = []; for (const q of L) { while (H.length > 1 && cr(H[H.length - 2], H[H.length - 1], q) <= 0) H.pop(); H.push(q); } H.pop(); return H; };
    const H = [...half(p), ...half([...p].reverse())]; let R = [];
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, x = Math.cos(a), y = Math.sin(a); let r = 0.05; for (let q = 0; q < H.length; q++) { const A = H[q], B = H[(q + 1) % H.length], ex = B[0] - A[0], ey = B[1] - A[1], D = x * ey - y * ex; if (D > 1e-9) { const s = (A[0] * ey - A[1] * ex) / D, e = (A[0] * y - A[1] * x) / D; if (s > 0 && e >= -1e-3 && e <= 1.001) { r = s; break; } } } R.push(r); }
    for (let q = 0; q < 3 * (n / 96) ** 2; q++) R = R.map((r, i) => (R[(i + n - 1) % n] + 2 * r + R[(i + 1) % n]) / 4); return R;
  };
  const E = HS.map((h) => ring(h / 2 * w)), K = U.length;
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, x = Math.cos(a), y = Math.sin(a); U.forEach((s, q) => { let j = 0; while (j < HS.length - 2 && s > HS[j + 1]) j++; const b = s < 0 ? -s : s, e = (s - HS[j]) / (HS[j + 1] - HS[j]), r = E[j][i] * (1 - e) + E[j + 1][i] * e + (q === 0 || q === K - 1 ? -0.004 : 0.001 + t * (b === 1 ? 0.55 : 1)), h = s * w / 2 + tilt * y; pos.push(c.x + (u.x * x + v.x * y) * r + d.x * h, c.y + (u.y * x + v.y * y) * r + d.y * h, c.z + (u.z * x + v.z * y) * r + d.z * h); }); }
  for (let i = 0; i < n; i++) for (let q = 0; q < K - 1; q++) { const a = i * K + q, b = ((i + 1) % n) * K + q; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function strapGeo(pts, f, { w = 0.035, t = 0.004, off = 0.001, closed = false, n = 72 } = {}) {
  let P = onSurface(pts, f, off, closed, n);
  const L = P.length, U = [-1, -1, -0.92, -0.5, 0, 0.5, 0.92, 1, 1], R = U.length, pos = [], idx = [], side = V(0, 0, 0), nn = V(0, 0, 0), T = V(0, 0, 0), q = V(0, 0, 0);
  P = P.map((p, i) => (closed || (i && i < L - 1)) ? p.clone().multiplyScalar(2).add(P[(i + L - 1) % L]).add(P[(i + 1) % L]).multiplyScalar(0.25) : p);
  for (let i = 0; i < L; i++) {
    const a = P[closed ? (i + L - 1) % L : Math.max(0, i - 1)], b = P[closed ? (i + 1) % L : Math.min(L - 1, i + 1)];
    T.subVectors(b, a).normalize(); grad(f, P[i].x, P[i].y, P[i].z, nn, 0.007); side.crossVectors(T, nn).normalize();
    U.forEach((u, c) => { q.copy(P[i]).addScaledVector(side, u * w / 2); press(q, f, (c === 0 || c === R - 1) ? -0.004 : off + t * (Math.abs(u) === 1 ? 0.55 : 1)); pos.push(q.x, q.y, q.z); });
  }
  for (let i = 0; i < (closed ? L : L - 1); i++) for (let c = 0; c < R - 1; c++) { const a = i * R + c, b = ((i + 1) % L) * R + c; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const tubeGeo = (P, r, seg = 90, k = 7) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(P, false, 'centripetal'), seg, r, k);
// 그 높이에서 몸의 앞면과 앞뒤 가운데
const edge = (f, y, s) => { let z = s * 0.35; for (let i = 0; i < 90 && f(0, y, z) > 0; i++) z -= s * 0.004; return z; };
const gauge = (f) => Object.assign(f, { front: (y) => edge(f, y, 1), mid: (y) => (edge(f, y, 1) + edge(f, y, -1)) / 2 });

/* ---------- 3. 단단한 부품 ---------- */
function rrect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0); s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI); s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5);
  return s;
}
const slot = (w, h, x = 0, y = 0) => { const p = new THREE.Path(); p.moveTo(x - w / 2, y - h / 2); p.lineTo(x - w / 2, y + h / 2); p.lineTo(x + w / 2, y + h / 2); p.lineTo(x + w / 2, y - h / 2); p.closePath(); return p; };
function plate(shape, d, b = 0.0015, n = 10) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(d - b * 2, 0.0002), bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 3, curveSegments: n });
  g.translate(0, 0, -d / 2 + b);
  return g;
}
const box = (w, h, d, r = 0.004, b = 0.002) => plate(rrect(w, h, r), d, b);
const cyl = (r, h, n = 48, r2 = r) => new THREE.CylinderGeometry(r2, r, h, n);

/* ---------- 4. 재질 ---------- */
const std = (color, roughness, metalness = 0, more = {}) => new THREE.MeshPhysicalMaterial({ color, roughness, metalness, ...more });
const C = (c) => new THREE.Color(c);
const M = {
  skin: std('#a2a9b1', 0.4, 0.28, { clearcoat: 0.4, clearcoatRoughness: 0.32, vertexColors: true }),
  pants: std('#1d2026', 0.92, 0, { sheen: 0.8, sheenRoughness: 0.5, sheenColor: C('#464a52'), vertexColors: true }),
  shorts: std('#282b31', 0.95, 0, { sheen: 0.9, sheenRoughness: 0.5, sheenColor: C('#5b606a'), vertexColors: true }),
  web: std('#111317', 0.82, 0, { sheen: 0.5, sheenColor: C('#474d57'), side: THREE.DoubleSide }),
  sheath: std('#17191d', 0.85, 0, { sheen: 0.8, sheenColor: C('#4b515c'), side: THREE.DoubleSide, emissive: '#ff3a20', emissiveIntensity: 0 }), // 튜브를 덮는 천 터널
  tube: std('#dfe8ee', 0.22, 0, { clearcoat: 0.7, clearcoatRoughness: 0.15, transparent: true, opacity: 0.6, emissive: '#ff3a20', emissiveIntensity: 0 }), // 반투명 PTFE 튜브
  tape: std('#c3ccd4', 0.28, 0, { clearcoat: 0.6, clearcoatRoughness: 0.25, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }), // 심실링 테이프
  tee: std('#1f2227', 0.95, 0, { sheen: 0.8, sheenRoughness: 0.5, sheenColor: C('#474c56'), vertexColors: true }),
  patch: std('#4a4d53', 0.6, 0, { sheen: 0.5, sheenColor: C('#8a9099'), side: THREE.DoubleSide }), // 센서를 붙이는 신축 밴드
  bag: std('#15171b', 0.78, 0, { sheen: 0.4, sheenColor: C('#4a4f58') }),
  shoe: std('#1b1c1f', 0.5, 0, { clearcoat: 0.2, clearcoatRoughness: 0.45, vertexColors: true }), // 검은 가죽
  trim: std('#151618', 0.46, 0, { clearcoat: 0.25, clearcoatRoughness: 0.42 }), pore: std('#030304', 1), stitch: std('#4b4f56', 0.8), sock: std('#b4b6ba', 0.95, 0, { sheen: 0.3, sheenColor: C('#ffffff') }),
  mid: std('#1c1d20', 0.6), rubber: std('#141517', 0.8), lace: std('#34373d', 0.85, 0, { sheen: 0.5, sheenColor: C('#777d88') }),
  black: std('#0e0f11', 0.38, 0.2, { clearcoat: 0.3, clearcoatRoughness: 0.3 }),
  carbon: std('#141518', 0.3, 0.35, { clearcoat: 0.8, clearcoatRoughness: 0.15 }),
  print: std('#2b2e34', 0.55, 0.05, { side: THREE.DoubleSide }), // 3D 프린팅 부품
  white: std('#e6e6e4', 0.48, 0), alu: std('#d3d6d9', 0.34, 0.75), steel: std('#c9ccd0', 0.22, 1), dark: std('#3a3d42', 0.34, 0.9),
  red: std('#a30f0b', 0.72, 0, { specularIntensity: 0.4 }), anod: std('#b5141a', 0.38, 0.25, { clearcoat: 0.3 }), /* 로드셀 덮개와 케이블 */ sma: std('#8b9097', 0.3, 1, { emissive: '#e3241b', emissiveIntensity: 0 }),
  strap: std('#1c1f24', 0.88, 0, { sheen: 0.6, sheenColor: C('#565c67'), side: THREE.DoubleSide }), lead: std('#c4101a', 0.45, 0, { clearcoat: 0.3 }), // 로드셀 스트랩과 붉은 케이블
  bead: std('#eef3f6', 0.14, 0, { clearcoat: 1, clearcoatRoughness: 0.08, transparent: true, opacity: 0.62 }), // 마디진 투명 튜브
  wire: std('#b9bcc0', 0.28, 1),
  vest: std('#3b3e45', 0.95, 0, { sheen: 0.8, sheenRoughness: 0.5, sheenColor: C('#6b707a'), vertexColors: true }),
};
// 몸과 옷 0, 끈 1, 로봇 부품 2 (스캔 화면에서 다르게 칠한다)
const KIND = new Map([[M.skin, 0], [M.pants, 0], [M.shorts, 0], [M.shoe, 0], [M.trim, 0], [M.pore, 0], [M.stitch, 0],[M.sock, 0], [M.mid, 0], [M.rubber, 0], [M.lace, 0], [M.vest, 0], [M.tee, 0], [M.web, 1], [M.strap, 1]]);
// 가까이서 보이는 옷감의 결과 3D 프린팅 적층선 (멀어지면 저절로 사라진다)
const KNIT = new Set();
function knit(m, period, amp, layer = false) {
  KNIT.add(m); m.onBeforeCompile = (s) => {
    s.vertexShader = 'varying vec3 vK;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvK=position;');
    s.fragmentShader = 'varying vec3 vK;\n' + s.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { float ka=vK.y*${(Math.PI * 2 / period).toFixed(1)},kb=(vK.x+vK.z*.8)*${(Math.PI * 2 / period * 0.8).toFixed(1)};
        float kf=1.-smoothstep(.7,1.9,fwidth(ka)+.6*fwidth(kb)),kh=${amp.toFixed(6)}*kf*${layer ? 'sin(ka)' : 'sin(kb)*(.65+.35*sin(ka+1.6*sin(kb)))'};
        vec3 kx=dFdx(-vViewPosition),ky=dFdy(-vViewPosition),k1=cross(ky,normal),k2=cross(normal,kx);float kd=dot(kx,k1);
        normal=normalize(abs(kd)*normal-sign(kd)*(dFdx(kh)*k1+dFdy(kh)*k2)); }`);
  };
  m.customProgramCacheKey = () => 'knit' + period + amp + layer;
}
knit(M.pants, 0.0065, 0.0005); knit(M.shorts, 0.0085, 0.0007); knit(M.vest, 0.007, 0.0006); knit(M.tee, 0.005, 0.0004); knit(M.web, 0.005, 0.0004); knit(M.strap, 0.0016, 0.00014); knit(M.sheath, 0.004, 0.0003); knit(M.patch, 0.004, 0.0003); knit(M.bag, 0.005, 0.0004); knit(M.sock, 0.004, 0.0004); knit(M.print, 0.0016, 0.00008, true);
const add = (g, geo, mat, fn) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; if (fn) fn(m); g.add(m); return m; };
const face = (m, p, x, y) => { const X = x.clone().normalize(), Z = V(0, 0, 0).crossVectors(X, y).normalize(), Y = V(0, 0, 0).crossVectors(Z, X); m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)); m.position.copy(p); };
const along = (m, p, d) => { m.position.copy(p); m.quaternion.setFromUnitVectors(V(0, 1, 0), d.clone().normalize()); };

/* ---------- 5. 자세와 옷 ---------- */
const dirs = (s, flex, abd, elbow, turn) => { const a = flex * RAD, b = abd * RAD, c = (flex + elbow) * RAD; return { u: V(s * Math.sin(b), -Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b)), f: V(-s * Math.sin(turn * RAD), -Math.cos(c), Math.sin(c)).normalize() }; };
function limb(P, s) {
  const H = P.J('upperleg01.' + s).clone(), K = P.J('lowerleg01.' + s).clone(), A = P.J('foot.' + s).clone(), d = A.clone().sub(K).normalize();
  return { H, K, A, d, back: V(0, 0, -1).addScaledVector(d, d.z).normalize() };
}
const fold = (x, y, z, K, r, a) => { const d = Math.hypot(x - K.x, y - K.y, z - K.z); return d > r * 2.4 ? 0 : a * Math.exp(-d * d / (r * r)) * Math.sin(y * 150 + x * 26 + 3 * Math.sin(z * 40 + x * 30)); };
// 레깅스: 하체에서 조금 띄우고 무릎과 발목에 주름을 넣는다
const pantsField = (core, R, L, waist, off, end) => F((x, y, z) => {
  let d = core(x, y, z) - off; const l = x < 0 ? R : L;
  if (Math.abs(d) < 0.03) d += fold(x, y, z, l.K, 0.075, 0.0022) + fold(x, y, z, l.A, 0.07, 0.0026);
  return Math.max(d, y - waist, (x - l.A.x) * l.d.x + (y - l.A.y) * l.d.y + (z - l.A.z) * l.d.z + end);
}, 0.005);
const noArm = (G, i) => G[i + 1] < 0.4;

/* ---------- 6. A: 발목 보조 소프트 웨어러블 로봇 ---------- */
const SOLE = [[0, -0.1, -0.085], [0, -0.1, 0.12], [0, -0.084, 0.215]];
function shoeField() {
  // 낮은 가죽 농구화의 형태: 두툼한 컵솔, 넓고 평평한 앞코, 낮은 발목 둘레
  const up = blend([rc(V(0, -0.052, -0.0385), V(0, -0.006, -0.037), 0.0345, 0.0335, 0.02), rc(V(0, -0.036, -0.012), V(0, 0.004, -0.012), 0.0355, 0.0375, 0.03), rc(V(0, -0.055, -0.03), V(0, -0.05, 0.05), 0.0335, 0.039, 0.025), rc(V(0, -0.049, 0.04), V(0.002, -0.066, 0.145), 0.04, 0.0425, 0.035), el(V(0.002, -0.066, 0.156), 0.0445, 0.031, 0.0425, 0.03), rc(V(0, 0.002, 0.014), V(0, -0.034, 0.092), 0.028, 0.028, 0.03),
    dig(rc(V(0, -0.028, -0.031), V(0, 0.06, -0.031), 0.027, 0.029, 0.006)), dig(rc(V(0, -0.028, -0.008), V(0, 0.06, -0.004), 0.029, 0.033, 0.006))]);
  const collar = (y, z) => y + 0.02 - (z < -0.018 ? 9 : 14) * (z + 0.018) * (z + 0.018), rise = (z) => 0.011 * Math.pow(Math.max(0, z - 0.1) / 0.1, 2);
  const upper = (x, y, z) => smax(0.004, up(x, y, z), -0.08 - y, collar(y, z));
  const flat = (x, z, g) => { const t = clamp((z + 0.049) / 0.207), s = clamp((t - 0.15) / 0.6), e = clamp((t - 0.75) / 0.25); return Math.hypot(x - 0.002 * t, z + 0.049 - 0.207 * t) - (0.037 + 0.014 * s * s * (3 - 2 * s) - 0.005 * e * e + g); };
  const slab = (lo, hi, g, r, flare) => (x, y, z) => { const q = y - rise(z), a = flat(x, z, g - r + flare * clamp((hi - q) / 0.03)), b = Math.abs(q - (lo + hi) / 2) - (hi - lo) / 2 + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r; };
  const mid = slab(-0.0945, -0.0655, 0, 0.004, 0.0022), out = slab(-0.1, -0.0925, 0.003, 0.002, 0);
  return { upper, rise, mid, out: (x, y, z) => Math.max(out(x, y, z), y - rise(z) < -0.0985 ? 0.0012 * Math.sin(z * 300) : -1),
    // 덧댄 가죽: 뒤꿈치, 앞코 둘레, 신발끈 자리, 옆면
    heel: (x, y, z) => smax(0.003, up(x, y, z) - 0.0024, -0.08 - y, z + 0.022 + (y + 0.05) * 0.7, Math.min(y + 0.022, Math.abs(x) - 0.012), collar(y, z) + 0.002),
    toe: (x, y, z) => smax(0.003, up(x, y, z) - 0.0022, -0.08 - y, y + 0.049 + 0.02 * clamp((0.12 - z) / 0.06) - rise(z), 0.062 - z),
    stay: (x, y, z) => smax(0.003, up(x, y, z) - 0.0028, -0.06 - y,Math.min(0.0145 - Math.abs(x), 0.106 - z), Math.abs(x) - 0.034 + 0.1 * Math.max(0, z - 0.08), 0.018 - z, z - 0.118, collar(y, z) + 0.002),
    rand: (x, y, z) => smax(0.003, up(x, y, z) - 0.0013, -0.08 - y, z - 0.098 - (y + 0.045) * 0.9, -0.03 - z, collar(y, z) + 0.007) };
}
// 여러 조각을 한 덩어리로 합친다
function merge(L) {
  const pos = [], nor = []; for (const o of L) { const g = o.index ? o.toNonIndexed() : o; for (const v of g.attributes.position.array) pos.push(v); for (const v of g.attributes.normal.array) nor.push(v); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); return g;
}
// 단면 고리들을 이어 만든 입체. 단면의 모서리는 각지게, 길이 방향은 매끈하게
function loft(R, cap) {
  const L = [], m = R[0].length;
  for (let j = 0; j < m; j++) { const pos = [], idx = []; R.forEach((r, i) => { pos.push(...r[j], ...r[(j + 1) % m]); if (i) { const a = i * 2 - 2; idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); } }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); L.push(g); }
  for (const r of [R[0], R[R.length - 1]]) { const pos = []; for (let i = 1; i < cap.length - 1; i++) pos.push(...r[cap[0]], ...r[cap[i]], ...r[cap[i + 1]]); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); L.push(g); }
  return merge(L);
}
// 3D 프린팅 스퍼: 왼발용 모델링의 단면을 재서 옮겼다 (단위 mm, x 바깥쪽, y 바닥에서 위, z 발끝 쪽). 오른발은 좌우를 뒤집어 쓴다
const HEEL = -0.089;
function spurGeo() {
  const L = [], dark = [], steel = [], at = (g, x, y, z) => { g.translate(x, y, z); return g; };
  const block = (x0, x1, y0, y1, z0, z1) => L.push(at(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
  const rib = (x0, z0, x1, z1, y0, y1, w = 2.2) => { const g = new THREE.BoxGeometry(Math.hypot(x1 - x0, z1 - z0), y1 - y0, w); g.rotateY(-Math.atan2(z1 - z0, x1 - x0)); L.push(at(g, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)); };
  const rod = (to, r, h, side, x, y, z, n = 28) => { const g = cyl(r, h, n); side ? g.rotateZ(Math.PI / 2) : g.rotateX(Math.PI / 2); to.push(at(g, x, y, z)); };
  // 뒤꿈치를 감싸는 말발굽 모양의 벽. 위가 트인 속 빈 단면이고 안에 칸막이가 있다
  const K = [[0, 0, 0, 5.7], [11, 0, 6, 6.2], [17, 2, 11, 7.7], [24.8, 6, 17, 10.2], [32.3, 12, 23.5, 14.3], [38.3, 20, 29.3, 20.5], [41, 25, 32.2, 25.2], [42.9, 30, 34.2, 30.2], [45.7, 40, 37.7, 40], [47.1, 52, 39.8, 52], [47.17, 60, 40.2, 60], [47.17, 75, 39.6, 75], [47.17, 88, 39, 88], [47.17, 100, 38.5, 100]];
  const all = [...K.slice(1).reverse().map(([a, b, c, d]) => [-a, b, -c, d]), ...K], co = new THREE.CatmullRomCurve3(all.map((k) => V(k[0], 0, k[1])), false, 'centripetal'), ci = new THREE.CatmullRomCurve3(all.map((k) => V(k[2], 0, k[3])), false, 'centripetal');
  const top = (z) => z < 30 ? 67.5 : z < 60 ? 97.5 - z : 37.5, bot = (z) => z < 25 ? 62 - 1.4 * z : 27, span = all.length - 1;
  const cut = (u) => { const o = co.getPoint(u / span), i = ci.getPoint(u / span); return { o, i, zc: (o.z + i.z) / 2, p: (f) => [o.x + (i.x - o.x) * f, o.z + (i.z - o.z) * f] }; };
  const rings = []; for (let k = 0; k <= span * 4; k++) {
    const { o, i, zc, p } = cut(k / 4), a = 2.6 / o.distanceTo(i), lip = clamp((zc - 18) / 10), s = clamp((zc - 6) / 6), q = (f, y) => { const [x, z] = p(f); return [x, y(z), z]; };
    const fl = (z) => zc > 93 ? top(z) : (top(z) - 5) * (1 - s) + (bot(z) + 3) * s;
    rings.push([q(0, bot), q(0, top), q(a, top), q(a, fl), q(1 - a, fl), q(1 - a, top), q(1, top), q(1, (z) => bot(z) + 9 * lip), q(1 - 0.5 * lip, bot)]);
  }
  L.push(loft(rings, [0, 1, 6, 7, 8]));
  for (const u of [4.6, 5.5, 6.6, 7.6, 8.5, 9.4, 10.4, 11.2, 12]) for (const s of [-1, 1]) { const { p } = cut(13 + s * u), [x0, z0] = p(0.1), [x1, z1] = p(0.9), z = (z0 + z1) / 2; rib(x0, z0, x1, z1, bot(z) + 2, top(z) - 0.4, 2); }
  // 로드셀 받침 둘레의 선반과 트러스 살
  const A = [[0, 14.6], [10, 16.4], [18, 21], [25, 29.7], [30, 30], [35, 30.5], [37.5, 33]], E = [[36, 30], [30, 20], [22, 13], [12, 8], [0, 6]], half = [...A, ...E], shelf = new THREE.Shape();
  [...half, ...half.slice(1, -1).reverse().map(([x, z]) => [-x, z])].forEach(([x, z], i) => i ? shelf.lineTo(x, -z) : shelf.moveTo(x, -z)); shelf.closePath();
  const sg = plate(shelf, 2.5, 0.2, 2); sg.rotateX(-Math.PI / 2); L.push(at(sg, 0, 61.25, 0));
  for (const s of [-1, 1]) {
    for (let i = 1; i < A.length; i++) rib(s * A[i - 1][0], A[i - 1][1] - 1, s * A[i][0], A[i][1] - 1, 62.5, 67.5, 2.4);
    for (const [a, b, c, d] of [[12, 12, 20, 17], [12, 8, 20, 12], [22.5, 8, 22.5, 25], [23, 14, 32, 14], [23, 24, 35, 24], [31.5, 14, 31.5, 29], [23, 14, 31, 24]]) rib(s * a, b, s * c, d, 62.5, 67.2, 2);
    // 뒤꿈치 받침을 잡아 주는 옆 살
    const fin = new THREE.Shape(); [[5.5, 62.5], [5.7, 68], [11.5, 75], [22.2, 84.5], [23.5, 84], [21, 62.5]].forEach(([z, y], i) => i ? fin.lineTo(z, y) : fin.moveTo(z, y)); fin.closePath(); const fg = plate(fin, 2.5, 0.2, 2); fg.rotateY(-Math.PI / 2); L.push(at(fg, s * 19.75, 0, 0));
    // 로드셀을 뒤에서 누르는 고정 나사 자리
    rod(L, 2.7, 3.7, false, s * 4.7, 75.5, 3.5); block(s * 4.7 - 1, s * 4.7 + 1, 62.5, 73.5, 1.7, 3.2); rod(steel, 1.5, 1, false, s * 4.7, 75.5, 1.4); rod(dark, 0.8, 1.1, false, s * 4.7, 75.5, 1.25, 6);
    // 밑창 옆에 고정하는 나사
    rod(L, 5, 6.2, true, s * 44.1, 32.2, 30); for (const [z, x] of [[30, 47.9], [55, 47.9], [90, 47.9]]) { rod(steel, 3.1, 1.8, true, s * x, 32.2, z); rod(dark, 1.5, 1.9, true, s * (x + 0.15), 32.2, z, 6); }
  }
  // 신발 뒤축에 닿는 오목한 받침
  const Y = [[60, 14.5, 30], [64.5, 14.5, 30], [68, 14.7, 29.5], [75, 15.6, 27.5], [80, 16.6, 26.2], [85, 17.6, 25]], face1 = (x, [, z0, R]) => z0 + R - Math.sqrt(R * R - x * x), cup = [];
  for (let k = -12; k <= 12; k++) { const x = k / 12 * 20.6; cup.push([...Y.map((r) => [x, r[0], face1(x, r)]), ...[...Y].reverse().map((r) => [x, r[0], face1(x, r) - 2.5 * r[2] / Math.sqrt(r[2] * r[2] - x * x)])]); }
  L.push(loft(cup, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]));
  for (const s of [-1, 1]) for (const y of [69.3, 72.7, 78.6, 82]) rod(dark, 0.9, 3.6, false, s * 14.7, y, face1(14.7, [0, 14.8 + (y - 69) * 0.2, 29.3 - (y - 69) * 0.27]) - 1.45, 12);
  // 로드셀이 들어가는 칸. 바깥쪽 벽에는 케이블이 나가는 홈이 있다
  block(-8.4, 8.4, 62.5, 66, 3, 14); block(-8.4, 8.4, 62.5, 85, 3, 5.4); block(-11, 11, 62.5, 84.9, 13, 14.3);
  block(-11, -8.4, 62.5, 85, 2, 16); block(8.4, 11, 62.5, 72.6, 2, 16); block(8.4, 11, 72.6, 85, 2, 6.6); block(8.4, 11, 72.6, 85, 11.8, 16);
  return [[L, M.print], [dark, M.dark], [steel, M.steel]].map(([l, m]) => { const g = merge(l); g.scale(0.001, 0.001, 0.001); g.translate(0, -0.1, HEEL); return [g, m]; });
}
// 스퍼와 로드셀을 신발에 단다. s: 케이블이 나가는 바깥쪽, tilt: 스트랩이 다리 쪽으로 당겨진 각도
function spur(g, sh, s, tilt) {
  for (const [o, m] of sh.spur) add(g, o, m, (e) => { e.scale.x = s; });
  const cell = new THREE.Group(); cell.position.set(0, -0.0245, HEEL + 0.0092); g.add(cell);
  // 로드셀 FUTEK LSB201 (공식 도면 FI1514-A의 치수): 강철 몸체 16.0x19.05x4.7mm, 붉은 덮개 16.5x16.5x7.0mm, 위아래 M3, 옆으로 나오는 케이블
  const put = (geo, m, x, y, z, turn) => add(cell, geo, m, (o) => { o.position.set(x, y, z); if (turn) o.rotation.z = Math.PI / 2; });
  put(box(0.016, 0.01905, 0.0047, 0.0004, 0.0003), M.steel, 0, 0, 0); put(box(0.0165, 0.0165, 0.007, 0.0016, 0.0007), M.anod, 0, 0, 0);
  for (const z of [-1, 1]) { put(box(0.0078, 0.009, 0.0012, 0.0014, 0.0004), M.anod, -s * 0.0018, 0, z * 0.0035); put(box(0.0011, 0.0088, 0.0005, 0.0005, 0.0002), M.black, s * 0.0056, 0, z * 0.0035); }
  put(cyl(0.0022, 0.0047, 6), M.steel, s * 0.0106, 0, 0, true); put(cyl(0.0025, 0.001, 28), M.steel, s * 0.0088, 0, 0, true); put(cyl(0.0011, 0.0008, 16), M.steel, s * 0.0085, -0.0042, 0, true);
  put(cyl(0.0015, 0.0085, 20), M.steel, 0, 0.0122, 0); put(cyl(0.0032, 0.0024, 6), M.steel, 0, 0.0109, 0);
  // 로드셀 위 금속 고리에 넓은 스트랩을 걸고, 위로 접어 내려 둥근 스냅 단추로 잠근다. 접힌 윗부분 안으로 튜브가 지나간다
  const strap = new THREE.Group(); strap.position.set(0, 0.0124, 0); strap.rotation.x = tilt; cell.add(strap);
  const half = [[0, 0.0021], [0.0055, 0.0023], [0.011, 0.0038], [0.0148, 0.0068], [0.0156, 0.0102], [0.0141, 0.0116], [0.007, 0.0116]], loop = [...half, [0, 0.0116], ...half.slice(1).reverse().map(([x, y]) => [-x, y])].map(([x, y]) => V(x, y, 0));
  add(strap, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(loop, true, 'centripetal'), 130, 0.00115, 10, true), M.steel);
  add(strap, cyl(0.0024, 0.0056, 28), M.steel, (m) => m.position.set(0, 0.0024, 0)); add(strap, cyl(0.00248, 0.0007, 28), M.dark, (m) => m.position.set(0, 0.0036, 0));
  for (const x of [-1, 1]) add(strap, box(0.0022, 0.0038, 0.0034, 0.0006, 0.0004), M.steel, (m) => m.position.set(x * 0.0044, 0.002, 0));
  add(strap, webGeo([[0.0006, 0.036], [0.0006, 0.027], [0.0007, 0.0175], [0.0019, 0.0118], [0, 0.0097], [-0.0019, 0.0118], [-0.0008, 0.0175], [-0.0008, 0.03], [-0.0008, 0.043], [0.0009, 0.0492], [0.0019, 0.0535], [0.0018, 0.0585], [-0.0009, 0.0615], [-0.0036, 0.0585], [-0.0037, 0.0535], [-0.0028, 0.0488], [-0.0023, 0.043], [-0.0023, 0.036], [-0.0027, 0.0312]], 0.0272, 0.0014, 0.0038), M.strap);
  // 스냅 단추: 얇은 테두리와 볼록한 머리
  add(strap, cyl(0.0073, 0.0006, 48), M.steel, (m) => { m.rotation.x = Math.PI / 2; m.position.set(0, 0.0415, -0.0032); });
  const cap = new THREE.SphereGeometry(0.013, 48, 14, 0, Math.PI * 2, 0, 0.57); cap.rotateX(-Math.PI / 2); add(strap, cap, M.steel, (m) => m.position.set(0, 0.0415, 0.0075));
  const [z, y] = TUNNEL; return V(0, y * Math.cos(tilt) - z * Math.sin(tilt) - 0.0121, HEEL + 0.0092 + y * Math.sin(tilt) + z * Math.cos(tilt)); // 튜브가 지나는 자리의 가운데
}
const TUNNEL = [-0.0009, 0.056];
// 옆에서 본 길 P([z, y])를 따라가는 웨빙 끈. lift: 튜브에 당겨 양옆이 올라간 높이
function webGeo(P, W, t, lift) {
  const c = new THREE.CatmullRomCurve3(P.map(([z, y]) => V(0, y, z)), false, 'centripetal'), n = 130, X = [-1, -0.96, -0.65, -0.33, 0, 0.33, 0.65, 0.96, 1], ring = [...X.map((x) => [x, 1]), ...[...X].reverse().map((x) => [x, -1])], m = ring.length, pos = [], idx = [];
  for (let i = -1; i <= n + 1; i++) {
    const u = clamp(i / n), p = c.getPoint(u), T = c.getTangent(u), e = i < 0 || i > n ? 0.2 : 1;
    for (const [x, f] of ring) { const k = f * t / 2 * e * (Math.abs(x) === 1 ? 0.45 : 1), y = p.y - T.z * k, s = clamp((y - 0.044) / 0.014); pos.push(x * W / 2 * (1 - 0.05 * s), y + lift * x * x * s * s * (3 - 2 * s), p.z + T.y * k); }
  }
  for (let i = 0; i < n + 2; i++) for (let j = 0; j < m; j++) { const a = i * m + j, b = i * m + (j + 1) % m; idx.push(a, b, a + m, b, b + m, a + m); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// SMA 인공 근섬유 한 줄: SMA 와이어가 든 PTFE 튜브 3가닥을 심실링 테이프로 옷에 붙이고, 그 위를 천 터널로 덮는다.
// 터널은 open 지점까지 덮는다 (1이면 발목 위까지 모두). 테이프 아래쪽은 hang이 스트랩까지 잇는다
const ROW = [-1, 0, 1];
function bundle(G, ctrl, cloth, hook, open) {
  const n = small ? 90 : 130, Q = relax(onSurface(ctrl, cloth, 0.0012, false, n), 8), N = [], S = [], T = [], glow = [];
  Q.forEach((p, i) => { const t = Q[Math.min(n, i + 1)].clone().sub(Q[Math.max(0, i - 1)]).normalize(), u = grad(cloth, p.x, p.y, p.z, V(0, 0, 0), 0.014).clone(); T.push(t); N.push(u); });
  for (let q = 0; q < 6; q++) for (let i = 1; i < n; i++) N[i].multiplyScalar(2).add(N[i - 1]).add(N[i + 1]).normalize();
  N.forEach((u, i) => { u.addScaledVector(T[i], -u.dot(T[i])).normalize(); S.push(V(0, 0, 0).crossVectors(T[i], u)); });
  const at = (i, s, u) => Q[i].clone().addScaledVector(S[i], s).addScaledVector(N[i], u);
  // 폭 방향 윤곽 u(s, i)를 길이 방향으로 이어 만든 얇은 천. 가운데는 튜브 위를 덮고, 가장자리는 가는 발목에서도 뜨지 않게 다리의 둥근 면에 눌러 붙인다
  const lay = (i, s, u) => { const k = clamp((Math.abs(s) - 0.0105) / 0.0065), p = at(i, s, u); return k ? p.lerp(press(at(i, s, 0), cloth, 0.0012 + u), k * k * (3 - 2 * k)) : p; };
  const sheet = (w, m, i1, u, mat, i0 = 0) => {
    const pos = [], idx = []; for (let i = i0; i <= i1; i++) for (let c = 0; c <= m; c++) { const s = (c / m * 2 - 1) * w, p = lay(i, s, u(s, i)); pos.push(p.x, p.y, p.z); }
    for (let i = 0; i < i1 - i0; i++) for (let c = 0; c < m; c++) { const a = i * (m + 1) + c, b = a + m + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return add(G, g, mat);
  };
  const r = 0.0021, gap = GAP, hump = (s, k) => Math.max(...ROW.map((o) => Math.exp(-Math.pow((s - o * gap) / k, 2)))), lines = ROW.map((s, k) => Q.map((_, i) => at(i, s * gap + 0.0003 * Math.sin(i * 0.17 + k * 2.1), r + 0.0006)));
  // 튜브 3가닥은 천 안(m 지점)에서 끝나 벨로우즈 튜브 하나로 모인다. 밖으로는 벨로우즈 튜브만 나온다
  let m = n, hide = 0; while (hide < 0.032 || m > n - 3) { hide += Q[m].distanceTo(Q[m - 1]); m--; }
  const shut = (i) => { const k = clamp((i - n + 4) / 4); return open < 1 ? 0 : k * k * (3 - 2 * k); };
  const W = 0.0165, tape = sheet(W, 32, m, (s) => 0.0004 + (2 * r + 0.0008) * hump(s, r * 1.15) - (Math.abs(s) > W * 0.99 ? 0.0012 : 0), M.tape); tape.castShadow = false;
  // 천 터널: 가운데가 도톰하고 양옆을 박음질로 눌렀다
  const w = 0.021, i1 = Math.round(n * open), puff = (s, i) => { const e = Math.min(1, Math.max(0, (0.0165 - 0.0055 * shut(i) - Math.abs(s)) / 0.0045)), c = e * e * (3 - 2 * e); return (Math.abs(s) > w * 0.99 ? -0.004 : 0.0014) + c * (0.0056 + 0.0026 * shut(i) + 0.0006 * hump(s, r) + 0.0005 * Math.sin(i * 0.9 + s * 260) * Math.sin(i * 0.31)); }; sheet(w, 22, i1, puff, M.sheath);
  for (const s of [-1, 1]) add(G, tubeGeo(Q.slice(0, i1 + 1).map((_, i) => lay(i, s * 0.0182, 0.0016)), 0.0005, n, 4), M.lace);
  const clip = (i, w, l, t, m) => add(G, box(w, l, t, 0.0014, 0.001), m, (o) => face(o, at(i, 0, 0.0044), S[i], T[i].clone().negate()));
  clip(1, 0.044, 0.022, 0.0115, M.web); if (i1 === n) sheet(w + 0.0004, 22, n, (s, i) => puff(s, i) + 0.0008, M.web, n - 2); /* 끝단 */
  glow.push(tubeGeo(Q.map((_, i) => at(i, 0, 0.005)), 0.018, n, 10));
  return { glow, at, n, lines: lines.map((l) => l.slice(0, m + 1)), end: { p: at(m, 0, r + 0.0006), way: [at(n - 2, 0, 0.0038), at(n, 0, 0.0046)], hide, t: T[n], u: N[n] } };
}
// 천 끝에서 스트랩까지: 벨로우즈 튜브 하나가 천에서 나오고, 그 안에서 와이어 3가닥이 나와, 다시 벨로우즈 튜브로 스트랩 윗부분을 U자로 지나간다. ex: 스트랩의 폭, ey: 위, ez: 발끝 쪽
const GAP = 0.0066, LANE = 0.0022, PITCH = 0.0034;
// 길 fr(s)의 s0~s1을 감싸는 주름진 둥근 관. flat(s): 앞뒤로 눌린 정도
function bellows(fr, s0, s1, flat) {
  const n = Math.round((s1 - s0) / PITCH) * 8, M = 16, pos = [], idx = [];
  for (let i = -1; i <= n + 1; i++) {
    const s = s0 + (s1 - s0) * clamp(i / n), f = fr(s), R = i < 0 || i > n ? 0.0002 : 0.0036 + 0.0006 * Math.cos(i / 8 * Math.PI * 2 + Math.PI);
    for (let j = 0; j < M; j++) { const a = j / M * Math.PI * 2, p = f.p.clone().addScaledVector(f.w, R * Math.cos(a)).addScaledVector(f.n, R * Math.sin(a) * flat(s)); pos.push(p.x, p.y, p.z); }
  }
  for (let i = 0; i < n + 2; i++) for (let j = 0; j < M; j++) { const a = i * M + j, b = i * M + (j + 1) % M; idx.push(a, a + M, b, b, a + M, b + M); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function hang(G, a, b, hook, ex, ey, ez) {
  const g = a.end.p.clone().sub(b.end.p).dot(ex) < 0 ? -1 : 1;
  for (const [o, d] of [[a, g], [b, -g]]) {
    const E = o.end, on = (x, y) => hook.clone().addScaledVector(ex, d * x).addScaledVector(ey, y), c1 = on(0.0142, 0.0036), out = E.way[1], to = out.clone().sub(c1).normalize(), c2 = c1.clone().addScaledVector(to.lerp(ey, 0.3).normalize(), 0.016);
    const c = new THREE.CatmullRomCurve3([E.p, ...E.way, out.clone().addScaledVector(E.t, 0.012), c2, c1, on(0.0072, 0.0009), hook.clone()], false, 'centripetal'), len = c.getLength(), ease = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
    // s: 천 안에서 튜브가 모이기 시작하는 곳부터 잰 거리. 폭 방향 w는 다리 옆면에서 스트랩 면으로 천천히 돌아간다
    const fr = (s) => { const u = clamp(s / len), p = c.getPointAt(u), t = c.getTangentAt(u), n = ez.clone().negate().lerp(E.u, 1 - ease(u * 1.15)); n.addScaledVector(t, -n.dot(t)).normalize(); return { p, t, n, w: V(0, 0, 0).crossVectors(t, n) }; };
    const lane = (k, s0, s1, m) => Array.from({ length: m }, (_, i) => { const s = s0 + (s1 - s0) * (i + 1) / m, f = fr(s); return f.p.addScaledVector(f.w, ROW[k] * (GAP + (LANE - GAP) * ease(s / 0.013))); });
    ROW.forEach((_, k) => { add(G, tubeGeo([...o.lines[k], ...lane(k, 0, 0.0135, 6)], 0.0021, small ? 180 : 300, 9), M.tube); add(G, tubeGeo([...o.lines[k], ...lane(k, 0, len, 40)], 0.0006, small ? 260 : 420, 5), M.sma); });
    add(G, bellows(fr, 0.013, E.hide + 0.021, () => 1), M.bead);
    add(G, bellows(fr, len - 0.043, len - 0.009, (s) => 1 - 0.5 * ease((s - len + 0.023) / 0.008)), M.bead); // 스트랩 안에서는 납작하게 눌린다
  }
}
// part 1: 몸과 옷, 2: 멜빵·신발·로봇 부품. 둘을 다른 스레드에서 만들어 합친다
async function soft(human, h, part) {
  const curl = [[30, 18, 24], 34, 40, 45, 50];
  const G = new THREE.Group(), P = pose(human, { arms: { L: { ...dirs(1, -19, 7, 24, 3), pron: 42, curl }, R: { ...dirs(-1, 19, 7, 30, 4), pron: 42, curl } }, legs: { L: { hip: 21, knee: 5, abd: -4.6, foot: -11 }, R: { hip: -13, knee: 24, abd: 4.6, foot: 30 } }, sole: SOLE }); await tick();
  const R = limb(P, 'R'), L = limb(P, 'L'), whole = part === 1 ? P.field() : null, core = gauge(P.field(noArm)), axis = (l) => l.K.clone().sub(l.H).normalize(), aR = axis(R), aL = axis(L), sj = P.J('upperarm01.L'), wy = R.H.y + 0.075, dz = sj.z + 0.012, Y = (v) => v - 1.415 + sj.y; await tick();
  const pants = pantsField(core, R, L, wy + 0.01, 0.005, 0.013);
  const shorts = F((x, y, z) => {
    const l = x < 0 ? R : L, t = (l.H.y - y) / (l.H.y - l.K.y), ax = x < 0 ? aR : aL, e = (x - l.H.x) * ax.x + (y - l.H.y) * ax.y + (z - l.H.z) * ax.z;
    let d = core(x, y, z) - 0.0115 - 0.02 * Math.max(0, t);
    if (Math.abs(d) < 0.03) d += 0.0026 * Math.sin(x * 70 + 5 * Math.sin(y * 28)) * clamp(t * 2) + fold(x, y, z, l.H, 0.1, 0.0022);
    return Math.max(d, y - (wy + 0.02), e - 0.29);
  }, 0.0045);
  const cloth = F((x, y, z) => Math.min(core(x, y, z), pants(x, y, z), shorts(x, y, z)), 0.007);
  // 다발이 놓이는 면: 반바지 끝단에서 꺾이지 않고 완만하게 레깅스로 내려간다
  const path = F((x, y, z) => { const l = x < 0 ? R : L, t = (l.H.y - y) / (l.H.y - l.K.y), ax = x < 0 ? aR : aL, e = (x - l.H.x) * ax.x + (y - l.H.y) * ax.y + (z - l.H.z) * ax.z, s = clamp((0.37 - e) / 0.085), a = s * s * (3 - 2 * s); return core(x, y, z) - (0.0062 + a * (0.0086 + 0.02 * Math.max(0, t))); }, 0.009);
  // 케이블이 놓이는 면: 허벅지에서는 천 터널 위로 넘어간다
  const cord = F((x, y, z) => { const l = x < 0 ? R : L; return path(x, y, z) - 0.0065 * clamp((y - l.K.y - 0.03) / 0.05) * clamp((l.H.y - 0.1 - y) / 0.06); }, 0.009);
  // 검은 반소매 티: 몸에서 조금 띄우고, 허리에서 조금 부풀린 뒤 벨트 안으로 넣는다
  const sleeve = part === 1 ? P.field((g, i) => g[i + 1] > 0.25, 0.009) : null, chest = gauge(F((x, y, z) => core(x, y, z) - 0.0085 - 0.007 * Math.exp(-Math.pow((y - wy - 0.055) / 0.035, 2)), 0.007)), arm = ['R', 'L'].map((s) => { const S = P.J('upperarm01.' + s).clone(), E = P.J('lowerarm01.' + s).clone(); return { S, u: E.sub(S).normalize(), pit: S.clone().add(V(s === 'R' ? 0.03 : -0.03, -0.11, 0)) }; }); await tick();
  const tee = F((x, y, z) => {
    const a = x < 0 ? arm[0] : arm[1], t = (x - a.S.x) * a.u.x + (y - a.S.y) * a.u.y + (z - a.S.z) * a.u.z; let d = whole(x, y, z) - 0.0085, cut = -1;
    if (Math.abs(d) < 0.05) {
      // 팔에 더 가까운 곳만 소매로 보고, 끝으로 갈수록 넓힌 뒤 위팔 중간에서 자른다
      const X = Math.abs(x), m = t > 0.03 && X > 0.11 ? core(x, y, z) - sleeve(x, y, z) : -1; d += 0.004 * clamp((X - 0.12) / 0.05); d -= 0.075 * clamp(t - 0.08, 0, 0.13) * clamp(m / 0.03) + 0.007 * Math.exp(-Math.pow((y - wy - 0.055) / 0.035, 2)); cut = Math.min(t - 0.2, m * 0.5);
      d += fold(x, y, z, a.pit, 0.11, 0.0034) + 0.002 * Math.sin(y * 62 + 4 * Math.sin(x * 21 + z * 13)) * clamp((Y(1.3) - y) / 0.15);
    }
    return smax(0.004, d, cut, y - Y(1.535) + (z - dz) * 0.5, wy - 0.005 - y);
  }, 0.0045);
  if (part === 1) {
  add(G, bake(P.geo((x, y, z, g, i) => g[i + 2] < 0.55 && ![R, L].some(({ A }) => y < A.y + 0.05 && Math.abs(x - A.x) < 0.1 && Math.abs(z - A.z) < 0.27) /* 신발 속 맨발은 뺀다 */ && Math.min(pants(x, y, z), shorts(x, y, z), tee(x, y, z)) > -0.003), whole), M.skin); await tick();
  add(G, bake(surf(tee, V(-0.44, wy - 0.03, -0.4), V(0.44, Y(1.6), 0.4), h), whole, 0.8, 0.0085), M.tee); await tick();
  add(G, bake(surf(pants, V(-0.3, 0.02, -0.5), V(0.3, wy + 0.03, 0.5), h), whole, 0.8, 0.005), M.pants); await tick();
  add(G, bake(surf(shorts, V(-0.32, 0.55, -0.34), V(0.32, wy + 0.04, 0.34), h), whole, 0.8, 0.015), M.shorts); await tick();

  // 멜빵: 목 아래가 둥글게 파인 등판, 그 위의 넓은 어깨끈과 X자 끈, 견갑골 높이의 가로끈
  const vest = F((x, y0, z) => { const v = y0 - Y(0), X = Math.abs(x), q = z - dz; return smax(0.006, chest(x, y0, z) - 0.004, X - 0.112 - 0.012 * clamp((1.2 - v) / 0.2), q + 0.012 - (v > 1.4 ? 0.02 : 0), wy - y0, v > 1.36 ? 0.064 - Math.hypot(X, (v - 1.53) * 0.5) : -1, v - 1.53); }, 0.0035);
  add(G, bake(surf(vest, V(-0.24, wy - 0.02, -0.26), V(0.24, Y(1.56), 0.1), h * 0.8), whole, 0.7, 0.005), M.vest); await tick();
  return G;
  }
  const back = F((x, y, z) => chest(x, y, z) - 0.001 - 0.0035 * clamp((dz - z) / 0.02), 0.007);
  const buckle = (x, v, side, w = 0.042, t = 0.024) => { const p = V(x, v, side * 0.3); while (back(p.x, p.y, p.z) > 0.0075) p.z -= side * 0.002; const n = grad(back, p.x, p.y, p.z, V(0, 0, 0), 0.012).clone(); add(G, box(w, t, 0.0085, 0.004), M.black, (m) => face(m, p, V(0, 0, 0).crossVectors(V(0, 1, 0), n), V(0, 1, 0))); add(G, box(w * 0.62, 0.003, 0.0105, 0.001, 0.0008), M.dark, (m) => face(m, p, V(0, 0, 0).crossVectors(V(0, 1, 0), n), V(0, 1, 0))); };
  for (const s of [-1, 1]) {
    add(G, strapGeo([V(s * 0.1, wy, dz - 0.15), V(s * 0.1, Y(1.1), dz - 0.16), V(s * 0.097, Y(1.25), dz - 0.17), V(s * 0.093, Y(1.4), dz - 0.13), V(s * 0.09, Y(1.47), dz - 0.04), V(s * 0.093, Y(1.5), dz + 0.015), V(s * 0.09, Y(1.42), dz + 0.1), V(s * 0.086, Y(1.3), dz + 0.16), V(s * 0.082, Y(1.15), dz + 0.14), V(s * 0.08, wy, dz + 0.14)], back, { w: 0.036, t: 0.0042, n: 150 }), M.web);
    add(G, strapGeo([V(s * 0.088, Y(1.42), dz - 0.12), V(s * 0.045, Y(1.33), dz - 0.17), V(0, Y(1.235), dz - 0.17), V(-s * 0.045, Y(1.14), dz - 0.17), V(-s * 0.088, wy + 0.02, dz - 0.16)], back, { w: 0.019, t: s > 0 ? 0.0036 : 0.0024 }), M.web);
    buckle(s * 0.084, Y(1.17), 1); buckle(s * 0.1, wy + 0.075, -1);
  }
  add(G, strapGeo([V(-0.1, Y(1.345), dz - 0.17), V(0, Y(1.35), dz - 0.18), V(0.1, Y(1.345), dz - 0.17)], back, { w: 0.026, t: 0.0052 }), M.web);
  add(G, strapGeo([V(-0.09, Y(1.355), 0.2), V(0, Y(1.36), 0.2), V(0.09, Y(1.355), 0.2)], back, { w: 0.026, t: 0.005 }), M.web); buckle(0, Y(1.36), 1, 0.046, 0.032);

  // 허리 벨트, Boa, 전장부 파우치
  add(G, bandGeo(cloth, V(0, wy, core.mid(wy)), V(0, 1, 0), { w: 0.044, t: 0.006, n: 128 }), M.web);
  const boa = press(V(-0.06, wy - 0.004, 0.22), cloth, 0.009);
  add(G, cyl(0.017, 0.012), M.dark, (m) => { m.position.copy(boa); m.rotation.x = Math.PI / 2; });
  add(G, new THREE.TorusGeometry(0.017, 0.0026, 8, 40), M.steel, (m) => { m.position.copy(boa); m.position.z += 0.006; });
  const pouch = new THREE.Group(); pouch.position.copy(press(V(-0.03, wy - 0.018, -0.3), cloth, 0.034)); pouch.rotation.set(-0.05, 0.1, 0); G.add(pouch);
  add(pouch, box(0.185, 0.122, 0.066, 0.034, 0.016), M.bag); add(pouch, box(0.145, 0.07, 0.026, 0.022, 0.01), M.bag, (m) => m.position.set(0, -0.016, -0.036));
  for (const y of [0.034, 0.024]) add(pouch, box(0.13, 0.0024, 0.004, 0.001, 0.0008), M.black, (m) => m.position.set(0, y, -0.0335));
  add(pouch, box(0.005, 0.014, 0.003, 0.0015, 0.001), M.steel, (m) => m.position.set(-0.058, 0.022, -0.036));
  add(G, box(0.034, 0.024, 0.012, 0.004), M.red, (m) => { const p = press(V(-0.24, wy, -0.13), cloth, 0.013), n = grad(cloth, p.x, p.y, p.z, V(0, 0, 0)).clone(); face(m, p, V(0, 0, 0).crossVectors(V(0, 1, 0), n), V(0, 1, 0)); });

  // 무릎 위 고정 띠와 발목 끝단
  for (const l of [R, L]) for (const [a, b, t, w, th] of [[l.H, l.K, 0.9, 0.052, 0.0048], [l.K, l.A, 0.84, 0.014, 0.0025]]) add(G, bandGeo(pants, a.clone().lerp(b, t), b.clone().sub(a), { w, t: th, tilt: 0.004 }), M.web);
  // 신발과 스퍼
  const sh = shoeField(), lo = V(-0.075, -0.115, -0.105), hi = V(0.075, 0.075, 0.24), q = small ? 0.0045 : 0.0031, parts = [[bakeShoe(surf(sh.upper, lo, hi, q)), M.shoe], [surf(sh.heel, lo, hi, q), M.trim], [surf(sh.toe, lo, hi, q), M.trim], [surf(sh.stay, lo, hi, q), M.trim], [surf(sh.rand, lo, hi, q), M.trim], [surf(sh.mid, lo, hi, q), M.mid], [surf(sh.out, lo, hi, q), M.rubber]]; await tick();
  sh.spur = spurGeo(); await tick();
  const lacing = []; for (let i = 0; i < 7; i++) for (const s of [-1, 1]) lacing.push(onSurface([V(s * 0.0225, 0.05, 0.0285 + i * 0.0115), V(0, 0.055, 0.0305 + i * 0.0115 + s * 0.0006), V(-s * 0.0225, 0.05, 0.0325 + i * 0.0115)], sh.upper, 0.0046, false, 10));
  // 가죽 조각의 가장자리를 따라가는 박음질
  const line = (pts, off, n = 60) => parts.push([tubeGeo(relax(onSurface(pts, sh.upper, off, false, n), 3), 0.00055, n * 2, 5), M.stitch]);
  line([V(-0.05, -0.07, 0.068), V(-0.06, -0.061, 0.092), V(-0.06, -0.0525, 0.13), V(-0.045, -0.045, 0.18), V(0, -0.042, 0.215), V(0.045, -0.045, 0.18), V(0.06, -0.0525, 0.13), V(0.06, -0.061, 0.092), V(0.05, -0.07, 0.068)], 0.0026, 110);
  line([V(-0.031, 0.02, 0.022), V(-0.0315, 0.012, 0.055), V(-0.03, 0, 0.085), V(-0.022, 0, 0.11), V(0, 0, 0.115), V(0.022, 0, 0.11), V(0.03, 0, 0.085), V(0.0315, 0.012, 0.055), V(0.031, 0.02, 0.022)], 0.0031, 100);
  for (const s of [-1, 1]) line([V(s * 0.05, -0.066, 0.076), V(s * 0.05, -0.05, 0.09), V(s * 0.036, -0.02, 0.112)], 0.0017, 40);
  // 밑창 둘레의 박음질과 앞코의 통기 구멍
  const seam = []; for (let i = 0; i <= 96; i++) { const a = i / 96 * Math.PI * 2, z = 0.056 + 0.19 * Math.sin(a), p = V(0.075 * Math.cos(a), 0, z); p.y = -0.0705 + sh.rise(Math.min(z, 0.2)); seam.push(press(p, sh.mid, 0.0002)); } parts.push([tubeGeo(seam, 0.0006, 180, 5), M.stitch]);
  const pore = []; for (let r = 0; r < 6; r++) for (let c = -3; c <= 3; c++) { if (Math.abs(c) > (r < 2 ? 2 : 3) || (r === 5 && Math.abs(c) > 1)) continue; const p = press(V(0.002 + c * 0.0078, 0, 0.13 + r * 0.0085 - c * c * 0.0011), sh.upper, 0.0003), o = new THREE.Object3D(), d = new THREE.CircleGeometry(0.0012, 8); o.position.copy(p); o.lookAt(p.clone().add(grad(sh.upper, p.x, p.y, p.z, V(0, 0, 0)))); o.updateMatrix(); d.applyMatrix4(o.matrix); pore.push(d); } parts.push([merge(pore), M.pore]);
  const anchors = {};
  for (const [l, foot, s] of [[R, 30, -1], [L, -11, 1]]) {
    const g = new THREE.Group(); g.position.copy(l.A); g.rotation.x = foot * RAD; G.add(g); for (const [o, m] of parts) add(g, o, m); for (const p of lacing) add(g, tubeGeo(p, 0.0021, 14, 6), M.lace);
    // 발목 양말: 다리 모양을 그대로 따라 신발 안에서 바지 끝단 속까지
    add(G, surf(F((x, y, z) => smax(0.004, core(x, y, z) - 0.0022, l.A.y - 0.045 - y, y - l.A.y - 0.07, z - l.A.z - 0.06), 0.005), l.A.clone().add(V(-0.075, -0.055, -0.1)), l.A.clone().add(V(0.075, 0.08, 0.1)), 0.005), M.sock);
    const tilt = foot > 0 ? 0.2 : 0.06, hook = spur(g, sh, s, tilt); g.updateMatrix(); hook.applyMatrix4(g.matrix);
    // 인공 근섬유 경로: 앞 허리에서 두 줄이 나와 허벅지 바깥과 안쪽을 지나 무릎 뒤, 종아리로 내려가고 뒤꿈치에서 U자로 만난다
    const th = (t, a, r = 0.15) => l.H.clone().lerp(l.K, t).add(V(s * Math.sin(a) * r, 0, Math.cos(a) * r));
    const ca = (t, a, r = 0.1) => l.K.clone().lerp(l.A, t).addScaledVector(l.back, -Math.cos(a) * r).add(V(s * Math.sin(a) * r, 0, 0));
    const outer = bundle(G, [th(-0.13, 0.62), th(0.15, 0.85), th(0.42, 1.18), th(0.68, 1.55), th(0.9, 1.9), ca(0.12, 2.12), ca(0.32, 2.38), ca(0.5, 2.47), ca(0.7, 2.44)], path, hook, 1);
    const inner = bundle(G, [th(-0.13, 0.12), th(0.15, -0.12), th(0.42, -0.65, 0.12), th(0.68, -1.25, 0.09), th(0.9, -1.8, 0.09), ca(0.12, -2.12), ca(0.32, -2.38), ca(0.5, -2.47), ca(0.7, -2.44)], path, hook, 1);
    const turn = new THREE.Matrix4().makeRotationX(foot * RAD + tilt), dir = (x, y, z) => V(x, y, z).applyMatrix4(turn); hang(G, outer, inner, hook, dir(1, 0, 0), dir(0, 1, 0), dir(0, 0, 1));
    G.userData.glow = [...(G.userData.glow || []), ...outer.glow, ...inner.glow]; if (s < 0) anchors.sma = outer.at(Math.round(outer.n * 0.5), 0, 0.01);
    // 케이블: 허리 전장부에서 다리 바깥쪽을 따라 내려와 스퍼의 로드셀로 들어간다. 로드셀에서 나온 붉은 케이블은 바깥쪽 벽의 홈을 지나 크게 휘어 올라간다
    const q = (x, y, z) => V(s * x, y, z).applyMatrix4(g.matrix), c1 = press(ca(0.7, 1.8), cord, 0.0024), c2 = press(ca(0.76, 1.82), cord, 0.006);
    add(G, tubeGeo([...relax(onSurface([ca(0.7, 1.8), ca(0.55, 1.7), ca(0.3, 1.6), ca(0.08, 1.58), th(0.84, 1.56), th(0.66, 1.62), th(0.35, 1.7), th(0.1, 1.75), th(-0.12, 1.9)], cord, 0.0022, false, 60), 4)], 0.0033, 200, 8), M.black);
    add(G, tubeGeo([q(0.012, -0.0245, HEEL + 0.0092), q(0.018, -0.0245, HEEL + 0.0094), q(0.027, -0.0238, HEEL + 0.0092), q(0.04, -0.0262, HEEL + 0.0085), q(0.054, -0.02, HEEL + 0.012), q(0.0625, 0.004, HEEL + 0.02), q(0.063, 0.034, HEEL + 0.031), c2, c1], 0.0012, 110, 8), M.lead);
    await tick();
  }
  anchors.pack = pouch.position.clone().add(V(-0.05, 0, -0.04));
  G.userData.feet = [R.A, L.A]; G.userData.anchors = anchors;
  G.userData.legs = [{ ...R, hip: -13, knee: 24, abd: 4.6, foot: 30 }, { ...L, hip: 21, knee: 5, abd: -4.6, foot: -11 }]; // walker가 관절로 쓴다
  return G;
}
// 걷는 다리: 서 있는 모형(A)의 허벅지 아래를 복사해 엉덩이, 무릎, 발목, 발가락 관절로 움직인다
const ease = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
// 수축 한 번(3.8초): 와이어가 먼저 달아오르고(warmth), 이어서 줄었다가(tug) 식으면서 천천히 풀린다. 설명용 움직임이며 실제 측정값이 아니다
const CYCLE = 3.8, tug = (t) => { const u = t / CYCLE % 1; return ease(0.14, 0.44, u) * (1 - ease(0.58, 0.97, u)); }, warmth = (t) => { const u = t / CYCLE % 1; return ease(0.04, 0.32, u) * (1 - ease(0.5, 0.84, u)); };
async function walker(A, blob) {
  const G = new THREE.Group(), X = V(1, 0, 0), BALL = V(0, -0.085, 0.112), legs = A.userData.legs, bones = [], inv = [], heat = new Map([[M.sma, null], [M.tube, null], [M.sheath, null]]);
  for (let i = 0; i < 9; i++) { const b = new THREE.Bone(); b.matrixAutoUpdate = false; G.add(b); bones.push(b); inv.push(new THREE.Matrix4()); } // 0 골반, 이어서 다리마다 허벅지, 종아리, 발, 발가락
  const skel = new THREE.Skeleton(bones, inv);
  for (const l of legs) { l.u = l.K.clone().sub(l.H).normalize(); l.n = l.u.clone().add(l.d).normalize(); l.turn = new THREE.Matrix4().makeRotationX(l.foot * RAD); l.ball = BALL.clone().applyMatrix4(l.turn).add(l.A); l.side = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), l.abd * RAD); }
  A.updateMatrixWorld(true); const home = A.matrixWorld.clone().invert(), p = V(0, 0, 0), q = V(0, 0, 0), list = [];
  // 서서 뒤꿈치를 당기는 장면(pull)에서만 보이는 것: 움직이지 않는 윗몸과 반바지
  const upper = new THREE.Group(), only = [upper]; G.add(upper);
  const still = (g, k, m, seat) => { const w = new THREE.Mesh(g, k); w.castShadow = m.castShadow; w.receiveShadow = m.receiveShadow; w.renderOrder = m.renderOrder; w.frustumCulled = false; if (seat) { w.matrixAutoUpdate = false; w.matrix.copy(seat); } upper.add(w); };
  A.traverse((m) => {
    if (!m.isMesh || m.userData.blob) return; const k = m.material;
    let top = m; while (top.parent !== A) top = top.parent; // 신발 묶음 안의 부품은 모두 그 발을 따라간다
    list.push([m, k, top, home.clone().multiply(m.matrixWorld)]);
  });
  // 화면이 멈추지 않게 조금씩 나눠 만든다. 그동안 모형이 돌 수 있어 자리는 위에서 미리 재 두었다
  let t0 = performance.now();
  for (const [m, own, top, seat] of list) {
    if (performance.now() - t0 > 8) { await tick(); t0 = performance.now(); }
    if (own === M.skin) { still(m.geometry, own, m, seat); continue; }
    const g = m.geometry.clone().applyMatrix4(seat); if (seat.determinant() < 0) flip(g); g.computeBoundingBox(); if (g.boundingBox.min.y > 0.8) { still(m.geometry, own, m, seat); continue; }
    const P = g.attributes.position, n = P.count, I = new Uint8Array(n * 4), S = new Float32Array(n * 4), shoe = top !== m, cloth = own === M.pants || own === M.sock || own === M.web, a0 = cloth ? -0.05 : -0.13, a1 = cloth ? 0.02 : -0.03;
    for (let i = 0; i < n; i++) {
      p.fromBufferAttribute(P, i); const k = shoe ? (top.position.x < 0 ? 0 : 1) : p.x < 0 ? 0 : 1, l = legs[k], b = 1 + k * 4, o = i * 4;
      if (shoe) { q.subVectors(p, l.A); const t = ease(0.085, 0.145, q.z * Math.cos(l.foot * RAD) - q.y * Math.sin(l.foot * RAD)); I[o] = b + 2; I[o + 1] = b + 3; S[o] = 1 - t; S[o + 1] = t; continue; }
      const f = ease(a0, a1, q.subVectors(p, l.A).dot(l.d)), s = ease(-0.07, 0.07, q.subVectors(p, l.K).dot(l.n)), e = q.subVectors(p, l.H).dot(l.u), h = 1 - ease(-0.06, 0.1, e) * (1 - (1 - ease(0, 0.06, Math.abs(p.x))) * (1 - ease(0.1, 0.2, e))); // 두 다리 사이(샅)는 골반을 따른다
      I[o] = 0; I[o + 1] = b; I[o + 2] = b + 1; I[o + 3] = b + 2; S[o] = (1 - s) * h * (1 - f); S[o + 1] = (1 - s) * (1 - h) * (1 - f); S[o + 2] = s * (1 - f); S[o + 3] = f;
    }
    if (g.index) { // 허리 위쪽 면은 떼어 윗몸에 붙인다. 꼭짓점은 함께 쓴다
      const s = g.index.array, k = [], r = []; for (let i = 0; i < s.length; i += 3) (P.getY(s[i]) < 0.95 ? k : r).push(s[i], s[i + 1], s[i + 2]);
      if (r.length) { const u = new THREE.BufferGeometry(); for (const [a, v] of Object.entries(g.attributes)) u.setAttribute(a, v); u.setIndex(r); still(u, own, m); } g.setIndex(k);
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(I, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(S, 4));
    // 그래프가 나타내는 앞쪽 다리(오른쪽)의 근섬유만 달아오르게 재질을 따로 둔다
    let mat = own; if ((g.boundingBox.min.x + g.boundingBox.max.x) < 0 && heat.has(mat)) { if (!heat.get(mat)) { const c = mat.clone(); c.onBeforeCompile = mat.onBeforeCompile; c.customProgramCacheKey = mat.customProgramCacheKey; heat.set(mat, c); } mat = heat.get(mat); }
    const w = new THREE.SkinnedMesh(g, mat); w.castShadow = w.receiveShadow = true; w.frustumCulled = false; w.renderOrder = m.renderOrder; G.add(w); w.bind(skel, new THREE.Matrix4()); if (own === M.shorts) only.push(w);
  }
  const whole = (v) => { for (const o of only) o.visible = v; mat.visible = !v; };
  // 자세 하나를 계산한다. 가장 낮은 밑창이 바닥에 닿게 하고, 닿은 점을 돌려준다
  const mv = (c, d, D) => new THREE.Matrix4().makeRotationFromQuaternion(D).setPosition(d.clone().sub(c.clone().applyQuaternion(D))), rx = (a) => new THREE.Quaternion().setFromAxisAngle(X, a * RAD);
  const solve = (ang, g) => {
    const out = [], pts = [];
    legs.forEach((l, k) => {
      const t = (((g + k * 50) % 100) + 100) % 100, [h, n, a] = ang(t), f = n - h - a, back = l.side.clone().invert(), bend = (v) => l.side.clone().multiply(rx(v)).multiply(back);
      const Dt = bend(l.hip - h), Ds = bend(n - h - l.knee + l.hip), Df = rx(f - l.foot), K = l.K.clone().sub(l.H).applyQuaternion(Dt).add(l.H), F0 = l.A.clone().sub(l.K).applyQuaternion(Ds).add(K);
      const foot = mv(l.A, F0, Df), toe = foot.clone().multiply(mv(l.ball, l.ball, rx(-0.85 * clamp(f, 0, 48) * (1 - ease(60, 72, t)) * ease(30, 42, t))));
      out.push(mv(l.H, l.H, Dt), mv(l.K, K, Ds), foot, toe);
      [[0, -0.1, -0.085], [0, -0.1, 0.11], [0, -0.084, 0.215]].forEach((s, i) => pts.push(V(...s).applyMatrix4(l.turn).add(l.A).applyMatrix4(i === 2 ? toe : foot)));
    });
    const low = pts.reduce((b, v, i) => v.y < pts[b].y ? i : b, 0); return { out, pts, low };
  };
  // 디딘 발이 미끄러지지 않게, 발이 뒤로 간 만큼 바닥 눈금도 뒤로 보낸다
  let track = null; const STEP = 0.5;
  const belt = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { off: { value: 0 } }, vertexShader: 'varying vec3 w;void main(){w=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform float off;varying vec3 w;void main(){float f=(-w.y-off)/.2,d=fwidth(f)*.75+.006,l=1.-smoothstep(d*.6,d*1.4,abs(fract(f+.5)-.5));gl_FragColor=vec4(vec3(.36,.385,.41),l*.5*(1.-smoothstep(.3,.95,abs(w.y)))*(1.-smoothstep(.2,.36,abs(w.x))));}' });
  const mat = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 2), belt); mat.rotation.x = -Math.PI / 2; mat.position.y = 0.0003; G.add(mat);
  const soot = [blob(G, 0, 0, 0.24, 0.44), blob(G, 0, 0, 0.24, 0.44)];
  G.userData.heat = (f) => { for (const [m, v] of [[M.sma, 2.8], [M.tube, 1.6], [M.sheath, 0.09]]) if (heat.get(m)) heat.get(m).emissiveIntensity = v * f; };
  // 서서 당기는 자세. k: 0 힘을 뺐을 때, 1 인공 근섬유가 다 줄었을 때. 앞쪽 발(왼쪽)은 디딘 채로, 뒤쪽 발(오른쪽)은 발 앞쪽을 바닥에 붙이고 뒤꿈치만 들린다
  const [hind, fore] = legs, DOWN = 16, UP = 38, NEAR = 0.03; // 뒤꿈치가 들린 각도(내렸을 때, 올렸을 때), 뒤쪽 발을 앞으로 당겨 놓은 거리
  const raise = (f) => {
    const foot = mv(hind.ball, hind.ball.clone().add(V(0, 0, NEAR)), rx(f - hind.foot)), toe = foot.clone().multiply(mv(hind.ball, hind.ball, rx(-0.85 * f)));
    const pts = [[0, -0.1, -0.085], [0, -0.1, 0.11], [0, -0.084, 0.215]].map((s, i) => V(...s).applyMatrix4(hind.turn).add(hind.A).applyMatrix4(i === 2 ? toe : foot)), y = Math.min(...pts.map((v) => v.y));
    foot.elements[13] -= y; toe.elements[13] -= y; return { foot, toe, pts, A: hind.A.clone().applyMatrix4(foot) };
  };
  // 엉덩관절 H와 발목 F가 정해졌을 때 무릎의 자리를 찾아 허벅지와 종아리를 놓는다
  const reach = (l, H, F) => {
    const a = l.K.distanceTo(l.H), b = l.A.distanceTo(l.K), n = l.K.clone().sub(l.H).cross(l.A.clone().sub(l.H)).normalize(), u = F.clone().sub(H), d = Math.min(u.length(), (a + b) * 0.9995); u.normalize();
    const x = (a * a - b * b + d * d) / (2 * d), K = H.clone().addScaledVector(u, x).addScaledVector(u.clone().cross(n), Math.sqrt(Math.max(0, a * a - x * x)));
    const to = (v, w) => new THREE.Quaternion().setFromUnitVectors(v.normalize(), w.normalize());
    return [mv(l.H, H, to(l.K.clone().sub(l.H), K.clone().sub(H))), mv(l.K, K, to(l.A.clone().sub(l.K), F.clone().sub(K)))];
  };
  const sink = (() => { const l = hind, v = raise(DOWN).A.sub(l.H), r = 0.993 * (l.K.distanceTo(l.H) + l.A.distanceTo(l.K)); return Math.max(0, -v.y - Math.sqrt(r * r - v.x * v.x - v.z * v.z)); })(); // 뒤쪽 다리가 바닥에 닿도록 골반을 낮추는 높이
  G.userData.pull = (k) => {
    whole(true); const r = raise(DOWN + (UP - DOWN) * k), low = V(0, -sink, 0), I = new THREE.Matrix4(), out = [...reach(hind, hind.H.clone().add(low), r.A), r.foot, r.toe, ...reach(fore, fore.H.clone().add(low), fore.A), I, I];
    bones.forEach((b, i) => { i ? b.matrix.copy(out[i - 1]) : b.matrix.makeTranslation(0, -sink, 0); b.matrixWorldNeedsUpdate = true; }); upper.position.y = -sink;
    soot[0].position.set(r.pts[1].x, 0.0006, r.pts[1].z - 0.05 + 0.05 * k); soot[0].scale.setScalar(0.9 - 0.2 * k); soot[1].position.set(fore.A.x, 0.0006, fore.A.z + 0.05); soot[1].scale.setScalar(1);
  };
  G.userData.pose = (ang, g, n = 0) => { // n: 되풀이한 횟수. 처음으로 돌아가도 바닥 눈금(0.2 간격)이 이어지게 한다
    whole(false);
    if (!track) { track = [0]; let a = solve(ang, 0); for (let i = 1; i <= 100 / STEP; i++) { const b = solve(ang, i * STEP); track.push(track[i - 1] + b.pts[a.low].z - a.pts[a.low].z); a = b; } }
    const r = solve(ang, g), lift = -r.pts[r.low].y, i = Math.min(track.length - 2, Math.floor(g / STEP)); belt.uniforms.off.value = n * track[track.length - 1] % 0.2 + track[i] + (track[i + 1] - track[i]) * (g / STEP - i);
    bones.forEach((b, k) => { k ? b.matrix.copy(r.out[k - 1]) : b.matrix.identity(); b.matrix.elements[13] += lift; b.matrixWorldNeedsUpdate = true; });
    soot.forEach((m, k) => { const c = r.pts.slice(k * 3, k * 3 + 3), y = Math.min(...c.map((v) => v.y)) + lift; m.position.set(c[1].x, 0.0006, (c[0].z + c[2].z) / 2); m.scale.setScalar(1 - 0.45 * clamp(y / 0.12)); m.visible = y < 0.09; });
  };
  G.visible = false; return G;
}
function bakeShoe(g) { const P = g.attributes.position.array, c = new Float32Array(P.length); for (let i = 0; i < P.length; i += 3) { const inside = clamp((Math.hypot(P[i], P[i + 2] + 0.016) - 0.024) / 0.02), top = clamp((P[i + 1] + 0.032) / 0.02); c[i] = c[i + 1] = c[i + 2] = 1 - top * (1 - inside) * 0.8; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; }

/* ---------- 7. B: 상지 외골격 ---------- */
// rig: 센서 카드에서 팔을 움직일 때 쓴다. 몸과 오른팔의 밴드·센서는 빼고, 오른쪽 링크와 커프는 따로 묶어 돌려준다
async function exo(human, h, rig) {
  const curl = [[30, 18, 24], 34, 40, 45, 50]; // 왼팔은 늘어뜨리고 오른손은 살짝 든다
  const G = new THREE.Group(), P = rig ? stance(human, 0) : pose(human, { arms: { L: { ...dirs(1, 2, 13, 17, 3), pron: 8, curl }, R: { ...dirs(-1, 8, 13, 44, 6), pron: 10, curl } }, legs: { L: { hip: 1, knee: 2, abd: -4.4, foot: 0 }, R: { hip: 1, knee: 2, abd: 4.4, foot: 0 } } });
  const R = limb(P, 'R'), L = limb(P, 'L'), body = P.field(), core = gauge(P.field(noArm)), Sj = P.J('upperarm01.L'), Y = Sj.y - 0.004, wy = R.H.y + 0.06; await tick();
  const pants = pantsField(core, R, L, wy + 0.012, 0.0062, 0.055);
  if (!rig) add(G, bake(P.geo((x, y, z) => pants(x, y, z) > -0.004), body), M.skin); await tick();
  add(G, bake(surf(pants, V(-0.26, rig ? 0.5 : 0.05, -0.24), V(0.26, wy + 0.03, 0.24), h), body, 0.8, 0.0062), M.pants); await tick();
  const cloth = gauge(F((x, y, z) => Math.min(core(x, y, z), pants(x, y, z)), 0.007)), own = rig && [new THREE.Group(), new THREE.Group()];

  // 등 뒤 링크 체인 프레임: 어깨 가장 바깥과 등 가장 뒤를 재서 맞춘다
  const lat0 = press(V(0.42, Y, Sj.z - 0.02), body, 0).x, zb = press(V(0, Y - 0.12, -0.4), core, 0).z, rx = lat0 + 0.03, z0 = Sj.z - 0.02, rz = z0 - zb + 0.05, arc = (t) => V(rx * Math.sin(t), Y, z0 - rz * Math.cos(t)), N = 12, pts = [];
  for (let i = 0; i <= N; i++) pts.push(arc((-90 + 180 * i / N) * RAD));
  for (let i = 0; i < N; i++) {
    const a = pts[i], b = pts[i + 1], len = a.distanceTo(b), c = a.clone().add(b).multiplyScalar(0.5), sh = rrect(len - 0.002, 0.046, 0.006);
    if (i !== N / 2 && i !== N / 2 - 1) sh.holes.push(slot(len * 0.4, 0.026));
    add(G, plate(sh, 0.0095, 0.0014), M.white, (m) => face(m, c, b.clone().sub(a), V(0, 1, 0)));
    if (i) { add(G, cyl(0.0058, 0.05, 24), M.white, (m) => m.position.copy(a)); for (const s of [-1, 1]) add(G, cyl(0.0034, 0.003, 20), M.dark, (m) => m.position.set(a.x, Y + s * 0.0255, a.z)); }
  }
  const zp = z0 - rz - 0.012;
  add(G, box(0.07, 0.08, 0.044, 0.006, 0.003), M.white, (m) => m.position.set(0, Y, zp));
  for (const q of [-0.022, 0.022]) add(G, cyl(0.0048, 0.004, 20), M.dark, (m) => { m.position.set(0.02, Y + q, zp - 0.022); m.rotation.x = Math.PI / 2; });
  add(G, cyl(0.013, 0.47, 40), M.carbon, (m) => m.position.set(0, Y - 0.215, zp)); add(G, cyl(0.0155, 0.19, 40), M.black, (m) => m.position.set(0, Y - 0.14, zp));
  for (const v of [Y - 0.285, Y - 0.43]) {
    const back = press(V(0.066, v, -0.4), cloth, 0).z;
    add(G, box(0.19, 0.03, 0.014, 0.012), M.white, (m) => m.position.set(0, v, zp + 0.024)); add(G, box(0.044, 0.05, 0.05, 0.01, 0.003), M.white, (m) => m.position.set(0, v, zp));
    for (const s of [-1, 1]) { const d = Math.max(0.012, back - zp - 0.03); add(G, box(0.034, 0.04, d, 0.012, 0.004), M.rubber, (m) => m.position.set(s * 0.072, v, back - d / 2 + 0.002)); add(G, cyl(0.0045, 0.004, 20), M.dark, (m) => { m.position.set(s * 0.072, v, zp + 0.0165); m.rotation.x = Math.PI / 2; }); }
    add(G, bandGeo(cloth, V(0, v, core.mid(v)), V(0, 1, 0), { w: 0.03, t: 0.004, n: 128 }), M.web); add(G, box(0.05, 0.034, 0.012, 0.006), M.black, (m) => m.position.set(0, v, cloth.front(v) + 0.01));
  }

  const chip = (() => { const w = 0.0085, s = new THREE.Shape(); s.moveTo(-w, -0.008); s.lineTo(w, -0.008); s.lineTo(w, 0.0035); s.quadraticCurveTo(w * 0.9, 0.0105, 0, 0.0115); s.quadraticCurveTo(-w * 0.9, 0.0105, -w, 0.0035); s.closePath(); return plate(s, 0.0055, 0.001); })(), marks = [], anchors = {};
  for (const [s, side] of [[-1, 'R'], [1, 'L']]) {
    const S = P.J('upperarm01.' + side).clone(), E = P.J('lowerarm01.' + side).clone(), W = P.J('wrist.' + side).clone(), u = E.clone().sub(S).normalize(), f = W.clone().sub(E).normalize();
    const lat = V(s, 0, 0).addScaledVector(u, -s * u.x).normalize(), fw = V(0, 0, 0).crossVectors(lat, u).multiplyScalar(s); if (fw.z < 0) fw.negate();
    const arm = P.field((g, i) => g[i + 1] > 0.5 && (s > 0 ? g !== null : true), 0.008), mine = F((x, y, z) => s * x > 0 ? arm(x, y, z) : 0.1, 0.006), skin = F((x, y, z) => s * x > 0.05 ? body(x, y, z) : 0.1, 0.007);
    // 어깨 구동 모듈
    const mot = new THREE.Group(), mx = rx + 0.014; mot.position.set(s * mx, Y, z0); mot.rotation.z = -s * Math.PI / 2; G.add(mot);
    const c = (r, t, y, m, n = 80) => add(mot, cyl(r, t, n), m, (o) => { o.position.y = y; });
    c(0.036, 0.016, -0.016, M.white); c(0.0505, 0.013, -0.002, M.dark); c(0.047, 0.004, 0.006, M.black); c(0.0505, 0.013, 0.0145, M.dark); c(0.047, 0.004, 0.022, M.black); c(0.049, 0.005, 0.0255, M.dark);
    const cap = new THREE.Shape(), rr = 0.0465, cut = 0.036, g0 = Math.asin(cut / rr); cap.absarc(0, 0, rr, -g0, g0, false); cap.absarc(0, 0, rr, Math.PI - g0, Math.PI + g0, false); cap.closePath();
    add(mot, plate(cap, 0.012, 0.0022, 24), M.white, (o) => { o.rotation.x = -Math.PI / 2; o.rotation.z = 0.6; o.position.y = 0.033; });
    for (const a of [40, 140, 220, 320]) { const t = a * RAD - 0.6; add(mot, cyl(0.0032, 0.003, 18), M.steel, (o) => o.position.set(Math.cos(t) * 0.034, 0.0392, Math.sin(t) * 0.034)); }
    c(0.0085, 0.003, 0.0392, M.alu, 40);
    // 위팔 링크: 두 단으로 된 납작한 막대가 팔꿈치 쪽 커프까지 내려간다
    const L0 = S.distanceTo(E), C1 = S.clone().addScaledVector(u, L0 * 0.8), reach = press(C1.clone().addScaledVector(lat, 0.09), skin, 0).distanceTo(C1), m0 = V(s * (mx + 0.004), Y, z0), m1 = C1.clone().addScaledVector(lat, reach + 0.017), ld = m1.clone().sub(m0), ll = ld.length(), nx = V(0, 0, 0).crossVectors(ld, lat).normalize(), out = V(0, 0, 0).crossVectors(nx, ld).normalize();
    const [G1, G2] = rig && s < 0 ? own : [G, G], bar = (w, a, b, t, o, r = 0.004) => add(G1, plate(rrect(w, ll * (b - a), r), t, 0.0016), M.white, (m) => face(m, m0.clone().addScaledVector(ld, (a + b) / 2).addScaledVector(out, o), nx, ld));
    bar(0.036, 0.02, 1.02, 0.008, 0); bar(0.042, 0.2, 0.62, 0.014, 0.003); bar(0.03, 0.24, 0.6, 0.003, 0.011, 0.002);
    const pad = new THREE.Shape(rrect(0.05, 0.062, 0.004).getPoints(8)); add(G2, plate(pad, 0.0125, 0.002), M.white, (m) => face(m, m1.clone().addScaledVector(out, -0.001), nx, ld));
    for (const [a, b] of [[-0.013, 0.012], [0.011, 0.012], [-0.013, -0.014], [0.011, -0.014]]) add(G2, cyl(0.0034, 0.0035, 20), M.dark, (m) => along(m, m1.clone().addScaledVector(nx, a).addScaledVector(ld, b / ll).addScaledVector(out, 0.0046), out));
    // 커프: 팔 모양을 그대로 따라가는 열린 고리
    const q = V(0, 0, 0), shell = F((x, y, z) => { q.set(x, y, z).sub(C1); const t = q.dot(u); q.addScaledVector(u, -t); const d = mine(x, y, z), a = Math.atan2(q.dot(fw), q.dot(lat)); return smax(0.004, d - 0.0088, 0.0028 - d, Math.abs(t) - 0.033, (Math.abs(a + 0.25) - 1.62) * 0.045); }, 0.0016);
    add(G2, surf(shell, C1.clone().addScalar(-0.1), C1.clone().addScalar(0.1), 0.0026), M.white); await tick();
    if (rig && s < 0) { G.userData.move = { link: G1, cuff: G2, m0, reach }; continue; }
    // 근육 힘 센서: 어깨 앞, 위팔 앞뒤, 아래팔
    const stick = (p, up, o) => { press(p, skin, o); const n = grad(skin, p.x, p.y, p.z, V(0, 0, 0), 0.009).clone(), y = up.clone().addScaledVector(n, -up.dot(n)).normalize(); add(G, chip, M.red, (m) => face(m, p.clone().addScaledVector(n, 0.0022), V(0, 0, 0).crossVectors(y, n), y)); marks.push(p.clone().addScaledVector(n, 0.004)); return { p, n, y }; };
    // 밴드 위 센서: 밴드와 같은 단면에서 바깥으로 나가 표면을 찾는다
    const seat = (a, b, t, v) => { const p = a.clone().lerp(b, t), y = a.clone().sub(b).normalize(); v = v.clone().addScaledVector(y, -v.dot(y)).normalize(); for (let i = 0; i < 80 && mine(p.x, p.y, p.z) < 0.0034; i++) p.addScaledVector(v, 0.0015); add(G, chip, M.red, (m) => face(m, p.clone().addScaledVector(v, 0.0026), V(0, 0, 0).crossVectors(y, v), y)); marks.push(p.clone().addScaledVector(v, 0.004)); return { p }; };
    const mid = (a, b, t, v, r = 0.09) => a.clone().lerp(b, t).addScaledVector(v, r), fu = fw.clone().addScaledVector(f, -fw.dot(f)).normalize();
    for (const [a, b, t] of [[S, E, 0.52], [E, W, 0.24]]) add(G, bandGeo(mine, a.clone().lerp(b, t), b.clone().sub(a), { w: 0.03, t: 0.0026 }), M.patch);
    const front = seat(S, E, 0.52, fw), rear = seat(S, E, 0.52, fw.clone().negate()); seat(E, W, 0.24, fu.clone().addScaledVector(lat, 0.5));
    const d0 = press(mid(S, E, 0.16, fw.clone().addScaledVector(lat, 0.55).normalize(), 0.11), skin, 0), dn = grad(skin, d0.x, d0.y, d0.z, V(0, 0, 0), 0.01).clone(), dy = u.clone().addScaledVector(dn, -u.dot(dn)).normalize(), dx = V(0, 0, 0).crossVectors(dy, dn), dg = dx.clone().add(dy).normalize();
    add(G, strapGeo([-1, -0.5, 0, 0.5, 1].map((t) => d0.clone().addScaledVector(dg, t * 0.019).addScaledVector(dn, 0.01)), skin, { w: 0.038, t: 0.0022, n: 14 }), M.patch); stick(d0.clone().addScaledVector(dn, 0.02), u.clone().negate(), 0.0026);
    if (s > 0) { anchors.motor = V(s * (mx + 0.035), Y, z0); anchors.fmg = rear.p.clone(); anchors.front = front.p.clone(); }
  }
  G.userData.feet = [R.A, L.A]; G.userData.Y = Y; G.userData.marks = marks; G.userData.anchors = anchors;
  return G;
}

/* ---------- 8. 스마트 의류: SMA 와이어가 든 PTFE 튜브를 품은 검은 천 띠 ---------- */
// 평직: 날실과 씨실의 높이를 비교해 위로 올라온 실을 고르고, 실의 둥근 면과 꼬임, 실 사이의 그늘을 픽셀마다 계산한다. 멀어서 뭉개지는 곳은 평평하게 섞는다
const WEAVE = `#include <normal_fragment_maps>
{
  vec3 q0=dFdx(-vViewPosition),q1=dFdy(-vViewPosition);vec2 a0=dFdx(vL),a1=dFdy(vL);float dt=a0.x*a1.y-a1.x*a0.y<0.?-1.:1.;
  vec3 X=normalize(q0*a1.y-q1*a0.y)*dt,Z=normalize(q1*a0.x-q0*a1.x)*dt;
  vec2 u=vL/.048;u+=vec2(.13*sin(vL.y*2.9)+.05*sin(vL.y*11.7),.11*sin(vL.x*3.1)+.05*sin(vL.x*13.1));
  vec2 id=floor(u),f=fract(u)-.5;float px=max(fwidth(u.x),fwidth(u.y)),near=1.-smoothstep(.2,.55,px),fine=1.-smoothstep(.05,.16,px);
  float sg=mod(id.x+id.y,2.)<.5?1.:-1.,ax=f.x*2.,az=f.y*2.,pw=sqrt(max(0.,1.-ax*ax)),pf=sqrt(max(0.,1.-az*az));
  float hA=.3*pw+sg*.22*cos(PI*f.y),hB=.3*pf-sg*.22*cos(PI*f.x);bool A=hA>hB;
  float tw=sin((A?u.y*2.5+ax*.32:u.x*2.5+az*.32)*6.2832)*fine,hs=fract(sin(A?id.x*12.9898:id.y*78.233+3.)*43758.5453);
  vec3 nl=A?vec3(ax*.85,pw+.4,sg*.6*sin(PI*f.y)+tw*.16):vec3(-sg*.6*sin(PI*f.x)+tw*.16,pf+.4,az*.85);
  nl=mix(vec3(0.,1.,0.),nl,near);normal=normalize(normal*nl.y+X*nl.x+Z*nl.z);
  diffuseColor.rgb*=mix(.82,mix(.2,1.,smoothstep(-.02,.46,max(hA,hB)))*(1.+.1*tw),near)*(.86+.24*hs);
}`;
async function textile(env) {
  const S = new THREE.Scene(), G = new THREE.Group(); S.environment = env; S.environmentIntensity = 1; S.add(G);
  const sun = new THREE.DirectionalLight('#fff7ee', 3.4); sun.position.set(-4, 8, 7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 4; sun.shadow.normalBias = 0.02; sun.shadow.bias = -0.0005;
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 7, bottom: -7, near: 1, far: 26 }); S.add(sun);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.ShadowMaterial({ opacity: 0.24 })); wall.position.z = -2.4; wall.receiveShadow = true; S.add(wall);
  // 모든 부품을 띠의 좌표(s: 길이, a: 폭, h: 두께)로 만들어 두고, 매 장면 휘어진 띠를 따라 옮긴다
  const S0 = -11, END = 3.1, HALF = 1.5, TIP = END + 2.2, R = 0.16, parts = [], f = small ? 0.6 : 1;
  const hump = (a, k) => Math.exp(-Math.pow(a / k, 2)), sm = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
  const lift = (s, a) => 0.07 * Math.sin(s * 1.7 + a) * a * a / 2.2 - 0.05 * a * a;
  const make = (L, N, idx, mat, cast = true) => {
    const g = new THREE.BufferGeometry(), n = L.length / 3, uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) { uv[i * 2] = L[i * 3]; uv[i * 2 + 1] = L[i * 3 + 1]; }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('sa', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.castShadow = cast; m.receiveShadow = true; G.add(m); parts.push({ g, L: new Float32Array(L), N: new Float32Array(N), n }); return m;
  };
  // 천과 테이프: 두께 h(a)를 가진 면. side 1은 앞면, -1은 뒷면
  const sheet = (half, end, h, side, mat, cast) => {
    const ns = Math.round(210 * f), na = Math.round(64 * f), L = [], N = [], idx = [];
    for (let i = 0; i <= ns; i++) for (let c = 0; c <= na; c++) {
      const s = S0 + (end - S0) * i / ns, a = (c / na * 2 - 1) * half, H = (s, a) => h(a) + lift(s, a), da = (H(s, a + 0.01) - H(s, a - 0.01)) / 0.02, ds = (H(s + 0.02, a) - H(s - 0.02, a)) / 0.04, l = Math.hypot(1, da, ds) * side;
      L.push(s, a, H(s, a)); N.push(-ds / l, -da / l, 1 / l);
    }
    for (let i = 0; i < ns; i++) for (let c = 0; c < na; c++) { const a = i * (na + 1) + c, b = a + na + 1; side > 0 ? idx.push(a, b, a + 1, b, b + 1, a + 1) : idx.push(a, a + 1, b, b, a + 1, b + 1); }
    return make(L, N, idx, mat, cast);
  };
  // 튜브, 와이어, 실: 띠를 따라가는 가는 관
  const pipes = (list, mat, k, cast) => {
    const L = [], N = [], idx = [];
    for (const { s0, s1, n, r, at } of list) {
      const base = L.length / 3;
      for (let i = 0; i <= n; i++) { const u = i / n, s = s0 + (s1 - s0) * u, [a, h] = at(s, u); for (let j = 0; j < k; j++) { const g = j / k * Math.PI * 2, x = Math.cos(g), y = Math.sin(g); L.push(s, a + x * r, h + y * r); N.push(0, x, y); } }
      for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) { const a = base + i * k + j, d = base + i * k + (j + 1) % k; idx.push(a, d, a + k, d, d + k, a + k); }
    }
    return make(L, N, idx, mat, cast);
  };
  const cloth = std('#111215', 0.92, 0, { sheen: 0.7, sheenRoughness: 0.4, sheenColor: C('#3d424b'), specularIntensity: 0.5, side: THREE.DoubleSide });
  cloth.onBeforeCompile = (s) => { s.vertexShader = 'attribute vec2 sa;varying vec2 vL;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvL=sa;'); s.fragmentShader = 'varying vec2 vL;\n' + s.fragmentShader.replace('#include <normal_fragment_maps>', WEAVE); };
  cloth.customProgramCacheKey = () => 'strip';
  const thread = std('#3b3f47', 0.8, 0, { sheen: 0.6, sheenColor: C('#8a919c') }), wire = std('#8b9097', 0.28, 1, { emissive: '#ff3a1c', emissiveIntensity: 0 });
  const tube = std('#e3ebf0', 0.16, 0, { clearcoat: 1, clearcoatRoughness: 0.08, transparent: true, opacity: 0.42, depthWrite: false, emissive: '#ff3a1c', emissiveIntensity: 0 }), film = std('#0d0f12', 0.12, 0, { clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 0.8, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide });
  const close = (a) => 1 - Math.pow(Math.abs(a) / HALF, 14); // 양옆에서 앞면과 뒷면이 붙는다
  sheet(HALF, END, (a) => (0.03 + 0.05 * sm((0.52 - Math.abs(a)) / 0.14) + 0.14 * hump(a, 0.25)) * close(a), 1, cloth); await tick();
  sheet(HALF, END, (a) => -0.02 * close(a), -1, cloth);
  // 튜브 하나 안에 와이어 3가닥이 있고, 튜브 끝을 지나면서 조금씩 벌어진다
  const core = (s) => { const d = Math.max(0, s - END); return -0.1 + 0.06 * Math.sin(d * 1.3) * sm(d / 2); };
  pipes([210, 90, 330].map((g, i) => ({ s0: S0, s1: 9.5, n: Math.round(260 * f), r: 0.03, at(s) { const d = Math.max(0, s - TIP), k = i - 1; return [0.075 * Math.cos(g * RAD) + k * 0.2 * Math.pow(d, 1.3), core(s) + 0.075 * Math.sin(g * RAD) + 0.05 * k * d]; } })), wire, 8);
  const tubes = pipes([{ s0: S0, s1: TIP, n: Math.round(240 * f), r: R, at: (s) => [0, core(s)] }], tube, 20); tubes.renderOrder = 1;
  const tape = sheet(1.28, END - 0.12, (a) => -0.028 - 0.255 * hump(a, 0.21) - 0.012 * Math.sin(a * 9), -1, film, false); tape.renderOrder = 2; await tick();
  // 터널 양옆의 박음질과 풀린 올
  const rnd = (i) => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }, sew = [], hair = [];
  for (const o of [-0.56, 0.56]) for (let s = -9; s < END - 0.1; s += 0.17) sew.push({ s0: s, s1: s + 0.115, n: 4, r: 0.014, at: (x, u) => [o, 0.036 + lift(x, o) + 0.012 * Math.sin(u * Math.PI)] });
  for (let i = 0; i < (small ? 90 : 170); i++) { const o = (rnd(i) * 2 - 1) * HALF, l = 0.05 + 0.32 * Math.pow(rnd(i + 500), 2.4), k = (rnd(i + 900) - 0.5) * 0.9, z = (rnd(i + 1300) - 0.5) * 0.5; hair.push({ s0: END - 0.04, s1: END + l, n: 4, r: 0.0085, at: (s, u) => [o + k * l * u * u, lift(END, o) + 0.01 + z * l * u * u] }); }
  pipes(sew, thread, 5, false); pipes(hair, thread, 4);

  // 수축 c(0~1): 왼쪽 끝을 붙잡은 채 길이가 4.5% 줄고, 늘어져 있던 물결이 펴지며 팽팽해진다
  let c = 0; const HOLD = -6.5, pulled = (s) => s - 0.045 * c * (s - HOLD);
  // 띠의 길: 가운데에서 반 바퀴 비틀려 왼쪽은 천, 오른쪽은 테이프를 붙인 뒷면이 보인다
  const NF = 260, X0 = -11.2, X1 = 10, fr = new Float32Array((NF + 1) * 12), P = V(0, 0, 0), Q = V(0, 0, 0), T = V(0, 0, 0), Up = V(0, 0, 0), Fw = V(0, 0, 0), A = V(0, 0, 0), B = V(0, 0, 0);
  const way = (x, t, o) => o.set(x, 0.3 * (1 - 0.5 * c) * Math.sin(x * 0.62 + t * 0.5) + 0.05 * x, 0.42 * (1 - 0.4 * c) * Math.sin(x * 0.55 - t * 0.42 + 1) - 0.02 * x * x * (x > END ? 1 : 0.2));
  const bend = (t, q) => {
    const mid = -1.5 + 1.3 * q + 0.18 * Math.sin(t * 0.5);
    for (let i = 0; i <= NF; i++) {
      const x = X0 + (X1 - X0) * i / NF; way(x, t, P); way(x + 0.02, t, Q); T.subVectors(Q, P).normalize();
      Up.set(0, 1, 0).addScaledVector(T, -T.y).normalize(); Fw.crossVectors(T, Up);
      const g = -0.42 + (Math.PI + 0.2) * sm((x - mid + 1.9) / 3.8) + 0.14 * Math.sin(t * 0.7 + x * 0.5), c = Math.cos(g), s = Math.sin(g);
      A.copy(Up).multiplyScalar(c).addScaledVector(Fw, s); B.copy(Fw).multiplyScalar(c).addScaledVector(Up, -s);
      const o = i * 12; P.toArray(fr, o); T.toArray(fr, o + 3); A.toArray(fr, o + 6); B.toArray(fr, o + 9);
    }
    const v = new Float32Array(12);
    for (const { g, L, N, n } of parts) {
      const p = g.attributes.position.array, m = g.attributes.normal.array; let old = NaN;
      for (let i = 0; i < n; i++) {
        const j = i * 3; // 같은 줄의 점은 길이 좌표가 같으므로 띠의 자리를 한 번만 구한다
        if (L[j] !== old) { old = L[j]; const u = clamp((pulled(old) - X0) / (X1 - X0)) * NF, k = Math.min(NF - 1, u | 0), w = u - k, o = k * 12; for (let e = 0; e < 12; e++) v[e] = fr[o + e] + (fr[o + 12 + e] - fr[o + e]) * w; }
        const a = L[j + 1], h = L[j + 2], x = N[j], y = N[j + 1], z = N[j + 2];
        for (let e = 0; e < 3; e++) { p[j + e] = v[e] + v[6 + e] * a + v[9 + e] * h; m[j + e] = v[3 + e] * x + v[6 + e] * y + v[9 + e] * z; }
      }
      g.attributes.position.needsUpdate = g.attributes.normal.needsUpdate = true;
    }
  };
  const cam = new THREE.PerspectiveCamera(20, 1, 5, 80);
  return { S, cam, sun, set(q, t, W, H) {
    c = tug(t); bend(t, q); const b = warmth(t); wire.emissiveIntensity = 1.5 * b; tube.emissiveIntensity = 0.12 * b; // 전류가 흐르면 와이어가 달아오르고, 이어서 줄어든다
    const n = W <= 900, px = Math.max(W / 14.4, H / (n ? 17 : 10.2)), vh = H / px, D = vh / 2 / Math.tan(10 * RAD), x = 6.6 - vh * W / H / 2, y = (n ? 0.32 : 0.33) - 0.5;
    G.rotation.z = n ? 0.3 : 0.06; cam.aspect = W / H; cam.near = D - 14; cam.far = D + 20; cam.position.set(x, y * vh + (n ? 0.9 : 0.1), D); cam.updateProjectionMatrix();
  } };
}

/* ---------- 8-1. 압력 센서(BFS): 기압 센서 위에 실리콘을 굳힌 센서(최종으로 고른 Coverless 구조) ---------- */
// 모양은 어림값이다. 기판의 폭이 2, 윗면이 y=0, 칩의 가운데가 원점이다. 부를 때마다 하나씩 내주는 함수를 돌려준다
// 지금은 센서가 밴드 안에 가려 단면(slice)만 쓴다. 통째로 다시 보일 때를 위해 남겨 둔다
async function bfs() {
  const flat = (g, y = 0) => g.rotateX(-Math.PI / 2).translate(0, y, 0);
  // 기판의 윤곽: 앞은 모서리가 둥근 사각형, 뒤는 반원. 가운데에서 잰 거리로 다룬다
  const N = 144, far = (a) => { const x = Math.cos(a), y = Math.sin(a); if (y >= 0) return 1; let lo = 0.9, hi = 1.6; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2, u = Math.abs(x * m) - 0.88, v = -y * m - 0.98; Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0) < 0.12 ? lo = m : hi = m; } return lo; };
  const outline = (k) => Array.from({ length: N }, (_, i) => { const a = i / N * Math.PI * 2, r = far(a) * k; return new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r); });
  // 윗면 인쇄: 흰 바탕, 실리콘 자리를 나타내는 원, 단자 이름, 옅은 배선
  const ink = document.createElement('canvas'), K = 1 / 2.4, sz = small ? 512 : 1024; ink.width = ink.height = sz; const c = ink.getContext('2d'); c.fillStyle = '#eceeee'; c.fillRect(0, 0, sz, sz); c.setTransform(sz * K, 0, 0, -sz * K, sz / 2, sz / 2);
  const PX = [0, 1, 2, 3, 4, 5].map((i) => -0.7 + 0.28 * i); c.strokeStyle = '#d3d7d8'; c.lineWidth = 0.022; for (const x of PX) { c.beginPath(); c.moveTo(x, -0.86); c.lineTo(x, -0.62); c.lineTo(x * 0.3, -0.36); c.lineTo(x * 0.3, 0); c.stroke(); }
  c.strokeStyle = '#3b3f45'; c.lineWidth = 0.014; c.beginPath(); c.arc(0, 0, 0.66, 0, 7); c.stroke(); c.scale(1, -1); c.fillStyle = '#24272b'; c.font = '700 .13px Archivo,Arial,sans-serif'; c.textAlign = 'center'; [...'GPOICV'].forEach((k, i) => c.fillText(k, PX[i], 0.7));
  const print = new THREE.CanvasTexture(ink); print.colorSpace = THREE.SRGBColorSpace; print.anisotropy = 8; print.repeat.set(K, K); print.offset.set(0.5, 0.5);
  const mask = std('#ffffff', 0.42, 0, { map: print, clearcoat: 0.3, clearcoatRoughness: 0.4 }), fr4 = std('#6d6a45', 0.7), gold = std('#d8a546', 0.26, 1), hole = std('#08090a', 0.9), can = std('#c4c0b8', 0.3, 0.9), tan = std('#8c6a4c', 0.5), hot = std('#351a15', 0.25, 0.3, { clearcoat: 0.6, emissive: '#ff2a12', emissiveIntensity: 0 });
  // 실리콘: 가운데에서 바깥으로 퍼지는 고리를 이어 윗면, 둥근 모서리, 옆면을 만든다
  const AN = small ? 72 : 112, gel = std('#dfeaf0', 0.1, 0, { clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, opacity: 0.3, depthWrite: false });
  gel.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', '{float fr=pow(1.-clamp(abs(dot(normal,normalize(vViewPosition))),0.,1.),2.2);diffuseColor.a=clamp(opacity+.42*fr+dot(totalSpecular,vec3(.45)),0.,1.);}\n#include <opaque_fragment>'); }; gel.customProgramCacheKey = () => 'gel';
  const silicone = (H) => {
    const rings = [], e = 0.06; for (let i = 0; i <= 30; i++) rings.push([i / 30 * (1 - e), H]);
    for (let i = 1; i <= 6; i++) { const a = i / 6 * Math.PI / 2; rings.push([1 - e + e * Math.sin(a), H - e * (1 - Math.cos(a))]); } for (let i = 1; i <= 5; i++) rings.push([1, (H - e) * (1 - i / 5)]);
    const P = new Float32Array(rings.length * AN * 3), ix = []; rings.forEach(([s, y], i) => { for (let j = 0; j < AN; j++) { const a = j / AN * Math.PI * 2, r = s * (1 + (far(a) - 1) * s * s), n = (i * AN + j) * 3, d = i * AN + (j + 1) % AN; P[n] = Math.cos(a) * r; P[n + 1] = y; P[n + 2] = -Math.sin(a) * r; if (i) ix.push(n / 3 - AN, n / 3, d, n / 3 - AN, d, d - AN); } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
  };
  const B = new THREE.Group(); add(B, flat(plate(new THREE.Shape(outline(1)), 0.14, 0.012, 1), -0.07), fr4);
  add(B, flat(new THREE.ShapeGeometry(new THREE.Shape(outline(0.985))), -0.1415), std('#e9ebeb', 0.45, 0, { side: THREE.DoubleSide })); // 밴드에 닿는 뒷면
  // 단자에서 나와 피부와 밴드 사이로 빠지는 전선 6가닥
  PX.forEach((x, i) => add(B, tubeGeo([[1, -0.02, 0.86], [1, 0.12, 0.9], [1, 0.17, 1.08], [0.9, 0.2, 1.4], [0.76, 0.34, 1.8], [0.7, 0.62, 2.6]].map(([k, y, z]) => V(x * k, y, z)), 0.042, 40, 8), i % 2 ? M.black : M.lead));
    for (const x of PX) { add(B, flat(new THREE.RingGeometry(0.05, 0.1, 32), 0.006), gold).position.set(x, 0, 0.86); add(B, flat(new THREE.CircleGeometry(0.052, 24), 0.007), hole).position.set(x, 0, 0.86); }
    for (const s of [-1, 1]) { add(B, box(0.84, 0.1, 0.02, 0.01, 0.004), gold).position.set(s * 0.44, -0.07, 1.094); add(B, flat(new THREE.CircleGeometry(0.085, 32), 0.007), hole).position.set(s * 0.82, 0, 0); add(B, box(0.5, 0.1, 0.02, 0.01, 0.004), gold, (m) => { m.rotation.y = Math.PI / 2; m.position.set(s * 0.995, -0.07, 0.62); }); }
    add(B, flat(box(0.44, 0.44, 0.1, 0.04, 0.015), 0.05), can);
    for (const [x, z, r] of [[-0.42, -0.16, 0], [0.42, 0.1, 0], [0.08, 0.42, Math.PI / 2]]) for (const [d, w, m] of [[0, 0.09, tan], [-0.065, 0.045, can], [0.065, 0.045, can]]) add(B, flat(box(w, 0.09, 0.08, 0.008, 0.004), 0.04), m, (o) => { o.rotation.y = r; o.position.set(x + d * Math.cos(r), 0, z - d * Math.sin(r)); });
  join(B); await tick();
  add(B, flat(new THREE.ShapeGeometry(new THREE.Shape(outline(0.985))), 0.002), mask).castShadow = false; add(B, flat(box(0.33, 0.33, 0.05, 0.02, 0.005), 0.12), hot).castShadow = false;
  add(B, silicone(GEL), gel, (m) => { m.castShadow = m.receiveShadow = false; m.renderOrder = 2; }); await tick();
  // 실리콘이 피부(z=0)에 1.5mm 눌린 자세로 놓는다. 전선은 옆으로 빠진다
  // heat(f): 근육이 밀어 올릴수록 실리콘이 납작해지고 칩과 실리콘이 붉어진다
  return () => {
    const o = B.clone(); let core, top, jelly; o.scale.setScalar(BOARD); o.rotation.set(-Math.PI / 2, Math.PI, 0);
    o.traverse((m) => { if (m.material === hot) core = m.material = hot.clone(); else if (m.material === gel) { top = m; jelly = gel.clone(); jelly.onBeforeCompile = gel.onBeforeCompile; jelly.customProgramCacheKey = gel.customProgramCacheKey; jelly.emissive.set('#ff2a12'); m.material = jelly; } });
    o.userData.heat = (f) => { const k = 1 - 0.2 * f; core.emissiveIntensity = 3 * f; jelly.emissiveIntensity = 1.4 * f; top.scale.y = k; o.position.z = GEL * k * BOARD - 0.0015; }; return o;
  };
}

/* ---------- 8-2. 동작 의도 인식: 상지 외골격과 센서를 차고 오른팔을 들었다 내리는 사람 ---------- */
// 센서 자리: 전면 삼각근, 이두근, 삼두근, 상완요골근 / 등, 위팔, 아래팔. 동작: 어깨 각도 0~70도
const RAISE = [0, 14, 28, 42, 56, 70]; // 이 각도의 자세를 미리 계산해 두고 사이를 잇는다
const morph = (L) => { const g = L[0]; for (const k of ['position', 'normal', 'color']) if (g.attributes[k]) g.morphAttributes[k] = L.slice(1).map((o) => o.attributes[k]); return g; };
const stance = (human, a) => { const curl = [[26, 14, 18], 22, 26, 30, 34], leg = (abd) => ({ hip: 1, knee: 2, abd, foot: 0 }); return pose(human, { arms: { L: { ...dirs(1, 2, 10, 14, 3), pron: 10, curl }, R: { ...dirs(-1, 3 + a, 10, 14, 4), pron: 24, curl } }, legs: { L: leg(-4.4), R: leg(4.4) } }); };
async function wearer(human, h) {
  const G = await exo(human, h, true), { link, cuff, m0, reach } = G.userData.move, bodies = [], upper = [], fore = [], tape = [], spots = []; G.userData = {}; join(G);
  for (const a of RAISE) {
    const P = stance(human, a), body = P.field(() => true, 0.014), arm = P.field((g, i) => g[i + 1] > 0.5, 0.008), mine = F((x, y, z) => x < 0 ? arm(x, y, z) : 0.1, 0.006), skin = F((x, y, z) => x < -0.05 ? body(x, y, z) : 0.1, 0.007); await tick();
    bodies.push(bake(P.geo((x, y) => y > 0.5), body));
    const S = P.J('upperarm01.R').clone(), E = P.J('lowerarm01.R').clone(), W = P.J('wrist.R').clone(), u = E.clone().sub(S).normalize(), f = W.clone().sub(E).normalize(), lat = V(-1, 0, 0).addScaledVector(u, u.x).normalize(), fw = V(0, 0, 0).crossVectors(u, lat).normalize(); if (fw.z < 0) fw.negate();
    const fu = fw.clone().addScaledVector(f, -fw.dot(f)).normalize(), T1 = 0.6, T2 = 0.27;
    // 축에서 v 쪽으로 나가 면을 찾는다(off 0이면 피부, 아니면 밴드 겉면). n: 바깥, y: 팔을 따라 어깨 쪽
    const seat = (a, b, t, v, f = mine, off = 0) => { const p = a.clone().lerp(b, t), y = a.clone().sub(b).normalize(), n = v.clone().addScaledVector(y, -v.dot(y)).normalize(); for (let i = 0; i < 240 && f(p.x, p.y, p.z) < off; i++) p.addScaledVector(n, 0.0005); return { p, n, y }; };
    // 센서는 피부 위에 놓이고, 밴드와 테이프가 그 위를 덮어 볼록해진다
    const over = (f, ...L) => F((x, y, z) => { let d = f(x, y, z); for (const { p, n } of L) { const X = x - p.x, Y = y - p.y, Z = z - p.z, k = X * n.x + Y * n.y + Z * n.z, b = Math.max(Math.sqrt(Math.max(0, X * X + Y * Y + Z * Z - k * k)) - 0.0145, k - 0.0045, -k - 0.02), g = Math.max(0, 0.006 - Math.abs(d - b)); d = Math.min(d, b) - g * g / 0.024; } return d; }, 0.006);
    const lay = (s) => { grad(mine, s.p.x, s.p.y, s.p.z, s.n, 0.01); s.y.addScaledVector(s.n, -s.y.dot(s.n)).normalize(); return s; }; // 피부에 나란하게 눕힌다
    const s1 = lay(seat(S, E, T1, fw)), s2 = lay(seat(S, E, T1, fw.clone().negate())), s3 = lay(seat(E, W, T2, fu.clone().addScaledVector(lat, 0.55))), onU = over(mine, s1, s2), onF = over(mine, s3), fine = { t: 0.0045, HS: [-1, -0.5, 0, 0.5, 1], U: [-1, -1, -0.92, -0.72, -0.5, -0.25, 0, 0.25, 0.5, 0.72, 0.92, 1, 1] };
    upper.push(bandGeo(onU, S.clone().lerp(E, T1), u, { w: 0.062, n: 192, M: 120, ...fine })); fore.push(bandGeo(onF, E.clone().lerp(W, T2), f, { w: 0.054, ...fine }));
    const d0 = press(S.clone().addScaledVector(u, S.distanceTo(E) * 0.17).addScaledVector(fw.clone().addScaledVector(lat, 0.7).normalize(), 0.1), skin, 0), dn = grad(skin, d0.x, d0.y, d0.z, V(0, 0, 0), 0.012).clone(), dy = u.clone().addScaledVector(dn, -u.dot(dn)).normalize();
    tape.push(strapGeo([-1, -0.5, 0, 0.5, 1].map((t) => d0.clone().addScaledVector(dy, t * 0.045).addScaledVector(dn, 0.01)), over(skin, { p: d0, n: dn }), { w: 0.044, t: 0.002, n: 18 }));
    // 외골격: 위팔 커프는 팔을 따라가고, 링크는 어깨 모터에서 커프를 향해 돈다
    const C1 = S.clone().addScaledVector(u, S.distanceTo(E) * 0.8), ld = C1.clone().addScaledVector(lat, reach + 0.017).sub(m0).normalize(), out = V(0, 0, 0).crossVectors(V(0, 0, 0).crossVectors(ld, lat).normalize(), ld).normalize();
    spots.push([{ p: d0, n: dn, y: dy.negate() }, s1, s2, s3, seat(S, E, T1, lat.clone().multiplyScalar(0.8).addScaledVector(fw, -1), onU, 0.0075), seat(E, W, T2, lat.clone().addScaledVector(fu, -0.75), onF, 0.0065), { p: m0.clone(), n: out, y: ld.negate() }, { p: C1, n: lat, y: u.clone().negate() }]);
    await tick();
  }
  add(G, morph(bodies), M.skin); add(G, morph(upper), M.strap); add(G, morph(fore), M.strap); add(G, morph(tape), M.patch);
  // 0~3 압력 센서(자리만 두고 화면 쪽에서 채운다), 4~5 관성 센서, 6 링크, 7 커프
  const hold = new THREE.Object3D(), kit = spots[0].map(({ p, n, y }, i) => {
    let D = new THREE.Group();
    if (i > 5) { D = i === 6 ? link : cuff; face(hold, p, V(0, 0, 0).crossVectors(y, n), y); hold.updateMatrix(); const inv = hold.matrix.clone().invert(); for (const c of D.children) { c.updateMatrix(); c.applyMatrix4(inv); } join(D); }
    else if (i > 3) { add(D, box(0.036, 0.042, 0.014, 0.006, 0.002), M.white, (o) => { o.position.z = 0.006; }); add(D, box(0.022, 0.026, 0.002, 0.003, 0.0006), M.dark, (o) => { o.position.z = 0.0136; }); }
    G.add(D); return { at: G.children.length - 1, way: spots.map((s) => s[i]) };
  });
  G.userData.kit = kit; return G;
}
// 화면 쪽: 조명을 비추고, index.html의 sense(u)가 알려 주는 팔 각도와 근육 압력에 맞춰 움직인다
const BOARD = 0.0125, GEL = 0.32, LENS = 0.036; // 센서 기판 폭의 절반(m), 실리콘 두께(기판 폭의 절반이 1), 확대 화면에 담는 높이(m)
// 확대 화면에서만 센서 한가운데(y=0)를 팔과 직각으로 자른 단면을 보인다. 밴드는 어깨 쪽 절반을 덜어 내고, 잘린 안쪽은 밴드 속으로 칠한다
// u.cut: 눈 좌표를 센서 좌표로 바꾸는 행렬, u.on: 자를지, u.at·u.dir·u.rise: 센서 자리와 바깥 방향, 피부가 올라온 높이(m), body: 몸인지(아니면 밴드)
function cutaway(m, u, body) {
  const c = m.clone(), base = m.onBeforeCompile, foam = 'vec3(.044,.048,.056)*(.82+.36*fract(sin(dot(floor(gl_FragCoord.xy*.6),vec2(12.99,78.23)))*43758.5))';
  c.onBeforeCompile = (s) => {
    base(s); Object.assign(s.uniforms, { cutM: u.cut, cutOn: u.on, cutP: u.at, cutN: u.dir, cutB: u.rise });
    // 근육이 부풀어 센서 아래의 피부가 올라온다
    if (body) s.vertexShader = 'uniform float cutOn;uniform float cutB;uniform vec3 cutP;uniform vec3 cutN;\n' + s.vertexShader.replace('#include <morphtarget_vertex>', '#include <morphtarget_vertex>\n{ vec3 e=transformed-cutP; transformed+=cutN*cutOn*cutB*exp(-dot(e,e)/.0011); }');
    s.fragmentShader = 'uniform mat4 cutM;uniform float cutOn;vec3 cutL=vec3(0.);\n' + s.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      if(cutOn>.5){ cutL=(cutM*vec4(-vViewPosition,1.)).xyz; if(${body ? 'cutL.y<-.0315||length(vec2(cutL.x,cutL.z+.045))>.06+.25*max(cutL.y,0.)' : 'cutL.y>0.'}) discard; }`)
      .replace('#include <opaque_fragment>', `if(cutOn>.5){ ${body ? `outgoingLight=cutL.y<0.?${foam}:mix(vec3(.42),outgoingLight*.5,smoothstep(.0004,.0012,cutL.y));` : `outgoingLight=gl_FrontFacing?outgoingLight+.16*(1.-smoothstep(0.,.006,-cutL.y)):${foam};`} }\n#include <opaque_fragment>`);
  };
  c.customProgramCacheKey = () => m.customProgramCacheKey() + 'cut' + !!body; return c;
}
// 잘린 센서의 단면: 기판, 칩, 실리콘. 단위와 자세는 센서와 같다(x 옆, z 바깥, 앞면이 +y)
function slice(spark) {
  const G = new THREE.Group(), top = new THREE.Group(), slab = (g, w, h, z, d, color) => add(g, new THREE.BoxGeometry(w, d, h), new THREE.MeshBasicMaterial({ color }), (m) => { m.position.set(0, d / 2 - 0.06, z); m.castShadow = m.receiveShadow = false; }); // d가 클수록 앞으로 나온다
  G.scale.setScalar(BOARD); G.add(top);
  // 실리콘: 가장자리로 갈수록 밝아지는 젤처럼 칠한다
  const pic = document.createElement('canvas'); pic.width = 512; pic.height = 96; const p = pic.getContext('2d'), wash = (a, b, stops) => { const g = p.createLinearGradient(0, 0, a, b); for (const [t, c] of stops) g.addColorStop(t, c); p.fillStyle = g; p.fillRect(0, 0, 512, 96); };
  wash(0, 96, [[0, '#b4c5ce'], [0.4, '#8ba1ad'], [1, '#5f7482']]); wash(512, 0, [[0, 'rgba(240,248,252,.75)'], [0.035, 'rgba(240,248,252,.12)'], [0.2, 'rgba(240,248,252,0)'], [0.8, 'rgba(240,248,252,0)'], [0.965, 'rgba(240,248,252,.12)'], [1, 'rgba(240,248,252,.75)']]);
  const map = new THREE.CanvasTexture(pic); map.colorSpace = THREE.SRGBColorSpace;
  const sheet = new THREE.PlaneGeometry(1.96, 1, 8, 16).rotateX(-Math.PI / 2), flat = sheet.attributes.position.array.slice();
  const gel = add(G, sheet, new THREE.MeshBasicMaterial({ map }), (m) => { m.position.y = 0.04; m.castShadow = m.receiveShadow = false; }), cool = C('#ffffff'), warm = C('#ffb09f'), off = C('#4a1510'), lit = C('#ff3a1e');
  slab(top, 2, 0.14, 0.07, 0.12, '#6b6946'); slab(top, 1.97, 0.022, 0.138, 0.125, '#eceeee'); slab(top, 1.97, 0.022, 0.004, 0.125, '#eceeee'); for (const s of [-1, 1]) slab(top, 0.13, 0.085, -0.042, 0.13, '#8c6a4c').position.x = s * 0.45;
  slab(top, 0.46, 0.13, -0.079, 0.13, '#d4d8dc'); slab(top, 0.4, 0.09, -0.079, 0.14, '#17181a'); const hot = slab(top, 0.32, 0.05, -0.079, 0.15, '#4a1510');
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: spark, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true, toneMapped: false })); glow.position.set(0, 0.1, -0.1); top.add(glow);
  // f: 누르는 힘 0~1. 기판은 밴드에 걸려 조금만 밀리고, 실리콘은 올라온 피부에 눌려 옆으로 부푼다
  G.userData.heat = (f) => {
    const z = GEL - (0.0006 - 0.0003 * f) / BOARD, P = sheet.attributes.position; top.position.z = z; gel.scale.z = GEL; gel.position.z = z - GEL / 2; G.userData.z = z * BOARD;
    for (let i = 0; i < P.count; i++) P.array[i * 3] = flat[i * 3] * (1 + 0.11 * f * Math.sin(Math.PI * 0.94 * (0.5 - flat[i * 3 + 2]))); P.needsUpdate = true; hot.material.color.lerpColors(off, lit, Math.min(1, 0.1 + 1.4 * f)); gel.material.color.lerpColors(cool, warm, f); glow.scale.setScalar(0.8 + 1.1 * f); glow.material.opacity = 0.5 * f; };
  return G;
}
function worn(G, env, spark) {
  const S = new THREE.Scene(), own = new Map(), soft = [], hold = new THREE.Object3D(); S.environment = env; S.environmentIntensity = 0.5; S.add(G);
  const sun = new THREE.DirectionalLight('#fff7ee', 1.9); sun.position.set(1.7, 3.6, 2.6); sun.target.position.set(0.1, 1.15, 0); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 3; sun.shadow.normalBias = 0.003; sun.shadow.bias = -0.0004;
  Object.assign(sun.shadow.camera, { left: -0.8, right: 0.8, top: 0.8, bottom: -0.8, near: 0.5, far: 7 }); S.add(sun, sun.target);
  for (const [x, y, z, c, e] of [[-3.2, 2.6, -2.6, '#ffffff', 5], [3.4, 1.2, -2.4, '#ff8a78', 4.5]]) { const l = new THREE.DirectionalLight(c, e); l.position.set(x, y, z); l.target = sun.target; S.add(l); }
  G.traverse((m) => { if (!m.isMesh) return; const k = m.material; if (!own.has(k)) { const c = k.clone(); c.onBeforeCompile = k.onBeforeCompile; c.customProgramCacheKey = k.customProgramCacheKey; own.set(k, c); } m.material = own.get(k); m.frustumCulled = false; if (m.morphTargetInfluences) soft.push(m); });
  // soft: 몸, 위팔 밴드, 아래팔 밴드, 테이프. 잘라 낸 자리에 밴드 그림자가 남지 않게 한다
  const slit = { cut: { value: new THREE.Matrix4() }, on: { value: 0 }, at: { value: V(0, 0, 0) }, dir: { value: V(0, 0, 1) }, rise: { value: 0 } }; soft[0].material = cutaway(soft[0].material, slit, true); soft[1].material = cutaway(soft[1].material, slit); soft[1].castShadow = false;
  const kit = G.userData.kit.map(({ at, way }, i) => {
    const o = G.children[at], Q = way.map(({ p, n, y }) => { face(hold, p, V(0, 0, 0).crossVectors(y, n), y); return hold.quaternion.clone(); }); let glow = null;
    if (i < 4) { glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: spark, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false })); glow.position.z = 0.016; o.add(glow); }
    return { o, way, Q, glow };
  });
  // 확대 화면은 위팔 앞쪽(이두근) 센서를 비춘다
  const pick = kit[1], lamp = new THREE.PointLight('#ff3218', 0, 0.05, 2); lamp.position.set(0, 0.008, 0.004); pick.o.add(lamp);
  const cross = slice(spark), hush = [...G.children.filter((o) => o !== soft[0] && o !== soft[1] && o !== pick.o), pick.glow]; cross.visible = false; pick.o.add(cross); // hush: 확대할 때 숨기는 것
  const cam = new THREE.PerspectiveCamera(16, 1, 1, 30), eye = new THREE.PerspectiveCamera(20, 1, 0.05, 6), c = V(0, 0, 0);
  // 확대 화면의 자리(가운데와 반지름)와 센서의 화면 위치
  const lens = (W, H, pad) => { const n = W <= 900 && W < H, r = n ? Math.min(W * 0.27, H * 0.125) : Math.min(W * 0.165, H * 0.27); return { r, x: pad + r, y: n ? 76 + r : Math.max(74 + r, H * 0.42) }; };
  let force = 0, clock = 0, past = null, foot = [0, 0]; // 확대한 센서가 받는 힘 0~1, 시각, 지난 압력, 다리가 옅어지는 높이(px)
  return { S, cam, eye, lens, fade: () => foot,
    // 확대 화면 위에 덧그린다: 피부가 미는 화살표, 칩에서 전선으로 나가는 신호, 그 신호가 그리는 파형
    signal(p, W, H, L) {
      const R = L.r, z = cross.userData.z, at = (x, h) => { pick.o.localToWorld(c.set(x * BOARD, 0.0012, h)).project(eye); return [(c.x + 1) / 2 * W, (1 - c.y) / 2 * H]; }, red = (a) => 'rgba(255,74,61,' + a.toFixed(3) + ')';
      const chip = at(0, z - 0.001), mid = at(0, z + 0.07 * BOARD), end = at(-0.72, z + 0.07 * BOARD), X1 = end[0], X0 = L.x - 0.58 * R, Y = L.y - 0.54 * R, wave = (d) => Y - 0.24 * R * Math.min(1.05, past(d) / 0.7) - R * 0.0035 * (Math.sin((clock - d * 9) * 23) + 0.7 * Math.sin((clock - d * 9) * 57)), head = wave(0);
      p.lineCap = p.lineJoin = 'round';
      if (force > 0.02) { p.lineWidth = Math.max(1.6, R * 0.013); p.strokeStyle = red(Math.min(1, force * 1.6)); p.beginPath(); for (const x of [-0.55, 0, 0.55]) { const [ax, ay] = at(x, 0), e = R * 0.045, y1 = ay + R * 0.11, y0 = y1 + R * (0.08 + 0.2 * force); p.moveTo(ax, y0); p.lineTo(ax, y1); p.moveTo(ax - e, y1 + e); p.lineTo(ax, y1); p.lineTo(ax + e, y1 + e); } p.stroke(); }
      const way = [chip, mid, end, [X1, head]], D = way.map((q, i) => i ? Math.hypot(q[0] - way[i - 1][0], q[1] - way[i - 1][1]) : 0), all = D.reduce((a, b) => a + b);
      p.lineWidth = 1.25; p.strokeStyle = 'rgba(255,255,255,.5)'; p.beginPath(); way.forEach((q, i) => i ? p.lineTo(...q) : p.moveTo(...q)); p.stroke();
      p.fillStyle = red(Math.min(1, force * 1.8)); for (let i = 0; i < 5; i++) { let s = (clock * 0.9 + i / 5) % 1 * all, j = 1; while (j < 3 && s > D[j]) s -= D[j++]; const u = Math.min(1, s / D[j]), a = way[j - 1], b = way[j]; p.beginPath(); p.arc(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, Math.max(1.8, R * 0.014), 0, Math.PI * 2); p.fill(); }
      const g = p.createLinearGradient(X0, 0, X1, 0); g.addColorStop(0, red(0)); g.addColorStop(0.35, red(1)); p.strokeStyle = g; p.lineWidth = Math.max(1.8, R * 0.012); p.beginPath(); for (let i = 0; i <= 90; i++) { const y = wave((1 - i / 90) * 0.3), x = X0 + (X1 - X0) * i / 90; i ? p.lineTo(x, y) : p.moveTo(x, y); } p.stroke();
      p.fillStyle = '#fff'; p.beginPath(); p.arc(X1, head, Math.max(2.6, R * 0.019), 0, Math.PI * 2); p.fill();
    },
    spot(W, H) { pick.o.localToWorld(c.set(0, 0, 0.008)).project(cam); return [(c.x + 1) / 2 * W, (1 - c.y) / 2 * H]; },
    // 확대 화면을 그리기 직전과 직후에 부른다
    zoom(on, W, H, L, q = 0) {
      for (const o of hush) o.visible = !on; cross.visible = on; slit.on.value = on ? 1 : 0; if (!on) return;
      // 어깨 쪽에서 팔을 따라 내려다본다. 피부가 아래, 밴드가 위에 온다
      const D = LENS / 2 / Math.tan(10 * RAD), o = pick.o; c.set(-0.3 + 0.2 * q, 0.93, 0.25).normalize().multiplyScalar(D); eye.position.copy(o.localToWorld(c)); eye.up.set(0, 0, 1).transformDirection(o.matrixWorld);
      eye.fov = 2 * Math.atan(Math.tan(10 * RAD) * H / (2 * L.r)) / RAD; eye.aspect = W / H; eye.near = D * 0.45; eye.far = D + 3; eye.lookAt(o.localToWorld(c.set(0, 0, 0.002))); eye.setViewOffset(W, H, W / 2 - L.x, H / 2 - L.y, W, H);
      eye.updateMatrixWorld(); slit.cut.value.copy(o.matrixWorld).invert().multiply(eye.matrixWorld);
    },
    set(q, t, W, H) {
    const now = window.sense((t / 9 + 0.17) % 1), { a, m } = now, x = a * (RAISE.length - 1), k = Math.min(RAISE.length - 2, Math.floor(x)), w = x - k;
    for (const s of soft) s.morphTargetInfluences.forEach((_, i, L) => { L[i] = i === k - 1 ? 1 - w : i === k ? w : 0; });
    force = clamp(m[1] / 0.7); clock = t; past = now.past; lamp.intensity = 0.0006 * force; cross.userData.heat(force);
    kit.forEach(({ o, way, Q, glow }, i) => { o.position.lerpVectors(way[k].p, way[k + 1].p, w); o.quaternion.slerpQuaternions(Q[k], Q[k + 1], w); if (glow) { glow.scale.setScalar(0.06 + 0.1 * m[i]); glow.material.opacity = 0.12 + 0.88 * m[i]; } });
    slit.at.value.copy(pick.o.position); slit.dir.value.set(0, 0, 1).applyQuaternion(pick.o.quaternion); slit.rise.value = 0.0021 * force;
    const n = W <= 900 && W < H, px = n ? Math.min(W * 0.69, H * 0.32) : Math.min(H * 0.62, W * 0.35), vh = H / px, D = vh / 2 / Math.tan(8 * RAD), fx = n ? 0.36 : 0.515, head = n ? H * 0.37 : Math.max(66, H * 0.1), ty = 1.8 - vh * (0.5 - head / H), cx = -(fx - 0.5) * vh * W / H;
    foot = [head + 0.95 * px, head + 1.27 * px]; // 모형은 허벅지에서 끝나므로 그 전에 옅어지게 한다
    G.rotation.y = (64 + 16 * q) * RAD; cam.aspect = W / H; cam.near = Math.max(0.2, D - 1.5); cam.far = D + 3; cam.position.set(cx, ty + 0.05 * D, D); cam.lookAt(cx, ty, 0); cam.updateProjectionMatrix();
  } };
}

/* ---------- 9. 동력전달경로:도르래와 케이블 (지금은 화면에서 뺐고, 다시 쓸 때를 위해 남겨 둔다) ---------- */
function wheel(r) {
  const G = new THREE.Group(), w = 0.17, f = r + 0.09, prof = [[r * 0.8, -w + 0.06], [f - 0.02, -w], [f, -w + 0.02], [f, -w + 0.05], [f - 0.015, -w + 0.065], [r - 0.05, -0.05], [r - 0.07, 0], [r - 0.05, 0.05], [f - 0.015, w - 0.065], [f, w - 0.05], [f, w - 0.02], [f - 0.02, w], [f - 0.05, w], [f - 0.065, w - 0.018], [r * 0.9, w - 0.03], [r * 0.885, w - 0.05], [r * 0.82, w - 0.075], [r * 0.8, w - 0.1], [r * 0.8, -w + 0.06]].map(([x, y]) => new THREE.Vector2(x, y));
  const rim = new THREE.LatheGeometry(prof, 128).toNonIndexed(); rim.computeVertexNormals(); rim.rotateX(Math.PI / 2);
  add(G, rim, std('#d6dade', 0.2, 1));
  const web = new THREE.Shape(); web.absarc(0, 0, r * 0.82, 0, Math.PI * 2);
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 + 0.2, b = a + Math.PI * 2 / 5 - 0.4, h = new THREE.Path(); h.absarc(0, 0, r * 0.7, a, b, false); h.absarc(0, 0, r * 0.36, b - 0.12, a + 0.12, true); h.closePath(); web.holes.push(h); }
  add(G, new THREE.ExtrudeGeometry(web, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.018, bevelSize: 0.018, bevelSegments: 3, curveSegments: 40 }).translate(0, 0, -0.05), std('#2a2d32', 0.36, 0.75, { clearcoat: 0.3 }));
  const c = (R, h, z, m) => add(G, cyl(R, h, 64), m, (o) => { o.rotation.x = Math.PI / 2; o.position.z = z; });
  c(r * 0.25, 0.3, 0, M.steel); c(r * 0.19, 0.31, 0, M.black); c(r * 0.125, 0.33, 0, M.steel); c(r * 0.055, 0.34, 0, M.dark);
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; c(r * 0.028, 0.18, 0, M.steel).position.set(Math.cos(a) * r * 0.305, Math.sin(a) * r * 0.305, 0); }
  return G;
}
async function drive(env) {
  const S = new THREE.Scene(), G = new THREE.Group(), C = [[-420, 90, 40, -1], [235, 340, 118, 1], [560, 165, 86, -1], [880, 335, 136, 1], [1215, 170, 98, -1], [1900, 420, 40, 1]], P = [], X = (x, y) => V(x / 100 - 7.2, 2.6 - y / 100, 0);
  S.environment = env; S.environmentIntensity = 0.95; S.add(G);
  const sun = new THREE.DirectionalLight('#fff7ee', 2.4); sun.position.set(-5, 8, 9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 4.5; sun.shadow.normalBias = 0.02; sun.shadow.bias = -0.0005;
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 6, bottom: -6, near: 1, far: 26 }); S.add(sun);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.ShadowMaterial({ opacity: 0.17 })); wall.position.z = -0.75; wall.receiveShadow = true; G.add(wall);
  const tan = (a, b) => { let dx = b[0] - a[0], dy = b[1] - a[1]; const D = Math.hypot(dx, dy), R = a[2] * a[3], Q = b[2] * b[3], co = (R - Q) / D, si = Math.sqrt(1 - co * co); dx /= D; dy /= D; const nx = dx * co - dy * si, ny = dy * co + dx * si; return [a[0] + nx * R, a[1] + ny * R, b[0] + nx * Q, b[1] + ny * Q]; };
  const seg = C.slice(0, -1).map((c, i) => tan(c, C[i + 1])), line = (a, b, n) => { for (let i = 0; i < n; i++) P.push(a.clone().lerp(b, i / n)); };
  seg.forEach((s, i) => {
    line(X(s[0], s[1]), X(s[2], s[3]), 24); const c = C[i + 1], e = seg[i + 1]; if (!e) return;
    let a = Math.atan2(s[3] - c[1], s[2] - c[0]), b = Math.atan2(e[1] - c[1], e[0] - c[0]); const cw = c[3] < 0;
    if (cw) while (b < a) b += Math.PI * 2; else while (b > a) b -= Math.PI * 2;
    for (let k = 0; k < 36; k++) { const g = a + (b - a) * k / 36; P.push(X(c[0] + Math.cos(g) * c[2], c[1] + Math.sin(g) * c[2])); }
  });
  const path = new THREE.CatmullRomCurve3(P, false, 'centripetal'), len = path.getLength();
  // 꼬인 케이블 무늬
  const tile = document.createElement('canvas'); tile.width = tile.height = 128; const x = tile.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 128, 128);
  for (let i = -8; i < 16; i++) { const g = x.createLinearGradient(i * 16, 0, i * 16 + 16, 0); g.addColorStop(0, 'rgba(0,0,0,.62)'); g.addColorStop(0.45, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.5)'); x.save(); x.transform(1, 0, 1, 1, 0, 0); x.fillStyle = g; x.fillRect(i * 16, 0, 16, 128); x.restore(); }
  const tex = new THREE.CanvasTexture(tile); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(len / 1.0, 1); tex.anisotropy = 8;
  add(G, new THREE.TubeGeometry(path, 1100, 0.082, 14), std('#e3241b', 0.42, 0, { map: tex, bumpMap: tex, bumpScale: 2, clearcoat: 0.35 }));
  await tick();
  const wheels = C.slice(1, -1).map((c) => {
    const g = wheel(c[2] / 100 - 0.03); g.position.copy(X(c[0], c[1])); G.add(g);
    for (const [r, h, z, m] of [[0.12, 0.5, -0.45, M.steel], [0.3, 0.12, -0.68, M.dark]]) add(G, cyl(r, h, 48), m, (o) => { o.rotation.x = Math.PI / 2; o.position.copy(g.position); o.position.z = z; });
    return [g, c[2] / 100, c[3] < 0 ? -1 : 1];
  });
  const cam = new THREE.PerspectiveCamera(20, 1, 5, 80);
  return { S, cam, sun, set(q, t, W, H) {
    const run = t * 0.55 + q * 5; tex.offset.x = -run; for (const [g, r, d] of wheels) g.rotation.z = d * run / r;
    const n = W <= 900, px = Math.max(W / 14.4, H * (n ? 0.4 : 0.56) / 5.2), vh = H / px, D = vh / 2 / Math.tan(10 * RAD), y = (n ? 0.34 : 0.375) - 0.5;
    G.rotation.y = 0.82 - q * 0.75; G.rotation.x = 0.16; G.position.x = n ? -0.3 : 0;
    cam.aspect = W / H; cam.near = D - 12; cam.far = D + 20; cam.position.set(0, y * vh, D); cam.updateProjectionMatrix();
  } };
}

/* ---------- 10. 스캔 화면의 재질 ---------- */
const vert = 'varying vec3 w;varying vec3 n;varying vec3 v;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;vec4 e=viewMatrix*p;v=-e.xyz;n=normalMatrix*normal;gl_Position=projectionMatrix*e;}';
const U = { time: { value: 0 }, edge: { value: -1e4 }, dpr: { value: 1 } }; // edge: 스캔 선의 화면 높이(px)
// 몸과 옷: 어두운 유리처럼 비치고, 가는 등고선과 붉은 테두리 빛이 흐른다
const holo = (lines, glow) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...U, lines: { value: lines }, glow: { value: glow } }, vertexShader: vert,
  fragmentShader: `uniform float time,edge,dpr,lines,glow;varying vec3 w;varying vec3 n;varying vec3 v;void main(){
    vec3 N=normalize(n),E=normalize(v);if(dot(N,E)<0.)N=-N;float nv=max(0.,dot(N,E)),rim=pow(max(0.,1.-nv),2.6);
    float f=w.y/.0155,a=fwidth(f),l=1.-smoothstep(a*.3,a*1.1,abs(fract(f)-.5));l=mix(l,.12,smoothstep(.34,.6,a))*smoothstep(.0,.03,a);
    float k=.5+.5*dot(N,normalize(vec3(-.55,.65,.5))),side=pow(max(0.,dot(N,normalize(vec3(.9,.1,-.35)))),2.);
    float s=mod(time*.32,2.6)-.3,y=(w.y-s)/.05,b=exp(-y*y)+.35*exp(-max(0.,s-w.y)/.22)*step(w.y,s);
    float spec=pow(max(0.,dot(N,normalize(vec3(-.5,.62,.6)))),26.);
    vec3 c=vec3(.0045,.004,.0055)+vec3(.017,.018,.024)*k*k*k+vec3(.10,.10,.115)*spec*glow;
    c+=vec3(1.,.055,.03)*(rim*glow*.8+side*.035+l*lines*(.12+.88*k*k)*(.3+rim)+b*(l*.55+.03));
    c+=vec3(1.,.5,.42)*pow(max(0.,1.-nv),6.)*.6*glow;
    c+=vec3(1.,.2,.14)*.9*exp(-max(0.,gl_FragCoord.y-edge)/(20.*dpr));
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }` });
// SMA 다발 둘레의 빛. 허리에서 뒤꿈치로 흐른다
const halo = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: U,
  vertexShader: 'varying vec2 u;varying vec3 n;varying vec3 v;void main(){u=uv;vec4 e=modelViewMatrix*vec4(position,1.);v=-e.xyz;n=normalMatrix*normal;gl_Position=projectionMatrix*e;}',
  fragmentShader: 'uniform float time;varying vec2 u;varying vec3 n;varying vec3 v;void main(){float d=max(0.,dot(normalize(n),normalize(v))),p=(fract(u.x*1.15-time*.42)-.5)/.13,g=exp(-p*p);gl_FragColor=vec4(1.,.16,.09,pow(d,3.4)*(.16+.8*g));}' });
// 바닥: 원형 눈금과 퍼져 나가는 물결
const deck = () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...U, a: { value: V(0, 0, 0) }, b: { value: V(0, 0, 0) } },
  vertexShader: 'varying vec3 w;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
  fragmentShader: `uniform float time;uniform vec3 a,b;varying vec3 w;float ln(float f){float d=fwidth(f);return (1.-smoothstep(d*.4,d*1.3,abs(fract(f+.5)-.5)))*(1.-smoothstep(.25,.7,d));}
    float disc(vec2 p){float r=length(p),t=atan(p.y,p.x),d=fwidth(r)*1.2;float e=0.;for(int i=0;i<3;i++){float R=.27+.11*float(i);e+=(1.-smoothstep(d*.4,d*1.4,abs(r-R)))*(.75-.2*float(i));}
      float tick=(1.-smoothstep(.02,.06,abs(fract(t*72./6.2832)-.5)*.35))*step(.39,r)*step(r,.415);float wave=fract(time*.28),y=(r-.2-wave*.75)/.02;e+=tick*.7+exp(-y*y)*(1.-wave)*.55;return e;}
    void main(){float fade=exp(-dot(w.xz,w.xz)*.55),g=(ln(w.x/.14)+ln(w.z/.14))*.13*fade;gl_FragColor=vec4(1.,.2,.14,clamp(g*1.5+.5*disc(w.xz-a.xz)+.5*disc(w.xz-b.xz),0.,1.));}` });
// 연락 화면: 빨간 바탕 위의 흰 선
const ghost = (lit) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { lit: { value: lit }, bg: { value: C('#e3241b') } }, vertexShader: vert,
  fragmentShader: 'uniform float lit;uniform vec3 bg;varying vec3 w;varying vec3 n;varying vec3 v;void main(){vec3 N=normalize(n),E=normalize(v);float f=w.y/.0155,a=fwidth(f);float l=1.-smoothstep(a*.35,a*1.1,abs(fract(f)-.5));l=mix(l,.25,smoothstep(.3,.7,a));float r=pow(max(0.,1.-abs(dot(N,E))),2.6),k=.35+.65*max(0.,dot(N,normalize(vec3(-.5,.6,.7))));gl_FragColor=vec4(mix(bg,vec3(1.),clamp(mix(l*k*.34+r*.18,.05+.2*k*k+r*.42,lit),0.,1.)),1.);\n#include <colorspace_fragment>\n}' });

/* ---------- 10-1. 작업 스레드: 두 모형을 동시에 계산한다 ---------- */
const raw = WORK ? null : files(); if (raw) raw.catch(() => {});
let human = null; const build = async (kind, data) => { if (!human) human = load(data.map((b) => new TextDecoder().decode(b))); const h = small ? 0.0085 : 0.006; return kind === 3 ? wearer(human, h) : join(await (kind ? soft : exo)(human, h, kind), !!kind); };
// 좌우를 뒤집어 놓은 부품은 삼각형의 앞뒤도 뒤집어 준다
function flip(g) {
  if (g.index) { const x = g.index.array; for (let i = 0; i < x.length; i += 3) { const t = x[i + 1]; x[i + 1] = x[i + 2]; x[i + 2] = t; } return; }
  for (const { array: x, itemSize: k } of Object.values(g.attributes)) for (let i = 0; i < x.length; i += 3 * k) for (let c = 0; c < k; c++) { const t = x[i + k + c]; x[i + k + c] = x[i + 2 * k + c]; x[i + 2 * k + c] = t; }
}
// 같은 재질의 작은 부품을 한 덩어리로 합쳐 그리는 횟수를 줄인다. legs: 걷는 다리로 다시 쓰므로 발 묶음, 좌우, 높이는 나눠 둔다
function join(G, legs) {
  G.updateMatrixWorld(true); const bins = new Map(), one = new THREE.Matrix4(), rel = new THREE.Matrix4(), v = V(0, 0, 0), nm = new THREE.Matrix3();
  G.traverse((m) => {
    if (!m.isMesh || m.material.transparent || m.material === M.sheath || m.children.length) return;
    let top = m; while (top.parent !== G) top = top.parent; if (!legs || top === m) top = G;
    rel.copy(top.matrixWorld).invert().multiply(m.matrixWorld);
    // 옷감 결은 부품의 좌표로 그리므로 제자리에 놓인 것만 합친다
    if (KNIT.has(m.material) && rel.elements.some((e, i) => Math.abs(e - one.elements[i]) > 1e-9)) return;
    const g = m.geometry, want = ['position', 'normal', ...(m.material.vertexColors ? ['color'] : []), ...(m.material === M.sma ? ['uv'] : [])]; if (want.some((k) => !g.attributes[k])) return;
    let side = ''; if (legs && top === G) { g.computeBoundingBox(); const b = g.boundingBox.clone().applyMatrix4(rel); side = (b.min.x + b.max.x < 0) + '|' + (b.min.y > 0.8); }
    const key = [top.id, m.material.id, side, m.castShadow, m.receiveShadow, m.renderOrder].join(); if (!bins.has(key)) bins.set(key, { top, want, L: [] }); bins.get(key).L.push([m, rel.clone()]);
  });
  for (const { top, want, L } of bins.values()) {
    if (L.length < 2) continue;
    let n = 0, c = 0; for (const [m] of L) { const g = m.geometry; n += g.attributes.position.count; c += g.index ? g.index.count : g.attributes.position.count; }
    const out = new THREE.BufferGeometry(), at = want.map((k) => new Float32Array(n * (k === 'uv' ? 2 : 3))), ix = new Uint32Array(c); let a = 0, b = 0;
    for (const [m, r] of L) {
      const g = m.geometry, N = g.attributes.position.count, back = r.determinant() < 0; nm.getNormalMatrix(r);
      want.forEach((k, q) => { const s = g.attributes[k]; if (k === 'position' || k === 'normal') for (let i = 0; i < N; i++) { v.fromBufferAttribute(s, i); k === 'position' ? v.applyMatrix4(r) : v.applyMatrix3(nm).normalize(); v.toArray(at[q], (a + i) * 3); } else at[q].set(s.array, a * s.itemSize); });
      const C = g.index ? g.index.count : N, s = g.index && g.index.array; for (let i = 0; i < C; i++) { const j = back && i % 3 ? i + (i % 3 === 1 ? 1 : -1) : i; ix[b + i] = a + (s ? s[j] : j); }
      a += N; b += C;
    }
    want.forEach((k, q) => out.setAttribute(k, new THREE.BufferAttribute(at[q], k === 'uv' ? 2 : 3))); out.setIndex(new THREE.BufferAttribute(ix, 1));
    const f = L[0][0], w = new THREE.Mesh(out, f.material); w.castShadow = f.castShadow; w.receiveShadow = f.receiveShadow; w.renderOrder = f.renderOrder; for (const [m] of L) m.removeFromParent(); top.add(w);
  }
  return G;
}
// 모형을 숫자 배열로 풀어서 넘긴다
function pack(G) {
  const geos = [], ids = new Map(), nodes = [], move = new Set(), name = new Map(Object.entries(M).map(([k, m]) => [m, k]));
  const geo = (g) => { if (!ids.has(g)) { const o = { at: {}, mo: {}, ix: g.index && g.index.array }, put = (a) => { move.add(a.array.buffer); return [a.array, a.itemSize]; }; for (const [k, a] of Object.entries(g.attributes)) o.at[k] = put(a); for (const [k, l] of Object.entries(g.morphAttributes)) o.mo[k] = l.map(put); if (o.ix) move.add(o.ix.buffer); ids.set(g, geos.push(o) - 1); } return ids.get(g); };
  const data = (v) => v && v.isVector3 ? { v3: v.toArray() } : v && v.isBufferGeometry ? { geo: geo(v) } : Array.isArray(v) ? v.map(data) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, data(x)])) : v;
  const walk = (o, up) => { const i = nodes.push({ up, p: o.position.toArray(), q: o.quaternion.toArray(), s: o.scale.toArray(), r: o.renderOrder, on: o.visible, cast: o.castShadow, get: o.receiveShadow, g: o.isMesh ? geo(o.geometry) : -1, m: o.isMesh ? name.get(o.material) : '' }) - 1; if (o.isMesh && !name.has(o.material)) throw new Error('재질'); for (const c of o.children) walk(c, i); };
  walk(G, -1); return [{ geos, nodes, data: data(G.userData) }, [...move]];
}
function unpack({ geos, nodes, data }) {
  const L = geos.map(({ at, mo, ix }) => { const g = new THREE.BufferGeometry(); for (const [k, [a, n]] of Object.entries(at)) g.setAttribute(k, new THREE.BufferAttribute(a, n)); for (const [k, l] of Object.entries(mo)) g.morphAttributes[k] = l.map(([a, n]) => new THREE.BufferAttribute(a, n)); if (ix) g.setIndex(new THREE.BufferAttribute(ix, 1)); return g; }), made = [];
  const read = (v) => Array.isArray(v) ? v.map(read) : v && typeof v === 'object' ? v.v3 ? V(...v.v3) : 'geo' in v ? L[v.geo] : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, read(x)])) : v;
  for (const n of nodes) { const o = n.g < 0 ? new THREE.Group() : new THREE.Mesh(L[n.g], M[n.m]); o.position.fromArray(n.p); o.quaternion.fromArray(n.q); o.scale.fromArray(n.s); o.renderOrder = n.r; o.visible = n.on; o.castShadow = n.cast; o.receiveShadow = n.get; if (n.up >= 0) made[n.up].add(o); made.push(o); }
  made[0].userData = read(data); return made[0];
}
// 작업 스레드를 못 쓰는 브라우저에서는 화면 쪽에서 만든다
const crew = []; let dead = false; // dead: 3D를 못 쓰는 기기라 모형이 필요 없다
const make = (kind) => new Promise((ok, no) => {
  const u = new URL(import.meta.url); u.searchParams.set('small', small ? 1 : 0);
  const w = new Worker(u, { type: 'module' }), end = (f, v) => { w.terminate(); f(v); };
  crew.push(w); w.onmessage = ({ data }) => data.fail ? end(no, new Error(data.fail)) : end(ok, data); w.onerror = (e) => end(no, new Error(e.message || 'worker')); raw.then((text) => w.postMessage([kind, text]), (e) => end(no, e));
}).then(unpack).catch(async (e) => { if (dead) return null; console.warn('작업 스레드 없이 만듭니다.', e.message); return build(kind, await raw); });

/* ---------- 11. 스튜디오와 화면 ---------- */
async function start() {
  const began = performance.now(), wait = Promise.all([make(0), make(1), make(2)]); // 0 상지 로봇, 1·2 발목 로봇의 옷과 부품
  let gl; try { gl = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' }); } catch (e) { dead = true; for (const w of crew) w.terminate(); throw e; }
  // 그래픽 장치를 잃으면(휴대폰에서 다른 앱에 다녀온 뒤 등) 대신할 그림을 보이고, 되찾으면 다시 그린다
  let lost = false, back = () => {}; const views = ['.c1', '.c2', '.c0', '.contact', '.front', '.ctl', '.c3'].map((k) => document.querySelector(k + ' .shot')); /* 0 의복형 로봇, 1 스마트 의류, 2 상지 로봇, 3 연락, 4 첫 화면의 확대 장면, 5 걷는 다리, 6 촉각 센서 */
  canvas.addEventListener('webglcontextlost', () => { lost = true; root.classList.remove('gl'); for (const v of views) v.parentNode.classList.remove('ok'); dispatchEvent(new Event('no3d')); });
  canvas.addEventListener('webglcontextrestored', () => { lost = false; back(); });
  gl.setClearColor(0, 0); gl.toneMapping = THREE.ACESFilmicToneMapping; gl.toneMappingExposure = 1.02; gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFShadowMap; gl.shadowMap.autoUpdate = false; gl.autoClear = false;

  const room = new THREE.Scene(), glow = (w, h, p, e) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(e), side: THREE.DoubleSide })); m.position.copy(p); m.lookAt(0, 1, 0); room.add(m); };
  room.add(new THREE.Mesh(new THREE.SphereGeometry(12, 32, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(0.42), side: THREE.BackSide })));
  glow(5, 7, V(-7, 4, 4), 5.5); glow(6, 6, V(0, 9, 0), 3.6); glow(1.6, 8, V(7, 2.5, 1), 8); glow(1.4, 8, V(-4, 2, -8), 6); glow(1.4, 8, V(5, 2, -7), 6); glow(16, 16, V(0, -5, 0), 0.7); glow(3.2, 2, V(3.5, 5, 8), 5);
  const sky = () => { const pm = new THREE.PMREMGenerator(gl), t = pm.fromScene(room, 0.02).texture; pm.dispose(); return t; };

  const scene = new THREE.Scene(); scene.environment = sky(); scene.environmentIntensity = 0.72;
  const key = new THREE.DirectionalLight('#fff7ee', 2.3); key.position.set(-1.5, 4.8, 2.3); key.target.position.set(0, 0.8, 0); key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -1.7, right: 1.7, top: 1.5, bottom: -1.5, near: 0.5, far: 9 }); key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.006; key.shadow.radius = 3.2; scene.add(key, key.target);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.2 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -0.0005; floor.receiveShadow = true; scene.add(floor);

  // 어두운 화면에서 윤곽을 살리는 뒤쪽 조명
  const rims = [[-3.2, 2.4, -3, '#ffffff'], [3.4, 1.4, -2.2, '#ff8a78']].map(([x, y, z, c]) => { const l = new THREE.DirectionalLight(c, 0); l.position.set(x, y, z); l.target = key.target; scene.add(l); return l; });

  // 스캔 화면에서만 켜는 것: 다발의 빛, 센서의 빛, 바닥 눈금
  const night = [], spark = document.createElement('canvas'); spark.width = spark.height = 64; const kx = spark.getContext('2d'), kg = kx.createRadialGradient(32, 32, 0, 32, 32, 32);
  kg.addColorStop(0, 'rgba(255,120,95,1)'); kg.addColorStop(0.18, 'rgba(255,60,40,.6)'); kg.addColorStop(1, 'rgba(255,30,20,0)'); kx.fillStyle = kg; kx.fillRect(0, 0, 64, 64);
  const dot = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(spark), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }), aura = halo();
  const base = new THREE.Mesh(new THREE.PlaneGeometry(9, 5), deck()); base.rotation.x = -Math.PI / 2; base.position.y = 0; base.userData.blob = true;

  // 부품마다 스튜디오용, 스캔용, 연락 화면용 재질을 짝지어 둔다
  const h0 = holo(0.55, 0.55), h1 = holo(0.18, 0.8), g0 = ghost(0), g1 = ghost(0.45), g2 = ghost(1), parts = [], lit = new Map();
  const pulse = document.createElement('canvas'); pulse.width = 256; pulse.height = 1; const px2 = pulse.getContext('2d'), pg = px2.createLinearGradient(0, 0, 256, 0); for (const [o, c] of [[0, '#3a0805'], [0.32, '#6a120b'], [0.5, '#ffffff'], [0.68, '#6a120b'], [1, '#3a0805']]) pg.addColorStop(o, c); px2.fillStyle = pg; px2.fillRect(0, 0, 256, 1);
  const flow = new THREE.CanvasTexture(pulse); flow.wrapS = THREE.RepeatWrapping; flow.colorSpace = THREE.SRGBColorSpace; flow.repeat.x = 1.15;
  const scanOf = (k) => { if (KIND.get(k) === 0) return k === M.skin ? h0 : h1; if (lit.has(k)) return lit.get(k); const m = k.clone(); m.onBeforeCompile = k.onBeforeCompile; m.customProgramCacheKey = k.customProgramCacheKey;
    // 스캔하면 터널이 투명해져 속의 튜브가 비쳐 보인다
    if (k === M.sma || k === M.tube) { m.color.set('#4a1a15'); m.emissive = C('#ff3a22'); m.emissiveMap = flow; m.emissiveIntensity = 2.8; m.opacity = 0.9; } else if (k === M.sheath || k === M.tape) { m.transparent = true; m.depthWrite = false; m.opacity = k === M.tape ? 0.1 : 0.22; } else if (k === M.red || k === M.anod) { m.emissive = C('#ff2a18'); m.emissiveIntensity = 1.3; } else if (m.color.getHSL({}).l < 0.3) { m.color.lerp(C('#8d929b'), k === M.web ? 0.16 : 0.24); m.emissive = C('#2b0d0a'); m.emissiveIntensity = 0.5; }
    lit.set(k, m); return m; };

  // 모형을 기다리는 동안 모든 장면의 재질을 미리 준비해 둔다. 안 그러면 장면이 처음 보일 때 멈칫한다
  { const g = new THREE.BoxGeometry(0.01, 0.01, 0.01), eye = new THREE.PerspectiveCamera(), warm = new THREE.Group(), all = Object.values(M); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(72).fill(1), 3)); for (const m of new Set([...all, ...all.map(scanOf), g0, aura])) add(warm, g, m); warm.add(new THREE.Sprite(dot), base); scene.add(warm); gl.compile(scene, eye); scene.remove(warm); }
  const [B, wear, A] = await wait, got = performance.now(); A.add(...wear.children);
  B.position.x = -0.46; A.position.x = 0.42; scene.add(A, B);
  // 발밑에 닿는 그림자
  const soot = document.createElement('canvas'); soot.width = soot.height = 128; const sx = soot.getContext('2d'), sg = sx.createRadialGradient(64, 64, 4, 64, 64, 64);
  sg.addColorStop(0, 'rgba(0,0,0,.85)'); sg.addColorStop(0.45, 'rgba(0,0,0,.36)'); sg.addColorStop(1, 'rgba(0,0,0,0)'); sx.fillStyle = sg; sx.fillRect(0, 0, 128, 128);
  const blobMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(soot), transparent: true, opacity: 0.6, depthWrite: false, toneMapped: false }), blobs = [];
  const blob = (g, x, z, w, d, y = 0.0006) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), blobMat); m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.userData.blob = true; g.add(m); blobs.push(m); return m; };
  for (const m of A.userData.feet) blob(A, m.x, m.z + 0.05, 0.26, 0.46);
  for (const m of B.userData.feet) blob(B, m.x, m.z + 0.06, 0.2, 0.4);

  for (const g of A.userData.glow) { const m = new THREE.Mesh(g, aura); m.userData.blob = true; A.add(m); night.push(m); }
  for (const p of B.userData.marks) { const m = new THREE.Sprite(dot); m.position.copy(p); m.scale.setScalar(0.085); m.userData.blob = true; B.add(m); night.push(m); }
  scene.add(base); night.push(base);
  const ground = (v) => { floor.visible = v; for (const b of blobs) b.visible = v; }, dark = (v) => { for (const m of night) m.visible = v; }; dark(false);
  for (const g of [A, B]) g.traverse((m) => { if (!m.isMesh || m.userData.blob) return; const k = m.material; parts.push([m, k, scanOf(k), [g0, g1, g2][KIND.get(k) ?? 2]]); });
  const paint = (i) => { for (const p of parts) p[0].material = p[i]; };
  const mood = (v) => { scene.environmentIntensity = v ? 0.36 : 0.72; key.intensity = v ? 0.9 : 2.3; rims[0].intensity = v ? 5 : 0; rims[1].intensity = v ? 5.5 : 0; };
  const cam = new THREE.PerspectiveCamera(16, 1, 1, 30);
  // 그림자는 자세나 위치가 바뀐 때만 다시 그린다
  let cast = ''; const shade = (k) => { if (k !== cast) { cast = k; gl.shadowMap.needsUpdate = true; } };
  let W = 0, H = 0, ratio = 0, pad = 20 /* 화면 왼쪽 여백 */, limit = 2, last = { p: 0, s: 0, gone: false, f: 0 }, mx = 0, tx = 0, queued = false, t0 = 0;

  // 스캔 화면의 부품 이름: 3D 위치를 따라다닌다
  const notes = [...document.querySelectorAll('.note')].map((e) => ({ e, g: e.dataset.of === 'b' ? B : A, p: (e.dataset.of === 'b' ? B : A).userData.anchors[e.dataset.at] })), at = V(0, 0, 0);
  function label() { for (const { e, g, p } of notes) { at.copy(p); g.localToWorld(at).project(cam); e.style.transform = `translate(${((at.x + 1) / 2 * W).toFixed(1)}px,${((1 - at.y) / 2 * H).toFixed(1)}px)`; } }

  // 크기가 그대로면(휴대폰 주소창이 접힐 때 등) 아무것도 하지 않는다
  function size(force) {
    const w = canvas.clientWidth, h = canvas.clientHeight, r = Math.min(devicePixelRatio || 1, limit, Math.max(1, Math.sqrt(8.5e6 / (w * h || 1)))); if (!w || !h || (!force && w === W && h === H && r === ratio)) return false;
    W = w; H = h; ratio = r; cast = ''; pad = parseFloat(getComputedStyle(views[6].parentNode.querySelector('.txt')).left) || 20; near = -1; done.clear(); gl.setPixelRatio(r); gl.setSize(W, H, false);
    const narrow = W <= 900, px = narrow ? Math.min(H * 0.52 / 1.8, W * 0.95 / 1.74) : Math.min(H * 0.405, W * 0.285), vh = H / px, ground = narrow ? 0.345 : 0.105 + Math.max(0, 0.65 * (0.895 * H - 1.8 * px - 0.046 * W - 82)) / H /* 창이 세로로 길면 올린다 */, ty = vh * (0.5 - ground), D = vh / 2 / Math.tan(8 * RAD);
    const cx = narrow ? -0.1 : -0.07;
    // 넓은 화면에서는 펼쳐 놓은 ROBOT 글자의 O와 B, B와 O 사이에 세운다
    B.position.x = narrow ? -0.4 : cx - 0.097 * W / px; A.position.x = narrow ? 0.29 : cx + 0.1 * W / px;
    base.material.uniforms.a.value.set(B.position.x, 0, 0.05); base.material.uniforms.b.value.set(A.position.x, 0, 0);
    cam.aspect = W / H; cam.near = D - 3; cam.far = D + 4; cam.userData = { D, ty, x: cx };
    // 이름표를 각 모형의 발밑에 맞춘다
    document.querySelectorAll('.tag').forEach((t) => { t.style.left = W / 2 + ((t.dataset.of === 'b' ? B : A).position.x - cx) * px + 'px'; t.style.bottom = H * ground - (narrow ? 38 : 58) + 'px'; });
    return true;
  }
  // 화면이 촘촘한데(2배 등) 계속 느린 기기에서만 그리는 해상도를 두 번까지 조금 낮춘다
  const gaps = []; let prev = 0;
  function pace(now) {
    const d = now - prev; prev = now; if (d > 120 || ratio <= 1.3) { gaps.length = 0; return; }
    if (gaps.push(d) < 60) return; const mid = gaps.sort((a, b) => a - b)[30]; gaps.length = 0; if (mid > 24) { limit = Math.max(1.3, ratio * 0.8); size(true); if (!last.gone) render(); dispatchEvent(new Event('scroll')); }
  }
  function render() {
    queued = false; if (!W || lost) return;
    // 확대 장면이 보이는 동안에는 스크롤하지 않아도 계속 당긴다. 첫 장면과 겹쳐 보일 때는 두 번에 한 번만 그린다
    const q = clamp((last.p - 0.6) / 0.4), beat = last.on && steps && !calm; if (q > 0 && (q !== near || (beat && (last.gone || ++odd % 2)))) { near = q; shots[4](q, calm ? 1.9 : performance.now() / 1000); }
    if (beat) ask();
    if (last.gone) { if (beat) pace(performance.now()); return; }
    const c = cam.userData, r = Math.min(1, last.p / 0.64), now = performance.now(), e = calm ? 1 : Math.min(1, (now - t0) / 1400), k = Math.pow(1 - e, 3);
    mx += (tx - mx) * 0.14;
    A.rotation.y = (122 + 72 * r + mx * 9 - k * 38) * RAD; B.rotation.y = (-56 - 104 * r + mx * 9 + k * 38) * RAD;
    const z = 1 + 0.045 * Math.min(1, last.p / 0.52), ty = c.ty / z; // 발의 위치는 그대로 두고 다가간다
    cam.position.set(c.x, ty + 0.045 * c.D, c.D / z); cam.lookAt(c.x, ty, 0); cam.updateProjectionMatrix();
    // cut: 위에서 내려온 스캔 화면의 높이, low: 아래에서 올라와 덮은 확대 장면의 높이. 덮인 곳은 그리지 않는다
    const cut = Math.round(H * last.s), low = Math.max(H - cut, Math.floor(H * last.f));
    shade(`h${cut < H ? 1 : 2}|${A.rotation.y.toFixed(5)}|${B.rotation.y.toFixed(5)}`); gl.setScissorTest(false); gl.clear();
    if (cut < H) { gl.setScissorTest(true); gl.setScissor(0, 0, W, H - cut); gl.render(scene, cam); }
    if (cut > 0) {
      U.time.value = calm ? 2 : now / 1000; flow.offset.x = -U.time.value * 0.42; U.dpr.value = gl.getPixelRatio(); U.edge.value = cut < H ? (H - cut) * U.dpr.value : -1e4;
      gl.setScissorTest(true); gl.setScissor(0, low, W, H - low); paint(2); mood(true); ground(false); dark(true); gl.render(scene, cam); paint(1); mood(false); ground(true); dark(false); label();
    }
    if (e < 1 || Math.abs(tx - mx) > 0.004 || (cut > 0 && !calm)) ask();
    if (e === 1) pace(now);
  }
  function ask() { if (!queued) { queued = true; requestAnimationFrame(render); } }

  // 아래 화면들: 같은 렌더러로 그린 뒤 각 구역의 캔버스로 옮긴다
  const pens = views.map((v) => v.getContext('2d')), extra = [];
  function copy(i) {
    const v = views[i];
    if (v.width !== canvas.width || v.height !== canvas.height) { v.width = canvas.width; v.height = canvas.height; } else pens[i].clearRect(0, 0, v.width, v.height);
    pens[i].drawImage(canvas, 0, 0); v.parentNode.classList.add('ok');
  }
  // 모형 하나를 화면의 (fx, fy) 자리에 높이 base가 오도록 vh 배율로 찍는다
  function portrait(i, g, yaw, { vh, base, fx, fy, tilt = 0.05, paintBy = 1, land = false, pose = '', part = 1 }) {
    const x = g.position.x, ry = g.rotation.y, D = vh / 2 / Math.tan(8 * RAD), cx = -(fx - 0.5) * vh * W / H, ty = base - (0.5 - fy) * vh;
    A.visible = B.visible = false; g.visible = true; ground(land); g.position.x = 0; g.rotation.y = yaw * RAD; paint(paintBy);
    cam.near = Math.max(0.2, D - 1.5); cam.far = D + 3; cam.position.set(cx, ty + tilt * D, D); cam.lookAt(cx, ty, 0); cam.updateProjectionMatrix();
    if (paintBy !== 3) shade([i, yaw, paintBy, land, pose].join('|')); // 연락 화면의 흰 선에는 그림자가 없다
    gl.setScissorTest(false); gl.clear(); if (part < 1) { gl.setScissorTest(true); gl.setScissor(0, 0, W, Math.ceil(H * part) + 1); } gl.render(scene, cam); copy(i);
    paint(1); A.visible = B.visible = true; ground(true); g.position.x = x; g.rotation.y = ry; cam.near = cam.userData.D - 3; cam.far = cam.userData.D + 4;
  }
  function other(i, q, t, s) { s.set(q, t, W, H); gl.shadowMap.needsUpdate = true; gl.setScissorTest(false); gl.clear(); gl.render(s.S, s.cam); copy(i); }
  // 센서 카드: 사람을 그리고, 팔의 센서를 한 번 더 가까이에서 그려 왼쪽 원 안에 넣는다
  function magnify(i, q, t, s) {
    other(i, q, t, s); const p = pens[i], L = s.lens(W, H, pad), [x, y] = s.spot(W, H), r = ratio, m = Math.max(9, L.r * 0.075), P2 = Math.PI * 2;
    s.zoom(true, W, H, L, q); const b = [Math.max(0, Math.floor(L.x - L.r) - 2), Math.max(0, Math.floor(H - L.y - L.r) - 2), Math.ceil(L.r * 2) + 4, Math.ceil(L.r * 2) + 4];
    gl.setScissorTest(true); gl.setScissor(...b); gl.clear(); gl.render(s.S, s.eye); gl.setScissorTest(false); s.zoom(false);
    p.save(); p.scale(r, r);
    { const [y0, y1] = s.fade(), f = p.createLinearGradient(0, y0, 0, y1); f.addColorStop(0, 'rgba(0,0,0,0)'); f.addColorStop(1, '#000'); p.globalCompositeOperation = 'destination-out'; p.fillStyle = f; p.fillRect(0, y0, W, H - y0); p.globalCompositeOperation = 'source-over'; }
    p.lineWidth = 1.25; p.strokeStyle = 'rgba(255,255,255,.55)';
    // 두 원의 바깥 접선
    const dx = x - L.x, dy = y - L.y, d = Math.hypot(dx, dy), a0 = Math.atan2(dy, dx), k = Math.acos((L.r - m) / d); p.beginPath(); for (const g of [k, -k]) { const c = Math.cos(a0 + g), e = Math.sin(a0 + g); p.moveTo(L.x + c * L.r, L.y + e * L.r); p.lineTo(x + c * m, y + e * m); } p.stroke();
    p.lineWidth = 2; p.strokeStyle = '#fff'; p.beginPath(); p.arc(x, y, m, 0, P2); p.stroke();
    p.save(); p.beginPath(); p.arc(L.x, L.y, L.r, 0, P2); p.clip(); const g = p.createRadialGradient(L.x, L.y, 0, L.x, L.y, L.r); g.addColorStop(0, '#4a4f56'); g.addColorStop(1, '#1d2024'); p.fillStyle = g; p.fillRect(L.x - L.r, L.y - L.r, L.r * 2, L.r * 2); p.drawImage(canvas, 0, 0, W, H); s.signal(p, W, H, L); p.restore();
    p.beginPath(); p.arc(L.x, L.y, L.r, 0, P2); p.stroke(); p.restore();
  }
  const narrow = () => W <= 900 && W < H; // 휴대폰을 가로로 눕히면 넓은 화면처럼 놓는다
  // 발목 로봇이 뒤꿈치를 당기는 장면. 움직이는 모형이 준비되기 전에는 서 있는 모형을 보인다
  const tugged = (i, t, yaw, o) => {
    if (!steps) return portrait(i, A, yaw, o);
    const k = tug(t); steps.userData.pull(k); portrait(i, steps, yaw, { ...o, pose: 'k' + k.toFixed(4) }); steps.visible = false;
  };
  const shots = [
    (q, t) => {
      // 근섬유가 달아오르며 수축한다
      const w = warmth(t), b = steps ? 0 : w, n = scene.environmentIntensity, k = key.intensity; if (steps) steps.userData.heat(0.85 * w); // 당기는 다리만 달아오른다
      M.sma.emissiveIntensity = 2.4 * b; M.tube.emissiveIntensity = 1.1 * b; M.sheath.emissiveIntensity = 0.03 * b; scene.environmentIntensity = 0.42; key.intensity = 1.1; rims[0].intensity = 5.5; rims[1].intensity = 4;
      tugged(0, t, 74 + 62 * q, narrow() ? { vh: 1.86, base: 0, fx: 0.52, fy: 0.67 } : { vh: 1.17, base: 0, fx: 0.78, fy: 0.8 });
      M.sma.emissiveIntensity = M.tube.emissiveIntensity = M.sheath.emissiveIntensity = 0; scene.environmentIntensity = n; key.intensity = k; rims[0].intensity = rims[1].intensity = 0;
    },
    (q, t) => extra[0] && other(1, q, t, extra[0]),
    (q) => portrait(2, B, 4 - 200 * q, narrow() ? { vh: 1.22, base: 1.425, fx: 0.6, fy: 0.27 } : { vh: 0.76, base: 1.425, fx: 0.7, fy: 0.275 }),
    (q) => portrait(3, A, 40 + 60 * q, narrow() ? { vh: 1.95, base: 0, fx: 0.72, fy: 1.02, paintBy: 3 } : { vh: 1.8, base: 0, fx: 0.8, fy: 1.06, paintBy: 3 }),
    // 스캔 다음 장면: 발목 로봇을 뒤에서 가까이 본다
    (q, t) => { if (steps) steps.userData.heat(warmth(t)); tugged(4, t, 150 + 34 * q, narrow() ? { vh: Math.max(0.95, 0.58 * H / W), base: 0, fx: 0.44, fy: 0.74, tilt: 0.1, land: true, part: last.f } : { vh: Math.max(0.8, 0.98 * H / W), base: 0, fx: 0.69, fy: 0.86, tilt: 0.1, land: true, part: last.f }); },
    // 걷는 다리: 보조력이 커질수록 인공 근섬유가 달아오른다. q: 보행 주기, 힘, 화면 위치와 1m의 크기
    (q) => {
      if (!steps) return; steps.userData.pose(q.ang, q.g, q.n); steps.userData.heat(q.f);
      portrait(5, steps, 114, { vh: H / q.s, base: 0, fx: q.x / W, fy: q.y / H, tilt: 0.09, land: true, pose: q.g });
      steps.visible = false;
    },
    (q, t) => extra[1] && magnify(6, q, t, extra[1]),
  ];
  const loops = (i) => i < 2 || i > 4, able = (i) => i === 1 ? extra[0] : i === 5 ? steps : i === 6 ? extra[1] : true; // loops: 스크롤하지 않아도 움직이는 장면, able: 준비가 끝난 장면
  let steps = null;
  let near = -1, odd = 0; // 확대 장면을 마지막으로 그린 스크롤 위치, 그린 차례
  let want = [], live = false, turn = 0;
  const done = new Map(), sig = (i, q) => i === 5 ? [q.g, q.s, q.x, q.y].join() : q; // 이미 그려 둔 장면은 다시 그리지 않는다
  function film(now) {
    live = false; if (!want.length || !W || lost) return;
    const moving = !calm && want.some(([i]) => loops(i)), list = want.filter(([i, q]) => (moving && loops(i)) || done.get(i) !== sig(i, q));
    // 두 화면이 겹쳐 보일 때는 한 번에 하나씩 번갈아 그려 스크롤이 끊기지 않게 한다
    for (const [i, q] of moving ? [list[turn++ % list.length]] : list) { shots[i](q, calm ? 1.2 : now / 1000); if (able(i)) done.set(i, sig(i, q)); }
    if (moving) { live = true; requestAnimationFrame(film); pace(now); }
  }

  size(); t0 = performance.now(); render();
  root.classList.remove('wait'); if (!lost) { root.classList.remove('no3d'); root.classList.add('gl'); }
  back = () => { scene.environment = sky(); for (const e of extra) if (e) e.S.environment = scene.environment; size(true); root.classList.remove('no3d'); root.classList.add('gl'); ask(); dispatchEvent(new Event('scroll')); };
  addEventListener('resize', () => { if (size()) ask(); });
  if (!calm && matchMedia('(hover:hover)').matches) addEventListener('pointermove', (e) => { tx = e.clientX / innerWidth * 2 - 1; if (!last.gone) ask(); }, { passive: true });
  window.robot = { ready: Math.round(performance.now() - began), model: Math.round(got - began), look: (b, yaw, o) => portrait(3, b ? B : A, yaw, o), frame(p, s, gone, f = 0, on = false) { last = { p, s, gone, f, on }; ask(); }, warm(i, q) { if (lost || !W || want.some(([k]) => k === i)) return; shots[i](q, 0); done.delete(i); if (!last.gone) render(); }, show(list) { want = list; if (list.length) { last.gone = true; if (!live) { live = true; requestAnimationFrame(film); } } } };
  dispatchEvent(new Event('scroll'));
  // 첫 화면이 뜬 뒤에 나머지 장면을 준비한다
  // 등장 동작(1.4초)이 끝난 뒤에, 준비가 다 된 장면만 한 번씩 그려 둔다. 그래야 처음 스크롤할 때 멈칫하지 않는다
  await new Promise((r) => setTimeout(r, calm ? 100 : 1500));
  const rest = () => new Promise((r) => setTimeout(r, 30));
  try {
    const person = make(3); person.catch(() => {}); // 센서를 찬 사람은 그동안 작업 스레드에서 만든다
    const s = await walker(A, blob); scene.add(s); s.visible = true; const ok = gl.compileAsync(scene, cam); s.visible = false; await ok; steps = s; near = -1; done.clear(); dispatchEvent(new Event('walkready')); await rest();
    const t = await textile(scene.environment); await gl.compileAsync(t.S, t.cam); t.S.environment = scene.environment; extra[0] = t; robot.warm(1, 0); await rest();
    for (const i of [0, 2, 3]) { robot.warm(i, 0); await rest(); }
    const p = worn(await person, scene.environment, dot.map); p.set(0, 0, W, H); await gl.compileAsync(p.S, p.cam); p.S.environment = scene.environment; extra[1] = p; robot.warm(6, 0);
  } catch (e) { console.warn('일부 장면을 준비하지 못했습니다.', e); }
  dispatchEvent(new Event('scroll'));
}
if (WORK) self.onmessage = async ({ data }) => { try { const [m, move] = pack(await build(...data)); self.postMessage(m, move); } catch (e) { self.postMessage({ fail: String(e && e.message || e) }); } };
else start().catch((e) => { console.warn('3D 화면을 만들지 못해 사진으로 보여 줍니다.', e); root.classList.remove('wait', 'gl'); dispatchEvent(new Event('no3d')); });
