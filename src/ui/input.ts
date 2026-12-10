// اللمس والماوس: سحب = تدوير، قرص = تقريب (مع التفاف = ميلان)، لمسة = دخول/شرارة، عجلة = تقريب.
import type { Engine } from '../scene/engine';

export interface InputHooks {
  onTap: (result: 'enter' | 'fire' | 'select' | 'none') => void;
  onInteract: () => void;
  onKey: (key: string) => boolean;
}

const TAP_MOVE = 8;
const TAP_TIME = 380;
const PINCH_GAIN = 1.25;

export function attachInput(target: HTMLElement, engine: Engine, hooks: InputHooks): () => void {
  const pts = new Map<number, { x: number; y: number; sx: number; sy: number; t0: number; moved: boolean }>();
  let lastDist = 0;
  let lastAng = 0;
  let pinching = false;
  let lastMove = 0;
  let wheelTimer = 0;

  const info = () => {
    const [a, b] = [...pts.values()];
    return { d: Math.hypot(b.x - a.x, b.y - a.y), ang: Math.atan2(b.y - a.y, b.x - a.x), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  };

  const down = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('.panel,.drawer,.top,.zoom,.hint-bar,.perf')) return;
    target.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t0: performance.now(), moved: false });
    hooks.onInteract();
    if (pts.size === 1) engine.dragStart();
    if (pts.size === 2) {
      const i = info();
      lastDist = i.d;
      lastAng = i.ang;
      pinching = true;
      engine.dragEnd();
    }
    lastMove = performance.now();
  };

  const move = (e: PointerEvent) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (Math.hypot(p.x - p.sx, p.y - p.sy) > TAP_MOVE) p.moved = true;
    const now = performance.now();
    if (pts.size >= 2) {
      const i = info();
      if (lastDist > 0 && i.d > 0) {
        const dD = Math.log(i.d / lastDist) * PINCH_GAIN;
        if (Math.abs(dD) > 0) engine.zoomBy(dD, i.cx, i.cy);
        let da = i.ang - lastAng;
        if (da > Math.PI) da -= Math.PI * 2;
        if (da < -Math.PI) da += Math.PI * 2;
        engine.twist(-da * 0.6);
        pts.forEach((q) => (q.moved = true));
      }
      lastDist = i.d;
      lastAng = i.ang;
    } else if (p.moved) {
      engine.dragMove(dx, dy, Math.max(0.001, (now - lastMove) / 1000));
    }
    lastMove = now;
  };

  const up = (e: PointerEvent) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    pts.delete(e.pointerId);
    const wasTap = !p.moved && performance.now() - p.t0 < TAP_TIME && !pinching;
    if (pts.size === 0) {
      engine.dragEnd();
      if (pinching) {
        engine.zoomEnd();
        pinching = false;
      } else if (wasTap) hooks.onTap(engine.tapAt(p.x, p.y));
    } else if (pts.size === 1) {
      // رفعنا إصبع من القرصة: أنهِ حركة العمق وكمّل التدوير بالإصبع الباقي
      engine.zoomEnd();
      engine.dragStart();
      const rest = [...pts.values()][0];
      rest.moved = true;
      rest.sx = rest.x;
      rest.sy = rest.y;
      lastMove = performance.now();
    }
  };

  const wheel = (e: WheelEvent) => {
    if ((e.target as HTMLElement).closest('.panel,.drawer,.perf')) return;
    e.preventDefault();
    hooks.onInteract();
    const unit = e.deltaMode === 1 ? 32 : 1;
    const dD = Math.max(-0.35, Math.min(0.35, -e.deltaY * unit * (e.ctrlKey ? 0.012 : 0.0028)));
    engine.zoomBy(dD, e.clientX, e.clientY);
    clearTimeout(wheelTimer);
    wheelTimer = window.setTimeout(() => engine.zoomEnd(), 160);
  };

  const key = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,select,textarea')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (hooks.onKey(e.key)) e.preventDefault();
  };

  target.addEventListener('pointerdown', down);
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', up);
  target.addEventListener('pointercancel', up);
  target.addEventListener('wheel', wheel, { passive: false });
  addEventListener('keydown', key);
  return () => {
    target.removeEventListener('pointerdown', down);
    target.removeEventListener('pointermove', move);
    target.removeEventListener('pointerup', up);
    target.removeEventListener('pointercancel', up);
    target.removeEventListener('wheel', wheel);
    removeEventListener('keydown', key);
  };
}
