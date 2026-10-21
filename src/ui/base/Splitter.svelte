<!--
  Splitter — séparateur vertical déplaçable entre deux zones (curseur col-resize).

  `value` = largeur (px) d'UNE des deux zones, bornée par `min` / `max`. `invert` : la zone mesurée est
  à DROITE du séparateur (ex. inspecteur) → tirer vers la gauche l'agrandit. Le parent règle la largeur
  de la zone ; le séparateur ne fait que produire la valeur.

  ARIA : role="separator" (focalisable = séparateur à valeur) aria-orientation="vertical",
  aria-valuenow / aria-valuemin / aria-valuemax, tabindex="0". `label` donne le nom accessible.
  Clavier : ←/→ ±10 px (±1 avec Maj) ; Home / End = bornes.
  Souris : glisser ; double-clic → `ondblclick` (ex. retour à la largeur par défaut).
-->
<script lang="ts">
  import { clampSplit, splitterDragValue, splitterKeyValue } from "$lib/ui/splitterModel";

  interface Props {
    /** Largeur courante (px) de la zone pilotée. */
    value: number;
    min: number;
    max: number;
    /** v1 : horizontal uniquement (séparateur vertical, glissement gauche/droite). */
    direction?: "horizontal";
    /** La zone mesurée est à droite du séparateur. */
    invert?: boolean;
    /** Nom accessible (ex. « Largeur de l'inspecteur »). */
    label?: string;
    /** Double-clic sur la poignée. */
    ondblclick?: () => void;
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
    class: cls = "",
  }: Props = $props();

  // Valeur annoncée aux technologies d'assistance : toujours dans [min, max].
  let shown = $derived(clampSplit(value, min, max));
  let dragging = $state(false);
  let drag: { startValue: number; startX: number; pointerId: number } | null = null;
  let frame = 0;
  let pendingX = 0;

  function apply(v: number) {
    if (v !== value) value = v;
  }

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { startValue: shown, startX: e.clientX, pointerId: e.pointerId };
    dragging = true;
  }

  function onPointerMove(e: PointerEvent) {
    if (!drag) return;
    pendingX = e.clientX;
    // Une mise à jour par image : le parent (et son éventuelle persistance) n'est pas inondé.
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (drag) apply(splitterDragValue(drag.startValue, drag.startX, pendingX, min, max, invert));
    });
  }

  function endDrag(e: PointerEvent) {
    if (!drag) return;
    if (frame) { cancelAnimationFrame(frame); frame = 0; }
    apply(splitterDragValue(drag.startValue, drag.startX, e.clientX, min, max, invert));
    const el = e.currentTarget as HTMLElement;
    if (el.hasPointerCapture(drag.pointerId)) el.releasePointerCapture(drag.pointerId);
    drag = null;
    dragging = false;
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const next = splitterKeyValue(shown, e.key, e.shiftKey, min, max, invert);
    if (next === null) return;
    e.preventDefault();
    apply(next);
  }
</script>

<!-- style-allow : séparateur FOCALISABLE = widget (ARIA « window splitter »), que Svelte classe à tort comme non interactif --><!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class={["splitter", `splitter--${direction}`, dragging && "splitter--drag", cls]}
  role="separator"
  aria-orientation="vertical"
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
  /* Les deux zones voisines ont leur propre cadre arrondi : le trait n'est visible qu'au survol / glissement,
     et il est raccourci d'un rayon en haut et en bas pour ne pas dépasser des coins. */
  .splitter-line {
    width: 1px;
    height: calc(100% - 2 * var(--r-card));
    align-self: center;
    border-radius: var(--radius-full);
    background: transparent;
    transition: background calc(0.12s * var(--motion-scale, 1)) var(--ease), width calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .splitter:hover .splitter-line,
  .splitter:focus-visible .splitter-line,
  .splitter--drag .splitter-line {
    width: 2px;
    background: color-mix(in srgb, var(--color-accent) 40%, transparent);
  }
</style>