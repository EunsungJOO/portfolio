// 디자인 조절 패널. 화면을 보면서 색, 글꼴, 크기를 바꿔 본다. 고른 값은 이 브라우저에만 남는다
// 공개할 때는 index.html 맨 아래의 tweaks.js 줄을 지운다
const root = document.documentElement, KEY = 'v4-tweaks';
const COLORS = [
  ['노랑과 파랑', { '--ankle': '#ffc20e', '--upper': '#1656d6', '--upper2': '#9dc1ff', '--heat': '#ff4a26' }],
  ['주황과 남색', { '--ankle': '#ff7f32', '--upper': '#23318f', '--upper2': '#b3bdf5', '--heat': '#ffd166' }],
  ['분홍과 초록', { '--ankle': '#ff9ec4', '--upper': '#00694b', '--upper2': '#a5dcc4', '--heat': '#ff5a36' }],
  ['하늘과 빨강', { '--ankle': '#8fd0ff', '--upper': '#d32a1e', '--upper2': '#ffc3b8', '--heat': '#ffb21a' }],
];
const FONTS = [
  ['굵은 포스터', { '--disp': '"Black Han Sans","SUIT Variable",sans-serif', '--dw': '400' }],
  ['반듯한 고딕', { '--disp': '"SUIT Variable","Malgun Gothic",sans-serif', '--dw': '900' }],
  ['둥근 간판', { '--disp': '"Do Hyeon","SUIT Variable",sans-serif', '--dw': '400' }, 'https://fonts.googleapis.com/css2?family=Do+Hyeon&display=swap'],
];
const FIRST = { color: 0, font: 0, k: 100, r: 56 };
let S = { ...FIRST }; try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* 저장이 막힌 브라우저 */ }

function apply() {
  const set = (o) => { for (const k in o) root.style.setProperty(k, o[k]); }, f = FONTS[S.font] || FONTS[0], touched = Object.keys(FIRST).some((k) => S[k] !== FIRST[k]);
  if (touched) {
    set((COLORS[S.color] || COLORS[0])[1]); set(f[1]); root.style.setProperty('--k', S.k / 100); root.style.setProperty('--r', S.r + 'px');
    if (f[2] && !document.querySelector(`link[href="${f[2]}"]`)) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = f[2]; document.head.append(l); }
  } else for (const o of [...COLORS.map((c) => c[1]), ...FONTS.map((c) => c[1]), { '--k': 0, '--r': 0 }]) for (const k in o) root.style.removeProperty(k);
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* 저장이 막힌 브라우저 */ }
  dispatchEvent(new Event('tweak')); dispatchEvent(new Event('resize'));
}

const css = document.createElement('style');
css.textContent = `
.tweak{position:fixed;left:calc(var(--pad) + 166px);top:18px;z-index:45;font:650 15px/1.4 var(--body);letter-spacing:-.02em;color:#14161a}
.tweak>button{display:flex;align-items:center;height:52px;padding:0 20px;border:3px solid #14161a;border-radius:99px;background:#fff;font-weight:800}
.tweak form{position:absolute;left:0;top:62px;width:300px;max-height:calc(100vh - 110px);overflow:auto;padding:20px;border:3px solid #14161a;border-radius:24px;background:#fff}
.tweak form[hidden]{display:none}
.tweak fieldset{margin:0 0 18px;padding:0;border:0}
.tweak legend{margin-bottom:8px;padding:0;font-weight:850}
.tweak .row{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.tweak .row.f{grid-template-columns:1fr}
.tweak .row label{position:relative;display:flex;align-items:center;gap:8px;min-height:44px;padding:0 10px;border:2px solid #cfd3da;border-radius:12px;font-size:14px;cursor:pointer}
.tweak .row label:has(:checked){border-color:#14161a;box-shadow:inset 0 0 0 1px #14161a}
.tweak .row label:has(:focus-visible){outline:3px solid #14161a;outline-offset:2px}
.tweak input[type=radio]{position:absolute;opacity:0}
.tweak i{flex:none;width:26px;height:26px;border-radius:50%}
.tweak .f b{font-size:21px}
.tweak input[type=range]{width:100%;height:32px;margin:0;accent-color:#14161a}
.tweak .reset{width:100%;height:46px;border:0;border-radius:99px;background:#14161a;color:#fff;font-weight:800}
@media (max-width:839px) and (min-width:701px){.tweak{left:50%;top:auto;bottom:18px;transform:translateX(-50%)}.tweak form{top:auto;bottom:62px}}
@media (max-width:700px){.tweak{left:160px;top:12px}.tweak>button{height:48px;padding:0 14px;font-size:14px}.tweak form{left:-146px;top:58px;width:min(300px,calc(100vw - 28px))}}
@media (max-width:380px){.tweak{left:159px}.tweak>button{padding:0 9px;font-size:13px}.tweak form{left:-145px}}
`;
document.head.append(css);
const box = document.createElement('div'); box.className = 'tweak';
box.innerHTML = `<form hidden aria-label="디자인 조절">
<fieldset><legend>색</legend><div class="row">${COLORS.map(([n, c], i) => `<label><input type="radio" name="color" value="${i}"><i style="background:linear-gradient(90deg,${c['--ankle']} 50%,${c['--upper']} 50%)"></i>${n}</label>`).join('')}</div></fieldset>
<fieldset><legend>제목 글꼴</legend><div class="row f">${FONTS.map(([n, f], i) => `<label><input type="radio" name="font" value="${i}"><b style='font-family:${f['--disp']};font-weight:${f['--dw']}'>${n}</b></label>`).join('')}</div></fieldset>
<fieldset><legend><label for="tw-k">제목 크기</label></legend><input id="tw-k" name="k" type="range" min="70" max="115" step="1"></fieldset>
<fieldset><legend><label for="tw-r">모서리 둥글기</label></legend><input id="tw-r" name="r" type="range" min="0" max="90" step="2"></fieldset>
<button class="reset" type="button">처음으로 되돌리기</button></form><button type="button" aria-expanded="false">디자인 조절</button>`;
document.body.append(box);
const form = box.querySelector('form'), btn = box.querySelector(':scope > button');
const fill = () => { form.color.value = S.color; form.font.value = S.font; form.k.value = S.k; form.r.value = S.r; };
const toggle = (v) => { form.hidden = !v; btn.setAttribute('aria-expanded', v); btn.textContent = v ? '닫기' : '디자인 조절'; if (v) { const f = FONTS[2][2]; if (!document.querySelector(`link[href="${f}"]`)) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = f; document.head.append(l); } } };
btn.addEventListener('click', () => toggle(form.hidden));
form.addEventListener('submit', (e) => e.preventDefault());
form.addEventListener('input', () => { S = { color: +form.color.value, font: +form.font.value, k: +form.k.value, r: +form.r.value }; apply(); });
box.querySelector('.reset').addEventListener('click', () => { S = { ...FIRST }; fill(); apply(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !form.hidden) { toggle(false); btn.focus(); } });
fill(); if (Object.keys(FIRST).some((k) => S[k] !== FIRST[k])) apply();
