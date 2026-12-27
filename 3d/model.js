// 로봇 모형: 미리 계산해 둔 파일(model/*.bin)을 읽고, 재질을 입혀 움직이게 한다
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';
import { MeshoptDecoder } from 'https://cdn.jsdelivr.net/npm/meshoptimizer@1.3.0/meshopt_decoder.mjs';
import { clamp, angle, muscle, phase } from './signal.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), RAD = Math.PI / 180, C = (c) => new THREE.Color(c);
const tick = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
const ease = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/* ---------- 재질 ---------- */
const std = (color, roughness, metalness = 0, more = {}) => new THREE.MeshPhysicalMaterial({ color, roughness, metalness, ...more });
export const M = {
  skin: std('#a2a9b1', 0.4, 0.28, { clearcoat: 0.4, clearcoatRoughness: 0.32, vertexColors: true }),
  pants: std('#1d2026', 0.92, 0, { sheen: 0.8, sheenRoughness: 0.5, sheenColor: C('#464a52'), vertexColors: true }),
  shorts: std('#282b31', 0.95, 0, { sheen: 0.9, sheenRoughness: 0.5, sheenColor: C('#5b606a'), vertexColors: true }),
  tee: std('#1f2227', 0.95, 0, { sheen: 0.8, sheenRoughness: 0.5, sheenColor: C('#474c56'), vertexColors: true }),
  vest: std('#3b3e45', 0.95, 0, { sheen: 0.8, sheenRoughness: 0.5, sheenColor: C('#6b707a'), vertexColors: true }),
  web: std('#111317', 0.82, 0, { sheen: 0.5, sheenColor: C('#474d57'), side: THREE.DoubleSide }),
  sheath: std('#17191d', 0.85, 0, { sheen: 0.8, sheenColor: C('#4b515c'), side: THREE.DoubleSide, emissive: '#ff3a20', emissiveIntensity: 0 }), // 튜브를 덮는 천 터널
  tube: std('#dfe8ee', 0.22, 0, { clearcoat: 0.7, clearcoatRoughness: 0.15, transparent: true, opacity: 0.6, emissive: '#ff3a20', emissiveIntensity: 0 }), // 반투명 PTFE 튜브
  tape: std('#c3ccd4', 0.28, 0, { clearcoat: 0.6, clearcoatRoughness: 0.25, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }), // 심실링 테이프
  patch: std('#4a4d53', 0.6, 0, { sheen: 0.5, sheenColor: C('#8a9099'), side: THREE.DoubleSide }), // 센서를 붙이는 신축 밴드
  bag: std('#15171b', 0.78, 0, { sheen: 0.4, sheenColor: C('#4a4f58') }),
  shoe: std('#1b1c1f', 0.5, 0, { clearcoat: 0.2, clearcoatRoughness: 0.45, vertexColors: true }), // 검은 가죽
  trim: std('#151618', 0.46, 0, { clearcoat: 0.25, clearcoatRoughness: 0.42 }), pore: std('#030304', 1), stitch: std('#4b4f56', 0.8), sock: std('#b4b6ba', 0.95, 0, { sheen: 0.3, sheenColor: C('#ffffff') }),
  mid: std('#1c1d20', 0.6), rubber: std('#141517', 0.8), lace: std('#34373d', 0.85, 0, { sheen: 0.5, sheenColor: C('#777d88') }),
  black: std('#0e0f11', 0.38, 0.2, { clearcoat: 0.3, clearcoatRoughness: 0.3 }),
  carbon: std('#141518', 0.3, 0.35, { clearcoat: 0.8, clearcoatRoughness: 0.15 }),
  print: std('#2b2e34', 0.55, 0.05, { side: THREE.DoubleSide }), // 3D 프린팅 부품
  white: std('#e6e6e4', 0.48, 0), alu: std('#d3d6d9', 0.34, 0.75), steel: std('#c9ccd0', 0.22, 1), dark: std('#3a3d42', 0.34, 0.9),
  red: std('#a30f0b', 0.72, 0, { specularIntensity: 0.4 }), anod: std('#b5141a', 0.38, 0.25, { clearcoat: 0.3 }), sma: std('#8b9097', 0.3, 1, { emissive: '#e3241b', emissiveIntensity: 0 }),
  strap: std('#1c1f24', 0.88, 0, { sheen: 0.6, sheenColor: C('#565c67'), side: THREE.DoubleSide }), lead: std('#c4101a', 0.45, 0, { clearcoat: 0.3 }), // 로드셀 스트랩과 케이블
  bead: std('#eef3f6', 0.14, 0, { clearcoat: 1, clearcoatRoughness: 0.08, transparent: true, opacity: 0.62 }), // 마디진 투명 튜브
};
// 가까이서 보이는 옷감의 결과 3D 프린팅 적층선 (멀어지면 저절로 사라진다)
function knit(m, period, amp, layer = false) {
  m.onBeforeCompile = (s) => {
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
// 첫 화면의 두 로봇이 쓰는 재질: [뼈대를 따라 움직이는 부품, 가만히 있는 부품]. 셰이더가 서로 달라 둘 다 미리 만든다
export const USED = ['shoe mid rubber pore print strap trim stitch lace dark steel anod black sock tape bead lead sheath tube web sma pants shorts skin white alu patch red', 'steel bag black red web dark skin tee vest pants carbon rubber'].map((s) => s.split(' ').map((k) => M[k]));
const twin = (m) => { const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; return c; };
const add = (g, geo, mat, fn) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; if (fn) fn(m); g.add(m); return m; };
const face = (m, p, x, y) => { const X = x.clone().normalize(), Z = V(0, 0, 0).crossVectors(X, y).normalize(), Y = V(0, 0, 0).crossVectors(Z, X); m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)); m.position.copy(p); };

