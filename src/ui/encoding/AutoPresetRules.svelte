<!--
  AutoPresetRules — tableau des règles d'attribution : une ligne par règle, une colonne par critère (Type, Résolution,
  Codec vidéo, Codec audio ; « Tous » = critère ignoré), puis le préréglage attribué. Lu de haut en bas : la première
  règle qui correspond gagne ; la ligne « Sinon » rappelle ce qui s'applique quand aucune ne correspond.
  `active` = false : mode « un seul préréglage » (les règles restent modifiables mais ne s'appliquent pas).
-->
<script lang="ts">
  import { Button, Note, Select, SettingGroup, Switch } from "#components/base";
  import { tick } from "svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2, TriangleAlert } from "@lucide/svelte";
  import {
    RESOLUTION_BUCKETS, RESOLUTION_LABELS, CODEC_BUCKETS, CODEC_LABELS,
    AUDIO_CODEC_BUCKETS, AUDIO_CODEC_LABELS, AUTO_RULE_KINDS, KIND_LABELS, KIND_HINTS, CONTENT_KIND_OPTIONS,
    newAutoRuleId, codecBucket, audioCodecBucket, defaultAutoRules,
    shadowedBy, sameRules, moveRule,
    type AutoPresetRule, type AutoCondition, type AutoRuleKind,
  } from "#lib/stores/encoding/autoPreset";

  let { active = true }: { active?: boolean } = $props();

  let rules = $derived(encoder.autoPresetRules);
  let presets = $derived(encoder.allEncodePresets());
  let isDefault = $derived(sameRules(rules, defaultAutoRules()));
  /** Ce qui s'applique quand aucune règle ne correspond : les réglages globaux (préréglage de la barre d'outils). */
  let fallbackLabel = $derived(presets.find((p) => p.id === encoder.activePresetId)?.label ?? "Personnalisé");

  /* ── Édition d'une règle ─────────────────────────────────────────────── */

  function valueOptions(kind: AutoRuleKind): readonly { value: string; label: string }[] {
    if (kind === "contentKind") return CONTENT_KIND_OPTIONS;
    if (kind === "resolution") return RESOLUTION_BUCKETS.map((v) => ({ value: v, label: RESOLUTION_LABELS[v] }));
    if (kind === "codec") return CODEC_BUCKETS.map((v) => ({ value: v, label: CODEC_LABELS[v] }));
    return AUDIO_CODEC_BUCKETS.map((v) => ({ value: v, label: AUDIO_CODEC_LABELS[v] }));
  }

  /** Valeur telle qu'affichée dans le menu (alias normalisés : « h265 » → « hevc »). */
  function shownValue(c: AutoCondition): string {
    if (c.kind === "codec") return codecBucket(c.value) ?? c.value;
    if (c.kind === "audioCodec") return audioCodecBucket(c.value) ?? c.value;
    return c.value;
  }
  // Une valeur inconnue du menu (ancienne config) reste affichable.
  const knownValue = (c: AutoCondition) => valueOptions(c.kind).some((o) => o.value === shownValue(c));

  function patch(id: string, change: Partial<AutoPresetRule>) {
    encoder.setAutoPresetRules(rules.map((r) => (r.id === id ? { ...r, ...change } : r)));
  }

  /* ── Une colonne par critère ─────────────────────────────────────────── */
  const ANY = "";
  const condOf = (rule: AutoPresetRule, kind: AutoRuleKind) => rule.conditions.find((c) => c.kind === kind) ?? null;
  /** Options d'une cellule : « Tous » (critère ignoré ; impossible pour le seul critère de la règle) + valeurs. */
  function cellOptions(rule: AutoPresetRule, kind: AutoRuleKind) {
    const c = condOf(rule, kind);
    const only = !!c && rule.conditions.length === 1;
    return [
      { value: ANY, label: "Tous", disabled: only, title: only ? "Une règle garde au moins un critère" : undefined },
      ...(c && !knownValue(c) ? [{ value: c.value, label: c.value }] : []),
      ...valueOptions(kind).map((o) => ({ value: o.value, label: o.label })),
    ];
  }
  function setCriterion(rule: AutoPresetRule, kind: AutoRuleKind, v: string | null) {
    const value = v ?? ANY;
    const c = condOf(rule, kind);
    if (value === ANY) {
      if (!c || rule.conditions.length <= 1) return;
      patch(rule.id, { conditions: rule.conditions.filter((x) => x.kind !== kind) });
    } else if (c) {
      patch(rule.id, { conditions: rule.conditions.map((x) => (x.kind === kind ? { ...x, value } : x)) });
    } else {
      patch(rule.id, { conditions: [...rule.conditions, { kind, value }] });
    }
  }


  /* ── Liste : ajout, suppression, ordre ───────────────────────────────── */

  /** Valeurs déjà prises par une règle à condition unique de ce critère (pour proposer autre chose). */
  const takenValues = (kind: AutoRuleKind) =>
    new Set(rules.filter((r) => r.conditions.length === 1 && r.conditions[0].kind === kind).map((r) => r.conditions[0].value));

  function add() {
    const presetId = presets.find((p) => p.id === "quality")?.id ?? presets[0]?.id;
    if (!presetId) return;
    // Propose d'abord un type de contenu pas encore couvert, sinon une résolution : pas de doublon d'emblée.
    const types = takenValues("contentKind");
    const type = CONTENT_KIND_OPTIONS.find((o) => !types.has(o.value))?.value;
    const res = takenValues("resolution");
    const cond: AutoCondition = type
      ? { kind: "contentKind", value: type }
      : { kind: "resolution", value: RESOLUTION_BUCKETS.find((v) => !res.has(v)) ?? "1080p" };
    encoder.setAutoPresetRules([...rules, { id: newAutoRuleId(), enabled: true, conditions: [cond], presetId }]);
  }

  function remove(id: string) {
    const i = rules.findIndex((r) => r.id === id);
    if (i < 0) return;
    const removed = rules[i];
    encoder.setAutoPresetRules(rules.filter((r) => r.id !== id));
    showUndo(`Règle ${i + 1} supprimée`, () => {
      const cur = encoder.autoPresetRules;
      if (cur.some((r) => r.id === id)) return;
      const next = [...cur];
      next.splice(Math.min(i, next.length), 0, removed);
      encoder.setAutoPresetRules(next);
    });
  }
  const reorder = (from: number, to: number) => encoder.setAutoPresetRules(moveRule(rules, from, to));

  let dragFrom = $state<number | null>(null);
  let dragOver = $state<number | null>(null);
  function onDrop(to: number) {
    if (dragFrom !== null) reorder(dragFrom, to);
    dragFrom = null;
    dragOver = null;
  }

  /** Déplace la règle d'un cran ; le focus reste sur le contrôle d'origine (`sel` : poignée ou bouton). */
  async function move(i: number, delta: -1 | 1, id: string, sel = "data-grip") {
    if (i + delta < 0 || i + delta >= rules.length) return;
    reorder(i, i + delta);
    await tick();
    document.querySelector<HTMLElement>(`[${sel}="${CSS.escape(id)}"]`)?.focus();
  }
  /** Clavier : ↑ / ↓ sur la poignée déplace la règle. */
  function onGripKey(e: KeyboardEvent, i: number, id: string) {
    const delta = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    if (!delta) return;
    e.preventDefault();
    void move(i, delta, id);
  }

  /* ── Réinitialisation (confirmée en deux temps) ──────────────────────── */

  let confirmReset = $state(false);
  function doReset() {
    encoder.resetAutoPresetRules();
    confirmReset = false;
  }

  const presetExists = (id: string) => presets.some((p) => p.id === id);
</script>

<SettingGroup
  fill
  title="Règles d'attribution"
  description="Lues de haut en bas : la première règle qui correspond au fichier lui donne son préréglage. « Tous » = critère ignoré. Glissez une ligne (ou utilisez les flèches) pour changer sa priorité."
>
  {#snippet toolbar()}
    <div class="foot">
      <Button variant="primary" size="sm" disabled={presets.length === 0} onclick={add}><Plus class="ico" aria-hidden="true" />Ajouter une règle</Button>
      {#if !active}<span class="inactive">Inactives : choisissez « Selon des règles » pour les appliquer.</span>{/if}
      {#if confirmReset}
        <span class="confirm" role="alert">
          Remplacer vos règles par celles par défaut ?
          <Button variant="danger" size="sm" onclick={doReset}>Remplacer</Button>
          <Button variant="secondary" size="sm" onclick={() => (confirmReset = false)}>Annuler</Button>
        </span>
      {:else if !isDefault}
        <Button variant="ghost" size="sm" class="foot-reset" onclick={() => (confirmReset = true)}>Rétablir les règles par défaut</Button>
      {/if}
    </div>
  {/snippet}

  <div class="rt" role="table" aria-label="Règles, par ordre de priorité">
    <div class="rt-row rt-head" role="row">
      <span role="columnheader" class="c-grip"><span class="sr-only">Ordre</span></span>
      <span role="columnheader" class="c-rank">#</span>
      <span role="columnheader">Active</span>
      {#each AUTO_RULE_KINDS as k (k)}<span role="columnheader" title={KIND_HINTS[k]}>{KIND_LABELS[k]}</span>{/each}
      <span role="columnheader">Préréglage attribué</span>
      <span role="columnheader" class="c-act"><span class="sr-only">Actions</span></span>
    </div>

    {#if rules.length === 0}
      <p class="empty">Aucune règle. Ajoutez-en une pour choisir un préréglage selon le type (film, série, animé…) ou la source (résolution, codec).</p>
    {/if}

    {#each rules as rule, i (rule.id)}
      {@const missing = !presetExists(rule.presetId)}
      {@const shadow = shadowedBy(rules, i, presets)}
      <div
        class="rt-row rule"
        role="row"
        tabindex="-1"
        class:rule--off={!rule.enabled}
        class:rule--warn={missing || shadow >= 0}
        class:rule--over={dragOver === i && dragFrom !== i}
        class:rule--dragging={dragFrom === i}
        ondragover={(e) => { e.preventDefault(); dragOver = i; }}
        ondrop={() => onDrop(i)}
      >
        <span role="cell" class="c-grip">
          <span
            class="grip"
            role="button"
            tabindex="0"
            data-grip={rule.id}
            aria-label="Réordonner la règle {i + 1} (glisser, ou flèches haut et bas)"
            title="Glisser pour réordonner"
            draggable="true"
            ondragstart={() => (dragFrom = i)}
            ondragend={() => { dragFrom = null; dragOver = null; }}
            onkeydown={(e) => onGripKey(e, i, rule.id)}
          ><GripVertical class="ico-sm" /></span>
        </span>
        <span role="cell" class="c-rank">{i + 1}</span>
        <span role="cell"><Switch checked={rule.enabled} label="Activer la règle {i + 1}" onchange={(v) => patch(rule.id, { enabled: v })} /></span>
        {#each AUTO_RULE_KINDS as k (k)}
          {@const c = condOf(rule, k)}
          <span role="cell" class="c-crit" class:c-crit--any={!c}>
            <Select
              size="sm"
              class="min-w-0 w-full"
              value={c ? shownValue(c) : ANY}
              onchange={(v) => setCriterion(rule, k, v)}
              aria-label="{KIND_LABELS[k]} — règle {i + 1}"
              options={cellOptions(rule, k)}
            />
          </span>
        {/each}
        <span role="cell" class="c-target">
          <Select
            size="sm"
            class="min-w-0 w-full"
            value={rule.presetId}
            invalid={missing}
            onchange={(v) => patch(rule.id, { presetId: v })}
            aria-label="Préréglage attribué par la règle {i + 1}"
            options={[
              ...(missing ? [{ value: rule.presetId, label: "⚠ Préréglage introuvable" }] : []),
              ...presets.map((p) => ({ value: p.id, label: p.label })),
            ]}
          />
        </span>
        <span role="cell" class="c-act">
          {#if missing || shadow >= 0}
            <span class="warn" title={missing ? "Ce préréglage n'existe plus : la règle est ignorée." : `Jamais appliquée : la règle ${shadow + 1} couvre déjà ces cas.`}>
              <TriangleAlert class="ico-sm" aria-hidden="true" />
              <span class="sr-only">{missing ? "Préréglage introuvable : règle ignorée." : `Jamais appliquée : la règle ${shadow + 1} couvre déjà ces cas.`}</span>
            </span>
          {/if}
          <Button variant="ghost" size="sm" disabled={i === 0} data-up={rule.id} onclick={() => move(i, -1, rule.id, "data-up")}
            aria-label="Monter la règle {i + 1}" title="Monter (priorité plus haute)"><ArrowUp class="ico-sm" /></Button>
          <Button variant="ghost" size="sm" disabled={i === rules.length - 1} data-down={rule.id} onclick={() => move(i, 1, rule.id, "data-down")}
            aria-label="Descendre la règle {i + 1}" title="Descendre (priorité plus basse)"><ArrowDown class="ico-sm" /></Button>
          <Button variant="ghost" size="sm" class="btn-del" onclick={() => remove(rule.id)} aria-label="Supprimer la règle {i + 1}" title="Supprimer"><Trash2 class="ico" /></Button>
        </span>
      </div>
    {/each}

    <!-- Repli : aucune règle ne correspond → réglages globaux (préréglage de la barre d'outils). -->
    <div class="rt-row rt-fallback" role="row" title="Préréglage choisi dans la barre d'outils (menu Préréglage)">
      <span role="cell" class="c-fallback-lbl">Sinon</span>
      <span role="cell" class="c-target">réglages actuels · <span class="fallback-name">{fallbackLabel}</span></span>
    </div>
  </div>
</SettingGroup>

<style>
  .empty {
    margin: 0 0 var(--sp-4); padding: var(--sp-5) var(--sp-4); text-align: center; font-size: var(--fs-xs); color: var(--color-subtext);
    border: 1px dashed var(--color-border2); border-radius: var(--r-ctl);
  }

  /* Tableau : poignée | # | active | 4 critères | préréglage | actions. */
  .rt { --rt-cols: 16px 1.5rem 3rem repeat(4, minmax(5.5rem, 1fr)) minmax(8rem, 1.4fr) auto; min-width: 0; }
  .rt-row { display: grid; grid-template-columns: var(--rt-cols); align-items: center; gap: var(--sp-3); min-height: 40px; padding: var(--sp-2) var(--sp-3); border-bottom: 1px solid var(--row-line); }
  .rt-head { position: sticky; top: 0; z-index: 1; min-height: 32px; background: var(--color-layer-0); font-size: var(--fs-xs); color: var(--color-subtext); }
  .rule { border-left: 3px solid transparent; transition: opacity calc(0.12s * var(--motion-scale, 1)) var(--ease); }
  .rule:hover { background: var(--row-hover); }
  .rule--off { opacity: 0.5; }
  .rule--warn { border-left-color: var(--color-warning); }
  .rule--over { box-shadow: var(--sh-row-bar); }
  .rule--dragging { opacity: 0.4; }
  .grip { display: inline-flex; cursor: grab; color: var(--color-subtext2); border-radius: var(--r-ctl); }
  .grip:hover { color: var(--color-text); }
  .c-rank { text-align: center; font-size: var(--fs-xs); color: var(--color-subtext2); font-variant-numeric: tabular-nums; }
  .c-crit--any :global(.select-value) { color: var(--color-subtext2); }
  /* Critère ignoré (« Tous ») : la liste ne montre son cadre qu'au survol de la règle, au focus ou ouverte ; seuls les
     critères réellement posés restent encadrés, la règle se lit d'un coup d'œil. */
  .rule:not(:hover) .c-crit--any :global(.select:not(:focus-visible):not(.select--open)) {
    background-color: transparent; border-color: transparent; box-shadow: none;
  }
  .rule:not(:hover) .c-crit--any :global(.select:not(:focus-visible):not(.select--open) .select-chevron) { visibility: hidden; }
  .c-act { display: inline-flex; align-items: center; justify-content: flex-end; }
  .warn { display: inline-flex; padding: 0 var(--sp-2); color: var(--color-warning); }
  .rt-fallback { border-bottom: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .c-fallback-lbl { grid-column: 1 / 8; text-align: right; color: var(--color-subtext2); }
  .rt-fallback .c-target { grid-column: 8 / -1; }
  .fallback-name { color: var(--color-text); }

  .foot { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-3) var(--sp-5); width: 100%; }
  .foot :global(.btn) { gap: var(--sp-2); }
  .inactive { font-size: var(--fs-xs); color: var(--color-subtext); }
  .foot :global(.foot-reset) { margin-left: auto; }
  .confirm { margin-left: auto; display: inline-flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2) var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
