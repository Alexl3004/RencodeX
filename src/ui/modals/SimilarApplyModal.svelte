<script lang="ts">
  // Aperçu + confirmation de « Appliquer ces corrections aux fichiers de même structure ».
  // Rien n'est modifié avant le clic sur « Appliquer » : on voit les fichiers concernés (décochables),
  // ceux qui sont ignorés et pourquoi, et les corrections que l'application écraserait.
  // L'application est UNE entrée d'historique : Ctrl+Z (ou « Annuler » dans la notification) défait tout.
  import type { AppFile } from "#lib/stores/types";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import {
    blockedCounts, correctionLabels, hasCorrections,
    overwrittenCorrections,
  } from "#lib/stores/files/sameStructure";
  import { filesLabel } from "#lib/stores/files/sessionHistory";
  import {
    CHAPTER_COPY_MODES, CHAPTER_COPY_MODE_HINTS, CHAPTER_COPY_MODE_LABELS,
    DEFAULT_CHAPTER_COPY_MODE, type ChapterCopyMode,
  } from "#lib/stores/encoding/chapterEdits";
  import { Button, Modal, Segmented, Select } from "#components/base";
  import { Layers } from "@lucide/svelte";

  type Props = {
    /** Fichier source : celui dont on recopie les corrections. */
    file: AppFile;
    position: { x: number; y: number };
    onclose: () => void;
  };

  // Maquette L2-24 : fenêtre centrée (la position du clic n'est plus utilisée).
  let { file, onclose }: Props = $props();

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

  const counts = $derived(blockedCounts(plan));
  /** Libellé de la raison d'un fichier ignoré (mêmes libellés que le résumé). */
  const reasonLabel = (reason: string) => counts.find((c) => c.reason === reason)?.label ?? reason;
  const se = $derived(file.cleaned?.season_episode || file.filename);
  const CHAP_OPTIONS = [{ id: "copy", label: "Copier" }, { id: "skip", label: "Ne pas copier" }] as const;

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

