<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import { ArrowUp, ArrowDown, Plus, Trash2, RotateCcw, WandSparkles, X } from "@lucide/svelte";
  import {
    RESOLUTION_BUCKETS, RESOLUTION_LABELS, CODEC_BUCKETS, CODEC_LABELS,
    AUDIO_CODEC_BUCKETS, AUDIO_CODEC_LABELS, AUTO_RULE_KINDS, KIND_LABELS,
    newAutoRuleId, codecBucket, audioCodecBucket, defaultValueFor,
    type AutoPresetRule, type AutoCondition, type AutoRuleKind,
  } from "$lib/stores/encoding/autoPreset";

  let enabled = $derived(encoder.autoPresetEnabled);
  let rules = $derived(encoder.autoPresetRules);
  let presets = $derived(encoder.allEncodePresets());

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

  /** Remplace la règle `id` par sa version modifiée. */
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

  function move(index: number, delta: -1 | 1) {
    const j = index + delta;
    if (j < 0 || j >= rules.length) return;
    const next = [...rules];
    [next[index], next[j]] = [next[j], next[index]];
    encoder.setAutoPresetRules(next);
  }

  function remove(id: string) {
    encoder.setAutoPresetRules(rules.filter((r) => r.id !== id));
  }

  function add() {
    const presetId = presets.find((p) => p.id === "quality")?.id ?? presets[0]?.id;
    if (!presetId) return;
    encoder.setAutoPresetRules([
      ...rules,
      { id: newAutoRuleId(), enabled: true, conditions: [{ kind: "resolution", value: "1080p" }], presetId },
    ]);
  }

  const presetExists = (id: string) => presets.some((p) => p.id === id);
</script>

