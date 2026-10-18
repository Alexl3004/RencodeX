<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import { TAG_LABELS } from "$lib/stores/naming";
  import type { TagId } from "$lib/stores/types";
  import {
    ArrowUp,
    ArrowDown,
    GripVertical,
    RotateCcw,
    Info,
  } from "@lucide/svelte";

  let {
    tagOrder,
    disabledTags,
  }: {
    tagOrder: TagId[];
    disabledTags: Set<TagId>;
  } = $props();

  // Aperçu calculé ici (pas de prop) : il suit tagOrder / disabledTags /
  // team / format / template via les getters réactifs de `encoder`.
  // L'échantillon renseigne tous les champs pour que chaque déplacement ou
  // désactivation soit visible dans le nom.
  const SAMPLE_BASE = {
    path: "",
    filename: "",
    size_mb: 0,
    duration_secs: 0,
    fps: 0,
    audio_langs: [],
    sub_langs: [],
    streams: [],
    status: "ready",
    output_ext: ".mkv",
    sub_extract_status: "none",
    external_subs: [],
    output_name: "VOSTFR AAC",
  };
  const SAMPLE_CLEANED = {
    title: "Jujutsu Kaisen",
    year: "2023",
    season_episode: "S02E05",
    resolution: "1080P",
    source: "BluRay",
    provider: "NF",
    audio_tags: "VOSTFR",
    suggested: "",
    edition: "Director's Cut",
    hdr: "HDR10",
  };
  let preview = $derived.by(() => {
    // Lecture explicite pour que $derived se réévalue à chaque changement.
    void tagOrder;
    void disabledTags;
    try {
      return encoder.getDisplayName({
        ...SAMPLE_BASE,
        cleaned: SAMPLE_CLEANED,
      } as any);
    } catch {
      return "";
    }
  });

  let activeCount = $derived(tagOrder.length - disabledTags.size);
  let useTemplate = $derived(encoder.useTemplate);

  /** Position réelle dans le nom (les tags désactivés ne comptent pas). */
  function rankOf(i: number): number {
    return (
      i + 1 - localOrder.slice(0, i).filter((t) => disabledTags.has(t)).length
    );
  }

  // ── Drag & drop ─────────────────────────────────────────────────────────────

  let localOrder = $state<TagId[]>([]);
  let dragIndex = $state<number | null>(null);
  let dragOverIndex = $state<number | null>(null);
  let listEl = $state<HTMLElement | null>(null);

  $effect(() => {
    localOrder = [...tagOrder];
  });

  function getRowIndex(y: number): number | null {
    if (!listEl) return null;
    const rows = Array.from(listEl.children) as HTMLElement[];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (y >= r.top && y <= r.bottom) return i;
    }
    if (!rows.length) return null;
    if (y < rows[0].getBoundingClientRect().top) return 0;
    if (y > rows[rows.length - 1].getBoundingClientRect().bottom)
      return rows.length - 1;
    return null;
  }

  function onHandlePointerDown(e: PointerEvent, i: number) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragIndex = i;
    dragOverIndex = i;
  }

  function onHandlePointerMove(e: PointerEvent) {
    if (dragIndex === null) return;
    e.preventDefault();
    const over = getRowIndex(e.clientY);
    if (over !== null) dragOverIndex = over;
  }

  function onHandlePointerUp() {
    if (dragIndex === null) return;
    const toIndex = dragOverIndex ?? dragIndex;
    if (toIndex !== dragIndex) {
      const id = localOrder[dragIndex];
      const newOrder = [...localOrder];
      newOrder.splice(dragIndex, 1);
      newOrder.splice(toIndex, 0, id);
      localOrder = newOrder;
      const steps = toIndex - dragIndex;
      const dir = steps > 0 ? 1 : -1;
      for (let s = 0; s < Math.abs(steps); s++) encoder.moveTag(id, dir);
    }
    dragIndex = null;
    dragOverIndex = null;
  }
</script>

