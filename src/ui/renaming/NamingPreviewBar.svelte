<!--
  NamingPreviewBar — bandeau d'aperçu des pages du Nommage, sauf le Banc d'essai (en-tête fixe de la fenêtre, hors défilement).
  Le nom généré avec les réglages actuels, sur le fichier sélectionné (sinon un exemple neutre) : remplace les aperçus
  que chaque page répétait. Le type d'exemple (Série, Film, Animé, Film / Série d'animation) est partagé entre les pages le temps de la session.
  `fileOnly` (Nom de sortie, qui a déjà son choix Film / Série / Animé) : pas de choix de type ; le nom du fichier, puis
  celui qu'il recevra, calculé comme dans la file (nameExample).
  Langues et Mots exclus : « Essayer un nom… » remplace l'exemple par un nom saisi, partagé avec le Banc d'essai
  (nameTrial) ; `langs` y ajoute le choix des langues supposées du fichier.
-->
<script lang="ts" module>
  import type { PreviewMode } from "#lib/renamingPreview";
  let shared = $state<{ mode: PreviewMode }>({ mode: "series" });
</script>

<script lang="ts">
  import { tick } from "svelte";
  import { X } from "@lucide/svelte";
  import { Button, Field, Segmented, Select } from "#components/base";
  import { PREVIEW_MODES, previewExt, previewName, previewSourceLabel } from "#lib/renamingPreview";

  import { nameExample } from "#lib/renaming/nameExample.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";

  import { nameTrial } from "#lib/renaming/nameTrial.svelte";
  import { TRIAL_LANGS } from "#lib/renaming/nameTrialModel";

  let { fileOnly = false, langs = false }: { fileOnly?: boolean; langs?: boolean } = $props();

  const name = $derived(fileOnly ? nameExample.nameWith(encoder.namingTemplates) : previewName(shared.mode));
  const ext = $derived(previewExt());
  const source = $derived(previewSourceLabel());

  // ── Nom essayé ──
  const trial = $derived(!fileOnly && nameTrial.active ? nameTrial.current : null);
  $effect(() => { if (!fileOnly && nameTrial.active) return nameTrial.watch(); });

  let editing = $state(false);
  let draft = $state("");
  let draftEl = $state<HTMLInputElement | null>(null);
  let rootEl = $state<HTMLElement | null>(null);

  async function edit() {
    draft = trial?.raw ?? "";
    editing = true;
    await tick();
    draftEl?.select();
    draftEl?.focus();
  }
  async function close(apply: boolean) {
    if (apply) nameTrial.replaceCurrent(draft);
    editing = false;
    await tick();
    rootEl?.querySelector<HTMLElement>("[data-try]")?.focus();
  }
  function onDraftKey(e: KeyboardEvent) {
    if (e.key !== "Enter" && e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();   // Échap annule la saisie, sans fermer la page
    if (e.key === "Escape" || draft.trim()) void close(e.key === "Enter");
  }
</script>

<!-- Maquettes L4-09 à L4-13 : carte « Aperçu » (libellé, nom en 14/600), source et choix d'exemple à droite. -->
<div class="npb-wrap" bind:this={rootEl}>
  {#if fileOnly}
  <dl class="npb npb--pair" role="status" aria-live="polite" aria-label="Aperçu du nom de sortie">
    <dt class="npb-k">{nameExample.file ? "Fichier choisi" : "Exemple"}</dt>
    <dd class="npb-from" title={nameExample.sourceName}>{nameExample.sourceName}</dd>
    <dt class="npb-k">Deviendra</dt>
    <dd class="npb-to" title="{name}{nameExample.ext}">{name || "Nom vide"}<span class="npb-ext">{nameExample.ext}</span></dd>
  </dl>
  {:else if editing}
  <div class="npb">
    <span class="npb-k npb-fix" id="npb-try">Nom à essayer</span>
    <Field mono class="npb-field" aria-labelledby="npb-try" placeholder="Collez un nom de fichier" spellcheck="false" autocomplete="off" bind:el={draftEl} bind:value={draft} onkeydown={onDraftKey} />
    <Button disabled={!draft.trim()} onclick={() => void close(true)}>Essayer</Button>
    <Button variant="ghost" onclick={() => void close(false)}>Annuler</Button>
  </div>
  {:else if trial}
  <div class="npb npb--try">
    <dl class="npb-pair" role="status" aria-live="polite" aria-label="Aperçu du nom essayé">
      <dt class="npb-k">Nom essayé</dt>
      <dd class="npb-from" title={trial.raw}>{trial.raw}</dd>
      <dt class="npb-k">Deviendra</dt>
      <dd class="npb-to" title="{trial.name}{trial.ext}">{trial.name || "Nom vide"}<span class="npb-ext">{trial.ext}</span></dd>
    </dl>
    {#if langs}
      <Select size="sm" class="w-56" aria-label="Langues du fichier" title="Langues du fichier : un nom ne dit pas quelles pistes contient la vidéo."
        options={TRIAL_LANGS.map((l) => ({ value: l.id, label: l.id !== "auto" ? l.label : trial.file ? "Comme dans le fichier" : "Langues non précisées" }))}
        value={nameTrial.langs} onchange={(v) => nameTrial.setLangs(v)} />
    {/if}
    <Button size="sm" data-try onclick={() => void edit()}>Changer…</Button>
    <Button variant="ghost" size="sm" onclick={() => nameTrial.reset()}><X class="ico-sm" aria-hidden="true" />Revenir à l'exemple</Button>
  </div>
  {:else}
  <div class="npb" role="status" aria-live="polite" aria-label="Aperçu du nom généré">
    <div class="npb-main">
      <span class="npb-k">Aperçu</span>
      <span class="npb-name" title={name}>{name || "Nom vide"}<span class="npb-ext">{ext}</span></span>
    </div>
    <span class="npb-src" title={source}>{source}</span>
    <Segmented options={[...PREVIEW_MODES]} value={shared.mode} onchange={(m) => (shared.mode = m)} label="Type d'exemple" />
    <Button size="sm" data-try title="Voir l'effet des réglages de cette page sur un nom de votre choix" onclick={() => void edit()}>Essayer un nom…</Button>
  </div>
  {/if}
</div>

<style>
  .npb-wrap { container: npb / inline-size; flex: none; padding: var(--sp-6) var(--sp-7) var(--sp-2); }
  .npb {
    display: flex; align-items: center; gap: var(--sp-5); min-width: 0; box-sizing: border-box;
    min-height: 64px; padding: var(--sp-4) var(--sp-5);
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .npb--pair { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: baseline; gap: var(--sp-1) var(--sp-5); margin: 0; padding: var(--sp-5) var(--sp-6); }
  .npb--pair dd { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .npb-fix { flex: none; }
  .npb :global(.npb-field) { flex: 1 1 0; min-width: 0; font-family: var(--font-mono); }
  .npb--try { padding-left: var(--sp-6); }
  .npb-pair { flex: 1 1 0; min-width: 0; display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: baseline; gap: var(--sp-1) var(--sp-5); margin: 0; }
  .npb-pair dd { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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
  /* Fenêtre étroite : le nom garde toute la largeur, les choix passent dessous. */
  @container npb (max-width: 860px) {
    .npb:not(.npb--pair) { flex-wrap: wrap; row-gap: var(--sp-4); }
    .npb-main, .npb-pair { flex: 1 1 100%; }
    .npb-src { display: none; }
  }
</style>
