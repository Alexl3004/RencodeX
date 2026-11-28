<!--
  PreflightPopover — « Contrôles avant encodage » : ce qui mérite attention avant de lancer le lot
  (espace disque, sources illisibles, noms de sortie en collision et leur conséquence).
  Lecture seule, informatif : ne bloque jamais le lancement. Le déclencheur est fourni par l'appelant
  (`children`, `triggerClass`) ; comme pour TasksPopover, son style s'écrit en `:global(...)` côté appelant.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { Popover, Portal } from "@skeletonlabs/skeleton-svelte";
  import { CircleAlert, Info, TriangleAlert } from "@lucide/svelte";
  import type { PreflightReport } from "#lib/stores/encoding/preflight";

  let {
    report,
    label,
    placement = "top-end",
    triggerClass = "",
    children,
  }: {
    report: PreflightReport;
    /** Texte lu par les lecteurs d'écran pour le déclencheur (« 2 points à vérifier avant l'encodage »). */
    label: string;
    placement?: "top-end" | "bottom-end" | "top-start" | "bottom-start";
    triggerClass?: string;
    children: Snippet;
  } = $props();
</script>

<Popover positioning={{ placement }}>
  <Popover.Trigger class={triggerClass} title="Voir les contrôles avant encodage" aria-label="{label}. Afficher le détail">
    {@render children()}
  </Popover.Trigger>
  <Portal>
    <Popover.Positioner>
      <Popover.Content class="preflight-popover" aria-label="Contrôles avant encodage">
        <p class="pf-title">Contrôles avant encodage</p>
        <ul class="pf-list">
          {#each report.items as item (item.id)}
            <li class="pf-item pf-item--{item.severity}">
              <span class="pf-ico" aria-hidden="true">
                {#if item.severity === "error"}<CircleAlert class="ico-sm" />
                {:else if item.severity === "warn"}<TriangleAlert class="ico-sm" />
                {:else}<Info class="ico-sm" />{/if}
              </span>
              <div class="pf-body">
                <span class="pf-head">{item.title}</span>
                {#if item.lines.length > 0}
                  <ul class="pf-lines">
                    {#each item.lines as line}<li title={line}>{line}</li>{/each}
                    {#if item.more > 0}<li class="pf-more">… et {item.more} autre{item.more > 1 ? "s" : ""}</li>{/if}
                  </ul>
                {/if}
              </div>
            </li>
          {/each}
        </ul>
        <p class="pf-foot">Informatif : ne bloque pas le lancement.</p>
      </Popover.Content>
    </Popover.Positioner>
  </Portal>
</Popover>

<style>
  /* Le contenu est rendu dans un Portal : hors du scope du composant, d'où :global. */
  :global(.preflight-popover) {
    display: flex; flex-direction: column; gap: var(--sp-4); width: 400px; max-width: 90vw; padding: var(--sp-5) var(--sp-5) var(--sp-4);
    border-radius: var(--r-card); border: 1px solid var(--color-border);
    background: var(--color-layer-3); box-shadow: var(--sh-popover); z-index: 60;
    font-family: var(--font-ui), sans-serif;
  }
  /* Titre : le nom du panneau, en texte plein (c'est la seule hiérarchie du popover). */
  :global(.preflight-popover .pf-title) { margin: 0; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  /* Pied : rappelle que rien ici n'empêche de lancer ; séparé par un filet, pleine largeur du popover. */
  :global(.preflight-popover .pf-foot) {
    margin: 0 calc(-1 * var(--sp-5)) calc(-1 * var(--sp-4)); padding: var(--sp-3) var(--sp-5);
    border-top: 1px solid var(--color-border); font-size: var(--fs-2xs); color: var(--color-subtext2);
  }
  :global(.preflight-popover .pf-list) { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 10px; }
  :global(.preflight-popover .pf-item) { display: flex; gap: 8px; min-width: 0; }
  :global(.preflight-popover .pf-ico) { flex-shrink: 0; margin-top: 1px; color: var(--color-subtext); }
  :global(.preflight-popover .pf-item--error .pf-ico) { color: var(--color-danger); }
  :global(.preflight-popover .pf-item--warn .pf-ico) { color: var(--color-warning); }
  :global(.preflight-popover .pf-body) { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  :global(.preflight-popover .pf-head) { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  :global(.preflight-popover .pf-lines) { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 1px; }
  /* Détail sur plusieurs lignes (maquette L1-15 : la phrase entière se lit sans infobulle). */
  :global(.preflight-popover .pf-lines li) { font-size: var(--fs-xs); line-height: 1.45; color: var(--color-subtext); }
  :global(.preflight-popover .pf-lines .pf-more) { color: var(--color-subtext2); }
</style>
