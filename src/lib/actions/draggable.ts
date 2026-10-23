/**
 * Action Svelte pour rendre un panneau (modal, popover, ...) déplaçable à la
 * souris, comme une fenêtre Windows — tout en le gardant entièrement visible
 * à l'intérieur de la fenêtre de l'app (jamais hors de l'écran/app).
 *
 * Supporte également, en option, le redimensionnement du panneau via des
 * poignées invisibles sur les 4 bords + 4 coins (comme une fenêtre Windows).
 *
 * Usage (drag seul) :
 *   <div class="panel" use:draggable={{ handle: ".panel-header", ignoreFrom: "button" }}>
 *
 * Usage (drag + resize) :
 *   <div class="panel" use:draggable={{
 *     handle: ".panel-header",
 *     ignoreFrom: "button",
 *     resizable: { minWidth: 360, minHeight: 240 },
 *   }}>
 *
 * - `handle`     : sélecteur CSS (relatif au nœud) de la zone qui déclenche le
 *                  drag (ex. l'en-tête). Par défaut : le nœud lui-même.
 * - `ignoreFrom` : sélecteur CSS des éléments à l'intérieur du handle qui ne
 *                  doivent PAS déclencher de drag (ex. le bouton de fermeture).
 * - `bounds`     : élément conteneur dans lequel le panneau doit rester.
 *                  Par défaut : la fenêtre entière (viewport de l'app).
 * - `resizable`  : `true` pour activer le redimensionnement avec les valeurs
 *                  par défaut, ou un objet pour le configurer finement
 *                  (tailles min/max, poignées actives). `false`/absent :
 *                  pas de redimensionnement (comportement inchangé).
 */

export type ResizeDir = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export interface ResizableOptions {
  /** Largeur minimale en px (défaut : 240). */
  minWidth?: number;
  /** Hauteur minimale en px (défaut : 120). */
  minHeight?: number;
  /** Largeur maximale en px (défaut : largeur des `bounds`/viewport). */
  maxWidth?: number;
  /** Hauteur maximale en px (défaut : hauteur des `bounds`/viewport). */
  maxHeight?: number;
  /** Poignées actives (défaut : les 8 — bords + coins). */
  handles?: ResizeDir[];
}

export interface DraggableOptions {
  handle?: string;
  ignoreFrom?: string;
  bounds?: HTMLElement;
  resizable?: boolean | ResizableOptions;
  /** Appelé au DÉBUT d'un redimensionnement manuel (pointeur enfoncé sur une poignée). */
  onResizeStart?: () => void;
  /** Appelé à la FIN d'un redimensionnement manuel (relâchement de la souris) avec la taille finale en px. */
  onResizeEnd?: (size: { width: number; height: number }) => void;
}

const ALL_DIRS: ResizeDir[] = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

// Position/curseur de chaque poignée, en coordonnées internes au panneau.
const HANDLE_STYLE: Record<ResizeDir, string> = {
  n: "top:0; left:10px; right:10px; height:6px; cursor:n-resize;",
  s: "bottom:0; left:10px; right:10px; height:6px; cursor:s-resize;",
  e: "right:0; top:10px; bottom:10px; width:6px; cursor:e-resize;",
  w: "left:0; top:10px; bottom:10px; width:6px; cursor:w-resize;",
  ne: "top:0; right:0; width:12px; height:12px; cursor:ne-resize;",
  nw: "top:0; left:0; width:12px; height:12px; cursor:nw-resize;",
  se: "bottom:0; right:0; width:12px; height:12px; cursor:se-resize;",
  sw: "bottom:0; left:0; width:12px; height:12px; cursor:sw-resize;",
};

interface ResizeStart {
  mx: number;
  my: number;
  w: number;
  h: number;
  tx: number;
  ty: number;
  baseLeft: number;
  baseTop: number;
}

