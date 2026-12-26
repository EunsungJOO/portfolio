// 3D를 기다리지 않고 바로 도는 부분: 첫 화면의 글, 보조력 그래프, 센서 신호
import { calm, clamp, part, phase } from '../3d/signal.js';
import { profile, steps, traces } from '../3d/chart.js';

export const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
// 처음 한 구간에서 나타났다가 뒤 구간에서 사라진다
export const band = (p, [a, b, c, d]) => part(p, a, b) * (1 - part(p, c, d));

/* ---------- 첫 화면: 스크롤한 만큼 글이 바뀐다 ---------- */
const hero = $('.hero'), box = $('.stage');
export const view = { p: 0 }; // 첫 화면을 지나온 정도 0~1
const says = [['.s0', [-1, 0, 0.1, 0.16]], ['.s1', [0.22, 0.29, 0.44, 0.49]], ['.s2', [0.52, 0.58, 0.7, 0.75]], ['.s3', [0.8, 0.86, 2, 3]]].map(([k, r]) => ({ L: $$('.hero ' + k), r, o: -1 }));
export function follow() {
  const r = hero.getBoundingClientRect(), far = r.height - box.offsetHeight - 88; view.p = far > 1 ? clamp(-r.top / far) : 0; // 3D가 없으면 첫 화면이 짧아져 넘길 글이 없다
  for (const s of says) {
    const o = band(view.p, s.r); if (o === s.o) continue; s.o = o;
    for (const e of s.L) { e.style.opacity = o.toFixed(3); e.style.transform = o < 1 ? `translateY(${((1 - o) * 14).toFixed(1)}px)` : ''; if (!$('h1', e)) e.style.visibility = o < 0.01 ? 'hidden' : 'visible'; }
  }
}
addEventListener('scroll', follow, { passive: true }); addEventListener('resize', follow); follow();

/* ---------- 두 그래프 ---------- */
// g: 보행 주기(%), laps: 되풀이한 횟수, held: 그래프를 잡고 있는지. 걷는 다리가 이 값을 따라간다
export const clock = { g: calm ? 50 : 0, laps: 0, held: false, touch() {} };
const graph = $('.gaitbox'), sense = $('.sense'), list = steps($('.steps')), say = traces(sense), show = () => { chart(clock.g); list(clock.g); };
const chart = profile($('.graph'), { onscrub: (g, held) => { clock.held = held; if (g !== null) { clock.g = g; show(); } clock.touch(); } });
show(); say(phase(calm ? 1.7 : 0));

// 화면에 보이는 동안에만 움직인다
const seen = new Set(); let live = false, was = 0;
function tick(now) {
  live = false; const dt = Math.min(0.1, Math.max(0, (now - was) / 1000)); was = now; if (!seen.size) return;
  if (seen.has(graph) && !clock.held) { clock.g += dt / 6.4 * 100; if (clock.g >= 100) { clock.g -= 100; clock.laps++; } show(); }
  if (seen.has(sense)) say(phase(now / 1000)); go();
}
const go = () => { if (!live) { live = true; requestAnimationFrame(tick); } };
if (!calm) { const io = new IntersectionObserver((es) => { for (const e of es) e.isIntersecting ? seen.add(e.target) : seen.delete(e.target); if (seen.size) go(); }); io.observe(graph); io.observe(sense); }