/* ---------- 모형 파일 읽기 ---------- */
export async function load(url) {
  const res = await fetch(url); if (!res.ok) throw new Error(url + ' ' + res.status);
  const [buf] = await Promise.all([res.arrayBuffer(), MeshoptDecoder.ready]), n = new DataView(buf).getUint32(0, true), base = 4 + n, out = [];
  for (const m of JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)))) { out.push(unpack(m, buf, base)); await tick(); }
  return out;
}
// 점 하나는 12바이트: 위치 3칸, 그늘, 방향 2칸. 자세가 여럿이면 앞 자세와의 차이가 이어진다
function unpack({ geos, nodes, data }, buf, base) {
  const cut = ([at, len]) => new Uint8Array(buf, base + at, len), view = (a) => new Uint8Array(a.buffer);
  const L = geos.map((o) => {
    const g = new THREE.BufferGeometry(), ix = o.v < 65536 ? new Uint16Array(o.i) : new Uint32Array(o.i); MeshoptDecoder.decodeIndexBuffer(view(ix), o.i, ix.BYTES_PER_ELEMENT, cut(o.x)); g.setIndex(new THREE.BufferAttribute(ix, 1));
    const row = new Uint16Array(o.v * 6), spread = () => {
      const pos = new Float32Array(o.v * 3), nor = new Float32Array(o.v * 3), col = o.c ? new Float32Array(o.v * 3) : null;
      for (let i = 0, r = 0, q = 0; i < o.v; i++, r += 6, q += 3) {
        pos[q] = o.min[0] + row[r] * o.k; pos[q + 1] = o.min[1] + row[r + 1] * o.k; pos[q + 2] = o.min[2] + row[r + 2] * o.k; if (col) col[q] = col[q + 1] = col[q + 2] = row[r + 3] / 255;
        let x = (row[r + 4] << 16 >> 16) / 511, y = (row[r + 5] << 16 >> 16) / 511; const z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) { const u = (1 - Math.abs(y)) * (x >= 0 ? 1 : -1); y = (1 - Math.abs(x)) * (y >= 0 ? 1 : -1); x = u; }
        const l = 1 / Math.sqrt(x * x + y * y + z * z); nor[q] = x * l; nor[q + 1] = y * l; nor[q + 2] = z * l;
      }
      return [pos, nor, col].map((a) => a && new THREE.BufferAttribute(a, 3));
    };
    MeshoptDecoder.decodeVertexBuffer(view(row), o.v, 12, cut(o.p)); const [p, q, c] = spread(); g.setAttribute('position', p); g.setAttribute('normal', q); if (c) g.setAttribute('color', c);
    if (o.mo) { const d = new Uint16Array(row.length), all = o.mo.map((s) => { MeshoptDecoder.decodeVertexBuffer(view(d), o.v, 12, cut(s)); for (let i = 0; i < d.length; i++) row[i] += d[i]; return spread(); }); g.morphAttributes.position = all.map((a) => a[0]); g.morphAttributes.normal = all.map((a) => a[1]); if (o.c) g.morphAttributes.color = all.map((a) => a[2]); }
    return g;
  }), made = [];
  const read = (v) => Array.isArray(v) ? v.map(read) : v && typeof v === 'object' ? v.v3 ? V(...v.v3) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, read(x)])) : v;
  for (const [up, p, q, s, order, flag, g, m] of nodes) { const o = g < 0 ? new THREE.Group() : new THREE.Mesh(L[g], M[m]); o.position.fromArray(p); o.quaternion.fromArray(q); o.scale.fromArray(s); o.renderOrder = order; o.visible = !!(flag & 1); o.castShadow = !!(flag & 2); o.receiveShadow = !!(flag & 4); if (up >= 0) made[up].add(o); made.push(o); }
  made[0].userData = read(data); return made[0];
}

