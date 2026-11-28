<!--
  Splitter — séparateur déplaçable entre deux zones. `direction="horizontal"` (défaut) : trait vertical, glissement
  gauche/droite (col-resize). `direction="vertical"` : trait horizontal, glissement haut/bas (row-resize, ex. panneau Lot).

  `value` = largeur (px) d'UNE des deux zones, bornée par `min` / `max`. `invert` : la zone mesurée est
  à DROITE du séparateur (ex. inspecteur) → tirer vers la gauche l'agrandit. Le parent règle la largeur
  de la zone ; le séparateur ne fait que produire la valeur.

  ARIA : role="separator" (focalisable = séparateur à valeur) aria-orientation="vertical",
  aria-valuenow / aria-valuemin / aria-valuemax, tabindex="0". `label` donne le nom accessible.
  Clavier : ←/→ (↑/↓ en vertical) ±10 px (±1 avec Maj) ; Home / End = bornes.
  `onend` : appelé avec la valeur finale à la fin d'un glissement ou après une touche (ex. fermer sous un seuil).
  Souris : glisser ; double-clic → `ondblclick` (ex. retour à la largeur par défaut).
  Visuel : filet de 1 px permanent (plan de contenu unique), zone de saisie de 8 px autour.
-->
<script lang="ts">
  import { clampSplit, splitterDragValue, splitterKeyValue } from "#lib/ui/splitterModel";

  interface Props {
    /** Largeur courante (px) de la zone pilotée. */
    value: number;
    min: number;
    max: number;
    /** horizontal : glissement gauche/droite (trait vertical) ; vertical : glissement haut/bas (trait horizontal). */
    direction?: "horizontal" | "vertical";
    /** La zone mesurée est à droite (horizontal) ou en dessous (vertical) du séparateur. */
    invert?: boolean;
    /** Nom accessible (ex. « Largeur de l'inspecteur »). */
    label?: string;
    /** Double-clic sur la poignée. */
    ondblclick?: () => void;
    /** Fin d'un glissement ou d'un pas clavier, avec la valeur finale. */
    onend?: (value: number) => void;
    class?: string;
  }

  let {
    value = $bindable(),
    min,
    max,
    direction = "horizontal",
    invert = false,
    label = "Redimensionner",
    ondblclick,
    onend,
    class: cls = "",
  }: Props = $props();

  // Valeur annoncée aux technologies d'assistance : toujours dans [min, max].
  let shown = $derived(clampSplit(value, min, max));
  let dragging = $state(false);
  let drag: { startValue: number; startPos: number; pointerId: number } | null = null;
  let frame = 0;
  let pendingPos = 0;
  const vertical = $derived(direction === "vertical");
  const posOf = (e: PointerEvent) => (vertical ? e.clientY : e.clientX);

  function apply(v: number) {
    if (v !== value) value = v;
  }

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { startValue: shown, startPos: posOf(e), pointerId: e.pointerId };
    dragging = true;
  }

  function onPointerMove(e: PointerEvent) {
    if (!drag) return;
    pendingPos = posOf(e);
    // Une mise à jour par image : le parent (et son éventuelle persistance) n'est pas inondé.
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (drag) apply(splitterDragValue(drag.startValue, drag.startPos, pendingPos, min, max, invert));
    });
  }

  function endDrag(e: PointerEvent) {
    if (!drag) return;
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    const end = splitterDragValue(drag.startValue, drag.startPos, posOf(e), min, max, invert);
    apply(end);
    const el = e.currentTarget as HTMLElement;
    if (el.hasPointerCapture(drag.pointerId)) el.releasePointerCapture(drag.pointerId);
    drag = null;
    dragging = false;
    onend?.(end);
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    // Vertical : ↑ / ↓ jouent le rôle de ← / → (zone en dessous + invert : ↑ l'agrandit).
    const key = vertical ? ({ ArrowUp: "ArrowLeft", ArrowDown: "ArrowRight" } as Record<string, string>)[e.key] ?? (e.key.startsWith("Arrow") ? "" : e.key) : e.key;
    const next = splitterKeyValue(shown, key, e.shiftKey, min, max, invert);
    if (next === null) return;
    e.preventDefault();
    apply(next);
    onend?.(next);
  }
</script>

<!-- style-allow : séparateur FOCALISABLE = widget (ARIA « window splitter »), que Svelte classe à tort comme non interactif --><!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class={["splitter", `splitter--${direction}`, dragging && "splitter--drag", cls]}
  role="separator"
  aria-orientation={vertical ? "horizontal" : "vertical"}
  aria-label={label}
  aria-valuenow={shown}
  aria-valuemin={min}
  aria-valuemax={max}
  tabindex="0"
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={endDrag}
  onpointercancel={endDrag}
  onkeydown={onKeydown}
  ondblclick={() => ondblclick?.()}
>
  <span class="splitter-line" aria-hidden="true"></span>
</div>

<style>
  /* Zone de saisie de 8 px (confortable) autour d'un trait visible de 1 px. */
  .splitter {
    position: relative;
    flex: 0 0 auto;
    width: 8px;
    margin: 0 -4px;      /* n'ajoute aucune largeur à la mise en page : le trait reste à la jonction */
    z-index: 1;
    display: flex;
    justify-content: center;
    cursor: col-resize;
    touch-action: none;
    user-select: none;
    outline: none;
  }
  /* Filet de 1 px toujours visible entre les deux panneaux (plan unique, plus de cartes) ; au survol,
     au focus clavier et pendant le glissement il passe à 2 px d'accent. Pleine hauteur : plus de coins à éviter. */
  .splitter-line {
    width: 1px;
    height: 100%;
    background: var(--color-border);
    transition: background calc(0.12s * var(--motion-scale, 1)) var(--ease), width calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  /* Vertical : trait horizontal pleine largeur, saisie de 8 px au-dessus et en dessous. */
  .splitter--vertical { width: auto; height: 8px; margin: -4px 0; flex-direction: column; justify-content: center; cursor: row-resize; }
  .splitter--vertical .splitter-line { width: 100%; height: 1px; }
  .splitter:hover .splitter-line,
  .splitter:focus-visible .splitter-line,
  .splitter--drag .splitter-line {
    width: 2px;
    background: var(--color-accent);
  }
  .splitter--vertical:hover .splitter-line,
  .splitter--vertical:focus-visible .splitter-line,
  .splitter--vertical.splitter--drag .splitter-line { width: 100%; height: 2px; }
</style>