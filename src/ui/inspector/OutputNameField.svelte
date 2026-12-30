<!--
  OutputNameField — nom de sortie d'un fichier, modifiable sur place (Résumé et Sortie de l'inspecteur, fiche détaillée).
  Entrée ou sortie du champ = valider, Échap = annuler (`encoder.renameFile`, même action que le renommage du tableau).
  Verrouillé pendant l'encodage et une fois terminé (`isNameLocked`). L'extension, fixe, est affichée à droite.
-->
<script lang="ts">
  import { Button, Field } from "#components/base";
  import { splitMiddle } from "#lib/fileTable/middleTrim";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { effectiveOutputDir } from "#lib/stores/files/outputDir";
  import { fixOutputName, outputNameProblem } from "#lib/stores/files/outputNameCheck";
  import { isNameLocked } from "#lib/stores/files/outputName";
  import type { AppFile } from "#lib/stores/types";

  /** `large` : nom mis en avant (tête de l'onglet Sortie). */
  let { file, large = false }: { file: AppFile; large?: boolean } = $props();

  const locked = $derived(!file.output_name || isNameLocked(file));
  const ext = $derived(file.output_ext ?? "");
  const errId = $props.id();
  let draft = $state("");
  let editing = $state(false);
  // Au repos : coupé au milieu comme les cartes, le titre cède la place en premier et l'épisode reste lisible.
  const parts = $derived(splitMiddle(draft, file.cleaned?.season_episode));
  // Nom impossible sous Windows : dit dès la saisie, avec un nom corrigé. Il reste affiché tant qu'il n'est pas corrigé.
  const ctx = $derived({ ext, dir: effectiveOutputDir(file, encoder.outputDir) });
  const problem = $derived(locked ? null : outputNameProblem(draft, ctx));
  const fixed = $derived(problem ? fixOutputName(draft, ctx) : "");
  function useFixed() {
    draft = fixed;
    commit();
  }
  // Hors édition, le champ suit le nom du store (réglages, détection, renommage depuis le tableau…).
  $effect(() => { const n = file.output_name; if (!editing) draft = n; });

  function commit() {
    editing = false;
    if (locked) return;
    // Un retour à la ligne collé n'a pas sa place dans un nom de fichier.
    let next = draft.replace(/\s*[\r\n]+\s*/g, " ").trim();
    // Extension retapée à la main : on la retire (elle est fixe, affichée à côté).
    if (ext && next.toLowerCase().endsWith(ext.toLowerCase())) next = next.slice(0, -ext.length).trim();
    if (next && next !== file.output_name) encoder.renameFile(file.path, next);
    draft = file.output_name;
  }
  function onKey(e: KeyboardEvent) {
    const input = e.currentTarget as HTMLInputElement;
    if (e.key === "Enter") { e.preventDefault(); input.blur(); }
    else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      draft = file.output_name;
      editing = false;
      input.blur();
    }
  }
</script>

<span class="out-wrap">
<span class="out-field" class:out-field--large={large} class:out-field--locked={locked} class:out-field--editing={editing}>
  {#if !editing}<span class="out-view" aria-hidden="true"><span class="out-head">{parts.head}</span>{#if parts.tail}<span class="out-tail">{parts.tail}</span>{/if}</span>{/if}
  <Field
    class="out-input"
    aria-label="Nom du fichier de sortie"
    title={locked ? "Nom verrouillé : fichier en cours d'encodage ou terminé" : file.output_name + ext}
    readonly={locked}
    invalid={problem !== null}
    aria-describedby={problem ? errId : undefined}
    spellcheck={false}
    autocomplete="off"
    bind:value={draft}
    onfocus={() => { if (!locked) editing = true; }}
    onblur={commit}
    onkeydown={onKey}
  />
  {#if ext}<span class="out-ext">{ext}</span>{/if}
</span>
{#if problem}
  <span class="out-err" id={errId} role="alert">
    <span>{problem}</span>
    <!-- mousedown : le champ garde la main, sa sortie n'enregistre pas le nom refusé avant le clic. -->
    {#if fixed}<Button size="sm" variant="secondary" class="out-fix" onmousedown={(e: MouseEvent) => e.preventDefault()} onclick={useFixed} title={`Utiliser « ${fixed} »`}>Utiliser « {fixed} »</Button>{/if}
  </span>
{/if}
</span>

<style>
  /* Nom de sortie : champ d'une ligne (Field), extension fixe à droite dans le champ. Au repos, un calque affiche le nom
     coupé au milieu (titre tronqué en premier, épisode et suite lisibles) par-dessus le texte du champ, rendu
     transparent ; le clic va au champ, qui reprend la main. */
  .out-wrap { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: var(--sp-3); }
  .out-err { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-3); min-width: 0; font-size: var(--fs-xs); line-height: 1.45; font-weight: 400; color: var(--color-danger); }
  .out-err :global(.out-fix) { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; display: block; }
  .out-field { position: relative; min-width: 0; display: flex; align-items: center; }
  .out-field :global(.out-input) { flex: 1 1 auto; min-width: 0; padding-right: calc(var(--sp-5) + 4ch); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
  .out-field:not(.out-field--editing) :global(.out-input) { color: transparent; }
  .out-view {
    position: absolute; left: 0; right: calc(var(--sp-5) + 4ch); top: 0; bottom: 0; z-index: 1; pointer-events: none;
    display: flex; line-height: var(--ctl-h-md); padding-left: var(--sp-4);
    overflow: hidden; white-space: pre;
    font-size: var(--fs-xs); color: var(--color-text); font-variant-numeric: tabular-nums;
  }
  /* Le titre (tête) rétrécit bien avant la suite (queue) : celle-ci n'est coupée que si elle ne tient pas seule. */
  .out-head, .out-tail { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .out-head { flex: 0 1000 auto; min-width: 3ch; }
  .out-tail { flex: 0 1 auto; }
  .out-field--large :global(.out-input) { height: var(--ctl-h-lg); font-size: var(--fs-body-lg); font-weight: 600; }
  /* Nom mis en avant : le titre et la suite cèdent la place ensemble. */
  .out-field--large .out-head { flex-shrink: 1; }
  .out-field--large .out-view { line-height: var(--ctl-h-lg); font-size: var(--fs-body-lg); font-weight: 600; }
  .out-field--locked .out-view, .out-field--locked :global(.out-input) { color: var(--color-subtext); }
  .out-ext { position: absolute; right: var(--sp-4); z-index: 1; pointer-events: none; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
</style>
