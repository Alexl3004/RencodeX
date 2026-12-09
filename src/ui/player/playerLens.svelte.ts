// playerLens.svelte.ts — loupe sous le pointeur du lecteur (MediaPlayer.svelte) : molette = zoom, Maj + molette = taille,
// clic droit sur le bouton = menu de réglages. Le lecteur fournit le cadre de l'image et ce qui y est affiché
// (`PlayerLensCtx`) ; il déclenche le redessin quand le contenu change.

import { lensSource, parseLensPrefs } from "#lib/inspector/previewModel";

/** Réglages de la loupe : communs à tous les lecteurs (mini comme agrandi) et retenus d'un lancement à l'autre.
    Simple confort d'affichage : `localStorage` ; indisponible (stockage bloqué) → défaut, sans erreur. */
export const LENS_ZOOMS = [2, 3, 4, 6, 8] as const;
const LENS_SIZES = { mini: [72, 96, 128], full: [120, 180, 260] } as const;
export const LENS_SIZE_NAMES = ["Petite", "Moyenne", "Grande"] as const;
const LENS_KEY = "rencodex.playerLens";
function readLensPrefs(): string | null {
  try { return localStorage.getItem(LENS_KEY); } catch { return null; }
}
export const lensPrefs = $state(parseLensPrefs(readLensPrefs(), LENS_ZOOMS.length, LENS_SIZE_NAMES.length));
function saveLensPrefs() {
  try { localStorage.setItem(LENS_KEY, JSON.stringify({ zoom: lensPrefs.zoom, size: lensPrefs.size })); } catch { /* stockage indisponible */ }
}

/** Ce que la loupe demande au lecteur. Relu à chaque appel. */
export interface PlayerLensCtx {
  readonly variant: "mini" | "full";
  /** Cadre de l'image (repère du pointeur et écouteur de molette). */
  readonly frame: HTMLElement | null;
  /** Ce qui est à l'écran, à dessiner dans la loupe (image d'origine et ses dimensions). */
  media(): { node: CanvasImageSource; w: number; h: number } | null;
}

export class PlayerLens {
  on = $state(false);
  /** Indicateur « ×4 · Moyenne » sous la loupe, affiché un instant après un réglage. */
  tag = $state(false);
  at = $state<{ x: number; y: number } | null>(null);
  visible = $state(false);
  canvas = $state<HTMLCanvasElement | null>(null);
  menu = $state<{ x: number; y: number } | null>(null);
  readonly zoom = $derived(LENS_ZOOMS[lensPrefs.zoom]);

  /** Côté de la loupe en pixels CSS (selon le lecteur, mini ou agrandi). */
  get px(): number { return LENS_SIZES[this.ctx.variant][lensPrefs.size]; }

  private tagTimer: ReturnType<typeof setTimeout> | undefined;
  private wheelAcc = 0;

  constructor(private readonly ctx: PlayerLensCtx) {
    // Écouteur non passif (preventDefault : la colonne ne défile pas pendant qu'on règle la loupe).
    $effect(() => {
      const node = this.ctx.frame;
      if (!node) return;
      node.addEventListener("wheel", this.onWheel, { passive: false });
      return () => node.removeEventListener("wheel", this.onWheel);
    });
  }

  private flashTag() {
    this.tag = true;
    clearTimeout(this.tagTimer);
    this.tagTimer = setTimeout(() => (this.tag = false), 900);
  }
  setZoom(i: number) {
    lensPrefs.zoom = Math.max(0, Math.min(LENS_ZOOMS.length - 1, i));
    saveLensPrefs();
    this.flashTag();
  }
  setSize(i: number) {
    lensPrefs.size = Math.max(0, Math.min(LENS_SIZE_NAMES.length - 1, i));
    saveLensPrefs();
    this.flashTag();
  }
  // Molette sur l'image, loupe active : un cran = un palier (les pavés tactiles envoient de petits deltas : on cumule).
  private onWheel = (e: WheelEvent) => {
    if (!this.on || !this.at || (e.target as Element | null)?.closest?.(".mp-ctrl")) return;
    e.preventDefault();
    // Maj + molette : Chromium envoie un défilement horizontal (deltaX) au lieu de deltaY.
    this.wheelAcc += e.deltaY || e.deltaX;
    if (Math.abs(this.wheelAcc) < 50) return;
    const step = this.wheelAcc < 0 ? 1 : -1;
    this.wheelAcc = 0;
    if (e.shiftKey) this.setSize(lensPrefs.size + step);
    else this.setZoom(lensPrefs.zoom + step);
  };

  openMenu(e: MouseEvent) {
    e.preventDefault();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    this.menu = { x: r.right, y: this.ctx.variant === "full" ? r.top - 4 : r.bottom + 4 };
  }
  /** Choix du menu : ferme le menu, active la loupe et applique le réglage. */
  pickZoom(i: number) { this.menu = null; this.on = true; this.setZoom(i); }
  pickSize(i: number) { this.menu = null; this.on = true; this.setSize(i); }

  draw() {
    const c = this.canvas;
    const f = this.ctx.frame;
    const at = this.at;
    const m = this.ctx.media();
    const lensPx = this.px;
    const r = f && at && m ? lensSource({ w: f.clientWidth, h: f.clientHeight }, { w: m.w, h: m.h }, at, lensPx, this.zoom) : null;
    this.visible = !!r;
    if (!c || !r || !m) return;
    const dpr = window.devicePixelRatio || 1;
    const side = Math.round(lensPx * dpr);
    if (c.width !== side) { c.width = side; c.height = side; }
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, side, side);
    try { ctx.drawImage(m.node, r.sx, r.sy, r.sw, r.sh, 0, 0, side, side); } catch { this.visible = false; }
  }

  onPointer(e: PointerEvent) {
    const frame = this.ctx.frame;
    if (!this.on || !frame) return;
    if ((e.target as Element | null)?.closest?.(".mp-ctrl")) { this.hide(); return; }
    const r = frame.getBoundingClientRect();
    this.at = { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  /** Pointeur sorti de l'image (ou sur la barre) : la loupe disparaît. */
  hide() { this.at = null; this.visible = false; }
  toggle() {
    this.on = !this.on;
    if (!this.on) this.hide();
  }
}
