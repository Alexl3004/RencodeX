<script lang="ts">
  // Panneau « Pistes » d'un fichier : réordonner les pistes de sortie, corriger leurs titres
  // et basculer les drapeaux « défaut » / « forcé ». Les règles automatiques font le gros du
  // travail ; ce panneau sert aux cas où elles se trompent. Tant qu'une valeur n'est pas
  // touchée ici, la règle automatique s'applique (rien n'est figé « au cas où »).
  import { untrack } from "svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { langName } from "$lib/stores/naming";
  import type { AppFile, FileTrackEdits, StreamInfo } from "$lib/stores/types";
  import {
    cloneTrackEdits,
    includedIndexes,
    isEmptyTrackEdits,
    moveItem,
    normalizeTrackEdits,
    orderedIndexes,
    patchEdit,
    setDefaultFlag,
    shownFlag,
    sourceFlags,
    trackEditCount,
    type TrackKind,
  } from "$lib/stores/encoding/trackEdits";
  import {
    X,
    Headphones,
    MessageSquare,
    RotateCcw,
    ArrowUp,
    ArrowDown,
    ListOrdered,
  } from "@lucide/svelte";
  import { draggable } from "$lib/actions/draggable";

  let { file, onclose }: { file: AppFile; onclose: () => void } = $props();

  // Brouillon local : rien n'est écrit dans le store avant « Appliquer ».
  // untrack() : on veut la valeur initiale au montage (la modale est recréée si le fichier change).
  let draft = $state<FileTrackEdits>(
    untrack(() => cloneTrackEdits(encoder.trackEdits[file.path])),
  );

  // Pistes réellement dans la sortie (langue effective cochée) — mêmes critères que le backend.
  let audioSel = $derived(encoder.fileSelAudio.get(file.path) ?? encoder.selAudio);
  let subSel = $derived(encoder.fileSelSubs.get(file.path) ?? encoder.selSubs);
  let audioIncluded = $derived(
    includedIndexes(file.streams, "audio", audioSel, encoder.audioOverrides[file.path]),
  );
  let subIncluded = $derived(
    includedIndexes(file.streams, "subtitle", subSel, encoder.subOverrides[file.path]),
  );

  function streamOf(index: number): StreamInfo | undefined {
    return file.streams.find((s) => s.index === index);
  }

  function rowsOf(kind: TrackKind, order: number[], included: Set<number>): StreamInfo[] {
    return orderedIndexes(file.streams, kind, order)
      .filter((i) => included.has(i))
      .map((i) => streamOf(i)!)
      .filter(Boolean);
  }

  let audioRows = $derived(rowsOf("audio", draft.audio_order, audioIncluded));
  let subRows = $derived(rowsOf("subtitle", draft.sub_order, subIncluded));

  let audioExcluded = $derived(
    file.streams.filter((s) => s.codec_type === "audio").length - audioIncluded.size,
  );
  let subExcluded = $derived(
    file.streams.filter((s) => s.codec_type === "subtitle").length - subIncluded.size,
  );

  let editedCount = $derived(trackEditCount(draft));
  let hasStored = $derived(!isEmptyTrackEdits(encoder.trackEdits[file.path]));

  /** Langue effective d'une piste (surcharge « und » appliquée). */
  function langOf(s: StreamInfo): string {
    const ov = s.codec_type === "audio" ? encoder.audioOverrides : encoder.subOverrides;
    return ov[file.path]?.[s.index] ?? s.language;
  }

  const CHANNELS: Record<number, string> = { 1: "1.0", 2: "2.0", 3: "2.1", 4: "4.0", 5: "5.0", 6: "5.1", 7: "6.1", 8: "7.1" };
  function techLabel(s: StreamInfo): string {
    const parts = [s.codec_name.toUpperCase()];
    if (s.codec_type === "audio" && s.channels) parts.push(CHANNELS[s.channels] ?? `${s.channels} ch`);
    return parts.join(" · ");
  }

  // ── Ordre ────────────────────────────────────────────────────────────────
  // Les pistes non affichées (langue décochée) gardent leur place : on ne remplace que les
  // emplacements occupés par des pistes visibles.
  function move(kind: TrackKind, rows: StreamInfo[], from: number, to: number) {
    if (to < 0 || to >= rows.length) return;
    const current = kind === "audio" ? draft.audio_order : draft.sub_order;
    const full = orderedIndexes(file.streams, kind, current);
    const visible = new Set(rows.map((r) => r.index));
    const reordered = moveItem(rows.map((r) => r.index), from, to);
    let k = 0;
    const next = full.map((i) => (visible.has(i) ? reordered[k++] : i));
    draft = kind === "audio" ? { ...draft, audio_order: next } : { ...draft, sub_order: next };
  }

  // ── Titre ────────────────────────────────────────────────────────────────
  function titleOf(s: StreamInfo): string {
    return draft.edits[s.index]?.title ?? s.title ?? "";
  }
  function setTitle(s: StreamInfo, value: string) {
    // Identique à la source → plus de correction (la règle automatique reprend la main).
    draft = patchEdit(draft, s.index, { title: value === (s.title ?? "") ? undefined : value });
  }
  function resetTitle(s: StreamInfo) {
    draft = patchEdit(draft, s.index, { title: undefined });
  }

  // ── Drapeaux ─────────────────────────────────────────────────────────────
  function flagOf(s: StreamInfo, field: "default" | "forced"): boolean {
    return shownFlag(draft.edits[s.index], field, sourceFlags(file.stream_extras, s.index));
  }
  function toggleDefault(s: StreamInfo, rows: StreamInfo[]) {
    draft = setDefaultFlag(draft, s.index, !flagOf(s, "default"), rows.map((r) => r.index));
  }
  function toggleForced(s: StreamInfo) {
    const next = !flagOf(s, "forced");
    const src = sourceFlags(file.stream_extras, s.index).forced ?? false;
    // Revenir à la valeur de la source = plus de correction (le flag de la source est conservé).
    draft = patchEdit(draft, s.index, { forced: next === src ? undefined : next });
  }

  function isEdited(s: StreamInfo): boolean {
    return draft.edits[s.index] !== undefined;
  }

  function reset() {
    draft = cloneTrackEdits(null);
  }

  function apply() {
    const clean = normalizeTrackEdits(draft, file.streams);
    if (isEmptyTrackEdits(clean)) encoder.clearFileTrackEdits(file.path);
    else encoder.setFileTrackEdits(file.path, clean);
    onclose();
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === "Escape") onclose();
  }}