<Modal title="Appliquer à la même structure" icon={Layers} size="md" width={560} height={520} resizable={{ minWidth: 400, minHeight: 300 }} dim {onclose}>
  <div class="ss">
    <p class="intro" title={labels.join(" · ")}>
      {labels.length ? labels.join(", ") : "Rien"} de {se} appliqué{labels.length > 1 ? "s" : ""} aux fichiers dont les pistes ont la même disposition.
    </p>

    <section class="sec">
      <div class="sec-h">
        <h3>Fichiers concernés</h3>
        {#if plan.targets.length > 0}
          <span class="tools">
            <Button variant="ghost" size="sm" onclick={selectAll} disabled={unchecked.size === 0}>Tous</Button>
            <span aria-hidden="true">·</span>
            <Button variant="ghost" size="sm" onclick={selectNone} disabled={selected.length === 0}>Aucun</Button>
          </span>
        {/if}
      </div>
      {#if plan.targets.length > 0}
        <ul class="files" aria-label="Fichiers concernés">
          {#each plan.targets as t (t.path)}
            {@const over = overwrites.get(t.path) ?? []}
            {@const off = unchecked.has(t.path)}
            <li>
              <label class="row" class:row--off={off} title={t.filename}>
                <input type="checkbox" checked={!off} onchange={() => toggle(t.path)} />
                <span class="name">{t.filename}</span>
                {#if over.length > 0 && !off}
                  <span class="over" title={`Remplacera : ${over.join(", ")} (annulable)`}>remplace ses corrections</span>
                {/if}
              </label>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="state-msg">Aucun autre fichier prêt n'a exactement les mêmes pistes audio / sous-titres.</p>
      {/if}
    </section>

    {#if plan.blocked.length > 0 || plan.different.length > 0}
      <section class="sec">
        <div class="sec-h"><h3>Fichiers ignorés</h3><span class="sec-n">{plan.blocked.length + plan.different.length}</span></div>
        <ul class="files" aria-label="Fichiers ignorés">
          {#each plan.blocked as b (b.file.path)}
            <li class="row row--static" title={b.file.filename}>
              <span class="name name--muted">{b.file.filename}</span>
              <span class="reason">{reasonLabel(b.reason)}</span>
            </li>
          {/each}
        </ul>
        {#if plan.different.length > 0}
          <p class="foot-note">
            {plan.different.length === 1 ? "1 autre fichier a" : `${plan.different.length} autres fichiers ont`} des pistes différentes : non concerné{plan.different.length > 1 ? "s" : ""}.
          </p>
        {/if}
      </section>
    {/if}

    {#if hasChapters}
      <section class="sec">
        <div class="sec-h"><h3>Chapitres</h3></div>
        <div class="chap">
          <Segmented label="Copier les chapitres" options={CHAP_OPTIONS} value={copyChapters ? "copy" : "skip"} onchange={(id) => (copyChapters = id === "copy")} />
          {#if copyChapters}
            <Select size="md" class="chap-mode" bind:value={chapterMode} aria-label="Replacer les chapitres" title={CHAPTER_COPY_MODE_HINTS[chapterMode]}
              options={CHAPTER_COPY_MODES.map((m) => ({ value: m, label: CHAPTER_COPY_MODE_LABELS[m] }))} />
          {/if}
        </div>
      </section>
    {/if}

    {#if encoder.historyActive}
      <p class="hint" title="Ctrl+Z défait l'application en une seule fois">Annulable en une fois (Ctrl+Z).</p>
    {:else}
      <p class="hint hint--warn" title="L'historique est suspendu tant que des fichiers sont en file, en cours d'analyse ou en cours d'encodage : l'application ne pourra pas être annulée d'un coup.">
        Non annulable : fichiers en file ou en analyse.
      </p>
    {/if}
  </div>

  {#snippet footer()}
    <div class="ml-auto flex items-center gap-2">
      <Button size="md" variant="ghost" onclick={onclose}>Annuler</Button>
      <Button size="md" variant="primary" onclick={confirm} disabled={!canConfirm} title={canConfirm ? "Appliquer (Ctrl+Entrée)" : disabledReason}>
        Appliquer{selected.length > 0 ? ` à ${filesLabel(selected.length)}` : ""}
      </Button>
    </div>
  {/snippet}
</Modal>

<style>
  .ss { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: var(--sp-6); }
  .intro { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-text); }
  /* Sections séparées par un filet (maquette L2-24). */
  .sec { display: flex; flex-direction: column; gap: var(--sp-3); padding-top: var(--sp-6); border-top: 1px solid var(--color-border); }
  .sec:first-of-type { padding-top: 0; border-top: 0; }
  .sec-h { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); }
  .sec-h h3 { margin: 0; font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .sec-n { font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .tools { display: inline-flex; align-items: center; gap: var(--sp-1); font-size: var(--fs-xs); color: var(--color-subtext); }
  .tools :global(.btn) { min-height: 0; padding: 0 var(--sp-2); font-weight: 400; font-size: var(--fs-xs); color: var(--color-text); }
  .files { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .row { display: flex; align-items: center; gap: var(--sp-4); min-height: 28px; font-size: var(--fs-xs); }
  .row input { flex-shrink: 0; }
  .name { flex: 1; min-width: 0; color: var(--color-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .row--off .name { color: var(--color-subtext); }
  .row--static { min-height: 24px; }
  .name--muted { color: var(--color-text); }
  .over { flex: none; color: var(--color-warning); }
  .reason { flex: none; max-width: 50%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-subtext); }
  .chap { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); }
  .chap :global(.chap-mode) { flex: 0 1 14rem; min-width: 10rem; }
  .state-msg { margin: 0; padding: var(--sp-4) 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .foot-note { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .hint { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .hint--warn { color: var(--color-warning); }
</style>
