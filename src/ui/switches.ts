// المفاتيح: كل مفتاح إله شكله وحركته وصوته، كلها من عالم واحد (نجوم، تيار، دخان، خيط ذهب).
import type { SettingsStore } from '../settings/store';
import { T } from '../i18n/ar';
import { el, svg } from './dom';

export interface SwitchHooks {
  settings: SettingsStore;
  /** صوت المفتاح؛ بيتجاهل لو الصوت مطفي */
  sound: (kind: string, on: boolean, extra?: number) => void;
  toast: (text: string) => void;
}

interface Spec {
  id: string;
  key: string;
  icon: string;
}

function starPath(cx: number, cy: number, R: number): string {
  const r = R * 0.45;
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 ? r : R;
    d += `${i ? 'L' : 'M'}${(cx + Math.cos(a) * rad).toFixed(2)} ${(cy + Math.sin(a) * rad).toFixed(2)}`;
  }
  return d + 'Z';
}

const ICONS: Record<string, string> = {
  // موجات تنتشر من نقطة (الصوت)
  sound: `<svg viewBox="0 0 48 48" aria-hidden="true"><circle class="rp r1" cx="24" cy="24" r="7"/><circle class="rp r2" cx="24" cy="24" r="7"/><circle class="rp r3" cx="24" cy="24" r="7"/><circle class="core" cx="24" cy="24" r="4.2"/><path class="slash" d="M9 39 39 9"/></svg>`,
  // كوكب بقمر يدور بمداره (الدوران)
  rotate: `<svg viewBox="0 0 48 48" aria-hidden="true"><g transform="rotate(-24 24 24)"><ellipse class="orbit" cx="24" cy="24" rx="19" ry="7.5"/><circle class="moon" r="2.6"/></g><circle class="core" cx="24" cy="24" r="6.4"/></svg>`,
  // عصب بنبضة مضيئة تمشي عليه (التيار)
  current: `<svg viewBox="0 0 48 48" aria-hidden="true"><path class="wire" d="M3 31C11 15 17 41 25 25S39 17 45 21"/><path class="zap" d="M3 31C11 15 17 41 25 25S39 17 45 21" pathLength="100"/><circle class="node" cx="12" cy="27" r="2"/><circle class="node" cx="25" cy="25" r="2"/><circle class="node" cx="38" cy="19.5" r="2"/></svg>`,
  // خلية بدخان طالع منها (الدخان)
  smoke: `<svg viewBox="0 0 48 48" aria-hidden="true"><defs><filter id="sw-blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.1"/></filter></defs><circle class="cell" cx="24" cy="27" r="14"/><g filter="url(#sw-blur)"><circle class="wisp w1" cx="19" cy="34" r="5"/><circle class="wisp w2" cx="28" cy="34" r="6"/><circle class="wisp w3" cx="24" cy="34" r="4.5"/></g></svg>`,
  // خيط ذهبي بنجوم (المسارات)
  paths: `<svg viewBox="0 0 48 48" aria-hidden="true"><path class="thread" d="M4 36C14 36 12 12 24 14S34 34 44 12"/><path class="flow" d="M4 36C14 36 12 12 24 14S34 34 44 12" pathLength="100"/><path class="star s1" d="M12 33l1.3 2.9 3 .4-2.3 2 .7 3-2.7-1.6-2.7 1.6.7-3-2.3-2 3-.4z"/><path class="star s2" d="M40 10l1 2.2 2.3.3-1.7 1.5.5 2.3L40 15l-2.1 1.3.5-2.3-1.7-1.5 2.3-.3z"/></svg>`,
  // بطاقة اسم تنكتب (الأسماء)
  labels: `<svg viewBox="0 0 48 48" aria-hidden="true"><rect class="tag" x="6" y="12" width="36" height="24" rx="7"/><path class="ln l1" d="M14 21h20" pathLength="100"/><path class="ln l2" d="M14 28h12" pathLength="100"/><circle class="dot" cx="36" cy="28" r="2"/></svg>`,
  // أربع نجوم بتتدرّج (الجودة)
  quality: `<svg viewBox="0 0 48 48" aria-hidden="true"><circle class="auto" cx="24" cy="24" r="20" pathLength="100"/>${[[10, 34, 4], [19, 28, 5.2], [29, 22, 6.4], [39, 15, 7.6]].map(([x, y, r], k) => `<path class="q q${k + 1}" d="${starPath(x, y, r)}"/>`).join('')}</svg>`,
};

const BOOL_SPECS: Spec[] = [
  { id: 'sound', key: 'sound.on', icon: 'sound' },
  { id: 'rotate', key: 'motion.autoRotate', icon: 'rotate' },
  { id: 'current', key: 'motion.current', icon: 'current' },
  { id: 'smoke', key: 'motion.smoke', icon: 'smoke' },
  { id: 'paths', key: 'look.paths', icon: 'paths' },
  { id: 'labels', key: 'look.labels', icon: 'labels' },
];

const QUALITY_ORDER = ['auto', 'high', 'medium', 'low'] as const;
const QUALITY_LIT: Record<string, number> = { auto: 4, high: 4, medium: 3, low: 2 };

export function buildSwitches(h: SwitchHooks, getTier: () => string): { root: HTMLElement; refresh: () => void } {
  const root = el('div', { class: 'strip', role: 'toolbar', 'aria-label': T.controls });
  const refreshers: (() => void)[] = [];

  for (const s of BOOL_SPECS) {
    const label = T.switches[s.id];
    const b = el('button', { class: `sw sw-${s.id}`, type: 'button', role: 'switch', 'aria-checked': 'false', 'aria-label': label });
    b.append(svg(ICONS[s.icon]), el('span', { class: 'sw-lb', text: T.switchesShort[s.id] }));
    const sync = () => b.setAttribute('aria-checked', String(h.settings.bool(s.key)));
    refreshers.push(sync);
    b.addEventListener('click', () => {
      const on = !h.settings.bool(s.key);
      h.settings.set(s.key, on);
      sync();
      b.classList.remove('pop');
      void b.offsetWidth;
      b.classList.add('pop');
      h.sound(s.id, on);
      h.toast(`${label}: ${on ? T.switchOn : T.switchOff}`);
    });
    sync();
    root.append(b);
  }

  // مفتاح الجودة: بيلف على تلقائي / عالية / متوسطة / خفيفة
  const q = el('button', { class: 'sw sw-quality', type: 'button', 'aria-label': T.switches.quality });
  q.append(svg(ICONS.quality), el('span', { class: 'sw-lb', text: T.switchesShort.quality }));
  const qSync = () => {
    const m = h.settings.str('quality.mode');
    const tier = m === 'auto' ? getTier() : m;
    q.dataset.mode = m;
    q.dataset.lit = String(QUALITY_LIT[tier] ?? 4);
    q.setAttribute('aria-label', `${T.switches.quality}: ${T.quality[m] ?? m}`);
  };
  refreshers.push(qSync);
  q.addEventListener('click', () => {
    const cur = QUALITY_ORDER.indexOf(h.settings.str('quality.mode') as (typeof QUALITY_ORDER)[number]);
    const next = QUALITY_ORDER[(cur + 1) % QUALITY_ORDER.length];
    h.settings.set('quality.mode', next);
    qSync();
    q.classList.remove('pop');
    void q.offsetWidth;
    q.classList.add('pop');
    h.sound('quality', true, (cur + 1) % QUALITY_ORDER.length);
    h.toast(`${T.switches.quality}: ${T.quality[next]}`);
  });
  qSync();
  root.append(q);

  return { root, refresh: () => refreshers.forEach((f) => f()) };
}
