// 걸음과 센서 신호의 계산. three.js 없이도 돌아서 3D보다 먼저 쓸 수 있다
export const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const part = (p, a, b) => clamp((p - a) / (b - a));
export const soft = (t) => t * t * (3 - 2 * t);
export const mix = (a, b, t) => a + (b - a) * t;

// 보행 주기(%), 엉덩관절, 무릎, 발목 각도. 걷는 동작은 설명용 그림이다
const K = [[0, 25, 3, 0], [10, 21, 12, -9], [20, 14, 14, 0], [30, 5, 9, 4], [40, -5, 9, 10], [50, -12, 22, 4], [57, -9, 35, -6], [62, -3, 45, -12], [70, 9, 57, -8], [80, 23, 56, 3], [90, 28, 26, 1], [97, 26, 5, 0], [100, 25, 3, 0]];
export function gait(g) {
  g = (g % 100 + 100) % 100; let i = 0; while (K[i + 1][0] < g) i++;
  const a = K[i], b = K[i + 1], p = i ? K[i - 1] : K[K.length - 2], n = K[i + 2] || K[1], h = b[0] - a[0], u = (g - a[0]) / h, hp = b[0] - (i ? p[0] : p[0] - 100), hn = (K[i + 2] ? n[0] : n[0] + 100) - a[0];
  return [1, 2, 3].map((k) => { const m = (b[k] - p[k]) / hp * h, m2 = (n[k] - a[k]) / hn * h, u2 = u * u, u3 = u2 * u; return (2 * u3 - 3 * u2 + 1) * a[k] + (u3 - 2 * u2 + u) * m + (3 * u2 - 2 * u3) * b[k] + (u3 - u2) * m2; });
}
// 보조력 곡선. 시작·최대·끝은 25·52·67%
export const force = (g) => Math.max(0, (Math.exp(-0.5 * Math.pow((g - 52) / (g < 52 ? 9 : 5), 2)) - 0.0111) / 0.9889);

// u: 한 동작(유지, 들기, 유지, 내리기)의 진행 0~1. 신호의 모양은 설명용 그림이며 실제 측정값이 아니다
const on = (u, a, b) => soft(part(u, a, b)), bump = (u, c, w) => { u = (u - c) / w; return Math.exp(-u * u); };
export const angle = (u) => on(u, 0.17, 0.38) - on(u, 0.63, 0.84);
export const intent = (u) => u >= 0.17 && u < 0.38 ? 1 : u >= 0.63 && u < 0.84 ? 2 : 0; // 0 유지, 1 들기, 2 내리기
// 앞어깨, 위팔 앞, 위팔 뒤, 아래팔
export const muscle = (u) => { const h = on(u, 0.13, 0.24) - on(u, 0.61, 0.82); return [0.62 * h + 0.36 * bump(u, 0.27, 0.07), 0.4 * h + 0.3 * bump(u, 0.24, 0.06), 0.1 * h + 0.75 * bump(u, 0.7, 0.075), 0.3 * h + 0.18 * bump(u, 0.32, 0.08)]; };
export const phase = (t) => ((t / 9 + 0.17) % 1 + 1) % 1;