/* ---------- 발목 보조 로봇: 서서 뒤꿈치를 당기고, 걷는다 ---------- */
// 수축 한 번(3.8초): 와이어가 먼저 달아오르고(warmth), 이어서 줄었다가(tug) 식으면서 천천히 풀린다. 설명용 움직임이며 실제 측정값이 아니다
const CYCLE = 3.8;
export const tug = (t) => { const u = t / CYCLE % 1; return ease(0.14, 0.44, u) * (1 - ease(0.58, 0.97, u)); }, warmth = (t) => { const u = t / CYCLE % 1; return ease(0.04, 0.32, u) * (1 - ease(0.5, 0.84, u)); };
// 좌우를 뒤집어 놓은 부품은 삼각형의 앞뒤도 뒤집어 준다
function flip(g) { const x = g.index.array; for (let i = 0; i < x.length; i += 3) { const t = x[i + 1]; x[i + 1] = x[i + 2]; x[i + 2] = t; } }
const TIP = [[0, -0.1, -0.085], [0, -0.1, 0.11], [0, -0.084, 0.215]]; // 밑창이 바닥에 닿는 세 자리
// 서 있는 모형(A)의 허벅지 아래를 엉덩이, 무릎, 발목, 발가락 관절로 움직인다
export async function walker(A, blob) {
  const G = new THREE.Group(), X = V(1, 0, 0), BALL = V(0, -0.085, 0.112), legs = A.userData.legs, bones = [], inv = [], heat = new Map([[M.sma, null], [M.tube, null], [M.sheath, null]]);
  for (let i = 0; i < 9; i++) { const b = new THREE.Bone(); b.matrixAutoUpdate = false; G.add(b); bones.push(b); inv.push(new THREE.Matrix4()); } // 0 골반, 이어서 다리마다 허벅지, 종아리, 발, 발가락
  const skel = new THREE.Skeleton(bones, inv);
  for (const l of legs) { l.u = l.K.clone().sub(l.H).normalize(); l.n = l.u.clone().add(l.d).normalize(); l.turn = new THREE.Matrix4().makeRotationX(l.foot * RAD); l.ball = BALL.clone().applyMatrix4(l.turn).add(l.A); l.side = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), l.abd * RAD); }
  A.updateMatrixWorld(true); const home = A.matrixWorld.clone().invert(), p = V(0, 0, 0), q = V(0, 0, 0), list = [];
  // 서서 뒤꿈치를 당기는 장면(pull)에서만 보이는 것: 움직이지 않는 윗몸과 반바지
  const upper = new THREE.Group(), only = [upper]; G.add(upper);
  const still = (g, k, m, seat) => { const w = new THREE.Mesh(g, k); w.castShadow = m.castShadow; w.receiveShadow = m.receiveShadow; w.renderOrder = m.renderOrder; w.frustumCulled = false; if (seat) { w.matrixAutoUpdate = false; w.matrix.copy(seat); } upper.add(w); };
  A.traverse((m) => {
    if (!m.isMesh || m.userData.blob) return;
    let top = m; while (top.parent !== A) top = top.parent; // 신발 묶음 안의 부품은 모두 그 발을 따라간다
    list.push([m, m.material, top, home.clone().multiply(m.matrixWorld)]);
  });
  // 점 p에서 다리의 뼈대(엉덩이에서 무릎, 무릎에서 발목)까지의 거리
  const bone = (a, b) => { const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, t = clamp(((p.x - a.x) * x + (p.y - a.y) * y + (p.z - a.z) * z) / (x * x + y * y + z * z)); return Math.hypot(p.x - a.x - x * t, p.y - a.y - y * t, p.z - a.z - z * t); }, near = (l) => Math.min(bone(l.H, l.K), bone(l.K, l.A));
  // 화면이 멈추지 않게 조금씩 나눠 만든다
  let t0 = performance.now();
  for (const [m, own, top, seat] of list) {
    if (performance.now() - t0 > 8) { await tick(); t0 = performance.now(); }
    if (own === M.skin) { still(m.geometry, own, m, seat); continue; }
    const g = m.geometry.clone().applyMatrix4(seat); if (seat.determinant() < 0) flip(g); g.computeBoundingBox(); if (g.boundingBox.min.y > 0.8) { still(m.geometry, own, m, seat); continue; }
    const P = g.attributes.position, n = P.count, I = new Float32Array(n * 4), S = new Float32Array(n * 4), shoe = top !== m, both = own === M.pants || own === M.shorts, cloth = both && own === M.pants || own === M.sock || own === M.web, a0 = cloth ? -0.05 : -0.13, a1 = cloth ? 0.02 : -0.03, side = (g.boundingBox.min.x + g.boundingBox.max.x) < 0 ? 0 : 1;
    // I(뼈 번호)는 정수로 저장하면 윈도우가 처음 그릴 때 셰이더를 다시 만들어 0.4초쯤 멈춘다. 실수로 둔다
    for (let i = 0; i < n; i++) {
      // 바지는 점마다 더 가까운 다리를 따르고, 한쪽 다리에 붙은 부품은 통째로 그 다리를 따른다. gap: 두 다리까지의 거리 차
      p.fromBufferAttribute(P, i); const gap = near(legs[0]) - near(legs[1]), k = shoe ? (top.position.x < 0 ? 0 : 1) : both ? (gap < 0 ? 0 : 1) : side, l = legs[k], b = 1 + k * 4, o = i * 4;
      if (shoe) { q.subVectors(p, l.A); const t = ease(0.085, 0.145, q.z * Math.cos(l.foot * RAD) - q.y * Math.sin(l.foot * RAD)); I[o] = b + 2; I[o + 1] = b + 3; S[o] = 1 - t; S[o + 1] = t; continue; }
      const f = ease(a0, a1, q.subVectors(p, l.A).dot(l.d)), s = ease(-0.07, 0.07, q.subVectors(p, l.K).dot(l.n)), e = q.subVectors(p, l.H).dot(l.u), h = 1 - ease(-0.06, 0.1, e) * (1 - (1 - ease(0, 0.12, Math.abs(gap))) * (1 - ease(0.1, 0.2, e))); // 두 다리 사이(샅)는 골반을 따른다
      I[o] = 0; I[o + 1] = b; I[o + 2] = b + 1; I[o + 3] = b + 2; S[o] = (1 - s) * h * (1 - f); S[o + 1] = (1 - s) * (1 - h) * (1 - f); S[o + 2] = s * (1 - f); S[o + 3] = f;
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(I, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(S, 4));
    // 그래프가 나타내는 앞쪽 다리(오른쪽)의 근섬유만 달아오르게 재질을 따로 둔다
    let mat = own; if ((g.boundingBox.min.x + g.boundingBox.max.x) < 0 && heat.has(mat)) { if (!heat.get(mat)) heat.set(mat, twin(mat)); mat = heat.get(mat); }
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
      TIP.forEach((s, i) => pts.push(V(...s).applyMatrix4(l.turn).add(l.A).applyMatrix4(i === 2 ? toe : foot)));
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
    const pts = TIP.map((s, i) => V(...s).applyMatrix4(hind.turn).add(hind.A).applyMatrix4(i === 2 ? toe : foot)), y = Math.min(...pts.map((v) => v.y));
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
  // 이름표가 가리키는 자리도 자세를 따라간다. 근섬유는 뒤쪽 다리의 무릎 둘레에 있다
  const rest = Object.fromEntries(Object.entries(A.userData.anchors).map(([n, v]) => [n, v.clone()])), hold = G.userData.anchors = Object.fromEntries(Object.entries(rest).map(([n, v]) => [n, v.clone()]));
  G.userData.pull = (k) => {
    whole(true); const r = raise(DOWN + (UP - DOWN) * k), low = V(0, -sink, 0), I = new THREE.Matrix4(), out = [...reach(hind, hind.H.clone().add(low), r.A), r.foot, r.toe, ...reach(fore, fore.H.clone().add(low), fore.A), I, I];
    bones.forEach((b, i) => { i ? b.matrix.copy(out[i - 1]) : b.matrix.makeTranslation(0, -sink, 0); b.matrixWorldNeedsUpdate = true; }); upper.position.y = -sink;
    for (const n in rest) if (n === 'sma') hold.sma.copy(rest.sma).applyMatrix4(out[0]).lerp(p.copy(rest.sma).applyMatrix4(out[1]), ease(-0.07, 0.07, q.subVectors(rest.sma, hind.K).dot(hind.n))); else hold[n].copy(rest[n]).add(low);
    soot[0].position.set(r.pts[1].x, 0.0006, r.pts[1].z - 0.05 + 0.05 * k); soot[0].scale.setScalar(0.9 - 0.2 * k); soot[1].position.set(fore.A.x, 0.0006, fore.A.z + 0.05); soot[1].scale.setScalar(1); for (const m of soot) m.visible = true;
  };
  G.userData.pose = (ang, g, n = 0) => { // n: 되풀이한 횟수. 처음으로 돌아가도 바닥 눈금(0.2 간격)이 이어지게 한다
    whole(false);
    if (!track) { track = [0]; let a = solve(ang, 0); for (let i = 1; i <= 100 / STEP; i++) { const b = solve(ang, i * STEP); track.push(track[i - 1] + b.pts[a.low].z - a.pts[a.low].z); a = b; } }
    const r = solve(ang, g), lift = -r.pts[r.low].y, i = Math.min(track.length - 2, Math.floor(g / STEP)); belt.uniforms.off.value = n * track[track.length - 1] % 0.2 + track[i] + (track[i + 1] - track[i]) * (g / STEP - i);
    bones.forEach((b, k) => { k ? b.matrix.copy(r.out[k - 1]) : b.matrix.identity(); b.matrix.elements[13] += lift; b.matrixWorldNeedsUpdate = true; });
    soot.forEach((m, k) => { const c = r.pts.slice(k * 3, k * 3 + 3), y = Math.min(...c.map((v) => v.y)) + lift; m.position.set(c[1].x, 0.0006, (c[0].z + c[2].z) / 2); m.scale.setScalar(1 - 0.45 * clamp(y / 0.12)); m.visible = y < 0.09; });
  };
  return G;
}

/* ---------- 상지 외골격: 어깨 모터가 팔을 들어 올린다 ---------- */
// 어깨 모터의 축과 양팔(오른쪽, 왼쪽)의 어깨, 팔꿈치, 손목. 서 있는 모형을 만들 때 쓴 값이다
const AXLE = V(0, 1.4179, -0.0034), JOINT = [[[-0.2099, 1.4221, 0.0208], [-0.2666, 1.1736, 0.056], [-0.2385, 1.0081, 0.2678]], [[0.2098, 1.4219, 0.0166], [0.2652, 1.1708, 0.0253], [0.2511, 0.9157, 0.1131]]];
// 팔 하나의 움직임 0~1. 두 팔이 번갈아 들고 내린다(7.6초). sense: 팔이 움직이기 조금 앞서 근육 센서가 켜진다. 설명용 움직임이다
const ROUND = CYCLE * 2, turnOf = (t, i) => (t / ROUND + (i ? 0.5 : 0)) % 1;
export const lift = (t, i) => { const u = turnOf(t, i); return ease(0.05, 0.25, u) * (1 - ease(0.3, 0.5, u)); }, sense = (t, i) => { const u = turnOf(t, i); return ease(0.005, 0.09, u) * (1 - ease(0.27, 0.4, u)); };
// 이어진 삼각형끼리 한 부품으로 묶는다. 돌려주는 것: 점마다 부품 번호, 부품마다 가운데 자리
function pieces(g) {
  const P = g.attributes.position.array, n = P.length / 3, up = new Uint32Array(n), at = new Map(), x = g.index.array; for (let i = 0; i < n; i++) { const k = (Math.round((P[i * 3] + 1) * 2e4) * 65536 + Math.round(P[i * 3 + 1] * 2e4)) * 65536 + Math.round((P[i * 3 + 2] + 1) * 2e4), o = at.get(k); up[i] = o === undefined ? i : o; if (o === undefined) at.set(k, i); }
  const top = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }; for (let i = 0; i < x.length; i += 3) { const a = top(x[i]); up[top(x[i + 1])] = a; up[top(x[i + 2])] = top(a); }
  const mid = new Map(), of = new Uint32Array(n); for (let i = 0; i < n; i++) { const r = of[i] = top(i); let c = mid.get(r); if (!c) mid.set(r, c = { p: V(0, 0, 0), n: 0 }); c.p.x += P[i * 3]; c.p.y += P[i * 3 + 1]; c.p.z += P[i * 3 + 2]; c.n++; }
  for (const c of mid.values()) c.p.multiplyScalar(1 / c.n); return { of, mid };
}
export async function lifter(G, spark) {
  const X = V(1, 0, 0), O = V(0, 0, 0), p = V(0, 0, 0), bones = [], inv = [];
  const arms = JOINT.map((L) => { const [S, E, W] = L.map((q) => V(...q)), u = E.clone().sub(S).normalize(), f = W.clone().sub(E).normalize(); return { S, E, u, f, n: u.clone().add(f).normalize(), fold: V(0, 0, 0).crossVectors(u, f).normalize() }; });
  for (let i = 0; i < 7; i++) { const b = new THREE.Bone(); b.matrixAutoUpdate = false; G.add(b); bones.push(b); inv.push(new THREE.Matrix4()); } // 0 몸, 이어서 팔마다 어깨(반만 돈다), 위팔, 아래팔
  const skel = new THREE.Skeleton(bones, inv), list = G.children.filter((m) => m.isMesh && !m.userData.blob), own = (k) => list.find((m) => m.material === k);
  // 살갗: 몸통은 0, 팔은 1로 두고 그 사이는 이웃한 점끼리 평균을 되풀이해 매끈하게 잇는다. 팔이 몸통 옆에 붙어 있어 거리로는 나눌 수 없으므로, 손에서부터 이어진 점만 팔로 본다
  const skin = own(M.skin), P = skin.geometry.attributes.position, n = P.count, x = skin.geometry.index.array, w = new Float32Array(n), kind = new Uint8Array(n), CUT = 0.115; // kind: 1 팔, 2 몸통
  const down = new Float32Array(n), who = new Uint8Array(n); for (let i = 0; i < n; i++) { p.fromBufferAttribute(P, i); who[i] = p.x < 0 ? 0 : 1; const a = arms[who[i]]; down[i] = O.subVectors(p, a.S).dot(a.u); if (O.subVectors(p, a.E).dot(a.f) > 0.18 && O.length() < 0.5 && p.y > 0.7 && Math.abs(p.x) > 0.18) kind[i] = 1; }
  for (let more = true; more;) { more = false; for (let i = 0; i < x.length; i += 3) { const a = x[i], b = x[i + 1], c = x[i + 2]; if (!(kind[a] || kind[b] || kind[c])) continue; for (const k of [a, b, c]) if (!kind[k] && down[k] > CUT) { kind[k] = 1; more = true; } } }
  for (let i = 0; i < n; i++) { const X0 = Math.abs(P.getX(i)); if (kind[i]) w[i] = 1; else if (X0 < 0.13 || down[i] > CUT || P.getY(i) > 1.53) kind[i] = 2; else w[i] = ease(0.13, 0.25, X0); }
  await tick();
  const edge = []; for (let i = 0; i < x.length; i += 3) for (let k = 0; k < 3; k++) { const a = x[i + k], b = x[i + (k + 1) % 3]; if (!kind[a] || !kind[b]) edge.push(a, b); }
  const sum = new Float32Array(n), num = new Float32Array(n); for (let r = 0; r < 60; r++) { sum.fill(0); num.fill(0); for (let i = 0; i < edge.length; i += 2) { const a = edge[i], b = edge[i + 1]; sum[a] += w[b]; num[a]++; sum[b] += w[a]; num[b]++; } for (let i = 0; i < n; i++) if (!kind[i] && num[i]) w[i] = sum[i] / num[i]; }
  await tick();
  const near = (q) => { let d = 1e9, k = 0; for (let i = 0; i < n; i++) { if (who[i] !== (q.x < 0 ? 0 : 1) || down[i] > 0.12) continue; const e = (P.getX(i) - q.x) ** 2 + (P.getY(i) - q.y) ** 2 + (P.getZ(i) - q.z) ** 2; if (e < d) { d = e; k = i; } } return w[k]; };
  // h: 팔을 따라가는 정도, e: 그중 아래팔을 따라가는 정도
  const put = (I, W, i, k, h, e) => { const b = 1 + k * 3, o = i * 4; I[o] = 0; I[o + 1] = b; I[o + 2] = b + 1; I[o + 3] = b + 2; W[o] = Math.max(0, 1 - 2 * h); W[o + 1] = h < 0.5 ? 2 * h : 2 - 2 * h; const u = Math.max(0, 2 * h - 1); W[o + 2] = u * (1 - e); W[o + 3] = u * e; };
  for (const m of list) {
    m.updateMatrix(); const g = m.geometry, q = m.material, N = g.attributes.position.count, I = new Float32Array(N * 4), W = new Float32Array(N * 4); let moves = false;
    if (q === M.skin) { moves = true; for (let i = 0; i < N; i++) { p.fromBufferAttribute(P, i); const a = arms[who[i]]; put(I, W, i, who[i], w[i], kind[i] === 1 ? ease(-0.045, 0.045, p.sub(a.E).dot(a.n)) : 0); } }
    else if (![M.pants, M.carbon, M.black, M.rubber, M.web].includes(q)) {
      const { of, mid } = pieces(g), rule = new Map();
      for (const [r, c] of mid) {
        const v = c.p, k = v.x < 0 ? 0 : 1, a = arms[k], far = Math.abs(v.x), high = v.y > 1.385; // 어깨 높이의 부품은 등 프레임과 모터이고, 가장 바깥의 덮개만 팔과 함께 돈다
        if (far < 0.2 || (high && far < 0.352 && q !== M.red && q !== M.patch)) rule.set(r, [k, 0, 0]);
        else if (high && q === M.patch) rule.set(r, [k, -1, 0]); // 어깨 테이프는 점마다 바로 아래 살갗을 따른다
        else rule.set(r, [k, high && q === M.red ? near(v) : 1, O.subVectors(v, a.E).dot(a.f) > 0.02 ? 1 : 0]);
      }
      for (let i = 0; i < N; i++) { const [k, h, e] = rule.get(of[i]); if (h) moves = true; put(I, W, i, k, h < 0 ? near(p.fromBufferAttribute(g.attributes.position, i)) : h, e); }
    }
    await tick(); if (!moves) continue;
    g.setAttribute('skinIndex', new THREE.BufferAttribute(I, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(W, 4));
    const s = new THREE.SkinnedMesh(g, q); s.castShadow = m.castShadow; s.receiveShadow = m.receiveShadow; s.renderOrder = m.renderOrder; s.frustumCulled = false; G.remove(m); G.add(s); s.bind(skel, new THREE.Matrix4());
  }
  // 근육 센서의 빛. 자리마다 위팔 앞, 위팔 뒤, 아래팔, 어깨 앞
  const glow = G.userData.marks.map((v, i) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: spark, transparent: true, depthWrite: false, toneMapped: false, opacity: 0 })); s.position.copy(v); bones[1 + (i >> 2) * 3 + (i % 4 === 2 ? 2 : 1)].add(s); return s; });
  // 이름표가 가리키는 자리(오른팔). 위팔 앞의 센서는 팔을 따라간다
  const seat = G.userData.marks[0].clone(), hold = G.userData.anchors = { motor: V(-0.3615, 1.4179, -0.0034), fmg: seat.clone() };
  // 팔이 도는 각도: 어깨 모터를 가운데로 하는 부채꼴이 팔을 든 만큼 펼쳐진다. 상지 구역에서만 보인다
  const HIGH = [60, 66], FOLD = [-8, 22], N = 72, A0 = -74, R0 = 0.4, dial = G.userData.dial = new THREE.Group(), line = (r0, r1, a, n, o, c = '#343836') => { const g = new THREE.RingGeometry(r0, r1, n, 1, 0, a * RAD), m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, side: THREE.DoubleSide, depthWrite: false, toneMapped: false })); m.renderOrder = 3; m.rotation.z = A0 * RAD; dial.add(m); return m; };
  dial.position.set(-0.352, AXLE.y, AXLE.z); dial.rotation.set(0, -Math.PI / 2, 0); dial.visible = false; G.add(dial); // 면의 x축이 앞, y축이 위
  const swept = [line(0.062, R0, HIGH[0], N, 0.34, '#fff'), line(R0 - 0.0012, R0 + 0.0012, HIGH[0], N, 0.9)]; line(0.062, R0, 0.35, 1, 0.9); for (let i = 1; i <= 6; i++) line(R0, R0 + (i % 3 ? 0.011 : 0.022), 0.35, 1, 0.55).rotation.z += HIGH[0] * i / 6 * RAD;
  // 앞이나 뒤에서 보면 부채꼴이 실처럼 얇아지므로 옆모습일 때만 보인다. 눈금은 팔이 지나간 것만 나타난다. yaw: 몸이 돌아간 각도(라디안)
  let up = 0; const deep = dial.children.map((m) => m.material.opacity); dial.userData.face = (yaw) => { const f = ease(0.35, 0.75, Math.abs(Math.sin(yaw))); dial.visible = f > 0.01 && up > 0.004; dial.children.forEach((m, i) => { const at = Math.max(0, i - 2) / 6; m.material.opacity = deep[i] * f * (i < 2 ? 1 : ease(at - 0.05, at + 0.01, up)); }); };
  const spin = (c, axis, a) => { const m = new THREE.Matrix4().makeRotationAxis(axis, a * RAD); return m.setPosition(p.copy(c).applyMatrix4(m).negate().add(c)); }; // c를 지나는 축으로 a도 돌린다
  // k: 팔마다 든 정도 0~1, f: 팔마다 센서가 켜진 정도 0~1. 0이면 서 있는 모형 그대로다
  G.userData.raise = (k, f = [0, 0]) => {
    up = k[0]; bones[0].matrix.identity();
    arms.forEach((a, i) => { const u = spin(AXLE, X, -HIGH[i] * k[i]); bones[1 + i * 3].matrix.copy(spin(AXLE, X, -HIGH[i] * k[i] / 2)); bones[2 + i * 3].matrix.copy(u); bones[3 + i * 3].matrix.copy(u).multiply(spin(a.E, a.fold, FOLD[i] * k[i])); });
    for (const b of bones) b.matrixWorldNeedsUpdate = true; hold.fmg.copy(seat).applyMatrix4(bones[2].matrix); for (const m of swept) m.geometry.setDrawRange(0, Math.round(N * k[0]) * 6);
    glow.forEach((s, i) => { const v = f[i >> 2] * [1, 0.35, 0.6, 0.9][i % 4]; s.material.opacity = 0.8 * v; s.scale.setScalar(0.045 + 0.045 * v); s.visible = v > 0.01; });
  };
  G.userData.raise([0, 0]); return G;
}

