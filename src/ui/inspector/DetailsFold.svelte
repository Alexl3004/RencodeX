<!--
  DetailsFold — détails techniques REPLIÉS par défaut, en bas d'un onglet (<details> natif : clavier et lecteur
  d'écran gérés). Même hauteur et même grammaire qu'une ligne ; chevron Lucide qui pivote à l'ouverture.
  `open` est liable pour qu'un parent puisse le déplier.
  Ouverture / fermeture : hauteur animée en CSS seul (`::details-content` + `interpolate-size`, WebView2 récent),
  comme les groupes repliables de l'inspecteur ; mouvement réduit ou « Aucun » : instantané.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { ChevronRight } from "@lucide/svelte";
  let { title, aside, open = $bindable(false), children }: { title: string; aside?: string; open?: boolean; children?: Snippet } = $props();
</script>

<details class="df" bind:open>
  <summary><ChevronRight class="df-chev" aria-hidden="true" /><span class="df-title">{title}</span>{#if aside}<span class="df-aside">{aside}</span>{/if}</summary>
  <div class="df-b">{@render children?.()}</div>
</details>

<style>
  .df { border-bottom: 1px solid var(--color-border); interpolate-size: allow-keywords; }
  .df::details-content {
    height: 0; overflow: clip;
    transition: height var(--dur-base) var(--ease), content-visibility var(--dur-base) allow-discrete;
  }
  .df[open]::details-content { height: auto; }
  :global(html:is([data-motion="reduced"], [data-motion="none"])) .df::details-content { transition: none; }
  summary {
    display: flex; align-items: center; gap: var(--sp-3); list-style: none;
    min-height: var(--ctl-h-lg); padding: 0 var(--sp-6);
    font-size: var(--fs-xs); color: var(--color-subtext);
  }
  summary::-webkit-details-marker { display: none; }
  summary:hover { color: var(--color-text); background-color: var(--hover-veil); }
  summary:focus-visible { outline: none; box-shadow: var(--sh-focus-ring); }
  /* Maquette L2-02 : titre semi-gras, résumé discret à droite. */
  .df-title { font-weight: 600; color: var(--color-text); }
  .df-aside { margin-left: auto; font-weight: 400; color: var(--color-subtext2); }
  summary :global(.df-chev) { width: 16px; height: 16px; flex: none; transition: transform calc(120ms * var(--motion-scale, 1)) ease; }
  .df[open] > summary :global(.df-chev) { transform: rotate(90deg); }
  .df[open] > summary { color: var(--color-text); }
  .df-b { display: flex; flex-direction: column; padding-bottom: var(--sp-3); }
</style>
