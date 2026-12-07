/**
 * Pull down to reload the page, as a browser tab does: added to home screen the site has no
 * browser around it, so no reload otherwise. A pull counts only when it starts where nothing
 * else would take it: everything under the finger scrolled to the top, and no gesture of the
 * app's own there (the gym map, a sheet's handle: the gesture handler marks those
 * touch-action: none). A short pull springs back; past PULL it reloads.
 */
import { colors } from '../theme';

const PULL = 110; // px of finger travel
const SHOW = 12; // px before the arrow appears, so a tap or a scroll doesn't flash it

function blocked(el: Element | null): boolean {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if ((n as HTMLElement).scrollTop > 0) return true;
    if (getComputedStyle(n).touchAction === 'none') return true;
    if (n instanceof HTMLInputElement || n instanceof HTMLTextAreaElement) return true;
  }
  return window.scrollY > 0;
}

export function startPullToReload(canStart: () => boolean) {
  if (typeof document === 'undefined' || !('ontouchstart' in window)) return;
  if (!document.body) {
    document.addEventListener('DOMContentLoaded', () => startPullToReload(canStart), { once: true });
    return;
  }
  let y0 = 0;
  let x0 = 0;
  let on = false;
  let dy = 0;
  const arrow = document.createElement('div');
  arrow.setAttribute('aria-hidden', 'true');
  arrow.textContent = '↻';
  Object.assign(arrow.style, {
    position: 'fixed',
    top: '0',
    left: '50%',
    width: '36px',
    height: '36px',
    marginLeft: '-18px',
    borderRadius: '18px',
    background: '#fff',
    color: colors.accentText,
    font: '600 22px/36px system-ui, sans-serif',
    textAlign: 'center',
    boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
    zIndex: '2147483647',
    pointerEvents: 'none',
    opacity: '0',
    transform: 'translateY(-40px)',
  });
  document.body.appendChild(arrow);
  const show = (d: number) => {
    const t = Math.min(d, PULL * 1.3);
    arrow.style.transition = 'none';
    arrow.style.opacity = String(Math.min(1, (d - SHOW) / (PULL - SHOW)));
    arrow.style.transform = `translateY(${t * 0.6}px) rotate(${t * 3}deg)`;
    arrow.style.color = d >= PULL ? colors.send : colors.accentText;
  };
  const hide = () => {
    arrow.style.transition = 'opacity 150ms, transform 150ms';
    arrow.style.opacity = '0';
    arrow.style.transform = 'translateY(-40px)';
  };

  document.addEventListener(
    'touchstart',
    (e) => {
      on = e.touches.length === 1 && canStart() && !blocked(e.target as Element);
      y0 = e.touches[0].clientY;
      x0 = e.touches[0].clientX;
      dy = 0;
    },
    { passive: true },
  );
  document.addEventListener(
    'touchmove',
    (e) => {
      if (!on) return;
      const t = e.touches[0];
      dy = t.clientY - y0;
      // up, or more sideways than down: it's a scroll or a swipe, not a pull
      if (dy < 0 || (dy < SHOW && Math.abs(t.clientX - x0) > Math.abs(dy))) {
        on = false;
        hide();
        return;
      }
      if (dy > SHOW) show(dy);
    },
    { passive: true },
  );
  const end = () => {
    if (on && dy >= PULL) {
      arrow.style.opacity = '1';
      window.location.reload();
      return;
    }
    on = false;
    hide();
  };
  document.addEventListener('touchend', end, { passive: true });
  document.addEventListener('touchcancel', () => ((on = false), hide()), { passive: true });
}
