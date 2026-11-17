// Point d'ouverture d'un menu contextuel. Touche « Menu » / Maj+F10 : l'évènement n'a pas de coordonnées (0, 0),
// le menu s'ouvre alors près de l'élément ciblé (même règle que GlobalContextMenu).
export function menuPoint(e: MouseEvent, el: Element | null = e.currentTarget as Element | null): { x: number; y: number } {
  if ((e.clientX !== 0 || e.clientY !== 0) || !el) return { x: e.clientX, y: e.clientY };
  const r = el.getBoundingClientRect();
  return { x: r.left + Math.min(r.width / 2, 40), y: r.top + Math.min(r.height / 2, 20) };
}