/>

<!-- Backdrop -->
<div
  class="fixed inset-0 z-[9980] bg-black/40"
  role="presentation"
  onclick={onclose}
  oncontextmenu={(e) => {
    e.preventDefault();
    onclose();
  }}
></div>

<!-- Modal -->
<div
  class="fixed left-1/2 top-1/2 z-[9981] w-[640px] max-w-[calc(100vw-32px)] max-h-[calc(100vh-48px)]
         -translate-x-1/2 -translate-y-1/2
         rounded-[var(--radius-lg)] shadow-[0_20px_60px_rgba(0,0,0,0.5)]
         flex flex-col overflow-hidden"
  style="background: var(--color-panel); border: 1px solid var(--color-border);"
  role="dialog"
  aria-modal="true"
  aria-label="Pistes — {file.filename}"
  data-surface="modal"
  use:draggable={{
    handle: ".modal-drag-handle",
    ignoreFrom: "button, input",
    resizable: { minWidth: 460, minHeight: 280 },
  }}
>
  <!-- En-tête -->
  <div
    class="modal-drag-handle flex items-center justify-between px-4 py-2.5 shrink-0"
    style="border-bottom: 1px solid var(--color-border);"
  >
    <div class="flex items-center gap-2 min-w-0">
      <div class="w-[3px] h-4 rounded-sm shrink-0" style="background: var(--color-accent);"></div>
      <div class="flex flex-col min-w-0">
        <span class="section-label flex items-center gap-1.5">
          <ListOrdered class="w-3.5 h-3.5 opacity-70" />
          Pistes du fichier
        </span>
        <span
          class="font-mono text-[length:var(--fs-xs)] truncate max-w-[420px]"
          style="color: var(--color-subtext);"
          title={file.filename}>{file.filename}</span
        >
      </div>
      {#if editedCount > 0}
        <span class="edited-badge" title="Corrections non encore appliquées ou déjà enregistrées">
          {editedCount} correction{editedCount > 1 ? "s" : ""}
        </span>
      {/if}
    </div>
    <div class="flex items-center gap-1 shrink-0">
      {#if editedCount > 0 || hasStored}
        <button
          type="button"
          class="icon-btn"
          onclick={reset}
          title="Tout remettre aux règles automatiques"
          aria-label="Réinitialiser les corrections"
        >
          <RotateCcw class="w-3.5 h-3.5" />
        </button>
      {/if}
      <button type="button" class="icon-btn" onclick={onclose} aria-label="Fermer">
        <X class="w-4 h-4" />
      </button>
    </div>
  </div>

  <!-- Corps -->
  <div class="flex-1 overflow-y-auto min-h-0 px-4 py-3 flex flex-col gap-4">
    <p class="hint">
      Les règles automatiques restent actives pour tout ce que vous ne touchez pas. Désigner une piste
      « défaut » en fait la seule de son type.
    </p>

    {#each [
      { kind: "audio" as TrackKind, label: "Pistes audio", rows: audioRows, excluded: audioExcluded },
      { kind: "subtitle" as TrackKind, label: "Sous-titres", rows: subRows, excluded: subExcluded },
    ] as group (group.kind)}
      <section class="flex flex-col gap-2">
        <span class="flex items-center gap-1.5 section-label">
          {#if group.kind === "audio"}
            <Headphones class="w-3.5 h-3.5 opacity-70" />
          {:else}
            <MessageSquare class="w-3.5 h-3.5 opacity-70" />
          {/if}
          {group.label}
        </span>

        {#if group.rows.length === 0}
          <p class="empty">
            {group.kind === "audio" ? "Aucune piste audio dans la sortie" : "Aucun sous-titre dans la sortie"}
          </p>
        {:else}
          <ol class="flex flex-col gap-1.5" aria-label={group.label}>
            {#each group.rows as s, i (s.index)}
              <li class="row {isEdited(s) ? 'row--edited' : ''}">
                <div class="order-col">
                  <span class="rank" aria-hidden="true">{i + 1}</span>
                  <button
                    type="button"
                    class="mini-btn"
                    disabled={i === 0}
                    onclick={() => move(group.kind, group.rows, i, i - 1)}
                    aria-label="Monter la piste {i + 1}"
                    title="Monter"
                  >
                    <ArrowUp class="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    class="mini-btn"
                    disabled={i === group.rows.length - 1}
                    onclick={() => move(group.kind, group.rows, i, i + 1)}
                    aria-label="Descendre la piste {i + 1}"
                    title="Descendre"
                  >
                    <ArrowDown class="w-3 h-3" />
                  </button>
                </div>

                <div class="meta-col">
                  <span class="lang">{langName(langOf(s))}</span>
                  <span class="tech">{techLabel(s)} · #{s.index}</span>
                </div>

                <div class="title-col">
                  <input
                    type="text"
                    class="title-input"
                    value={titleOf(s)}
                    placeholder="Sans titre"
                    aria-label="Titre de la piste {i + 1}"
                    oninput={(e) => setTitle(s, (e.target as HTMLInputElement).value)}
                  />
                  {#if draft.edits[s.index]?.title !== undefined}
                    <button
                      type="button"
                      class="mini-btn"
                      onclick={() => resetTitle(s)}
                      aria-label="Rétablir le titre de la source"
                      title="Rétablir le titre de la source"
                    >
                      <RotateCcw class="w-3 h-3" />
                    </button>
                  {/if}
                </div>

                <div class="flags-col">
                  <button
                    type="button"
                    class="flag-btn {flagOf(s, 'default') ? 'flag-btn--on' : ''}"
                    aria-pressed={flagOf(s, "default")}
                    onclick={() => toggleDefault(s, group.rows)}
                    title="Piste lue par défaut par les lecteurs"
                  >
                    Défaut
                  </button>
                  <button
                    type="button"
                    class="flag-btn {flagOf(s, 'forced') ? 'flag-btn--on' : ''}"
                    aria-pressed={flagOf(s, "forced")}
                    onclick={() => toggleForced(s)}
                    title="Piste forcée (affichée même sans sous-titres activés)"
                  >
                    Forcé
                  </button>
                </div>
              </li>
            {/each}
          </ol>
        {/if}

        {#if group.excluded > 0}
          <p class="empty">
            {group.excluded} piste{group.excluded > 1 ? "s" : ""} non incluse{group.excluded > 1 ? "s" : ""}
            (langue décochée) — non affichée{group.excluded > 1 ? "s" : ""}.
          </p>
        {/if}
      </section>
    {/each}

    {#if file.external_subs?.length}
      <p class="hint">
        Les {file.external_subs.length} sous-titre{file.external_subs.length > 1 ? "s" : ""} externe{file.external_subs.length > 1 ? "s" : ""}
        restent toujours à la suite des sous-titres internes.
      </p>
    {/if}
  </div>

  <!-- Pied -->
  <div
    class="flex items-center justify-end gap-2 px-4 py-2.5 shrink-0"
    style="border-top: 1px solid var(--color-border);"
  >
    <button type="button" class="btn btn-secondary" onclick={onclose}>Annuler</button>
    <button type="button" class="btn btn-primary" onclick={apply}>Appliquer</button>
  </div>
</div>

<style>
  .icon-btn {
    width: 26px;
    height: 26px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-xs);
    border: 1px solid transparent;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition:
      background calc(0.1s * var(--motion-scale, 1)),
      color calc(0.1s * var(--motion-scale, 1)),
      border-color calc(0.1s * var(--motion-scale, 1));
  }
  .icon-btn:hover {
    background: var(--color-panel2);
    border-color: var(--color-border);
    color: var(--color-text);
  }

  .edited-badge {
    flex-shrink: 0;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    padding: 2px 7px;
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    color: var(--color-accent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 25%, var(--color-border));
  }

  .hint,
  .empty {
    margin: 0;
    font-size: var(--fs-xs);
    line-height: 1.5;
    color: var(--color-subtext2);
  }
  .empty {
    font-family: var(--font-mono), monospace;
    font-style: italic;
  }

  .row {
    display: grid;
    grid-template-columns: auto minmax(96px, 0.8fr) minmax(120px, 1.6fr) auto;
    align-items: center;
    gap: 10px;
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-panel2);
  }
  .row--edited {
    border-color: color-mix(in srgb, var(--color-accent) 35%, var(--color-border));
  }

  .order-col {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .rank {
    width: 16px;
    text-align: center;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-subtext2);
  }

  .mini-btn {
    width: 22px;
    height: 22px;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    cursor: pointer;
  }
  .mini-btn:hover:not(:disabled) {
    color: var(--color-text);
    border-color: var(--color-subtext2);
  }
  .mini-btn:disabled {
    opacity: 0.35;
    cursor: default;
  }

  .meta-col {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .lang {
    font-size: var(--fs-sm);
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .tech {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
    white-space: nowrap;
  }

  .title-col {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  .title-input {
    flex: 1;
    min-width: 0;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    padding: 4px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-text);
    outline: none;
  }
  .title-input:focus {
    border-color: var(--color-accent);
  }

  .flags-col {
    display: flex;
    gap: 4px;
  }
  .flag-btn {
    padding: 3px 9px;
    border-radius: var(--radius-full);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    cursor: pointer;
    user-select: none;
    transition:
      background calc(0.1s * var(--motion-scale, 1)),
      border-color calc(0.12s * var(--motion-scale, 1)),
      color calc(0.1s * var(--motion-scale, 1));
  }
  .flag-btn:hover {
    border-color: var(--color-subtext2);
    color: var(--color-text);
  }
  .flag-btn--on {
    background: color-mix(in srgb, var(--color-accent) 15%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 30%, var(--color-border));
    color: var(--color-accent);
    font-weight: 500;
  }
</style>
