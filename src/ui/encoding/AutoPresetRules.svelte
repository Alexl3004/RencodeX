<!--
  AutoPresetRules — liste unique des règles d'attribution : « Si Type = Série et Résolution = 1080p → Préréglage ».
  Lue de haut en bas, la première règle qui correspond gagne ; la ligne « Sinon » rappelle ce qui s'applique
  quand aucune ne correspond (les réglages actuels de la barre d'outils).
-->
<script lang="ts">
  import { Button, Note, Select, SettingGroup, Switch } from "#components/base";
  import { tick } from "svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2, X } from "@lucide/svelte";
  import {
    RESOLUTION_BUCKETS, RESOLUTION_LABELS, CODEC_BUCKETS, CODEC_LABELS,
    AUDIO_CODEC_BUCKETS, AUDIO_CODEC_LABELS, AUTO_RULE_KINDS, KIND_LABELS, KIND_HINTS, CONTENT_KIND_OPTIONS,
    newAutoRuleId, codecBucket, audioCodecBucket, defaultValueFor, defaultAutoRules,
    shadowedBy, sameRules, moveRule,
    type AutoPresetRule, type AutoCondition, type AutoRuleKind,
  } from "#lib/stores/encoding/autoPreset";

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
  title="Règles d'attribution"
  description="Lues de haut en bas : la première règle qui correspond au fichier lui donne son préréglage. Glissez une règle (ou utilisez les flèches) pour changer sa priorité."
  padded
>
  {#if rules.length === 0}
    <p class="empty">Aucune règle. Ajoutez-en une pour choisir un préréglage selon le type (film, série, animé…) ou la source (résolution, codec).</p>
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
              ><GripVertical class="ico-sm" /></span>
              <span class="rank" aria-hidden="true">{i + 1}</span>
              <Switch checked={rule.enabled} label="Activer la règle {i + 1}" onchange={(v) => patch(rule.id, { enabled: v })} />
            </span>

            <div class="body">
              <div class="conds">
                {#each rule.conditions as cond, ci (ci)}
                  <span class="cond">
                    <span class="word">{ci === 0 ? "Si" : "et"}</span>
                    <Select
                      size="sm"
                      class="min-w-0"
                      value={cond.kind}
                      title={KIND_HINTS[cond.kind]}
                      onchange={(v) => changeKind(rule, ci, v)}
                      aria-label="Critère"
                      options={kindsFor(rule, ci).map((k) => ({ value: k, label: KIND_LABELS[k] }))}
                    />
                    <Select
                      size="sm"
                      class="min-w-0"
                      value={shownValue(cond)}
                      onchange={(v) => patchCond(rule, ci, { value: v })}
                      aria-label="Valeur"
                      options={[
                        ...(knownValue(cond) ? [] : [{ value: cond.value, label: cond.value }]),
                        ...valueOptions(cond.kind).map((o) => ({ value: o.value, label: o.label })),
                      ]}
                    />
                    {#if rule.conditions.length > 1}
                      <Button variant="ghost" size="sm" onclick={() => removeCond(rule, ci)}
                        aria-label="Retirer cette condition" title="Retirer la condition"><X class="ico" /></Button>
                    {/if}
                  </span>
                {/each}
                {#if canAddCond(rule)}
                  <Button variant="ghost" size="sm" onclick={() => addCond(rule)} title="Exiger aussi un autre critère">
                    <Plus class="ico" /> critère
                  </Button>
                {/if}
              </div>

              <div class="target">
                <span class="arrow" aria-hidden="true">→</span>
                <Select
                  size="sm"
                  class="min-w-0 flex-1"
                  value={rule.presetId}
                  invalid={missing}
                  onchange={(v) => patch(rule.id, { presetId: v })}
                  aria-label="Préréglage à attribuer"
                  options={[
                    ...(missing ? [{ value: rule.presetId, label: "⚠ Préréglage introuvable" }] : []),
                    ...presets.map((p) => ({ value: p.id, label: p.label })),
                  ]}
                />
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
              aria-label="Supprimer la règle {i + 1}" title="Supprimer"><Trash2 class="ico" /></Button>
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

  <!-- Repli : aucune règle ne correspond → réglages globaux. Aligné sur le corps des règles, sans contrôle. -->
  <p class="fallback" title="Préréglage choisi dans la barre d'outils (menu Préréglage)">
    <span class="word">Sinon</span>
    <span class="arrow" aria-hidden="true">→</span>
    <span>réglages actuels · <span class="fallback-name">{fallbackLabel}</span></span>
  </p>

  <div class="foot">
    <Button variant="primary" disabled={presets.length === 0} onclick={add}>
      <Plus class="ico" /> Ajouter une règle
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

  .rule-note { padding: 0 10px 7px 38px; }

  /* « Sinon » : aligné sur « Si » des règles = liseré 3 px + marge 8 + (poignée 14 + 6 + rang 12 + 6 + interrupteur 36) + 8. */
  .fallback {
    display: flex; align-items: center; gap: 6px; margin: 0 0 var(--sp-4);
    padding: 0 8px 0 calc(3px + 8px + 74px + 8px);
    min-height: var(--ctl-h-sm); font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .fallback-name { color: var(--color-text); }

  .foot { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
  .count { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .foot :global(.foot-reset) { margin-left: auto; }
  .confirm { margin-left: auto; display: inline-flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
