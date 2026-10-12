<script lang="ts">
  import { tick } from "svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { Clapperboard, GripVertical, Plus, RotateCcw, Trash2, TriangleAlert, WandSparkles, X } from "@lucide/svelte";
  import {
    RESOLUTION_BUCKETS, RESOLUTION_LABELS, CODEC_BUCKETS, CODEC_LABELS,
    AUDIO_CODEC_BUCKETS, AUDIO_CODEC_LABELS, AUTO_RULE_KINDS, KIND_LABELS, KIND_HINTS,
    CONTENT_KIND_BUCKETS, CONTENT_KIND_LABELS,
    newAutoRuleId, codecBucket, audioCodecBucket, defaultValueFor, defaultAutoRules,
    shadowedBy, sameRules, moveRule,
    type AutoPresetRule, type AutoCondition, type AutoRuleKind,
  } from "$lib/stores/encoding/autoPreset";

  let enabled = $derived(encoder.autoPresetEnabled);
  let rules = $derived(encoder.autoPresetRules);
  let presets = $derived(encoder.allEncodePresets());
  let isDefault = $derived(sameRules(rules, defaultAutoRules()));

  /* ── Édition d'une règle ─────────────────────────────────────────────── */

  function valueOptions(kind: AutoRuleKind): { value: string; label: string }[] {
    if (kind === "contentKind") return CONTENT_KIND_BUCKETS.map((v) => ({ value: v, label: CONTENT_KIND_LABELS[v] }));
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

  /**
   * Profil par type de contenu : ajoute en TÊTE une règle « Si type = … → préréglage », pour un type
   * pas encore couvert. En tête car une règle plus bas (ex. « 1080p → Haute qualité ») la masquerait
   * pour la plupart des fichiers ; on peut toujours la glisser ailleurs ou y ajouter un critère.
   */
  const kindsCovered = $derived(
    new Set(rules.filter((r) => r.conditions.length === 1 && r.conditions[0].kind === "contentKind").map((r) => r.conditions[0].value)),
  );
  const canAddKindProfile = $derived(CONTENT_KIND_BUCKETS.some((k) => !kindsCovered.has(k)));
  function addKindProfile() {
    const presetId = presets.find((p) => p.id === "quality")?.id ?? presets[0]?.id;
    const value = CONTENT_KIND_BUCKETS.find((k) => !kindsCovered.has(k));
    if (!presetId || !value) return;
    encoder.setAutoPresetRules([
      { id: newAutoRuleId(), enabled: true, conditions: [{ kind: "contentKind", value }], presetId },
      ...rules,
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

  /** Clavier : ↑ / ↓ sur la poignée déplace la règle ; le focus la suit. */
  async function onGripKey(e: KeyboardEvent, i: number, id: string) {
    const delta = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    if (!delta || i + delta < 0 || i + delta >= rules.length) return;
    e.preventDefault();
    reorder(i, i + delta);
    await tick();
    document.querySelector<HTMLElement>(`[data-grip="${CSS.escape(id)}"]`)?.focus();
  }

  /* ── Réinitialisation (confirmée en deux temps) ──────────────────────── */

  let confirmReset = $state(false);
  function doReset() {
    encoder.resetAutoPresetRules();
    confirmReset = false;
  }

  const presetExists = (id: string) => presets.some((p) => p.id === id);
</script>

<section class="auto" aria-labelledby="auto-preset-title">
  <div class="head">
    <h3 class="section-title" id="auto-preset-title">
      Règles automatiques
      {#if rules.length > 0}<span class="count">{rules.length}</span>{/if}
    </h3>

    <button
      type="button"
      class="master {enabled ? 'master--on' : ''}"
      role="switch"
      aria-checked={enabled}
      aria-label="Attribution automatique des préréglages"
      onclick={() => encoder.setAutoPresetEnabled(!enabled)}
    >
      <span class="master-label">{enabled ? "Activée" : "Désactivée"}</span>
      <span class="pill"><span class="pill-thumb"></span></span>
    </button>
  </div>

  <p class="hint">
    À l'ajout d'un fichier, la première règle qui correspond à sa source lui attribue un préréglage.
    Les règles sont lues de haut en bas ; un préréglage déjà choisi manuellement n'est jamais remplacé.
    Le type de contenu (film, série, animé) est détecté automatiquement ; en cas d'erreur, il se corrige par
    clic droit sur le fichier › Type de contenu, et les règles sont alors rejouées.
  </p>

  {#if !enabled}
    <p class="notice" role="status">
      Attribution désactivée : les règles sont conservées mais ne s'appliquent pas.
    </p>
  {/if}

  {#if rules.length === 0}
    <p class="empty">Aucune règle : les réglages d'encodage globaux s'appliquent à tous les nouveaux fichiers.</p>
  {:else}
    <ol class="rules" class:rules--off={!enabled} aria-label="Règles, par ordre de priorité">
      {#each rules as rule, i (rule.id)}
        {@const missing = !presetExists(rule.presetId)}
        {@const shadow = shadowedBy(rules, i, presets)}
        <li
          class="rule {!rule.enabled ? 'rule--off' : ''} {missing || shadow >= 0 ? 'rule--warn' : ''} {dragOver === i && dragFrom !== i ? 'rule--over' : ''} {dragFrom === i ? 'rule--dragging' : ''}"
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
              <button
                type="button"
                role="switch"
                aria-checked={rule.enabled}
                aria-label="Activer la règle {i + 1}"
                class="mini-switch {rule.enabled ? 'mini-switch--on' : ''}"
                onclick={() => patch(rule.id, { enabled: !rule.enabled })}
              ><span class="mini-knob"></span></button>
            </span>

            <div class="body">
              <div class="conds">
                {#each rule.conditions as cond, ci (ci)}
                  <span class="cond">
                    <span class="word">{ci === 0 ? "Si" : "et"}</span>
                    <span class="pair">
                      <select
                        class="sel sel--kind"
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
                        class="sel sel--value"
                        value={shownValue(cond)}
                        onchange={(e) => patchCond(rule, ci, { value: e.currentTarget.value })}
                        aria-label="Valeur"
                      >
                        {#if !knownValue(cond)}<option value={cond.value}>{cond.value}</option>{/if}
                        {#each valueOptions(cond.kind) as o (o.value)}
                          <option value={o.value}>{o.label}</option>
                        {/each}
                      </select>
                    </span>
                    {#if rule.conditions.length > 1}
                      <button type="button" class="icon-btn icon-btn--sm" onclick={() => removeCond(rule, ci)}
                        aria-label="Retirer cette condition" title="Retirer la condition"><X size={12} /></button>
                    {/if}
                  </span>
                {/each}
                {#if canAddCond(rule)}
                  <button type="button" class="add-cond" onclick={() => addCond(rule)}
                    title="Exiger aussi un autre critère">
                    <Plus size={11} /> critère
                  </button>
                {/if}
              </div>

              <div class="target">
                <span class="arrow" aria-hidden="true">→</span>
                <select
                  class="sel sel--preset {missing ? 'sel--missing' : ''}"
                  value={rule.presetId}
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

            <button type="button" class="icon-btn" onclick={() => remove(rule.id)}
              aria-label="Supprimer la règle {i + 1}" title="Supprimer"><Trash2 size={13} /></button>
          </div>

          {#if missing}
            <p class="note"><TriangleAlert size={11} aria-hidden="true" /> Ce préréglage n'existe plus : la règle est ignorée.</p>
          {:else if shadow >= 0}
            <p class="note"><TriangleAlert size={11} aria-hidden="true" /> Jamais appliquée : la règle {shadow + 1} couvre déjà ces cas.</p>
          {/if}
        </li>
      {/each}
    </ol>
  {/if}

  <div class="foot">
    <div class="foot-add">
      <button type="button" class="btn btn--accent" disabled={presets.length === 0} onclick={add}>
        <Plus size={12} /> Ajouter une règle
      </button>
      <button
        type="button"
        class="btn"
        disabled={presets.length === 0 || !canAddKindProfile}
        onclick={addKindProfile}
        title="Un préréglage différent pour les films, les séries ou les animés (placé en tête de liste)"
      >
        <Clapperboard size={12} /> Profil par type de contenu
      </button>
    </div>

    {#if confirmReset}
      <span class="confirm" role="alert">
        Remplacer vos règles par celles par défaut ?
        <button type="button" class="link-btn link-btn--danger" onclick={doReset}>Remplacer</button>
        <button type="button" class="link-btn" onclick={() => (confirmReset = false)}>Annuler</button>
      </span>
    {:else if !isDefault}
      <button type="button" class="link-btn" onclick={() => (confirmReset = true)}>
        <RotateCcw size={12} /> Rétablir les règles par défaut
      </button>
    {/if}
  </div>
</section>

<style>
  .auto { margin: 0 0 24px; display: flex; flex-direction: column; gap: 10px; min-width: 0; }

  /* En-tête */
  .head { display: flex; align-items: center; justify-content: space-between; gap: 6px 10px; flex-wrap: wrap; }
  .section-title {
    display: flex; align-items: center; gap: 6px; margin: 0;
    font-family: var(--font-mono), monospace; font-size: var(--fs-xs); font-weight: 500; color: var(--color-subtext);
  }
  .count {
    font-size: var(--fs-2xs); padding: 1px 6px; border-radius: 999px;
    background: var(--color-panel); border: 1px solid var(--color-border);
  }
  .hint { margin: 0; font-size: var(--fs-xs); line-height: 1.55; color: var(--color-subtext2); }
  .notice {
    margin: 0; padding: 6px 10px; font-size: var(--fs-xs); color: var(--color-subtext);
    border-left: 3px solid var(--color-subtext2); border-radius: var(--radius-sm); background: var(--color-surface);
  }
  .empty {
    margin: 0; padding: 14px 10px; text-align: center; font-size: var(--fs-xs); color: var(--color-subtext);
    border: 1px dashed var(--color-border); border-radius: var(--radius-sm);
  }

  /* Interrupteur principal */
  .master {
    display: inline-flex; align-items: center; gap: 8px; padding: 3px 4px 3px 10px;
    border: 1px solid var(--color-border); border-radius: 999px; background: var(--color-surface);
    color: var(--color-subtext); cursor: pointer; font-size: var(--fs-xs); font-weight: 500;
    transition: border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1));
  }
  .master:hover { border-color: var(--color-subtext2); }
  .master--on {
    border-color: color-mix(in srgb, var(--color-accent) 45%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 6%, var(--color-surface));
    color: var(--color-accent);
  }
  .pill { position: relative; width: 28px; height: 16px; border-radius: 999px; background: var(--color-border); transition: background calc(0.18s * var(--motion-scale, 1)); }
  .master--on .pill { background: var(--color-accent); }
  .pill-thumb {
    position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%;
    background: white; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25); transition: transform calc(0.18s * var(--motion-scale, 1));
  }
  .master--on .pill-thumb { transform: translateX(12px); }

  /* Règles */
  .rules { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; transition: opacity calc(0.12s * var(--motion-scale, 1)); }
  .rules--off { opacity: 0.55; }
  .rule {
    border: 1px solid var(--color-border); border-left-width: 3px; border-radius: var(--radius-sm);
    background: var(--color-surface); transition: border-color calc(0.12s * var(--motion-scale, 1)), opacity calc(0.12s * var(--motion-scale, 1));
  }
  .rule--off { opacity: 0.5; }
  .rule--warn { border-left-color: var(--color-warning, #d29922); }
  .rule--over { border-color: var(--color-accent); }
  .rule--dragging { opacity: 0.4; }
  .rule-main { display: flex; align-items: flex-start; gap: 8px; padding: 7px 8px; }
  .lead { display: inline-flex; align-items: center; gap: 6px; height: 26px; flex-shrink: 0; }
  .grip { display: inline-flex; cursor: grab; color: var(--color-subtext2); border-radius: var(--radius-xs); }
  .grip:hover { color: var(--color-text); }
  .grip:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
  .rank { width: 12px; text-align: center; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .mini-switch {
    position: relative; width: 24px; height: 14px; border-radius: 999px; border: none; padding: 0;
    background: var(--color-border); cursor: pointer; flex-shrink: 0; transition: background calc(0.18s * var(--motion-scale, 1));
  }
  .mini-switch--on { background: var(--color-accent); }
  .mini-knob { position: absolute; top: 2px; left: 2px; width: 10px; height: 10px; border-radius: 50%; background: white; transition: transform calc(0.18s * var(--motion-scale, 1)); }
  .mini-switch--on .mini-knob { transform: translateX(10px); }

  /* Corps : conditions puis cible */
  .body { flex: 1 1 0; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
  .conds { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; min-width: 0; }
  .cond { display: inline-flex; align-items: center; gap: 6px; }
  .word { min-width: 12px; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .pair {
    display: inline-flex; align-items: stretch; min-width: 0; overflow: hidden;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-panel);
  }
  .pair:focus-within { border-color: var(--color-accent); }
  .target { display: flex; align-items: center; gap: 6px; flex: 1 1 170px; min-width: 0; }
  .arrow { color: var(--color-subtext2); font-size: var(--fs-sm); }

  /* Menus : flèche dessinée en CSS et liste déroulante qui suit le thème (même modèle que PresetCompare). */
  .sel {
    padding: 4px 24px 4px 8px; min-width: 0; max-width: 100%;
    font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); color: var(--color-text);
    background-color: transparent;
    background-image:
      linear-gradient(45deg, transparent 50%, var(--color-subtext) 50%),
      linear-gradient(135deg, var(--color-subtext) 50%, transparent 50%);
    background-position: calc(100% - 12px) 50%, calc(100% - 7px) 50%;
    background-size: 5px 5px, 5px 5px;
    background-repeat: no-repeat;
    border: none; outline: none; cursor: pointer;
    appearance: none; color-scheme: dark; text-overflow: ellipsis;
    transition: background-color calc(0.12s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1));
  }
  :global(.light) .sel { color-scheme: light; }
  .sel:hover { background-color: color-mix(in srgb, var(--color-text) 5%, transparent); }
  .sel option { background-color: var(--color-panel); color: var(--color-text); }
  .sel--kind {
    color: var(--color-subtext); background-color: var(--color-surface);
    border-right: 1px solid var(--color-border);
  }
  .sel--kind:hover { background-color: color-mix(in srgb, var(--color-text) 6%, var(--color-surface)); }
  .sel--preset {
    flex: 1 1 0; border: 1px solid var(--color-border); border-radius: var(--radius-sm);
    background-color: var(--color-panel); font-weight: 500;
  }
  .sel--preset:hover { border-color: var(--color-subtext2); background-color: var(--color-panel); }
  .sel--preset:focus-visible { border-color: var(--color-accent); }
  .sel--missing { border-color: var(--color-warning, #d29922); color: var(--color-warning, #d29922); }

  .add-cond {
    display: inline-flex; align-items: center; gap: 3px; padding: 3px 8px; border-radius: 999px;
    border: 1px dashed var(--color-border); background: transparent; color: var(--color-subtext);
    font-size: var(--fs-xs); cursor: pointer;
  }
  .add-cond:hover { color: var(--color-accent); border-color: var(--color-accent); }

  .icon-btn {
    display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; flex-shrink: 0;
    border: 1px solid transparent; border-radius: var(--radius-sm); background: transparent;
    color: var(--color-subtext); cursor: pointer;
  }
  .icon-btn--sm { width: 20px; height: 20px; }
  .icon-btn:hover { border-color: var(--color-border); color: var(--color-text); }
  .rule-main > .icon-btn:hover { color: var(--color-danger); }

  .note {
    display: flex; align-items: center; gap: 5px; margin: 0; padding: 0 10px 7px 38px;
    font-size: var(--fs-xs); color: var(--color-warning, #d29922);
  }

  /* Pied */
  .foot-add { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .foot { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: 8px 12px; }
  .btn {
    display: inline-flex; align-items: center; gap: 5px; padding: 4px 9px; border-radius: var(--radius-sm);
    border: 1px solid var(--color-border); background: var(--color-surface); color: var(--color-subtext);
    font-size: var(--fs-xs); font-weight: 500; cursor: pointer;
  }
  .btn:hover:not(:disabled) { border-color: var(--color-subtext2); color: var(--color-text); }
  .btn:disabled { opacity: 0.4; cursor: not-allowed; }
  .btn--accent { border-color: color-mix(in srgb, var(--color-accent) 45%, var(--color-border)); color: var(--color-accent); }
  .link-btn {
    display: inline-flex; align-items: center; gap: 5px; background: transparent; border: none; padding: 0;
    cursor: pointer; font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .link-btn:hover { color: var(--color-text); }
  .link-btn--danger { color: var(--color-danger); font-weight: 600; }
  .link-btn--danger:hover { color: var(--color-danger); text-decoration: underline; }
  .confirm { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
