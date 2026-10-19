<script lang="ts">
  // Aperçu + confirmation de « Appliquer ces corrections aux fichiers de même structure ».
  // Rien n'est modifié avant le clic sur « Appliquer » : on voit les fichiers concernés (décochables),
  // ceux qui sont ignorés et pourquoi, et les corrections que l'application écraserait.
  // L'application est UNE entrée d'historique : Ctrl+Z (ou « Annuler » dans la notification) défait tout.
  import type { AppFile } from "$lib/stores/types";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { toasts } from "$lib/stores/app/toasts.svelte";
  import {
    blockedCounts, blockedSummary, correctionLabels, hasCorrections,
    overwrittenCorrections, previewHeadline,
  } from "$lib/stores/files/sameStructure";
  import { filesLabel } from "$lib/stores/files/sessionHistory";
  import {
    CHAPTER_COPY_MODES, CHAPTER_COPY_MODE_HINTS, CHAPTER_COPY_MODE_LABELS,
    DEFAULT_CHAPTER_COPY_MODE, type ChapterCopyMode,
  } from "$lib/stores/encoding/chapterEdits";
  import { Button, Modal } from "$components/base";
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
    const { targets, labels: done, presetChanged, chaptersDropped, historyId } = encoder.applyCorrectionsToSimilar(
      file.path, paths, { chapters: copyChapters, chapterMode },
    );
    onclose();
    if (targets === 0) {
      toasts.warn("Aucun fichier de même structure à modifier");
      return;
    }
    encoder.log(`Corrections de « ${file.filename} » appliquées à ${filesLabel(targets)} de même structure`, "success");
    for (const l of done) encoder.log(`  ${l}`, "info");
    if (chaptersDropped > 0) {
      encoder.log(`  Chapitres hors du fichier cible écartés : ${chaptersDropped}`, "warn");
    }
    if (presetChanged > 0) {
      encoder.log(`  Règles automatiques rejouées : préréglage mis à jour sur ${filesLabel(presetChanged)}`, "info");
    }
    toasts.success(`Corrections appliquées à ${filesLabel(targets)}`, {
      duration: 8000,
      ...(historyId !== null ? { action: { label: "Annuler", onClick: () => { encoder.undoEntry(historyId); } } } : {}),
    });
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
  width={520}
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
    <span class="box-title">Sera recopié depuis ce fichier</span>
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
          <select bind:value={chapterMode} title={CHAPTER_COPY_MODE_HINTS[chapterMode]}>
            {#each CHAPTER_COPY_MODES as m (m)}
              <option value={m}>{CHAPTER_COPY_MODE_LABELS[m]}</option>
            {/each}
          </select>
        </label>
        <p class="muted opt-hint">{CHAPTER_COPY_MODE_HINTS[chapterMode]}</p>
      {/if}
    </div>
  {/if}

  {#if overwriteCount > 0}
    <div class="warn" role="status">
      <TriangleAlert class="w-3 h-3 shrink-0" />
      <span>
        {overwriteCount === 1 ? "1 fichier a déjà ses propres corrections" : `${overwriteCount} fichiers ont déjà leurs propres corrections`}
        sur ces catégories : elles seront remplacées (annulable).
      </span>
    </div>
  {/if}

  <!-- Fichiers concernés -->
  {#if plan.targets.length > 0}
    <div class="list-head">
      <span class="box-title">Fichiers concernés</span>
      <span class="list-tools">
        <button type="button" class="link" onclick={selectAll} disabled={unchecked.size === 0}>Tous</button>
        <span aria-hidden="true">·</span>
        <button type="button" class="link" onclick={selectNone} disabled={selected.length === 0}>Aucun</button>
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
      <Button size="sm" onclick={onclose}>Annuler</Button>
      <Button
        size="sm"
        variant="primary"
        onclick={confirm}
        disabled={!canConfirm}
        title={canConfirm ? "Appliquer (Ctrl+Entrée)" : disabledReason}
      >
        <CopyCheck class="w-3 h-3" /> Appliquer{selected.length > 0 ? ` à ${filesLabel(selected.length)}` : ""}
      </Button>
    </div>
  {/snippet}
</Modal>

<style>
  .headline { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 10px; }

  .headline strong { font-size: var(--fs-sm, var(--fs-xs)); }

  .skipped { color: var(--color-subtext); }

  .box {
    padding: 6px 8px; border-radius: var(--radius-sm);
    background: var(--color-surface); border: 1px solid var(--color-border);
  }

  .box-title { font-size: var(--fs-2xs); text-transform: uppercase; letter-spacing: 0.04em; color: var(--color-subtext); }

  .box ul { margin: 3px 0 0; padding-left: 16px; line-height: 1.5; }

  .opt { display: flex; align-items: center; gap: 8px; cursor: pointer; }

  .opt input[type="checkbox"] { accent-color: var(--color-accent); flex-shrink: 0; }

  .opt--mode { margin-top: 5px; }

  .opt-label { color: var(--color-subtext); white-space: nowrap; }

  .opt select {
    flex: 1; min-width: 0; font: inherit; padding: 2px 4px; border-radius: var(--radius-xs);
    background: var(--color-panel); color: var(--color-text); border: 1px solid var(--color-border);
  }

  .opt-hint { margin-top: 4px; line-height: 1.4; }

  .warn {
    display: flex; align-items: flex-start; gap: 6px; padding: 6px 8px;
    border-radius: var(--radius-sm); line-height: 1.4;
    color: var(--color-warning);
    background: color-mix(in srgb, var(--color-warning) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-warning) 30%, transparent);
  }

  .list-head { display: flex; align-items: center; justify-content: space-between; }

  .list-tools { display: inline-flex; align-items: center; gap: 4px; color: var(--color-subtext); }

  .link {
    background: none; border: none; padding: 0; cursor: pointer;
    font: inherit; font-size: var(--fs-2xs); color: var(--color-accent);
  }

  .link:disabled { opacity: 0.4; cursor: default; }

  .link:hover:not(:disabled) { text-decoration: underline; }

  .files {
    list-style: none; margin: 0; padding: 0;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm);
    min-height: 60px; overflow: auto; flex: 1;
    scrollbar-width: thin; scrollbar-color: var(--color-border) transparent;
  }

  .row { display: flex; align-items: center; gap: 8px; padding: 3px 8px; cursor: pointer; }

  .row:hover { background: var(--color-panel2); }

  .row input { accent-color: var(--color-accent); flex-shrink: 0; }

  .name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  .over {
    flex-shrink: 0; font-size: var(--fs-2xs); padding: 0 5px; border-radius: var(--radius-xs);
    color: var(--color-warning);
    border: 1px solid color-mix(in srgb, var(--color-warning) 40%, transparent);
  }

  .state-msg { color: var(--color-subtext); opacity: 0.8; text-align: center; padding: 12px 0; margin: 0; }

  .muted { color: var(--color-subtext); margin: 0; }

  .ignored { color: var(--color-subtext); }

  .ignored summary { cursor: pointer; }

  .ign-group { display: flex; flex-direction: column; gap: 1px; margin: 4px 0 0 12px; }

  .ign-reason { font-weight: 600; color: var(--color-text); }

  .ign-names { word-break: break-all; line-height: 1.4; }

  .hint {
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-subtext);
    opacity: 0.7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }

  .hint--warn { color: var(--color-warning); opacity: 1; }

  .actions-right { display: flex; align-items: center; gap: 6px; }
</style>
