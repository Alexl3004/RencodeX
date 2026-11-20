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
  import { Button, Modal, Select, Switch } from "#components/base";
  import { ChevronDown, ChevronRight, CopyCheck } from "@lucide/svelte";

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

  const counts = $derived(blockedCounts(plan));
  /** Libellé de la raison d'un fichier ignoré (mêmes libellés que le résumé). */
  const reasonLabel = (reason: string) => counts.find((c) => c.reason === reason)?.label ?? reason;
  let showBlocked = $state(false);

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

<Modal
  title="Même structure"
  subtitle="depuis {file.filename}"
  icon={CopyCheck}
  {position}
  size="md"
  height={460}
  resizable={{ minWidth: 380, minHeight: 280 }}
  flush
  dim
  {onclose}
>
  <div class="ss">
    <!-- Ce qui sera recopié : une ligne. -->
    <div class="line">
      <span class="line-lbl">Recopié</span>
      <span class="line-val" title={labels.join(" · ")}>{labels.length ? labels.join(" · ") : "rien"}</span>
    </div>

    {#if hasChapters}
      <!-- Chapitres : interrupteur et mode de placement sur une ligne ; l'aide en infobulle. -->
      <div class="line">
        <span class="line-lbl line-lbl--strong">Chapitres</span>
        {#if copyChapters}
          <Select size="sm" class="chap-mode" bind:value={chapterMode} aria-label="Replacer les chapitres" title={CHAPTER_COPY_MODE_HINTS[chapterMode]}
            options={CHAPTER_COPY_MODES.map((m) => ({ value: m, label: CHAPTER_COPY_MODE_LABELS[m] }))} />
        {:else}
          <span class="line-val line-val--off">non copiés</span>
        {/if}
        <span class="line-end"><Switch label="Copier les chapitres" checked={copyChapters} onchange={(v) => (copyChapters = v)} /></span>
      </div>
    {/if}

    {#if plan.targets.length > 0}
      <!-- Fichiers concernés : compteur et « tout cocher », puis une ligne par fichier. -->
      <div class="line line--count">
        <input type="checkbox" checked={unchecked.size === 0} indeterminate={unchecked.size > 0 && selected.length > 0}
          aria-label={unchecked.size === 0 ? "Tout décocher" : "Tout cocher"}
          onchange={() => (unchecked.size === 0 ? selectNone() : selectAll())} />
        <span class="count"><strong>{selected.length}</strong> {selected.length > 1 ? "fichiers" : "fichier"} sur {plan.targets.length}</span>
        <span class="line-end tools">
          <Button variant="ghost" size="sm" onclick={selectAll} disabled={unchecked.size === 0}>Tous</Button>
          <Button variant="ghost" size="sm" onclick={selectNone} disabled={selected.length === 0}>Aucun</Button>
        </span>
      </div>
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

    {#if plan.blocked.length > 0}
      <!-- Ignorés : groupe repliable, la raison à droite de chaque fichier. -->
      <section class="group">
        <Button variant="ghost" class="group-toggle" aria-expanded={showBlocked} onclick={() => (showBlocked = !showBlocked)}>
          {#if showBlocked}<ChevronDown class="ico-sm" aria-hidden="true" />{:else}<ChevronRight class="ico-sm" aria-hidden="true" />{/if}
          Ignorés <span class="group-n">{plan.blocked.length}</span>
        </Button>
        {#if showBlocked}
          <ul class="files" aria-label="Fichiers ignorés">
            {#each plan.blocked as b (b.file.path)}
              <li class="row row--static" title={b.file.filename}>
                <span class="name name--muted">{b.file.filename}</span>
                <span class="reason">{reasonLabel(b.reason)}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {/if}

    {#if plan.different.length > 0}
      <p class="foot-note">
        {plan.different.length === 1 ? "1 autre fichier a" : `${plan.different.length} autres fichiers ont`} des pistes différentes : non concerné{plan.different.length > 1 ? "s" : ""}.
      </p>
    {/if}
  </div>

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
  .ss { flex: 1 1 0; min-height: 0; overflow: auto; display: flex; flex-direction: column; }
  .ss > * { flex-shrink: 0; }
  /* Lignes d'information : libellé discret, valeur, contrôle à droite ; filet dessous. */
  .line { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-md); padding: var(--sp-1) var(--sp-3) var(--sp-1) var(--sp-5); border-bottom: 1px solid var(--row-line); font-size: var(--fs-xs); }
  .line-lbl { flex: none; color: var(--color-subtext); }
  .line-lbl--strong { color: var(--color-text); font-size: var(--fs-sm); }
  .line-val { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .line-val--off { color: var(--color-subtext2); }
  .line :global(.chap-mode) { width: calc(var(--ctl-h-md) * 6); flex: none; }
  .line-end { margin-left: auto; flex: none; display: inline-flex; align-items: center; }
  .line--count { border-bottom-color: var(--color-border); }
  .line input { flex-shrink: 0; }
  .count { color: var(--color-subtext); }
  .count strong { font-weight: 600; color: var(--color-text); }
  .tools { gap: var(--sp-1); }
  .tools :global(.btn) { font-weight: 400; font-size: var(--fs-xs); color: var(--color-subtext); }
  .tools :global(.btn:hover:not(:disabled)) { color: var(--color-text); }
  /* Fichiers : une ligne chacun, filets fins. */
  .files { list-style: none; margin: 0; padding: 0; }
  .row { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-md); padding: var(--sp-1) var(--sp-5); border-bottom: 1px solid var(--row-line); font-size: var(--fs-xs); }
  .row:not(.row--static):hover { background: var(--row-hover); }
  .row input { flex-shrink: 0; }
  .name { flex: 1; min-width: 0; font-family: var(--font-mono), monospace; color: var(--color-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .row--off .name, .name--muted { color: var(--color-subtext2); }
  .over { flex: none; color: var(--color-warning); }
  .reason { flex: none; max-width: 50%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-subtext); }
  /* Ignorés : en-tête de groupe repliable (couche des sous-titres). */
  .group :global(.btn.group-toggle) { display: flex; width: 100%; min-height: var(--ctl-h-md); justify-content: flex-start; gap: var(--sp-3); border-radius: 0; padding: 0 var(--sp-5) 0 var(--sp-4); background: var(--sub-head-bg); border-bottom: 1px solid var(--row-line); font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .group :global(.btn.group-toggle:hover) { background: var(--row-hover); }
  .group-n { margin-left: auto; font-weight: 400; font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .state-msg { margin: 0; padding: var(--sp-6) var(--sp-5); text-align: center; font-size: var(--fs-xs); color: var(--color-subtext); }
  .foot-note { margin: 0; padding: var(--sp-3) var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext2); }
  .hint { font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .hint--warn { color: var(--color-warning); }
  .actions-right { display: flex; align-items: center; gap: var(--sp-3); }
</style>
