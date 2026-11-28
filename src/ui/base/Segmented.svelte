<script lang="ts" generics="T extends string | number | boolean">
  interface Option {
    id: T;
    label: string;
    /** Valeur secondaire atténuée (ex. « −15 % »). */
    hint?: string;
    /** Option grisée et non cliquable (reste visible). */
    disabled?: boolean;
  }

  interface Props {
    options: readonly Option[];
    value: T;
    onchange: (id: T) => void;
    /** Nom accessible du groupe. */
    label: string;
    class?: string;
    /** Version dense pour les tableaux (≈ 24 px de haut). */
    compact?: boolean;
    /** Tout le groupe grisé et non cliquable. */
    disabled?: boolean;
    /** Occupe toute la largeur disponible, options de largeur égale (en-tête de panneau). */
    fill?: boolean;
  }

  let { options, value, onchange, label, class: cls = "", compact = false, disabled = false, fill = false }: Props = $props();

  // Pastille de l'option choisie : un seul élément, placé sous le bouton actif et qui glisse vers le nouveau choix.
  // Mesurée sur le DOM (le groupe peut passer à la ligne) ; tant qu'elle n'est pas placée, le bouton actif garde son fond.
  let root = $state<HTMLElement | null>(null);
  let thumb = $state<{ x: number; y: number; w: number; h: number } | null>(null);
  /** Après la première mesure seulement : pas d'animation à l'ouverture de l'écran. */
  let ready = $state(false);

  function place() {
    const on = root?.querySelector<HTMLElement>(".segmented-btn--on");
    thumb = on && on.offsetWidth > 0 ? { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight } : null;
  }
  $effect(() => {
    void value;
    void options;
    if (root) place();
  });
  $effect(() => {
    const el = root;
    if (!el) return;
    const ro = new ResizeObserver(place);
    ro.observe(el);
    const raf = requestAnimationFrame(() => (ready = true));
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  });
</script>

<div
  bind:this={root}
  class={["segmented", compact && "segmented--compact", fill && "segmented--fill", thumb && "segmented--thumb", cls]}
  role="group"
  aria-label={label}
  aria-disabled={disabled || undefined}
>
  {#if thumb}
    <span
      class="segmented-thumb"
      class:segmented-thumb--ready={ready}
      aria-hidden="true"
      style:width="{thumb.w}px"
      style:height="{thumb.h}px"
      style:transform="translate({thumb.x}px, {thumb.y}px)"
    ></span>
  {/if}
  {#each options as o (String(o.id))}
    <!-- style-allow : composant de base (segments du contrôle) --><button
      type="button"
      class="segmented-btn"
      class:segmented-btn--on={value === o.id}
      aria-pressed={value === o.id}
      disabled={disabled || o.disabled}
      onclick={() => onchange(o.id)}
    >
      {o.label}{#if o.hint}<span class="segmented-hint">{o.hint}</span>{/if}
    </button>
  {/each}
</div>

<style>
  /* Rail en voile neutre (s'adapte à la couche et au thème), sans filet ; coins qui suivent « Arrondi des coins ». */
  .segmented {
    position: relative;
    display: inline-flex;
    flex-wrap: wrap;
    gap: 2px;
    padding: 2px;
    background: var(--hover-veil);
    border-radius: var(--radius-md);
  }
  /* Pastille en relief (couche 3 + filet) sous l'option choisie ; elle glisse d'une option à l'autre. */
  .segmented-thumb {
    position: absolute;
    top: 0;
    left: 0;
    box-sizing: border-box;
    background: var(--color-layer-3);
    border: 1px solid var(--color-border2);
    border-radius: calc(var(--radius-md) - 2px);
    pointer-events: none;
  }
  .segmented-thumb--ready {
    transition: transform calc(0.18s * var(--motion-scale, 1)) var(--ease), width calc(0.18s * var(--motion-scale, 1)) var(--ease), height calc(0.18s * var(--motion-scale, 1)) var(--ease);
  }
  .segmented-btn {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: var(--sp-2);
    min-height: 22px;
    padding: 0 10px;
    font-family: inherit;
    font-size: var(--fs-sm);
    white-space: nowrap;
    color: var(--color-subtext);
    background: transparent;
    border: 0;
    border-radius: calc(var(--radius-md) - 2px);
    transition: background calc(0.1s * var(--motion-scale, 1)) var(--ease), color calc(0.1s * var(--motion-scale, 1)) var(--ease);
  }
  .segmented-btn:hover { color: var(--color-text); background: var(--hover-veil); }
  .segmented-btn--on,
  .segmented-btn--on:hover { color: var(--color-text); background: var(--color-border2); }
  /* Pastille placée : c'est elle qui marque le choix, le bouton actif reste transparent. */
  .segmented--thumb .segmented-btn--on,
  .segmented--thumb .segmented-btn--on:hover { background: transparent; }
  /* Appui : voile plus faible que le survol, texte atténué (voir --press-veil). L'option active garde son fond. */
  .segmented-btn:active:not(:disabled) { color: var(--color-subtext); transition: none; }
  .segmented-btn:not(.segmented-btn--on):active:not(:disabled) { background: var(--press-veil); }
  .segmented-btn:disabled { background: transparent; color: var(--color-text-disabled); }
  .segmented-btn--on:disabled { background: var(--color-muted); }
  .segmented[aria-disabled="true"] .segmented-thumb { opacity: 0.5; }
  /* Pleine largeur : options égales, libellé centré (la pastille suit, elle est mesurée sur le bouton). */
  .segmented--fill { display: flex; flex-wrap: nowrap; width: 100%; box-sizing: border-box; }
  .segmented--fill .segmented-btn { flex: 1 1 0; justify-content: center; min-width: 0; }
  .segmented--compact { flex-wrap: nowrap; padding: 1px; }
  .segmented--compact .segmented-btn { min-height: 20px; padding: 0 8px; font-size: var(--fs-xs); }
  .segmented-hint { font-size: var(--fs-2xs); opacity: 0.6; }

  @media (forced-colors: active) {
    .segmented { border: 1px solid ButtonText; }
    .segmented-thumb { background: Highlight; border-color: Highlight; forced-color-adjust: none; }
    .segmented--thumb .segmented-btn--on { color: HighlightText; forced-color-adjust: none; }
  }
</style>
