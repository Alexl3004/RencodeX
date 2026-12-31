<!-- BotPanel.svelte — panneau de la page Bot Discord : titre, actions à droite, contenu qui occupe toute la hauteur de la rangée. -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { title, note, wide = false, actions, children }: {
    title: string;
    /** Phrase sous le titre. */
    note?: string;
    /** Sur toute la largeur, sous les autres panneaux. */
    wide?: boolean;
    actions?: Snippet;
    children: Snippet;
  } = $props();
  const uid = $props.id();
</script>

<section class={["bp", wide && "bp--wide"]} aria-labelledby="{uid}-t">
  <div class="bp-head"><h2 id="{uid}-t">{title}</h2>{#if actions}<div class="bp-acts">{@render actions()}</div>{/if}</div>
  {#if note}<p>{note}</p>{/if}
  {@render children()}
</section>

<style>
  .bp {
    display: flex; flex-direction: column; min-width: 0; padding: var(--sp-6) var(--sp-7);
    background: var(--color-layer-2); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .bp--wide { grid-column: 1 / -1; }
  .bp-head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-1) var(--sp-2); min-height: var(--ctl-h-md); margin-bottom: var(--sp-4); }
  h2 { flex: 1 0 auto; max-width: 100%; margin: 0; font-size: var(--fs-subtitle); font-weight: 600; line-height: 1.3; color: var(--color-text); }
  .bp-acts { flex: none; display: flex; align-items: center; gap: var(--sp-2); max-width: 100%; margin-left: auto; }
  p { margin: 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
</style>
