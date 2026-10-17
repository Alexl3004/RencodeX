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
  import { draggable } from "$lib/actions/draggable";
  import { X, CopyCheck, TriangleAlert } from "@lucide/svelte";

  type Props = {
    /** Fichier source : celui dont on recopie les corrections. */
    file: AppFile;
    position: { x: number; y: number };
    onclose: () => void;
  };

  let { file, position, onclose }: Props = $props();

  // ── Positionnement automatique (identique aux autres modales) ───────────
  let panelEl = $state<HTMLDivElement | null>(null);
  let panelStyle = $derived.by(() => {
    if (!panelEl) return { left: position.x, top: position.y };
    const rect = panelEl.getBoundingClientRect();
    let left = position.x;
    let top = position.y;
    if (left + rect.width > window.innerWidth - 12) left = window.innerWidth - rect.width - 12;
    if (left < 12) left = 12;
    if (top + rect.height > window.innerHeight - 12) top = window.innerHeight - rect.height - 12;
    if (top < 12) top = 12;
    return { left, top };
  });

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
    if (e.key === "Escape") onclose();
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); confirm(); }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="backdrop" role="presentation" onclick={onclose} oncontextmenu={(e) => { e.preventDefault(); onclose(); }}></div>

<div
  bind:this={panelEl}
  class="win"
  style="left:{panelStyle.left}px; top:{panelStyle.top}px;"
  role="dialog"
  aria-modal="true"
  aria-label="Appliquer les corrections de {file.filename} aux fichiers de même structure"
  data-surface="modal"
  use:draggable={{ handle: ".titlebar", ignoreFrom: "button, input, summary", resizable: { minWidth: 380, minHeight: 280 } }}
>
  <div class="titlebar">
    <div class="titlebar-left">
      <div class="win-icon"><CopyCheck class="w-3.5 h-3.5" style="color:var(--color-accent);" /></div>
      <span class="win-title" title={file.filename}>Même structure — {file.filename}</span>
    </div>
    <button class="win-btn win-btn--close" onclick={onclose} aria-label="Fermer">
      <X class="w-3.5 h-3.5" />
    </button>
  </div>

  <div class="win-body">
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
  </div>

  <div class="actions">
    {#if encoder.historyActive}
      <span class="hint" title="Ctrl+Z défait l'application en une seule fois">Annulable en une fois (Ctrl+Z)</span>
    {:else}
      <span class="hint hint--warn" title="L'historique est suspendu tant que des fichiers sont en file, en cours d'analyse ou en cours d'encodage : l'application ne pourra pas être annulée d'un coup.">
        Non annulable : fichiers en file ou en analyse
      </span>
    {/if}
    <div class="actions-right">
      <button type="button" class="act-btn" onclick={onclose}>Annuler</button>
      <button
        type="button"
        class="act-btn act-btn--primary"
        onclick={confirm}
        disabled={!canConfirm}
        title={canConfirm ? "Appliquer (Ctrl+Entrée)" : disabledReason}
      >
        <CopyCheck class="w-3 h-3" /> Appliquer{selected.length > 0 ? ` à ${filesLabel(selected.length)}` : ""}
      </button>
    </div>
  </div>
</div>

<style>
  .backdrop { position: fixed; inset: 0; z-index: 9968; background: color-mix(in srgb, #000 28%, transparent); }

  .win {
    position: fixed;
    z-index: 9969;
    width: 520px;
    max-width: 92vw;
    height: 440px;
    max-height: 82vh;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.6), 0 0 0 0.5px rgba(255, 255, 255, 0.04);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: sim-in calc(0.12s * var(--motion-scale, 1)) cubic-bezier(0.2, 0, 0, 1.3) backwards;
  }
  /* Opacité uniquement : un `transform` entrerait en conflit avec le draggable. */
  @keyframes sim-in { from { opacity: 0; } to { opacity: 1; } }

  .titlebar {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    height: var(--modal-titlebar-h);
    padding: 0 5px 0 10px;
    background: var(--color-surface);
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0; user-select: none; cursor: grab;
  }
  .titlebar:active { cursor: grabbing; }
  .titlebar-left { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
  .win-icon {
    width: var(--modal-icon-size); height: var(--modal-icon-size);
    border-radius: var(--radius-xs);
    background: color-mix(in srgb, var(--color-accent) 14%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 28%, transparent);
    display: flex; align-items: center; justify-content: center; flex-shrink: 0;
  }
  .win-title {
    font-family: var(--font-mono), monospace; font-size: var(--fs-xs); font-weight: 600;
    color: var(--color-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .win-btn {
    width: var(--modal-close-size); height: var(--modal-close-size);
    display: inline-flex; align-items: center; justify-content: center;
    border: none; background: transparent; color: var(--color-subtext); cursor: pointer;
    transition: background calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
    border-radius: var(--radius-xs); flex-shrink: 0;
  }
  .win-btn:hover { background: var(--color-panel2); color: var(--color-text); }
  .win-btn--close:hover { background: #c42b1c; color: #fff; }

  .win-body {
    flex: 1; min-height: 0; padding: 8px 10px; overflow: auto;
    display: flex; flex-direction: column; gap: 8px;
    font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-text);
    scrollbar-width: thin; scrollbar-color: var(--color-border) transparent;
  }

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
    color: var(--color-warning, #d9a21b);
    background: color-mix(in srgb, var(--color-warning, #d9a21b) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-warning, #d9a21b) 30%, transparent);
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
    color: var(--color-warning, #d9a21b);
    border: 1px solid color-mix(in srgb, var(--color-warning, #d9a21b) 40%, transparent);
  }

  .state-msg { color: var(--color-subtext); opacity: 0.8; text-align: center; padding: 12px 0; margin: 0; }
  .muted { color: var(--color-subtext); margin: 0; }

  .ignored { color: var(--color-subtext); }
  .ignored summary { cursor: pointer; }
  .ign-group { display: flex; flex-direction: column; gap: 1px; margin: 4px 0 0 12px; }
  .ign-reason { font-weight: 600; color: var(--color-text); }
  .ign-names { word-break: break-all; line-height: 1.4; }

  .actions {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 5px 10px; border-top: 1px solid var(--color-border);
    background: var(--color-surface); flex-shrink: 0;
  }
  .hint {
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-subtext);
    opacity: 0.7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .hint--warn { color: var(--color-warning, #d9a21b); opacity: 1; }
  .actions-right { display: flex; align-items: center; gap: 6px; }
  .act-btn {
    display: inline-flex; align-items: center; gap: 4px;
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); font-weight: 600;
    padding: 4px 8px; border-radius: var(--radius-sm);
    border: 1px solid var(--color-border); background: transparent; color: var(--color-subtext);
    cursor: pointer; transition: all calc(0.1s * var(--motion-scale, 1)); white-space: nowrap;
  }
  .act-btn:hover:not(:disabled) { border-color: var(--color-accent); color: var(--color-accent); }
  .act-btn:disabled { opacity: 0.4; cursor: not-allowed; }
  .act-btn--primary { background: var(--color-accent); border-color: var(--color-accent); color: var(--color-on-accent); }
  .act-btn--primary:hover:not(:disabled) { opacity: 0.85; color: var(--color-on-accent); }
</style>