<div class="tab">
  <!-- ── En-tête ─────────────────────────────────────────────────────────── -->
  <header class="head">
    <div class="head-left">
      <div class="head-accent"></div>
      <div class="head-text">
        <h2>Ordre des tags</h2>
        <p>
          Glissez les tags pour réorganiser leur ordre dans le nom de fichier.
          Désactivez ceux que vous ne souhaitez pas inclure.
        </p>
      </div>
    </div>
    <button
      type="button"
      class="btn btn--ghost"
      onclick={() => encoder.resetTagOrder()}
      title="Remettre l'ordre par défaut"
    >
      <RotateCcw class="ico" /> Valeurs par défaut
    </button>
  </header>

  {#if useTemplate}
    <div class="callout" role="note">
      <Info class="ico" />
      <span>
        Le mode template est actif : l'ordre et l'activation des tags sont
        ignorés. Modifiez le nom via l'onglet « Template ».
      </span>
    </div>
  {/if}

  <!-- ── Aperçu ──────────────────────────────────────────────────────────── -->
  <section class="card" class:card--muted={useTemplate}>
    <div class="card-title">Aperçu en direct</div>
    <div class="pv-name">{preview || "—"}</div>
  </section>

  <!-- ── Liste ───────────────────────────────────────────────────────────── -->
  <section class="card" class:card--muted={useTemplate}>
    <div class="card-head">
      <div class="card-title">
        Tags
        <span class="count">{activeCount} / {tagOrder.length} actifs</span>
      </div>
    </div>

    <ol
      class="rules"
      bind:this={listEl}
      onpointermove={onHandlePointerMove}
      onpointerup={onHandlePointerUp}
      onpointercancel={onHandlePointerUp}
    >
      {#each localOrder as id, i (id)}
        {@const disabled = disabledTags.has(id)}
        <li
          class="rule"
          class:rule--off={disabled}
          class:rule--dragging={dragIndex === i}
          class:rule--over={dragOverIndex === i &&
            dragIndex !== null &&
            dragIndex !== i}
        >
          <div class="rule-main">
            <button
              type="button"
              class="grip"
              aria-label="Déplacer {TAG_LABELS[id]}"
              onpointerdown={(e) => onHandlePointerDown(e, i)}
            >
              <GripVertical class="ico" />
            </button>

            <span class="rank">{disabled ? "—" : rankOf(i)}</span>

            <button
              type="button"
              class="switch"
              class:switch--on={!disabled}
              onclick={() => encoder.toggleTag(id)}
              aria-pressed={!disabled}
              aria-label={disabled
                ? `Activer ${TAG_LABELS[id]}`
                : `Désactiver ${TAG_LABELS[id]}`}
            >
              <span class="switch-knob"></span>
            </button>

            <span class="tag-label">
              {TAG_LABELS[id]}
              {#if id === "team" && !encoder.team}
                <span class="chip">vide</span>
              {/if}
            </span>

            <div class="tag-actions">
              <button
                type="button"
                class="icon"
                disabled={i === 0}
                onclick={() => encoder.moveTag(id, -1)}
                aria-label="Monter"
              >
                <ArrowUp class="ico-sm" />
              </button>
              <button
                type="button"
                class="icon"
                disabled={i === localOrder.length - 1}
                onclick={() => encoder.moveTag(id, 1)}
                aria-label="Descendre"
              >
                <ArrowDown class="ico-sm" />
              </button>
            </div>
          </div>
        </li>
      {/each}
    </ol>

    <p class="hint">
      Les tags vides (ex : team non définie) sont ignorés même s'ils sont
      activés.
    </p>
  </section>
</div>

<style>
  .tab {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 20px 22px 28px;
    color: var(--color-text);
  }

  /* ── En-tête ───────────────────────────────────────────────────────────── */
  .head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
  }
  .head-left {
    display: flex;
    gap: 10px;
    min-width: 0;
  }
  .head-accent {
    width: 3px;
    border-radius: 2px;
    background: var(--color-accent);
    flex-shrink: 0;
  }
  h2 {
    margin: 0 0 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
  }
  .head-text p,
  .hint {
    margin: 0;
    font-size: var(--fs-xs);
    line-height: 1.55;
    color: var(--color-subtext);
    max-width: 64ch;
  }
  .hint {
    opacity: 0.85;
  }

  /* ── Cartes ────────────────────────────────────────────────────────────── */
  .card {
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    transition: opacity calc(0.15s * var(--motion-scale, 1));
  }
  .card--muted {
    opacity: 0.55;
  }
  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .card-title {
    display: flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-subtext);
  }
  .count {
    font-size: var(--fs-2xs);
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--color-panel2);
    color: var(--color-subtext);
    border: 1px solid var(--color-border);
    font-weight: 400;
  }

  .callout {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 10px 12px;
    border-radius: var(--radius-sm);
    border: 1px solid
      color-mix(in srgb, var(--color-warning) 45%, var(--color-border));
    background: color-mix(in srgb, var(--color-warning) 8%, var(--color-panel));
    font-size: var(--fs-xs);
    line-height: 1.55;
    color: var(--color-text);
  }

  /* ── Boutons ───────────────────────────────────────────────────────────── */
  .btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    letter-spacing: 0.04em;
    padding: 6px 11px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-text);
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
    transition: all calc(0.12s * var(--motion-scale, 1));
  }
  .btn:hover:not(:disabled) {
    border-color: var(--color-subtext);
  }
  .btn--ghost {
    background: transparent;
    color: var(--color-subtext);
  }

  .icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--radius-xs);
    color: var(--color-subtext);
    cursor: pointer;
    transition: all calc(0.1s * var(--motion-scale, 1));
  }
  .icon:hover:not(:disabled) {
    background: var(--color-panel2);
    border-color: var(--color-border);
    color: var(--color-text);
  }
  .icon:disabled {
    opacity: 0.25;
    cursor: default;
  }
  :global(.ico) {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
  }
  :global(.ico-sm) {
    width: 12px;
    height: 12px;
    flex-shrink: 0;
  }

  /* ── Aperçu ────────────────────────────────────────────────────────────── */
  .pv-name {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    line-height: 1.5;
    word-break: break-all;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
  }

  /* ── Lignes ────────────────────────────────────────────────────────────── */
  .rules {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
    user-select: none;
    touch-action: none;
  }
  .rule {
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    transition:
      border-color calc(0.12s * var(--motion-scale, 1)),
      opacity calc(0.12s * var(--motion-scale, 1)),
      box-shadow calc(0.12s * var(--motion-scale, 1));
  }
  .rule:hover {
    border-color: var(--color-subtext);
  }
  .rule--off {
    opacity: 0.5;
  }
  .rule--dragging {
    opacity: 0.4;
  }
  .rule--over {
    border-color: var(--color-accent);
    box-shadow: 0 -2px 0 0 var(--color-accent);
  }
  .rule-main {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 10px;
  }
  .grip {
    display: inline-flex;
    padding: 0;
    border: none;
    background: transparent;
    cursor: grab;
    touch-action: none;
    color: var(--color-subtext);
    opacity: 0.5;
  }
  .grip:hover {
    opacity: 1;
  }
  .grip:active {
    cursor: grabbing;
  }
  .rank {
    width: 18px;
    text-align: center;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    color: var(--color-subtext);
    opacity: 0.6;
  }

  .switch {
    position: relative;
    width: 28px;
    height: 16px;
    flex-shrink: 0;
    padding: 0;
    cursor: pointer;
    border-radius: 999px;
    border: 1px solid var(--color-border);
    background: var(--color-panel2);
    transition:
      background calc(0.15s * var(--motion-scale, 1)),
      border-color calc(0.15s * var(--motion-scale, 1));
  }
  .switch-knob {
    position: absolute;
    top: 1px;
    left: 1px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--color-subtext);
    transition:
      transform calc(0.15s * var(--motion-scale, 1)),
      background calc(0.15s * var(--motion-scale, 1));
  }
  .switch--on {
    background: var(--color-accent);
    border-color: var(--color-accent);
  }
  .switch--on .switch-knob {
    transform: translateX(12px);
    background: var(--color-on-accent);
  }
  .switch:focus-visible,
  .grip:focus-visible,
  .icon:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px
      color-mix(in srgb, var(--color-accent) 30%, transparent);
  }

  .tag-label {
    flex: 1 1 auto;
    min-width: 0;
    font-size: var(--fs-sm);
    color: var(--color-text);
  }
  .chip {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
    background: var(--color-panel2);
    border: 1px solid var(--color-border);
    border-radius: var(--r-ctl);
    padding: 1px 7px;
    margin-left: 6px;
  }
  .tag-actions {
    display: flex;
    gap: 2px;
    align-items: center;
    flex-shrink: 0;
  }
</style>