/* ---------- 인공 근섬유 확대: SMA 와이어가 든 PTFE 튜브를 품은 검은 천 띠 ---------- */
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
// f: 촘촘한 정도(1이 가장 곱다)
export async function textile(env, f = 1) {
  const S = new THREE.Scene(), G = new THREE.Group(); S.environment = env; S.environmentIntensity = 1; S.add(G);
  const sun = new THREE.DirectionalLight('#fff7ee', 3.4); sun.position.set(-4, 8, 7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 4; sun.shadow.normalBias = 0.02; sun.shadow.bias = -0.0005;
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 7, bottom: -7, near: 1, far: 26 }); S.add(sun);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.ShadowMaterial({ opacity: 0.24 })); wall.position.z = -2.4; wall.receiveShadow = true; S.add(wall);
  // 모든 부품을 띠의 좌표(s: 길이, a: 폭, h: 두께)로 만들어 두고, 매 장면 휘어진 띠를 따라 옮긴다
  const S0 = -11, END = 3.1, HALF = 1.5, TIP = END + 2.2, R = 0.16, parts = [];
  const hump = (a, k) => Math.exp(-Math.pow(a / k, 2)), sm = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
  const lift = (s, a) => 0.07 * Math.sin(s * 1.7 + a) * a * a / 2.2 - 0.05 * a * a;
  const make = (L, N, idx, mat, cast = true) => {
    const g = new THREE.BufferGeometry(), n = L.length / 3, uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) { uv[i * 2] = L[i * 3]; uv[i * 2 + 1] = L[i * 3 + 1]; }
    for (const k of ['position', 'normal']) { const a = new THREE.BufferAttribute(new Float32Array(n * 3), 3); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); } g.setAttribute('sa', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx);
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
  sheet(HALF, END, (a) => -0.02 * close(a), -1, cloth); await tick();
  // 튜브 하나 안에 와이어 3가닥이 있고, 튜브 끝을 지나면서 조금씩 벌어진다
  const core = (s) => { const d = Math.max(0, s - END); return -0.1 + 0.06 * Math.sin(d * 1.3) * sm(d / 2); };
  pipes([210, 90, 330].map((g, i) => ({ s0: S0, s1: 9.5, n: Math.round(260 * f), r: 0.03, at(s) { const d = Math.max(0, s - TIP), k = i - 1; return [0.075 * Math.cos(g * RAD) + k * 0.2 * Math.pow(d, 1.3), core(s) + 0.075 * Math.sin(g * RAD) + 0.05 * k * d]; } })), wire, 8);
  const tubes = pipes([{ s0: S0, s1: TIP, n: Math.round(240 * f), r: R, at: (s) => [0, core(s)] }], tube, 20); tubes.renderOrder = 1; await tick();
  const tape = sheet(1.28, END - 0.12, (a) => -0.028 - 0.255 * hump(a, 0.21) - 0.012 * Math.sin(a * 9), -1, film, false); tape.renderOrder = 2; await tick();
  // 터널 양옆의 박음질과 풀린 올
  const rnd = (i) => { const v = Math.sin(i * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }, sew = [], hair = [];
  for (const o of [-0.56, 0.56]) for (let s = -9; s < END - 0.1; s += 0.17) sew.push({ s0: s, s1: s + 0.115, n: 4, r: 0.014, at: (x, u) => [o, 0.036 + lift(x, o) + 0.012 * Math.sin(u * Math.PI)] });
  for (let i = 0; i < 170 * f; i++) { const o = (rnd(i) * 2 - 1) * HALF, l = 0.05 + 0.32 * Math.pow(rnd(i + 500), 2.4), k = (rnd(i + 900) - 0.5) * 0.9, z = (rnd(i + 1300) - 0.5) * 0.5; hair.push({ s0: END - 0.04, s1: END + l, n: 4, r: 0.0085, at: (s, u) => [o + k * l * u * u, lift(END, o) + 0.01 + z * l * u * u] }); }
  pipes(sew, thread, 5, false); pipes(hair, thread, 4);

  // 수축 c(0~1): 왼쪽 끝을 붙잡은 채 길이가 4.5% 줄고, 늘어져 있던 물결이 펴지며 팽팽해진다
  let c = 0; const HOLD = -6.5, pulled = (s) => s - 0.045 * c * (s - HOLD);
  // 띠의 길: 가운데에서 반 바퀴 비틀려 왼쪽은 천, 오른쪽은 테이프를 붙인 뒷면이 보인다
  const NF = 260, X0 = -11.2, X1 = 10, fr = new Float32Array((NF + 1) * 12), v = new Float32Array(12), P = V(0, 0, 0), Q = V(0, 0, 0), T = V(0, 0, 0), Up = V(0, 0, 0), Fw = V(0, 0, 0), A = V(0, 0, 0), B = V(0, 0, 0);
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
  return { S, cam: new THREE.PerspectiveCamera(20, 1, 5, 80), sun, set(q, t, W) {
    c = tug(t); bend(t, q); const b = warmth(t); wire.emissiveIntensity = 1.5 * b; tube.emissiveIntensity = 0.12 * b; // 전류가 흐르면 와이어가 달아오르고, 이어서 줄어든다
    G.rotation.z = W <= 900 ? 0.3 : 0.06;
  } };
}

