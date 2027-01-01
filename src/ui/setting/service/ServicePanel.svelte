<!-- ServicePanel.svelte — panneau des pages Détection, OpenSubtitles et Bot Discord : titre, actions à droite, contenu qui occupe toute la hauteur de la rangée. -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, label, note, wide = false, actions, children }: {
    title?: string;
    /** Nom accessible, sans titre affiché. */
    label?: string;
    /** Phrase sous le titre. */
    note?: string;
    /** Sur toute la largeur, sous les autres panneaux. */
    wide?: boolean;
    actions?: Snippet;
    children: Snippet;
  } = $props();
  const uid = $props.id();
</script>

<section class={["svp", wide && "svp--wide"]} aria-labelledby={title ? `${uid}-t` : undefined} aria-label={title ? undefined : label}>
  {#if title}<div class="svp-head"><h2 id="{uid}-t">{title}</h2>{#if actions}<div class="svp-acts">{@render actions()}</div>{/if}</div>{/if}
  {#if note}<p>{note}</p>{/if}
  {@render children()}
</section>

<style>
  .svp {
    display: flex; flex-direction: column; min-width: 0; padding: var(--sp-6) var(--sp-7);
    background: var(--color-layer-2); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .svp--wide { grid-column: 1 / -1; }
  .svp-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1) var(--sp-2); min-height: var(--ctl-h-md); margin-bottom: var(--sp-4); }
  h2 { flex: 1 0 auto; max-width: 100%; margin: 0; font-size: var(--fs-subtitle); font-weight: 600; line-height: 1.3; color: var(--color-text); }
  .svp-acts { flex: 0 1 auto; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--sp-2); max-width: 100%; margin-left: auto; }
  /* La phrase ne touche pas le filet de la première ligne. */
  p + :global(.svr) { margin-top: var(--sp-4); }
  p { margin: 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
</style>