export function draggable(node: HTMLElement, options: DraggableOptions = {}) {
  let opts = options;
  let handleEl: HTMLElement = node;

  // Décalage déjà "validé" (appliqué) entre les drags/resizes successifs.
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

  // ── État du redimensionnement ──────────────────────────────────────────
  let resizeEls: HTMLElement[] = [];
  let resizing = false;
  let resizeDir: ResizeDir | null = null;
  let resizeStart: ResizeStart = { mx: 0, my: 0, w: 0, h: 0, tx: 0, ty: 0, baseLeft: 0, baseTop: 0 };

  function boundsRect(): { left: number; top: number; right: number; bottom: number } {
    if (opts.bounds) {
      const r = opts.bounds.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    }
    return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  }

  function resolveResizable(): (Required<Pick<ResizableOptions, "minWidth" | "minHeight" | "handles">> &
    Pick<ResizableOptions, "maxWidth" | "maxHeight">) | null {
    const r = opts.resizable;
    if (!r) return null;
    const o = r === true ? {} : r;
    return {
      minWidth: o.minWidth ?? 240,
      minHeight: o.minHeight ?? 120,
      maxWidth: o.maxWidth,
      maxHeight: o.maxHeight,
      handles: o.handles ?? ALL_DIRS,
    };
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

  // ── Redimensionnement ───────────────────────────────────────────────────

  function createResizeHandles() {
    removeResizeHandles();
    const cfg = resolveResizable();
    if (!cfg) return;

    // Les poignées sont positionnées en absolu par rapport au panneau : il
    // lui faut donc un "containing block". On force `position: relative`
    // uniquement si le panneau est actuellement en position statique (le cas
    // d'un panneau centré par flexbox dans son parent, par ex.).
    if (getComputedStyle(node).position === "static") {
      node.style.position = "relative";
    }

    // Une fois redimensionnable, on retire les contraintes CSS de
    // largeur/hauteur max (ex: max-width: 92vw) : c'est notre propre logique
    // de clamp (bornée par `bounds`/viewport) qui prend le relais.
    node.style.maxWidth = "none";
    node.style.maxHeight = "none";
    node.style.boxSizing = "border-box";

    for (const dir of cfg.handles) {
      const el = document.createElement("div");
      el.setAttribute("data-resize-handle", dir);
      el.style.cssText = `position:absolute; z-index:20; touch-action:none; ${HANDLE_STYLE[dir]}`;
      el.addEventListener("pointerdown", (e) => startResize(e, dir));
      node.appendChild(el);
      resizeEls.push(el);
    }
  }

  function removeResizeHandles() {
    for (const el of resizeEls) el.remove();
    resizeEls = [];
  }

  function startResize(e: PointerEvent, dir: ResizeDir) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation(); // ne doit pas aussi déclencher un drag du panneau

    const rect = node.getBoundingClientRect();
    resizing = true;
    resizeDir = dir;
    resizeStart = {
      mx: e.clientX,
      my: e.clientY,
      w: rect.width,
      h: rect.height,
      tx: committedX,
      ty: committedY,
      baseLeft: rect.left - committedX,
      baseTop: rect.top - committedY,
    };

    opts.onResizeStart?.();
    // Fige une taille explicite en px (jusque là gérée par le CSS).
    node.style.width = `${rect.width}px`;
    node.style.height = `${rect.height}px`;

    try {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* pas critique */
    }

    window.addEventListener("pointermove", onResizeMove);
    window.addEventListener("pointerup", onResizeUp);
    window.addEventListener("pointercancel", onResizeUp);
  }

  function onResizeMove(e: PointerEvent) {
    if (!resizing || !resizeDir) return;
    const cfg = resolveResizable();
    if (!cfg) return;

    const b = boundsRect();
    const maxW = cfg.maxWidth ?? b.right - b.left;
    const maxH = cfg.maxHeight ?? b.bottom - b.top;

    const dx = e.clientX - resizeStart.mx;
    const dy = e.clientY - resizeStart.my;

    let w = resizeStart.w;
    let h = resizeStart.h;
    let tx = resizeStart.tx;
    let ty = resizeStart.ty;

    if (resizeDir.includes("e")) {
      w = clampNum(resizeStart.w + dx, cfg.minWidth, maxW);
    }
    if (resizeDir.includes("w")) {
      w = clampNum(resizeStart.w - dx, cfg.minWidth, maxW);
      tx = resizeStart.tx + (resizeStart.w - w);
    }
    if (resizeDir.includes("s")) {
      h = clampNum(resizeStart.h + dy, cfg.minHeight, maxH);
    }
    if (resizeDir.includes("n")) {
      h = clampNum(resizeStart.h - dy, cfg.minHeight, maxH);
      ty = resizeStart.ty + (resizeStart.h - h);
    }

    // Empêche le panneau de sortir des `bounds` (viewport par défaut) côté
    // bords fixes pendant l'agrandissement (n/w tirent le coin opposé vers
    // l'extérieur ; e/s peuvent pousser le bord droit/bas hors écran).
    if (resizeDir.includes("w") && resizeStart.baseLeft + tx < b.left) {
      const over = b.left - (resizeStart.baseLeft + tx);
      w -= over;
      tx += over;
    }
    if (resizeDir.includes("n") && resizeStart.baseTop + ty < b.top) {
      const over = b.top - (resizeStart.baseTop + ty);
      h -= over;
      ty += over;
    }
    if (resizeDir.includes("e") && resizeStart.baseLeft + tx + w > b.right) {
      w = b.right - (resizeStart.baseLeft + tx);
    }
    if (resizeDir.includes("s") && resizeStart.baseTop + ty + h > b.bottom) {
      h = b.bottom - (resizeStart.baseTop + ty);
    }

    node.style.width = `${Math.max(w, cfg.minWidth)}px`;
    node.style.height = `${Math.max(h, cfg.minHeight)}px`;
    committedX = tx;
    committedY = ty;
    applyTransform(tx, ty);
  }

  function onResizeUp() {
    if (!resizing) return;
    resizing = false;
    resizeDir = null;
    const r = node.getBoundingClientRect();
    opts.onResizeEnd?.({ width: Math.round(r.width), height: Math.round(r.height) });

    window.removeEventListener("pointermove", onResizeMove);
    window.removeEventListener("pointerup", onResizeUp);
    window.removeEventListener("pointercancel", onResizeUp);
  }

  function clampNum(v: number, min: number, max: number): number {
    const hi = max < min ? min : max;
    return Math.min(Math.max(v, min), hi);
  }

  function setup() {
    captureBaseTransform();
    resolveHandle();
    handleEl.addEventListener("pointerdown", onPointerDown);
    createResizeHandles();
  }

  function teardown() {
    handleEl.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    removeResizeHandles();
    window.removeEventListener("pointermove", onResizeMove);
    window.removeEventListener("pointerup", onResizeUp);
    window.removeEventListener("pointercancel", onResizeUp);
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