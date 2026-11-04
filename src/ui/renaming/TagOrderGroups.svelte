<script lang="ts">
  import { Badge, Button, Note, SettingGroup, SettingRow, Switch } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { TAG_LABELS } from "#lib/stores/naming";
  import type { TagId } from "#lib/stores/types";
  import {
    ArrowUp,
    ArrowDown,
    GripVertical,
    RotateCcw,
  } from "@lucide/svelte";

  // Pas de props : l'ordre et l'activation des tags viennent du store. Ces réglages (`tagOrder`,
  // `disabledTags`) restent la source de vérité du nommage tant que « Utiliser le template » est coupé.
  let tagOrder = $derived(encoder.tagOrder);
  let disabledTags = $derived(encoder.disabledTags);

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

{#if useTemplate}
  <Note tone="warn">
    Le template est actif : l'ordre et l'activation des tags sont ignorés. Désactivez « Utiliser le template » pour les appliquer.
  </Note>
{/if}

<SettingGroup title="Aperçu du mode tags" description="Nom généré par l'ordre des tags ci-dessous." class={useTemplate ? "opacity-50" : ""} padded>
  <div class="pv-name font-mono">{preview || "—"}</div>
</SettingGroup>

<SettingGroup
  title="Ordre des tags"
  description="Glissez les tags pour réorganiser leur ordre dans le nom de fichier ; désactivez ceux que vous ne souhaitez pas inclure. {activeCount} / {tagOrder.length} actifs. Les tags vides (ex : team non définie) sont ignorés même s'ils sont activés."
  class={useTemplate ? "opacity-50" : ""}
>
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
        class:rule--over={dragOverIndex === i && dragIndex !== null && dragIndex !== i}
      >
        <button
          type="button"
          class="grip"
          aria-label="Déplacer {TAG_LABELS[id]}"
          onpointerdown={(e) => onHandlePointerDown(e, i)}
        >
          <GripVertical class="ico" />
        </button>

        <span class="rank">{disabled ? "—" : rankOf(i)}</span>

        <Switch
          checked={!disabled}
          onchange={() => encoder.toggleTag(id)}
          label={disabled ? `Activer ${TAG_LABELS[id]}` : `Désactiver ${TAG_LABELS[id]}`}
        />

        <span class="tag-label">
          {TAG_LABELS[id]}
          {#if id === "team" && !encoder.team}
            <Badge tone="muted">vide</Badge>
          {/if}
        </span>

        <div class="tag-actions">
          <Button
            variant="ghost"
            size="sm"
            disabled={i === 0}
            onclick={() => encoder.moveTag(id, -1)}
            aria-label="Monter"
          >
            <ArrowUp class="ico-sm" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={i === localOrder.length - 1}
            onclick={() => encoder.moveTag(id, 1)}
            aria-label="Descendre"
          >
            <ArrowDown class="ico-sm" />
          </Button>
        </div>
      </li>
    {/each}
  </ol>
</SettingGroup>

<SettingGroup title="Réinitialisation">
  <SettingRow title="Valeurs par défaut" description="Remet l'ordre et l'activation des tags à leur état d'origine.">
    <Button onclick={() => encoder.resetTagOrder()}><RotateCcw class="ico" /> Réinitialiser</Button>
  </SettingRow>
</SettingGroup>


<style>
  .pv-name {
    font-size: var(--fs-sm);
    line-height: 1.5;
    word-break: break-all;
    padding: var(--sp-4) var(--sp-5);
    border-radius: var(--r-ctl);
    background: var(--color-field);
    border: 1px solid var(--color-border2);
  }

  /* ── Liste ordonnable ──────────────────────────────────────────────────── */
  .rules {
    list-style: none;
    margin: 0;
    padding: 0;
    user-select: none;
    touch-action: none;
  }
  .rule {
    display: flex;
    align-items: center;
    gap: var(--sp-5);
    min-height: 44px;
    padding: var(--sp-3) var(--sp-6);
    transition: opacity calc(0.12s * var(--motion-scale, 1)) var(--ease), background calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .rule + .rule { border-top: 1px solid var(--color-border); }
  .rule:hover { background: var(--color-layer-1); }
  .rule--off .tag-label { color: var(--color-subtext); }
  .rule--dragging { opacity: 0.4; }
  .rule--over { box-shadow: inset 0 2px 0 0 var(--color-border2); }

  .grip {
    display: inline-flex;
    padding: 0;
    border: none;
    background: transparent;
    cursor: grab;
    touch-action: none;
    color: var(--color-subtext);
    opacity: 0.6;
  }
  .grip:hover { opacity: 1; }
  .grip:active { cursor: grabbing; }
  .rank {
    width: 18px;
    text-align: center;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
  }
  .tag-label {
    flex: 1 1 auto;
    min-width: 0;
    display: inline-flex;
    align-items: center;
    gap: var(--sp-3);
    font-size: var(--fs-md);
    color: var(--color-text);
  }
  .tag-actions { display: flex; gap: var(--sp-1); align-items: center; flex-shrink: 0; }
</style>
