<!--
  NamingPreviewBar — bandeau d'aperçu commun à toutes les pages du Nommage (en-tête fixe de la fenêtre, hors défilement).
  Le nom généré avec les réglages actuels, sur le fichier sélectionné (sinon un exemple neutre) : remplace les aperçus
  que chaque page répétait. Le type d'exemple (Série, Film, Animé, Film / Série d'animation) est partagé entre les pages le temps de la session.
  `fileOnly` (Nom de sortie, qui a déjà son choix Film / Série / Animé) : pas de choix de type ; le nom du fichier, puis
  celui qu'il recevra, calculé comme dans la file (nameExample).
-->
<script lang="ts" module>
  import type { PreviewMode } from "#lib/renamingPreview";
  let shared = $state<{ mode: PreviewMode }>({ mode: "series" });
</script>

<script lang="ts">
  import { Segmented } from "#components/base";
  import { PREVIEW_MODES, previewExt, previewName, previewSourceLabel } from "#lib/renamingPreview";

  import { nameExample } from "#lib/renaming/nameExample.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";

  let { fileOnly = false }: { fileOnly?: boolean } = $props();

  const name = $derived(fileOnly ? nameExample.nameWith(encoder.namingTemplates) : previewName(shared.mode));
  const ext = $derived(previewExt());
  const source = $derived(previewSourceLabel());
</script>

<!-- Maquettes L4-09 à L4-13 : carte « Aperçu » (libellé, nom en 14/600), source et choix d'exemple à droite. -->
<div class="npb-wrap">
  {#if fileOnly}
  <dl class="npb npb--pair" role="status" aria-live="polite" aria-label="Aperçu du nom de sortie">
    <dt class="npb-k">{nameExample.file ? "Fichier choisi" : "Exemple"}</dt>
    <dd class="npb-from" title={nameExample.sourceName}>{nameExample.sourceName}</dd>
    <dt class="npb-k">Deviendra</dt>
    <dd class="npb-to" title="{name}{nameExample.ext}">{name || "Nom vide"}<span class="npb-ext">{nameExample.ext}</span></dd>
  </dl>
  {:else}
  <div class="npb" role="status" aria-live="polite" aria-label="Aperçu du nom généré">
    <div class="npb-main">
      <span class="npb-k">Aperçu</span>
      <span class="npb-name" title={name}>{name || "Nom vide"}<span class="npb-ext">{ext}</span></span>
    </div>
    <span class="npb-src" title={source}>{source}</span>
    <Segmented options={[...PREVIEW_MODES]} value={shared.mode} onchange={(m) => (shared.mode = m)} label="Type d'exemple" />
  </div>
  {/if}
</div>

<style>
  .npb-wrap { flex: none; padding: var(--sp-6) var(--sp-7) var(--sp-2); }
  .npb {
    display: flex; align-items: center; gap: var(--sp-5); min-width: 0; box-sizing: border-box;
    min-height: 64px; padding: var(--sp-4) var(--sp-5);
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .npb--pair { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: baseline; gap: var(--sp-1) var(--sp-5); margin: 0; padding: var(--sp-5) var(--sp-6); }
  .npb--pair dd { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .npb-from { color: var(--color-subtext); }
  .npb--pair .npb-to { white-space: normal; overflow-wrap: anywhere; line-height: 1.35; }
  .npb-to { font-size: var(--fs-subtitle); font-weight: 600; color: var(--color-text); }
  .npb-to .npb-ext { color: var(--color-subtext); }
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
