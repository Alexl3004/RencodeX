<script lang="ts">
  // Éditeur de chapitres d'un fichier : renommer, supprimer, ou en générer toutes les N minutes
  // quand il n'y en a pas (comme MKVToolNix). Le brouillon n'est écrit sur le fichier qu'à
  // « Appliquer » ; la logique (tri, fins, génération) est dans `chapterEdits.ts`.
  import { encoder } from "$lib/stores/encoder.svelte";
  import type { AppFile, ChapterInfo } from "$lib/stores/types";
  import {
    DEFAULT_GENERATE_MINUTES,
    MAX_CHAPTERS,
    MIN_GENERATE_MINUTES,
    chapterLabel,
    cloneChapters,
    editedChapters,
    effectiveChapters,
    formatTimecode,
    generateChapters,
    generatedCount,
    hasChapterEdits,
    isValidInterval,
    removeChapter,
    renameChapter,
    sameChapters,
    relinkChapters,
  } from "$lib/stores/encoding/chapterEdits";
  import { draggable } from "$lib/actions/draggable";
  import { Bookmark, CircleCheck, RotateCcw, Sparkles, Trash2, X } from "@lucide/svelte";

  type Props = {
    file: AppFile;
    position: { x: number; y: number };
    onclose: () => void;
  };

  let { file, position, onclose }: Props = $props();

  // Brouillon : copie des chapitres effectifs (édités s'il y en a, sinon ceux de la source).
  // Initialisé une seule fois à l'ouverture : la fenêtre n'est pas ré-initialisée si le fichier bouge.
  // svelte-ignore state_referenced_locally
  let draft = $state<ChapterInfo[]>(cloneChapters(effectiveChapters(file)));
  let everyMinutes = $state(DEFAULT_GENERATE_MINUTES);

  const sourceChapters = $derived(file.chapters ?? []);
  const editable = $derived(file.status === "ready");
  // « Supprimer les chapitres » (réglage global ou préréglage du fichier) l'emporte sur l'édition.
  const removalWins = $derived(encoder.settingsFor(file.preset_id).chaptersMode === "remove");

  // Ce que « Appliquer » écrirait : null = chapitres d'origine.
  const result = $derived(editedChapters(draft, file.chapters, file.duration_secs));
  const dirty = $derived(
    result === null
      ? hasChapterEdits(file)
      : !sameChapters(result, relinkChapters(file.custom_chapters ?? sourceChapters, file.duration_secs)),
  );
  // « Rétablir » : le brouillon diffère des chapitres de la source.
  const canRestore = $derived(
    !sameChapters(relinkChapters(draft, file.duration_secs), relinkChapters(sourceChapters, file.duration_secs)),
  );

  const intervalOk = $derived(isValidInterval(file.duration_secs, everyMinutes));
  const previewCount = $derived(generatedCount(file.duration_secs, everyMinutes));

  function rename(i: number, title: string) {
    draft = renameChapter(draft, i, title);
  }

  function remove(i: number) {
    draft = removeChapter(draft, i, file.duration_secs);
  }

  function generate() {
    if (!intervalOk) return;
    draft = generateChapters(file.duration_secs, everyMinutes);
  }

  function restore() {
    draft = cloneChapters(sourceChapters);
  }

  function apply() {
    if (!editable) return;
    // `null` rétablit les chapitres d'origine (brouillon identique à la source).
    encoder.setFileChapters(file.path, result);
    onclose();
  }

  // ── Positionnement automatique ──
  let popoverEl = $state<HTMLDivElement | null>(null);

  let popoverStyle = $derived.by(() => {
    if (!popoverEl) return { left: position.x, top: position.y + 8 };
    const rect = popoverEl.getBoundingClientRect();
    const viewWidth = window.innerWidth;
    const viewHeight = window.innerHeight;

    let left = position.x;
    let top = position.y + 8;

    if (left + rect.width > viewWidth - 12) left = viewWidth - rect.width - 12;
    if (left < 12) left = 12;

    if (top + rect.height > viewHeight - 12) {
      top = position.y - rect.height - 8;
      if (top < 12) top = 12;
    }

    return { left, top };
  });
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === "Escape") onclose();
  }}
/>

<div
  class="backdrop"
  role="presentation"
  onclick={onclose}
  oncontextmenu={(e) => {
    e.preventDefault();
    onclose();
  }}
