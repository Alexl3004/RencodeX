<script lang="ts">
  // Aperçu + confirmation de « Appliquer ces corrections aux fichiers de même structure ».
  // Rien n'est modifié avant le clic sur « Appliquer » : on voit les fichiers concernés (décochables),
  // ceux qui sont ignorés et pourquoi, et les corrections que l'application écraserait.
  // L'application est UNE entrée d'historique : Ctrl+Z (ou « Annuler » dans la notification) défait tout.
  import type { AppFile } from "#lib/stores/types";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import {
    blockedCounts, blockedSummary, correctionLabels, hasCorrections,
    overwrittenCorrections, previewHeadline,
  } from "#lib/stores/files/sameStructure";
  import { filesLabel } from "#lib/stores/files/sessionHistory";
  import {
    CHAPTER_COPY_MODES, CHAPTER_COPY_MODE_HINTS, CHAPTER_COPY_MODE_LABELS,
    DEFAULT_CHAPTER_COPY_MODE, type ChapterCopyMode,
  } from "#lib/stores/encoding/chapterEdits";
  import { Button, Modal, Select } from "#components/base";
  import { CopyCheck, TriangleAlert } from "@lucide/svelte";

  type Props = {
    /** Fichier source : celui dont on recopie les corrections. */
    file: AppFile;
    position: { x: number; y: number };
    onclose: () => void;
  };

  let { file, position, onclose }: Props = $props();

  // ── Plan ─────────────────────────────────────────────────────────────────
  // Recalculé à chaque changement de la liste : un fichier qui passe « en file » pendant que la
  // fenêtre est ouverte sort des cibles tout seul.
  const plan = $derived(encoder.similarPlan(file.path));
  const sourceCorrections = $derived(encoder.correctionsOf(file.path));

  // Chapitres : option à part (les timecodes sont replacés selon la durée de chaque fichier).
  const hasChapters = $derived(sourceCorrections.chapters !== undefined);
  let copyChapters = $state(true);
  let chapterMode = $state<ChapterCopyMode>(DEFAULT_CHAPTER_COPY_MODE);
  const corrections = $derived.by(() => {
    if (copyChapters) return sourceCorrections;
    const { chapters: _c, chaptersDuration: _d, ...rest } = sourceCorrections;
    return rest;
  });
  const labels = $derived(correctionLabels(corrections));

  // On retient les fichiers DÉCOCHÉS (et non les cochés) : un nouveau fichier compatible est coché d'office.
  let unchecked = $state<Set<string>>(new Set());
  const selected = $derived(plan.targets.filter((t) => !unchecked.has(t.path)));

  const summary = $derived(blockedSummary(plan));
  const counts = $derived(blockedCounts(plan));

  const canConfirm = $derived(!encoder.encoding && hasCorrections(corrections) && selected.length > 0);
  const disabledReason = $derived.by(() => {
    if (encoder.encoding) return "Indisponible pendant un encodage";
    if (!hasCorrections(corrections)) return "Ce fichier n'a plus de correction à recopier";
    if (selected.length === 0) return "Aucun fichier sélectionné";
    return "";
  });

  /** Ce que l'application écraserait sur chaque cible (libellés de catégories). */
  const overwrites = $derived(
    new Map(plan.targets.map((t) => [t.path, overwrittenCorrections(corrections, encoder.correctionsOf(t.path))])),
  );
  const overwriteCount = $derived(selected.filter((t) => (overwrites.get(t.path)?.length ?? 0) > 0).length);

  function toggle(path: string) {
    const next = new Set(unchecked);
    if (next.has(path)) next.delete(path); else next.add(path);
    unchecked = next;
  }
  const selectAll = () => { unchecked = new Set(); };
  const selectNone = () => { unchecked = new Set(plan.targets.map((t) => t.path)); };

  function confirm() {
    if (!canConfirm) return;
    const paths = selected.map((t) => t.path);
    const { targets, labels: done, presetChanged, chaptersDropped } = encoder.applyCorrectionsToSimilar(
      file.path, paths, { chapters: copyChapters, chapterMode },
    );
    onclose();
    if (targets === 0) {
      encoder.log("Aucun fichier de même structure à modifier", "warn");
      return;
    }
    encoder.log(`Corrections de « ${file.filename} » appliquées à ${filesLabel(targets)} de même structure`, "success");
    notice.show(`Corrections appliquées à ${filesLabel(targets)}`);
    for (const l of done) encoder.log(`  ${l}`, "info");
    if (chaptersDropped > 0) {
      encoder.log(`  Chapitres hors du fichier cible écartés : ${chaptersDropped}`, "warn");
    }
    if (presetChanged > 0) {
      encoder.log(`  Règles automatiques rejouées : préréglage mis à jour sur ${filesLabel(presetChanged)}`, "info");
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); confirm(); }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<Modal
  title="Même structure"
  subtitle={file.filename}
  icon={CopyCheck}
  {position}
  size="md"
  height={440}
  resizable={{ minWidth: 380, minHeight: 280 }}
  dim
  {onclose}
