/**
 * Action Svelte pour rendre un panneau (modal, popover, ...) déplaçable à la
 * souris, comme une fenêtre Windows — tout en le gardant entièrement visible
 * à l'intérieur de la fenêtre de l'app (jamais hors de l'écran/app).
 *
 * Usage :
 *   <div class="panel" use:draggable={{ handle: ".panel-header", ignoreFrom: "button" }}>
 *
 * - `handle`     : sélecteur CSS (relatif au nœud) de la zone qui déclenche le
 *                  drag (ex. l'en-tête). Par défaut : le nœud lui-même.
 * - `ignoreFrom` : sélecteur CSS des éléments à l'intérieur du handle qui ne
 *                  doivent PAS déclencher de drag (ex. le bouton de fermeture).
 * - `bounds`     : élément conteneur dans lequel le panneau doit rester.
 *                  Par défaut : la fenêtre entière (viewport de l'app).
 */

export interface DraggableOptions {
  handle?: string;
  ignoreFrom?: string;
  bounds?: HTMLElement;
}

export function draggable(node: HTMLElement, options: DraggableOptions = {}) {
  let opts = options;
  let handleEl: HTMLElement = node;

  // Décalage déjà "validé" (appliqué) entre les drags successifs.
  let committedX = 0;
  let committedY = 0;

  // Transform CSS de base (ex: centrage via translate(-50%,-50%)) à préserver.
  let baseTransform = "";

  let startX = 0;
  let startY = 0;
  let baseLeft = 0;
  let baseTop = 0;
  let elW = 0;
  let elH = 0;
  let dragging = false;
  let activePointerId: number | null = null;

  function boundsRect(): { left: number; top: number; right: number; bottom: number } {
    if (opts.bounds) {
      const r = opts.bounds.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }
    return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  }

  function captureBaseTransform() {
    const cs = getComputedStyle(node);
    baseTransform = cs.transform && cs.transform !== "none" ? cs.transform : "";
  }

  function resolveHandle() {
    if (opts.handle) {
      handleEl = node.querySelector<HTMLElement>(opts.handle) ?? node;
    } else {
      handleEl = node;
    }
    handleEl.style.cursor = "grab";
    handleEl.style.touchAction = "none";
  }

  function shouldIgnore(target: EventTarget | null): boolean {
    if (!opts.ignoreFrom || !(target instanceof Element)) return false;
    return !!target.closest(opts.ignoreFrom);
  }

  function clamp(nx: number, ny: number) {
    const b = boundsRect();
    let minX = b.left - baseLeft;
    let maxX = b.right - elW - baseLeft;
    let minY = b.top - baseTop;
    let maxY = b.bottom - elH - baseTop;
    if (maxX < minX) maxX = minX;
    if (maxY < minY) maxY = minY;
    return {
      x: Math.min(Math.max(nx, minX), maxX),
      y: Math.min(Math.max(ny, minY), maxY),
    };
  }

  function applyTransform(x: number, y: number) {
    const t = baseTransform ? `${baseTransform} translate3d(${x}px, ${y}px, 0)` : `translate3d(${x}px, ${y}px, 0)`;
    node.style.transform = t;
  }

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    if (shouldIgnore(e.target)) return;

    dragging = true;
    activePointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;

    const rect = node.getBoundingClientRect();
    baseLeft = rect.left - committedX;
    baseTop = rect.top - committedY;
    elW = rect.width;
    elH = rect.height;

    handleEl.style.cursor = "grabbing";
    try {
      handleEl.setPointerCapture(e.pointerId);
    } catch {
      /* pas critique */
    }

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  }

  function onPointerMove(e: PointerEvent) {
    if (!dragging || e.pointerId !== activePointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    const c = clamp(committedX + dx, committedY + dy);
    applyTransform(c.x, c.y);
  }

  function onPointerUp(e: PointerEvent) {
    if (!dragging || e.pointerId !== activePointerId) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    const c = clamp(committedX + dx, committedY + dy);
    committedX = c.x;
    committedY = c.y;

    dragging = false;
    activePointerId = null;
    handleEl.style.cursor = "grab";

    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
  }

  function setup() {
    captureBaseTransform();
    resolveHandle();
    handleEl.addEventListener("pointerdown", onPointerDown);
  }

  function teardown() {
    handleEl.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
  }

  setup();

  return {
    update(newOptions: DraggableOptions = {}) {
      teardown();
      opts = newOptions;
      setup();
    },
    destroy() {
      teardown();
    },
  };
}