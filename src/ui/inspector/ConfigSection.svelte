<!--
  ConfigSection — section de l'onglet Configuration, au même gabarit que les autres onglets de l'inspecteur
  (Commande, Infos, Pistes) : en-tête de 32 px sur fond panneau, corps à 12/16 px, filet fin en bas,
  contenu pleine largeur (pas de marge extérieure). Sans `title` : simple bloc (bandeaux, notes).
  `labelFor` : le titre devient un <label> du champ. `flush` : corps sans marge (lignes à filet propres).
-->
<script lang="ts">
  import type { Snippet } from "svelte";

  type Props = { title?: string; labelFor?: string; flush?: boolean; gap?: "sm" | "md"; children?: Snippet };
  let { title, labelFor, flush = false, gap = "sm", children }: Props = $props();
</script>

<section class="csec">
  {#if title}
    <div class="chead">
      {#if labelFor}<label for={labelFor}>{title}</label>{:else}<h3>{title}</h3>{/if}
    </div>
  {/if}
  <div class={["cbody", flush && "cbody--flush", gap === "md" && "cbody--md"]}>{@render children?.()}</div>
</section>

<style>
  .csec { border-bottom: 1px solid color-mix(in srgb, var(--color-border) 55%, transparent); }
  .chead {
    display: flex; align-items: center; height: 32px; padding: 0 var(--sp-5);
    background: var(--color-panel);
    font-size: var(--fs-sm); font-weight: 500; color: var(--color-subtext);
  }
  .chead h3, .chead label { margin: 0; font: inherit; color: inherit; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cbody { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); min-width: 0; }
  .cbody--md { gap: var(--sp-5); }
  .cbody--flush { gap: 0; padding: 0; }
</style>
