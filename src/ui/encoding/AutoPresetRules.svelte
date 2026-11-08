<script lang="ts">
  import { Button, Note, SettingGroup, Switch } from "#components/base";
  import { tick } from "svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2, X } from "@lucide/svelte";
  import {
    RESOLUTION_BUCKETS, RESOLUTION_LABELS, CODEC_BUCKETS, CODEC_LABELS,
    AUDIO_CODEC_BUCKETS, AUDIO_CODEC_LABELS, AUTO_RULE_KINDS, KIND_LABELS, KIND_HINTS,
    newAutoRuleId, codecBucket, audioCodecBucket, defaultValueFor, defaultAutoRules,
    shadowedBy, sameRules, moveRule,
    type AutoPresetRule, type AutoCondition, type AutoRuleKind,
  } from "#lib/stores/encoding/autoPreset";

  let rules = $derived(encoder.autoPresetRules);
  let presets = $derived(encoder.allEncodePresets());
  let isDefault = $derived(sameRules(rules, defaultAutoRules()));

  /* ── Édition d'une règle ─────────────────────────────────────────────── */

  function valueOptions(kind: AutoRuleKind): { value: string; label: string }[] {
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
  function patchCond(rule: AutoPresetRule, ci: number, change: Partial<AutoCondition>) {
    patch(rule.id, { conditions: rule.conditions.map((c, i) => (i === ci ? { ...c, ...change } : c)) });
  }
  function changeKind(rule: AutoPresetRule, ci: number, kind: AutoRuleKind) {
    if (kind === rule.conditions[ci].kind) return;
    patchCond(rule, ci, { kind, value: defaultValueFor(kind) });
  }

  /** Un critère n'est proposé qu'une fois par règle (sauf celui de la condition éditée). */
  function kindsFor(rule: AutoPresetRule, ci: number): AutoRuleKind[] {
    const used = new Set(rule.conditions.filter((_, i) => i !== ci).map((c) => c.kind));
    return AUTO_RULE_KINDS.filter((k) => !used.has(k));
  }
  const canAddCond = (rule: AutoPresetRule) => rule.conditions.length < AUTO_RULE_KINDS.length;

  function addCond(rule: AutoPresetRule) {
    const used = new Set(rule.conditions.map((c) => c.kind));
    const kind = AUTO_RULE_KINDS.find((k) => !used.has(k));
    if (!kind) return;
    patch(rule.id, { conditions: [...rule.conditions, { kind, value: defaultValueFor(kind) }] });
  }
  function removeCond(rule: AutoPresetRule, ci: number) {
    if (rule.conditions.length <= 1) return;
    patch(rule.id, { conditions: rule.conditions.filter((_, i) => i !== ci) });
  }

  /* ── Liste : ajout, suppression, ordre ───────────────────────────────── */

  function add() {
    const presetId = presets.find((p) => p.id === "quality")?.id ?? presets[0]?.id;
    if (!presetId) return;
    // Propose une résolution pas encore couverte, pour éviter un doublon d'emblée.
    const taken = new Set(
      rules.filter((r) => r.conditions.length === 1 && r.conditions[0].kind === "resolution").map((r) => r.conditions[0].value),
    );
    const value = RESOLUTION_BUCKETS.find((v) => !taken.has(v)) ?? "1080p";
    encoder.setAutoPresetRules([
      ...rules,
      { id: newAutoRuleId(), enabled: true, conditions: [{ kind: "resolution", value }], presetId },
    ]);
  }

  const remove = (id: string) => encoder.setAutoPresetRules(rules.filter((r) => r.id !== id));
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
  title="Règles selon la source"
  description="La première règle qui correspond à la source du fichier (résolution, codec) lui attribue son préréglage. Les règles sont lues de haut en bas : glissez-les ou utilisez les flèches pour changer leur priorité."
  padded
>
  {#if rules.length === 0}
    <p class="empty">Aucune règle. Cliquez sur « Ajouter une règle » pour attribuer un préréglage selon la résolution ou le codec.</p>
  {:else}
    <ol class="rules" aria-label="Règles, par ordre de priorité">
      {#each rules as rule, i (rule.id)}
        {@const missing = !presetExists(rule.presetId)}
        {@const shadow = shadowedBy(rules, i, presets)}
        <li
          class="rule"
          class:rule--off={!rule.enabled}
          class:rule--warn={missing || shadow >= 0}
          class:rule--over={dragOver === i && dragFrom !== i}
          class:rule--dragging={dragFrom === i}
          ondragover={(e) => { e.preventDefault(); dragOver = i; }}
          ondrop={() => onDrop(i)}
        >
          <div class="rule-main">
            <span class="lead">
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
              ><GripVertical size={14} /></span>
              <span class="rank" aria-hidden="true">{i + 1}</span>
              <Switch checked={rule.enabled} label="Activer la règle {i + 1}" onchange={(v) => patch(rule.id, { enabled: v })} />
            </span>

            <div class="body">
              <div class="conds">
                {#each rule.conditions as cond, ci (ci)}
                  <span class="cond">
                    <span class="word">{ci === 0 ? "Si" : "et"}</span>
                    <select
                      class="ctl-input ctl-input--sm sel"
                      value={cond.kind}
                      title={KIND_HINTS[cond.kind]}
                      onchange={(e) => changeKind(rule, ci, e.currentTarget.value as AutoRuleKind)}
                      aria-label="Critère"
                    >
                      {#each kindsFor(rule, ci) as k (k)}
                        <option value={k}>{KIND_LABELS[k]}</option>
                      {/each}
                    </select>
                    <select
                      class="ctl-input ctl-input--sm sel"
                      value={shownValue(cond)}
                      onchange={(e) => patchCond(rule, ci, { value: e.currentTarget.value })}
                      aria-label="Valeur"
                    >
                      {#if !knownValue(cond)}<option value={cond.value}>{cond.value}</option>{/if}
                      {#each valueOptions(cond.kind) as o (o.value)}
                        <option value={o.value}>{o.label}</option>
                      {/each}
                    </select>
                    {#if rule.conditions.length > 1}
                      <Button variant="ghost" size="sm" onclick={() => removeCond(rule, ci)}
                        aria-label="Retirer cette condition" title="Retirer la condition"><X size={12} /></Button>
                    {/if}
                  </span>
                {/each}
                {#if canAddCond(rule)}
                  <Button variant="ghost" size="sm" onclick={() => addCond(rule)} title="Exiger aussi un autre critère">
                    <Plus size={11} /> critère
                  </Button>
                {/if}
              </div>

              <div class="target">
                <span class="arrow" aria-hidden="true">→</span>
                <select
                  class="ctl-input ctl-input--sm sel sel--preset"
                  value={rule.presetId}
                  aria-invalid={missing || undefined}
                  onchange={(e) => patch(rule.id, { presetId: e.currentTarget.value })}
                  aria-label="Préréglage à attribuer"
                >
                  {#if missing}<option value={rule.presetId}>⚠ Préréglage introuvable</option>{/if}
                  {#each presets as p (p.id)}
                    <option value={p.id}>{p.label}</option>
                  {/each}
                </select>
              </div>
            </div>

            <span class="order-btns">
              <Button variant="ghost" size="sm" disabled={i === 0} data-up={rule.id}
                onclick={() => move(i, -1, rule.id, "data-up")}
                aria-label="Monter la règle {i + 1}" title="Monter (priorité plus haute)"><ArrowUp class="ico-sm" /></Button>
              <Button variant="ghost" size="sm" disabled={i === rules.length - 1} data-down={rule.id}
                onclick={() => move(i, 1, rule.id, "data-down")}
                aria-label="Descendre la règle {i + 1}" title="Descendre (priorité plus basse)"><ArrowDown class="ico-sm" /></Button>
            </span>
            <Button variant="ghost" size="sm" onclick={() => remove(rule.id)}
              aria-label="Supprimer la règle {i + 1}" title="Supprimer"><Trash2 size={13} /></Button>
          </div>

          {#if missing}
            <div class="rule-note"><Note tone="warn">Ce préréglage n'existe plus : la règle est ignorée.</Note></div>
          {:else if shadow >= 0}
            <div class="rule-note"><Note tone="warn">Jamais appliquée : la règle {shadow + 1} couvre déjà ces cas.</Note></div>
          {/if}
        </li>
      {/each}
    </ol>
  {/if}

  <div class="foot">
    <Button variant="primary" disabled={presets.length === 0} onclick={add}>
      <Plus size={12} /> Ajouter une règle
    </Button>
    {#if rules.length > 0}<span class="count">{rules.length} règle{rules.length > 1 ? "s" : ""}</span>{/if}

    {#if confirmReset}
      <span class="confirm" role="alert">
        Remplacer vos règles par celles par défaut ?
        <Button variant="danger" size="sm" onclick={doReset}>Remplacer</Button>
        <Button variant="secondary" size="sm" onclick={() => (confirmReset = false)}>Annuler</Button>
      </span>
    {:else if !isDefault}
      <Button variant="secondary" class="foot-reset" onclick={() => (confirmReset = true)}>Rétablir les règles par défaut</Button>
    {/if}
  </div>
</SettingGroup>

<style>
  .empty {
    margin: 0 0 var(--sp-4); padding: 14px 10px; text-align: center; font-size: var(--fs-xs); color: var(--color-subtext);
    border: 1px dashed var(--color-border2); border-radius: var(--r-ctl);
  }

  .rules { list-style: none; margin: 0 0 var(--sp-4); padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .rule {
    border: 1px solid var(--color-border); border-left-width: 3px; border-radius: var(--r-ctl);
    background: var(--color-field); transition: border-color calc(0.12s * var(--motion-scale, 1)) var(--ease), opacity calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .rule--off { opacity: 0.5; }
  .rule--warn { border-left-color: var(--color-warning); }
  .rule--over { border-color: var(--color-subtext); }
  .rule--dragging { opacity: 0.4; }
  .rule-main { display: flex; align-items: flex-start; gap: 8px; padding: 7px 8px; }
  .lead { display: inline-flex; align-items: center; gap: 6px; height: var(--ctl-h-sm); flex-shrink: 0; }
  .grip { display: inline-flex; cursor: grab; color: var(--color-subtext2); border-radius: var(--r-ctl); }
  .grip:hover { color: var(--color-text); }
  .order-btns { display: inline-flex; flex-shrink: 0; }
  .rank { width: 12px; text-align: center; font-size: var(--fs-xs); color: var(--color-subtext2); }

  .body { flex: 1 1 0; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
  .conds { flex: 1 1 100%; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; min-width: 0; }
  .cond { display: inline-flex; align-items: center; gap: 6px; }
  .word { min-width: 12px; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .target { display: flex; align-items: center; gap: 6px; flex: 1 1 170px; min-width: 0; }
  .arrow { color: var(--color-subtext2); font-size: var(--fs-sm); }
  .sel { min-width: 0; max-width: 100%; color-scheme: dark; text-overflow: ellipsis; }
  .sel--preset { flex: 1 1 0; }

  .rule-note { padding: 0 10px 7px 38px; }

  .foot { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
  .count { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .foot :global(.foot-reset) { margin-left: auto; }
  .confirm { margin-left: auto; display: inline-flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