<section class="auto" aria-labelledby="auto-preset-title">
  <div class="section-head">
    <h3 class="section-title" id="auto-preset-title">
      <WandSparkles size={12} aria-hidden="true" /> Règles automatiques
    </h3>
    {#if rules.length > 0 || !enabled}
      <button type="button" class="link-btn" onclick={() => encoder.resetAutoPresetRules()}>
        <RotateCcw size={12} /> Règles par défaut
      </button>
    {/if}
  </div>

  <p class="auto-desc">
    À l'ajout d'un fichier, la première règle dont toutes les conditions correspondent à la
    source lui attribue un préréglage (comme le choix manuel par clic droit). Un préréglage déjà choisi n'est jamais écrasé.
  </p>

  <button
    type="button"
    class="toggle-row {enabled ? 'toggle-row--on' : ''}"
    role="switch"
    aria-checked={enabled}
    onclick={() => encoder.setAutoPresetEnabled(!enabled)}
  >
    <span class="toggle-dot"></span>
    <span class="toggle-row-label">
      {enabled ? "Attribution automatique activée" : "Attribution automatique désactivée"}
    </span>
  </button>

  <div class="rules" class:rules--off={!enabled} aria-disabled={!enabled}>
    {#each rules as rule, i (rule.id)}
      {@const missing = !presetExists(rule.presetId)}
      <div class="rule" class:rule--disabled={!rule.enabled}>
        <input
          type="checkbox"
          class="rule-check"
          checked={rule.enabled}
          disabled={!enabled}
          onchange={(e) => patch(rule.id, { enabled: e.currentTarget.checked })}
          aria-label="Activer cette règle"
        />

        <div class="rule-body">
          <!-- Conditions reliées par ET -->
          {#each rule.conditions as cond, ci (ci)}
            <div class="cond">
              <span class="rule-word rule-word--lead">{ci === 0 ? "Si" : "ET"}</span>
              <select
                class="rule-select"
                value={cond.kind}
                disabled={!enabled}
                onchange={(e) => changeKind(rule, ci, e.currentTarget.value as AutoRuleKind)}
                aria-label="Critère"
              >
                {#each kindsFor(rule, ci) as k (k)}
                  <option value={k}>{KIND_LABELS[k]}</option>
                {/each}
              </select>
              <select
                class="rule-select"
                value={shownValue(cond)}
                disabled={!enabled}
                onchange={(e) => patchCond(rule, ci, { value: e.currentTarget.value })}
                aria-label="Valeur"
              >
                {#if !knownValue(cond)}<option value={cond.value}>{cond.value}</option>{/if}
                {#each valueOptions(cond.kind) as o (o.value)}
                  <option value={o.value}>{o.label}</option>
                {/each}
              </select>
              {#if rule.conditions.length > 1}
                <button type="button" class="icon-mini" disabled={!enabled} onclick={() => removeCond(rule, ci)} aria-label="Retirer cette condition" title="Retirer la condition">
                  <X size={12} />
                </button>
              {/if}
            </div>
          {/each}

          <div class="cond cond--then">
            {#if canAddCond(rule)}
              <button type="button" class="btn-cond" disabled={!enabled} onclick={() => addCond(rule)}>
                <Plus size={11} /> condition
              </button>
            {/if}
            <span class="rule-word">→</span>
            <select
              class="rule-select rule-select--preset"
              class:rule-select--missing={missing}
              value={rule.presetId}
              disabled={!enabled}
              onchange={(e) => patch(rule.id, { presetId: e.currentTarget.value })}
              aria-label="Préréglage à attribuer"
              title={missing ? "Ce préréglage n'existe plus : la règle est ignorée." : undefined}
            >
              {#if missing}<option value={rule.presetId}>⚠ introuvable</option>{/if}
              {#each presets as p (p.id)}
                <option value={p.id}>{p.label}</option>
              {/each}
            </select>
          </div>
        </div>

        <span class="rule-actions">
          <button type="button" class="icon-mini" disabled={!enabled || i === 0} onclick={() => move(i, -1)} aria-label="Monter (priorité plus haute)" title="Monter">
            <ArrowUp size={12} />
          </button>
          <button type="button" class="icon-mini" disabled={!enabled || i === rules.length - 1} onclick={() => move(i, 1)} aria-label="Descendre" title="Descendre">
            <ArrowDown size={12} />
          </button>
          <button type="button" class="icon-mini icon-mini--danger" disabled={!enabled} onclick={() => remove(rule.id)} aria-label="Supprimer la règle" title="Supprimer">
            <Trash2 size={12} />
          </button>
        </span>
      </div>
    {/each}

    {#if rules.length === 0}
      <p class="auto-empty">Aucune règle : les réglages globaux s'appliquent à tous les nouveaux fichiers.</p>
    {/if}

    <div class="auto-foot">
      <button type="button" class="btn-add" disabled={!enabled || presets.length === 0} onclick={add}>
        <Plus size={12} /> Ajouter une règle
      </button>
      <span class="auto-hint">Les règles sont testées dans l'ordre, de haut en bas.</span>
    </div>
  </div>
</section>

<style>
  .auto {
    margin: 0 0 24px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
  }
  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 6px 10px;
  }
  .section-title {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    color: var(--color-subtext);
  }
  .link-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: transparent;
    border: none;
    padding: 0;
    cursor: pointer;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .link-btn:hover { color: var(--color-text); }
  .auto-desc {
    margin: 0;
    font-size: var(--fs-xs);
    line-height: 1.55;
    color: var(--color-subtext2);
  }

  .toggle-row {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    align-self: flex-start;
    padding: 6px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    cursor: pointer;
    font-size: var(--fs-xs);
    transition: border-color 0.12s, background 0.12s;
  }
  .toggle-row:hover { border-color: var(--color-subtext2); }
  .toggle-row--on {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 8%, var(--color-surface));
    color: var(--color-accent);
  }
  .toggle-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--color-subtext2);
  }
  .toggle-row--on .toggle-dot { background: var(--color-accent); }

  .rules { display: flex; flex-direction: column; gap: 6px; }
  .rules--off { opacity: 0.5; }
  .rule {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 6px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
  }
  .rule--disabled { opacity: 0.55; }
  .rule-check { accent-color: var(--color-accent); cursor: pointer; margin-top: 6px; }
  .rule-body { display: flex; flex-direction: column; gap: 5px; flex: 1 1 0; min-width: 0; }
  .cond { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
  .cond--then { padding-top: 2px; }
  .rule-word--lead { min-width: 22px; font-weight: 600; }
  .btn-cond {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 2px 7px;
    border-radius: var(--radius-sm);
    border: 1px dashed var(--color-border);
    background: transparent;
    color: var(--color-subtext);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    cursor: pointer;
  }
  .btn-cond:hover:not(:disabled) { color: var(--color-accent); border-color: var(--color-accent); }
  .btn-cond:disabled { opacity: 0.4; cursor: not-allowed; }
  .rule-word {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .rule-select {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    padding: 3px 6px;
    min-width: 0;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-panel);
    color: var(--color-text);
    outline: none;
    cursor: pointer;
  }
  .rule-select:focus-visible { border-color: var(--color-accent); }
  .rule-select--preset { flex: 1 1 120px; }
  .rule-select--missing { border-color: var(--color-warning); color: var(--color-warning); }
  .rule-actions { display: inline-flex; gap: 2px; margin-left: auto; flex-shrink: 0; }
  .icon-mini {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
  }
  .icon-mini:hover:not(:disabled) { background: var(--color-border); color: var(--color-text); }
  .icon-mini--danger:hover:not(:disabled) { color: var(--color-danger); }
  .icon-mini:disabled, .rule-select:disabled, .rule-check:disabled { cursor: not-allowed; opacity: 0.4; }

  .auto-empty {
    margin: 0;
    padding: 8px;
    text-align: center;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .auto-foot { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
  .btn-add {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 4px 9px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: transparent;
    color: var(--color-subtext);
    font-size: var(--fs-xs);
    font-weight: 600;
    cursor: pointer;
  }
  .btn-add:hover:not(:disabled) { color: var(--color-text); border-color: var(--color-subtext2); }
  .btn-add:disabled { opacity: 0.4; cursor: not-allowed; }
  .auto-hint { font-size: var(--fs-2xs); color: var(--color-subtext2); }
</style>