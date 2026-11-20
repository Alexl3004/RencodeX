<!--
  NamingPreviewBar — bandeau d'aperçu commun à toutes les pages du Nommage (en-tête fixe de la fenêtre, hors défilement).
  Le nom généré avec les réglages actuels, sur le fichier sélectionné (sinon un exemple neutre) : remplace les aperçus
  que chaque page répétait. Le choix Série / Film est partagé entre les pages le temps de la session.
  `fileOnly` (Structure du nom, qui a déjà son choix Film / Série / Anime) : pas de choix Série / Film, le nom est celui
  que la file donne au fichier sélectionné.
-->
<script lang="ts" module>
  type PreviewMode = "series" | "movie";
  let shared = $state<{ mode: PreviewMode }>({ mode: "series" });
</script>

<script lang="ts">
  import { Segmented } from "#components/base";
  import { previewExt, previewName, previewSourceLabel } from "#lib/renamingPreview";

  let { fileOnly = false }: { fileOnly?: boolean } = $props();

  const MODES = [
    { id: "series" as const, label: "Série" },
    { id: "movie" as const, label: "Film" },
  ];

  const name = $derived(previewName(fileOnly ? null : shared.mode));
  const ext = $derived(previewExt());
  const source = $derived(previewSourceLabel());
</script>

<div class="npb" role="status" aria-live="polite" aria-label="Aperçu du nom généré">
  {#if !fileOnly}
    <Segmented options={MODES} value={shared.mode} onchange={(m) => (shared.mode = m)} label="Type d'exemple" compact />
  {/if}
  <span class="npb-name font-mono" title={name}>{name || "Nom vide"}<span class="npb-ext">{ext}</span></span>
  <span class="npb-src" title={source}>{source}</span>
</div>

<style>
  .npb {
    flex: none; display: flex; align-items: center; gap: var(--sp-5); min-width: 0;
    height: var(--bar-h); padding: 0 var(--sp-7); box-sizing: border-box;
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
  }
  .npb-name {
    flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-sm); font-weight: 600; color: var(--color-text);
  }
  .npb-ext { font-weight: 400; color: var(--color-subtext2); }
  .npb-src {
    flex: 1 1 0; min-width: 0; text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-xs); color: var(--color-subtext);
  }
</style>