></div>

<div
  bind:this={popoverEl}
  class="popover"
  style="left:{popoverStyle.left}px; top:{popoverStyle.top}px;"
  role="dialog"
  aria-modal="true"
  aria-label="Éditer les chapitres"
  data-surface="modal"
  use:draggable={{
    handle: ".popover-header",
    ignoreFrom: "button",
    resizable: { minWidth: 380, minHeight: 240 },
  }}
>
  <!-- ── Header ── -->
  <div class="popover-header">
    <div class="header-left">
      <div class="file-icon">
        <Bookmark class="w-3.5 h-3.5" style="color: var(--color-accent);" />
      </div>
      <div class="header-title">
        <span class="header-label">Chapitres ({draft.length})</span>
        <span class="header-name" title={file.filename}>{file.filename}</span>
      </div>
    </div>
    <button onclick={onclose} class="close-btn" aria-label="Fermer">
      <X class="w-4 h-4" />
    </button>
  </div>

  <!-- ── Body ── -->
  <div class="popover-body">
    {#if removalWins}
      <p class="notice notice--warn">
        Les chapitres sont réglés sur « supprimer » pour ce fichier : cette édition sera ignorée tant que
        ce réglage ne repasse pas sur « conserver ».
      </p>
    {/if}
    {#if !editable}
      <p class="notice">Ce fichier n'est plus modifiable (en file, en cours ou déjà traité).</p>
    {/if}

    {#if draft.length > 0}
      <div class="chapter-list" role="list">
        {#each draft as c, i (i)}
          <div class="chapter-row" role="listitem">
            <span class="chapter-index">{i + 1}</span>
            <span class="chapter-time" title="Début du chapitre">{formatTimecode(c.start_secs)}</span>
            <input
              type="text"
              class="chapter-input"
              value={c.title}
              placeholder={chapterLabel("", i)}
              disabled={!editable}
              aria-label="Titre du chapitre {i + 1}"
              oninput={(e) => rename(i, e.currentTarget.value)}
            />
            <button
              class="icon-btn"
              onclick={() => remove(i)}
              disabled={!editable}
              aria-label="Supprimer le chapitre {i + 1}"
              title="Supprimer ce chapitre (le précédent absorbe sa durée)"
            >
              <Trash2 class="w-3.5 h-3.5" />
            </button>
          </div>
        {/each}
      </div>
    {:else}
      <div class="section">
        <span class="empty-label">
          {sourceChapters.length > 0 || hasChapterEdits(file)
            ? "Aucun chapitre : le fichier de sortie n'en aura pas."
            : "Ce fichier n'a aucun chapitre."}
        </span>
      </div>

      <div class="section generate">
        <span class="field-label">Générer des chapitres</span>
        <div class="generate-row">
          <span class="generate-text">Un chapitre toutes les</span>
          <input
            type="number"
            class="num-input"
            min={MIN_GENERATE_MINUTES}
            step="1"
            bind:value={everyMinutes}
            disabled={!editable}
            aria-label="Intervalle en minutes"
          />
          <span class="generate-text">min</span>
          <button class="footer-btn footer-btn--ghost" onclick={generate} disabled={!editable || !intervalOk}>
            <Sparkles class="w-3.5 h-3.5" />
            Générer
          </button>
        </div>
        <span class="hint" class:hint--error={!intervalOk}>
          {#if !(file.duration_secs > 0)}
            Durée du fichier inconnue : génération impossible.
          {:else if !intervalOk}
            Intervalle invalide (minimum {MIN_GENERATE_MINUTES} min, {MAX_CHAPTERS} chapitres au plus).
          {:else}
            {previewCount} chapitre{previewCount > 1 ? "s" : ""} sur {formatTimecode(file.duration_secs)}.
          {/if}
        </span>
      </div>
    {/if}
  </div>

  <!-- ── Footer ── -->
  <div class="popover-footer">
    <button
      onclick={restore}
      class="footer-btn footer-btn--ghost footer-btn--left"
      disabled={!editable || !canRestore}
      title="Revenir aux chapitres du fichier source"
    >
      <RotateCcw class="w-3.5 h-3.5" />
      Rétablir
    </button>
    <button onclick={onclose} class="footer-btn footer-btn--ghost">Annuler</button>
    <button onclick={apply} disabled={!editable || !dirty} class="footer-btn footer-btn--primary">
      <CircleCheck class="w-3.5 h-3.5" />
      Appliquer
    </button>
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 9998;
    background: transparent;
  }

  .popover {
    position: fixed;
    z-index: 9999;
    width: 460px;
    max-width: 92vw;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.5);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    max-height: 80vh;
  }

  /* Header */
  .popover-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 6px 10px 6px 12px;
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
    background: var(--color-surface);
  }
  .header-left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .file-icon {
    width: var(--modal-icon-size);
    height: var(--modal-icon-size);
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 25%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  .header-title {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
  }
  .header-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-accent);
  }
  .header-name {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 320px;
  }
  .close-btn {
    width: var(--modal-close-size);
    height: var(--modal-close-size);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-xs);
    border: 1px solid transparent;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    flex-shrink: 0;
    transition:
      background calc(0.1s * var(--motion-scale, 1)),
      color calc(0.1s * var(--motion-scale, 1)),
      border-color calc(0.1s * var(--motion-scale, 1));
  }
  .close-btn:hover {
    background: var(--color-panel2);
    border-color: var(--color-border);
    color: var(--color-text);
  }

  /* Body */
  .popover-body {
    flex: 1;
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    overflow-y: auto;
    min-height: 0;
  }

  .notice {
    margin: 0;
    padding: 5px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .notice--warn {
    border-color: color-mix(in srgb, var(--color-warning, #e0a030) 40%, transparent);
    background: color-mix(in srgb, var(--color-warning, #e0a030) 10%, transparent);
    color: var(--color-text);
  }

  /* Liste */
  .chapter-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .chapter-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .chapter-index {
    width: 22px;
    flex-shrink: 0;
    text-align: right;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2, var(--color-subtext));
  }
  .chapter-time {
    width: 58px;
    flex-shrink: 0;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-variant-numeric: tabular-nums;
    color: var(--color-subtext);
  }
  .chapter-input {
    flex: 1;
    min-width: 0;
    padding: 3px 8px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-text);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    outline: none;
    box-sizing: border-box;
    transition:
      border-color calc(0.12s * var(--motion-scale, 1)),
      box-shadow calc(0.15s * var(--motion-scale, 1));
  }
  .chapter-input:focus {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-accent) 18%, transparent);
  }
  .chapter-input:disabled {
    opacity: 0.6;
  }
  .icon-btn {
    width: 24px;
    height: 24px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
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
  .icon-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-error, #e05050) 12%, transparent);
    border-color: color-mix(in srgb, var(--color-error, #e05050) 35%, transparent);
    color: var(--color-error, #e05050);
  }
  .icon-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  /* Génération */
  .section {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .field-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-subtext);
  }
  .empty-label {
    font-size: var(--fs-xs);
    font-style: italic;
    color: var(--color-subtext);
  }
  .generate-row {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .generate-text {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .num-input {
    width: 64px;
    padding: 3px 8px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-text);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    outline: none;
    box-sizing: border-box;
  }
  .num-input:focus {
    border-color: var(--color-accent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--color-accent) 18%, transparent);
  }
  .hint {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
  }
  .hint--error {
    color: var(--color-error, #e05050);
  }

  /* Footer */
  .popover-footer {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding: 6px 12px;
    border-top: 1px solid var(--color-border);
    flex-shrink: 0;
    background: var(--color-surface);
  }
  .footer-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 12px;
    border-radius: var(--radius-sm);
    border: 1px solid transparent;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    cursor: pointer;
    transition:
      background calc(0.12s * var(--motion-scale, 1)),
      border-color calc(0.12s * var(--motion-scale, 1)),
      color calc(0.12s * var(--motion-scale, 1)),
      opacity calc(0.12s * var(--motion-scale, 1));
  }
  .footer-btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
  .footer-btn--left {
    margin-right: auto;
  }
  .footer-btn--primary {
    background: var(--color-accent);
    border-color: var(--color-accent);
    color: var(--color-on-accent);
  }
  .footer-btn--primary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-accent) 85%, #000);
  }
  .footer-btn--ghost {
    background: transparent;
    border-color: var(--color-border);
    color: var(--color-subtext);
  }
  .footer-btn--ghost:hover:not(:disabled) {
    background: var(--color-surface);
    border-color: var(--color-subtext2);
    color: var(--color-text);
  }
</style>
