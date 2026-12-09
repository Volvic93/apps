import { useEffect } from 'react';

/**
 * Seiten-Scrollen sperren, solange ein Sheet, Dialog oder die Vollbildansicht offen ist.
 *
 * Hintergrund (iPhone/Safari): Ohne Sperre scrollt eine Wischgeste am Rand eines Sheets die Seite dahinter mit, und nach dem
 * Schließen der Tastatur bleibt die Seite oft um die Tastaturhöhe verschoben. Feste Ebenen (Sheets, Dialoge) werden dann an
 * der alten Stelle gezeichnet, nehmen Berührungen aber an der verschobenen Stelle an – Knöpfe sind sichtbar, reagieren aber
 * nicht. Deshalb merkt sich die Sperre die Scroll-Position und stellt sie nach jeder Tastatureingabe wieder her.
 */
let count = 0;
let savedY = 0;

function apply() {
  document.documentElement.classList.toggle('scroll-locked', count > 0);
}

export function lockScroll(): () => void {
  if (typeof document === 'undefined') return () => {};
  if (count === 0) savedY = window.scrollY;
  count++;
  apply();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    count = Math.max(0, count - 1);
    apply();
    if (count === 0 && Math.abs(window.scrollY - savedY) > 1) window.scrollTo(0, savedY);
  };
}

export function useScrollLock(active: boolean) {
  useEffect(() => (active ? lockScroll() : undefined), [active]);
}

const isField = (el: Element | null) => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el as HTMLElement).isContentEditable);

/**
 * iOS: Nach dem Schließen der Tastatur die Seite wieder an ihren Platz rücken.
 * Gesperrt: zurück auf die gemerkte Position. Sonst: nur den Rest des „Tastatur-Versatzes“ (visualViewport) aufheben.
 */
export function installKeyboardFix() {
  if (typeof window === 'undefined') return;
  const settle = () => {
    // Wechsel von einem Feld ins nächste: Tastatur bleibt offen, nichts tun
    if (isField(document.activeElement)) return;
    if (count > 0) {
      if (Math.abs(window.scrollY - savedY) > 1) window.scrollTo(0, savedY);
    } else {
      const vv = window.visualViewport;
      if (vv && vv.offsetTop > 1) window.scrollTo(window.scrollX, window.scrollY);
    }
  };
  document.addEventListener('focusout', () => setTimeout(settle, 60));
  window.visualViewport?.addEventListener('resize', () => setTimeout(settle, 60));
}
