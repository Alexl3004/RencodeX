<!--
  NamingPreviewBar — bandeau d'aperçu commun à toutes les pages du Nommage (en-tête fixe de la fenêtre, hors défilement).
  Le nom généré avec les réglages actuels, sur le fichier sélectionné (sinon un exemple neutre) : remplace les aperçus
  que chaque page répétait. Le type d'exemple (Série, Film, Animé, Film / Série d'animation) est partagé entre les pages le temps de la session.
  `fileOnly` (Nom de sortie, qui a déjà son choix Film / Série / Anime) : pas de choix de type, le nom est celui
  que la file donne au fichier sélectionné.
-->
<script lang="ts" module>
  import type { PreviewMode } from "#lib/renamingPreview";
  let shared = $state<{ mode: PreviewMode }>({ mode: "series" });
</script>

<script lang="ts">
  import { Segmented } from "#components/base";
  import { PREVIEW_MODES, previewExt, previewName, previewSourceLabel } from "#lib/renamingPreview";

  let { fileOnly = false }: { fileOnly?: boolean } = $props();

  const name = $derived(previewName(fileOnly ? null : shared.mode));
  const ext = $derived(previewExt());
  const source = $derived(previewSourceLabel());
</script>

<!-- Maquettes L4-09 à L4-13 : carte « Aperçu » (libellé, nom en 14/600), source et choix d'exemple à droite. -->
<div class="npb-wrap">
  <div class="npb" role="status" aria-live="polite" aria-label="Aperçu du nom généré">
    <div class="npb-main">
      <span class="npb-k">Aperçu</span>
      <span class="npb-name" title={name}>{name || "Nom vide"}<span class="npb-ext">{ext}</span></span>
    </div>
    <span class="npb-src" title={source}>{source}</span>
    {#if !fileOnly}
      <Segmented options={[...PREVIEW_MODES]} value={shared.mode} onchange={(m) => (shared.mode = m)} label="Type d'exemple" />
    {/if}
  </div>
</div>

<style>
  .npb-wrap { flex: none; padding: var(--sp-6) var(--sp-7) var(--sp-2); }
  .npb {
    display: flex; align-items: center; gap: var(--sp-5); min-width: 0; box-sizing: border-box;
    min-height: 64px; padding: var(--sp-4) var(--sp-5);
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .npb-main { flex: 0 1 auto; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
  .npb-k { font-size: var(--fs-xs); color: var(--color-subtext); }
  .npb-name {
    min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text);
  }
  .npb-ext { font-weight: 400; color: var(--color-subtext2); }
  .npb-src {
    flex: 1 1 0; min-width: 0; text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-xs); color: var(--color-subtext);
  }
</style>