/* ---------- 동작 의도 인식: 상지 외골격과 센서를 차고 오른팔을 들었다 내리는 사람 ---------- */
const RAISE = 6; // 미리 계산해 둔 자세의 수(어깨 각도 0~70도)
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
export function worn(G, env, spark) {
  const S = new THREE.Scene(), own = new Map(), soft = [], hold = new THREE.Object3D(); S.environment = env; S.environmentIntensity = 0.85; S.add(G);
  const sun = new THREE.DirectionalLight('#fff7ee', 1.9); sun.position.set(1.7, 3.6, 2.6); sun.target.position.set(0.1, 1.15, 0); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5; sun.shadow.normalBias = 0.003; sun.shadow.bias = -0.0004;
  Object.assign(sun.shadow.camera, { left: -1.8, right: 1.8, top: 1.8, bottom: -1.8, near: 0.5, far: 9 }); S.add(sun, sun.target);
  const rim = new THREE.DirectionalLight('#ffffff', 1); rim.position.set(-3.2, 2.6, -2.6); rim.target = sun.target; S.add(rim);
  G.traverse((m) => { if (!m.isMesh) return; const k = m.material; if (!own.has(k)) own.set(k, twin(k)); m.material = own.get(k); m.frustumCulled = false; if (m.morphTargetInfluences) soft.push(m); });
  // soft: 몸, 위팔 밴드, 아래팔 밴드, 테이프. 잘라 낸 자리에 밴드 그림자가 남지 않게 한다
  const slit = { cut: { value: new THREE.Matrix4() }, on: { value: 0 }, at: { value: V(0, 0, 0) }, dir: { value: V(0, 0, 1) }, rise: { value: 0 } }; soft[0].material = cutaway(soft[0].material, slit, true); soft[1].material = cutaway(soft[1].material, slit); soft[1].castShadow = false;
  const kit = G.userData.kit.map(({ at, way }, i) => {
    const o = G.children[at], Q = way.map(({ p, n, y }) => { face(hold, p, V(0, 0, 0).crossVectors(y, n), y); return hold.quaternion.clone(); }); let glow = null;
    if (i < 4) { glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: spark, depthWrite: false, transparent: true, toneMapped: false })); glow.position.z = 0.016; o.add(glow); }
    return { o, way, Q, glow };
  });
  // 확대 화면은 위팔 앞쪽(이두근) 센서를 비춘다
  const pick = kit[1], lamp = new THREE.PointLight('#ff3218', 0, 0.05, 2); lamp.position.set(0, 0.008, 0.004); pick.o.add(lamp);
  const cross = slice(spark), hush = [...G.children.filter((o) => o !== soft[0] && o !== soft[1] && o !== pick.o), pick.glow]; cross.visible = false; pick.o.add(cross); // hush: 확대할 때 숨기는 것
  const cam = new THREE.PerspectiveCamera(16, 1, 1, 30), eye = new THREE.PerspectiveCamera(20, 1, 0.05, 6), c = V(0, 0, 0);
  let force = 0, clock = 0, past = null; // 확대한 센서가 받는 힘 0~1, 시각, 지난 압력
  return { S, cam, eye, sun,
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
    set(q, t) {
      const u = phase(t), m = muscle(u), x = angle(u) * (RAISE - 1), k = Math.min(RAISE - 2, Math.floor(x)), w = x - k;
      for (const s of soft) s.morphTargetInfluences.forEach((_, i, L) => { L[i] = i === k - 1 ? 1 - w : i === k ? w : 0; });
      force = clamp(m[1] / 0.7); clock = t; past = (d) => muscle(((u - d) % 1 + 1) % 1)[1]; lamp.intensity = 0.0006 * force; cross.userData.heat(force);
      kit.forEach(({ o, way, Q, glow }, i) => { o.position.lerpVectors(way[k].p, way[k + 1].p, w); o.quaternion.slerpQuaternions(Q[k], Q[k + 1], w); if (glow) { glow.scale.setScalar(0.06 + 0.1 * m[i]); glow.material.opacity = 0.12 + 0.88 * m[i]; } });
      slit.at.value.copy(pick.o.position); slit.dir.value.set(0, 0, 1).applyQuaternion(pick.o.quaternion); slit.rise.value = 0.0021 * force;
      G.rotation.y = (64 + 16 * q) * RAD;
    } };
}