>
  <!-- Résumé : combien de fichiers, combien ignorés -->
  <div class="headline">
    <strong>{previewHeadline(selected.length, plan.targets.length)}</strong>
    {#if summary}<span class="skipped">{summary}</span>{/if}
  </div>

  <!-- Ce qui sera recopié -->
  <div class="box">
    <span class="section-title">Sera recopié depuis ce fichier</span>
    <ul>
      {#each labels as l (l)}<li>{l}</li>{/each}
    </ul>
  </div>

  {#if hasChapters}
    <div class="box">
      <label class="opt">
        <input type="checkbox" bind:checked={copyChapters} />
        <span>Copier les chapitres</span>
      </label>
      {#if copyChapters}
        <label class="opt opt--mode">
          <span class="opt-label">Replacer les chapitres</span>
          <Select size="sm" class="min-w-0 flex-1" bind:value={chapterMode} title={CHAPTER_COPY_MODE_HINTS[chapterMode]}
            options={CHAPTER_COPY_MODES.map((m) => ({ value: m, label: CHAPTER_COPY_MODE_LABELS[m] }))} />
        </label>
        <p class="muted opt-hint">{CHAPTER_COPY_MODE_HINTS[chapterMode]}</p>
      {/if}
    </div>
  {/if}

  {#if overwriteCount > 0}
    <div class="warn" role="status">
      <TriangleAlert class="ico-sm shrink-0" />
      <span>
        {overwriteCount === 1 ? "1 fichier a déjà ses propres corrections" : `${overwriteCount} fichiers ont déjà leurs propres corrections`}
        sur ces catégories : elles seront remplacées (annulable).
      </span>
    </div>
  {/if}

  <!-- Fichiers concernés -->
  {#if plan.targets.length > 0}
    <div class="list-head">
      <span class="section-title">Fichiers concernés</span>
      <span class="list-tools">
        <Button variant="ghost" size="sm" onclick={selectAll} disabled={unchecked.size === 0}>Tous</Button>
        <Button variant="ghost" size="sm" onclick={selectNone} disabled={selected.length === 0}>Aucun</Button>
      </span>
    </div>
    <ul class="files" aria-label="Fichiers concernés">
      {#each plan.targets as t (t.path)}
        {@const over = overwrites.get(t.path) ?? []}
        <li>
          <label class="row" title={t.filename}>
            <input type="checkbox" checked={!unchecked.has(t.path)} onchange={() => toggle(t.path)} />
            <span class="name">{t.filename}</span>
            {#if over.length > 0}
              <span class="over" title={`Remplacera : ${over.join(", ")}`}>écrase</span>
            {/if}
          </label>
        </li>
      {/each}
    </ul>
  {:else}
    <p class="state-msg">Aucun autre fichier prêt n'a exactement les mêmes pistes audio / sous-titres.</p>
  {/if}

  <!-- Fichiers ignorés -->
  {#if plan.blocked.length > 0}
    <details class="ignored">
      <summary>{plan.blocked.length === 1 ? "1 fichier ignoré" : `${plan.blocked.length} fichiers ignorés`}</summary>
      {#each counts as c (c.reason)}
        <div class="ign-group">
          <span class="ign-reason">{c.label} ({c.count})</span>
          <span class="ign-names">
            {plan.blocked.filter((b) => b.reason === c.reason).map((b) => b.file.filename).join(" · ")}
          </span>
        </div>
      {/each}
    </details>
  {/if}
  {#if plan.different.length > 0}
    <p class="muted">
      {plan.different.length === 1 ? "1 autre fichier a" : `${plan.different.length} autres fichiers ont`} des pistes différentes : non concerné{plan.different.length > 1 ? "s" : ""}.
    </p>
  {/if}

  {#snippet footer()}
    {#if encoder.historyActive}
      <span class="hint" title="Ctrl+Z défait l'application en une seule fois">Annulable en une fois (Ctrl+Z)</span>
    {:else}
      <span class="hint hint--warn" title="L'historique est suspendu tant que des fichiers sont en file, en cours d'analyse ou en cours d'encodage : l'application ne pourra pas être annulée d'un coup.">
        Non annulable : fichiers en file ou en analyse
      </span>
    {/if}
    <div class="actions-right">
      <Button variant="secondary" onclick={onclose}>Annuler</Button>
      <Button
        variant="primary"
        onclick={confirm}
        disabled={!canConfirm}
        title={canConfirm ? "Appliquer (Ctrl+Entrée)" : disabledReason}
      >
        <CopyCheck class="ico" /> Appliquer{selected.length > 0 ? ` à ${filesLabel(selected.length)}` : ""}
      </Button>
    </div>
  {/snippet}
</Modal>

<style>
  .headline { display: flex; align-items: baseline; flex-wrap: wrap; gap: var(--sp-2) var(--sp-5); }
  .headline strong { font-size: var(--fs-sm); font-weight: 600; }
  .skipped { color: var(--color-subtext); }

  /* Blocs d'information : un titre de section et du texte, sans cadre. */
  .box { padding: 0; }
  .box ul { margin: var(--sp-2) 0 0; padding-left: var(--sp-6); line-height: 1.5; }
  .opt { display: flex; align-items: center; gap: var(--sp-4); }
  .opt input[type="checkbox"] { accent-color: var(--color-accent); flex-shrink: 0; }
  .opt--mode { margin-top: var(--sp-3); }
  .opt-label { color: var(--color-subtext); white-space: nowrap; }
  .opt-hint { margin-top: var(--sp-2); line-height: 1.4; }

  /* Alerte : texte de couleur d'alerte, sans cadre ni fond teinté. */
  .warn { display: flex; align-items: flex-start; gap: var(--sp-3); line-height: 1.4; color: var(--color-warning); }

  .list-head { display: flex; align-items: center; justify-content: space-between; }
  .list-tools { display: inline-flex; align-items: center; gap: var(--sp-1); }

  .files { list-style: none; margin: 0; padding: 0; border: 1px solid var(--color-border); border-radius: var(--r-card); background: var(--color-layer-2); min-height: 60px; overflow: auto; flex: 1; }
  .row { display: flex; align-items: center; gap: var(--sp-4); padding: var(--sp-2) var(--sp-5); }
  .row:hover { background: var(--hover-veil); }
  .row input { accent-color: var(--color-accent); flex-shrink: 0; }
  .name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  /* « Écrase » : mention de couleur d'alerte, sans cadre. */
  .over { flex-shrink: 0; font-size: var(--fs-xs); color: var(--color-warning); }

  .state-msg { color: var(--color-subtext); text-align: center; padding: var(--sp-5) 0; margin: 0; }
  .muted { color: var(--color-subtext); margin: 0; }
  .ignored { color: var(--color-subtext); }
  .ign-group { display: flex; flex-direction: column; gap: var(--sp-1); margin: var(--sp-2) 0 0 var(--sp-5); }
  .ign-reason { font-weight: 600; color: var(--color-text); }
  .ign-names { word-break: break-all; line-height: 1.4; }
  .hint { font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .hint--warn { color: var(--color-warning); }
  .actions-right { display: flex; align-items: center; gap: var(--sp-3); }
</style>
