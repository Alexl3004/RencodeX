<!--
  AutoPresetRules — règles d'attribution en liste + fiche (direction « Liste et fiche ») :
    · à gauche, les règles par priorité (la première qui correspond gagne) : critères posés, préréglage attribué,
      nombre de fichiers chargés pris ; glisser ou Alt+↑/↓ pour réordonner ; la ligne « Sinon » en bas ;
    · à droite, la fiche de la règle choisie : active, ordre, suppression, les 4 critères (« Tous » = ignoré), le
      préréglage, puis les fichiers qu'elle prend (valeurs détectées) et ceux qu'une règle plus haute prend avant.
  `active` = false : mode « un seul préréglage » (les règles restent modifiables mais ne s'appliquent pas).
  `rows` : fichiers chargés avec ce qui a été détecté et ce qu'ils recevraient (calcul pur, fait par la page).
-->
<script module lang="ts">
  import type { SourceInfo } from "#lib/stores/encoding/autoPreset";
  import { listAnimate } from "#lib/actions/listAnimate";
  import type { AssignOutcome } from "#lib/stores/encoding/autoPreview";

  /** `editable` : le préréglage du fichier peut encore changer (ni en file, ni en cours, ni terminé). */
  export interface AssignRow { path: string; filename: string; info: SourceInfo; outcome: AssignOutcome; editable: boolean }
</script>

<script lang="ts">
  import { Button, EmptyState, Note, Select, SettingRow, Switch } from "#components/base";
  import { tick } from "svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2, TriangleAlert } from "@lucide/svelte";
  import { PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import {
    RESOLUTION_BUCKETS, RESOLUTION_LABELS, CODEC_BUCKETS, CODEC_LABELS,
    AUDIO_CODEC_BUCKETS, AUDIO_CODEC_LABELS, AUTO_RULE_KINDS, KIND_LABELS, CONTENT_KIND_OPTIONS,
    newAutoRuleId, codecBucket, audioCodecBucket, defaultAutoRules,
    shadowedBy, sameRules, moveRule, ruleMatches,
    type AutoPresetRule, type AutoCondition, type AutoRuleKind, type CodecBucket, type ResolutionBucket,
  } from "#lib/stores/encoding/autoPreset";

  let { active = true, rows = [] }: { active?: boolean; rows?: AssignRow[] } = $props();

  let rules = $derived(encoder.autoPresetRules);
  let presets = $derived(encoder.allEncodePresets());
  let isDefault = $derived(sameRules(rules, defaultAutoRules()));
  /** Ce qui s'applique quand aucune règle ne correspond : les réglages globaux (préréglage de la barre d'outils). */
  const presetLabel = (id: string) => presets.find((p) => p.id === id)?.label ?? "Préréglage introuvable";
  let globalLabel = $derived(presets.find((p) => p.id === encoder.activePresetId)?.label ?? "Réglages modifiés");
  /** « Sinon » : un préréglage choisi, ou (null / supprimé) les réglages globaux de la barre d'outils. */
  let fallbackId = $derived(encoder.autoFallbackPresetId);
  let fallbackMissing = $derived(!!fallbackId && !presets.some((p) => p.id === fallbackId));
  let fallbackLabel = $derived(fallbackId && !fallbackMissing ? presetLabel(fallbackId) : `${globalLabel} (global)`);
  const GLOBAL = "";
  const presetExists = (id: string) => presets.some((p) => p.id === id);

  /* ── Sélection (règle ou « Sinon ») ──────────────────────────────────── */
  const FALLBACK = "fallback";
  let selectedId = $state<string | null>(null);
  /** Sélection effective : la règle choisie si elle existe encore, sinon la première, sinon « Sinon ». */
  let selId = $derived(
    selectedId === FALLBACK || rules.some((r) => r.id === selectedId) ? (selectedId as string) : (rules[0]?.id ?? FALLBACK),
  );
  let selIndex = $derived(rules.findIndex((r) => r.id === selId));
  let sel = $derived(selIndex >= 0 ? rules[selIndex] : null);

  /* ── Libellés ────────────────────────────────────────────────────────── */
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
  const valueLabel = (c: AutoCondition) => valueOptions(c.kind).find((o) => o.value === shownValue(c))?.label ?? c.value;
  /** Résumé d'une règle : ses seuls critères posés. */
  const describe = (r: AutoPresetRule) => r.conditions.map((c) => `${KIND_LABELS[c.kind]} : ${valueLabel(c)}`).join(" · ") || "Aucun critère";

  /** Codecs audio en version courte pour l'aperçu des fichiers. */
  const AUDIO_SHORT: Record<string, string> = { ac3: "AC-3", eac3: "E-AC-3", dts: "DTS", truehd: "TrueHD", pcm: "PCM" };
  /** Ce qui a été détecté sur un fichier, critère par critère (`hit` : critère posé par la règle affichée). */
  function detected(info: AssignRow["info"], rule: AutoPresetRule | null): { kind: AutoRuleKind; text: string; hit: boolean }[] {
    const has = (k: AutoRuleKind) => !!rule?.conditions.some((c) => c.kind === k);
    return [
      { kind: "contentKind", text: info.profileKey ? PROFILE_LABELS[info.profileKey] : "type inconnu", hit: has("contentKind") },
      { kind: "resolution", text: info.resolution ? RESOLUTION_LABELS[info.resolution as ResolutionBucket] : "résolution inconnue", hit: has("resolution") },
      { kind: "codec", text: info.codec ? (CODEC_LABELS[info.codec as CodecBucket] ?? info.codec) : "codec inconnu", hit: has("codec") },
      { kind: "audioCodec", text: info.audioCodecs.length ? info.audioCodecs.map((a) => AUDIO_SHORT[a] ?? a.toUpperCase()).join(", ") : "sans audio", hit: has("audioCodec") },
    ];
  }

  /* ── Fichiers par règle ──────────────────────────────────────────────── */
  let counts = $derived(rules.map((_, i) => rows.filter((r) => r.outcome.kind === "rule" && r.outcome.ruleIndex === i).length));
  let fallbackRows = $derived(rows.filter((r) => r.outcome.kind === "fallback"));
  let manualRows = $derived(rows.filter((r) => r.outcome.kind === "manual"));
  let takenRows = $derived(selIndex >= 0 ? rows.filter((r) => r.outcome.kind === "rule" && r.outcome.ruleIndex === selIndex) : []);
  /** Fichiers qui remplissent la règle choisie mais qu'elle ne prend pas (règle plus haute, choix manuel, règle inactive). */
  let otherRows = $derived(sel ? rows.filter((r) => ruleMatches(sel, r.info) && !(r.outcome.kind === "rule" && r.outcome.ruleIndex === selIndex)) : []);
  function whyNot(r: AssignRow): string {
    const o = r.outcome;
    if (o.kind === "manual") return "choisi à la main";
    if (o.kind === "rule") return `pris par la règle ${o.ruleIndex + 1}`;
    return sel && !sel.enabled ? "règle inactive" : "préréglage introuvable";
  }

  /* ── Édition d'une règle ─────────────────────────────────────────────── */
  function patch(id: string, change: Partial<AutoPresetRule>) {
    encoder.setAutoPresetRules(rules.map((r) => (r.id === id ? { ...r, ...change } : r)));
  }

  const ANY = "";
  const condOf = (rule: AutoPresetRule, kind: AutoRuleKind) => rule.conditions.find((c) => c.kind === kind) ?? null;
  /** Options d'un critère : « Tous » (critère ignoré ; impossible pour le seul critère de la règle) + valeurs. */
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
    const id = newAutoRuleId();
    encoder.setAutoPresetRules([...rules, { id, enabled: true, conditions: [cond], presetId }]);
    selectedId = id;
  }

  function remove(id: string) {
    const i = rules.findIndex((r) => r.id === id);
    if (i < 0) return;
    const removed = rules[i];
    const next = rules.filter((r) => r.id !== id);
    encoder.setAutoPresetRules(next);
    selectedId = next[Math.min(i, next.length - 1)]?.id ?? FALLBACK;
    showUndo(`Règle ${i + 1} supprimée`, () => {
      const cur = encoder.autoPresetRules;
      if (cur.some((r) => r.id === id)) return;
      const back = [...cur];
      back.splice(Math.min(i, back.length), 0, removed);
      encoder.setAutoPresetRules(back);
      selectedId = id;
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

  /** Déplace la règle d'un cran ; le focus reste sur le contrôle d'origine (`sel` : attribut qui le repère). */
  async function move(i: number, delta: -1 | 1, id: string, attr: string) {
    if (i + delta < 0 || i + delta >= rules.length) return;
    reorder(i, i + delta);
    await tick();
    document.querySelector<HTMLElement>(`[${attr}="${CSS.escape(id)}"]`)?.focus();
  }
  /** Clavier dans la liste : Alt+↑ / Alt+↓ déplace la règle, ↑ / ↓ change la sélection. */
  function onItemKey(e: KeyboardEvent, i: number, id: string) {
    const delta = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    if (!delta) return;
    e.preventDefault();
    if (e.altKey) { void move(i, delta, id, "data-item"); return; }
    const next = i + delta;
    if (next >= rules.length) { selectedId = FALLBACK; focusItem(FALLBACK); return; }
    if (next < 0) return;
    selectedId = rules[next].id;
    focusItem(rules[next].id);
  }
  async function focusItem(id: string) {
    await tick();
    document.querySelector<HTMLElement>(`[data-item="${CSS.escape(id)}"]`)?.focus();
  }
  function onFallbackKey(e: KeyboardEvent) {
    if (e.key !== "ArrowUp" || rules.length === 0) return;
    e.preventDefault();
    const last = rules[rules.length - 1].id;
    selectedId = last;
    focusItem(last);
  }

  /* ── Réinitialisation (confirmée en deux temps) ──────────────────────── */
  let confirmReset = $state(false);
  function doReset() {
    encoder.resetAutoPresetRules();
    confirmReset = false;
    selectedId = null;
  }

  /** Précisions courtes sous chaque critère de la fiche. */
  const CRIT_HINTS: Record<AutoRuleKind, string> = {
    contentKind: "Détecté d'après le nom ; s'il est faux : clic droit sur le fichier › Type de contenu.",
    resolution: "Résolution de la piste vidéo.",
    codec: "Codec de la piste vidéo.",
    audioCodec: "Au moins une piste audio dans ce codec.",
  };

</script>

{#snippet fileList(list: AssignRow[], rule: AutoPresetRule | null, why?: (r: AssignRow) => string, release = false)}
  <ul class="fl">
    {#each list as r (r.path)}
      <li class="fl-row">
        <span class="fl-name" title={r.filename}>{r.filename}</span>
        <span class="fl-meta">
          <span class="fl-tags">
            {#each detected(r.info, rule) as t, k (t.kind)}{#if k > 0}<span class="fl-sep" aria-hidden="true">·</span>{/if}<span class:fl-hit={t.hit}>{t.text}</span>{/each}
          </span>
          {#if why}<span class="fl-why">{why(r)}</span>{/if}
        </span>
        {#if release}
          <Button variant="ghost" size="sm" class="fl-act" disabled={!r.editable || encoder.encoding}
            title={r.editable ? undefined : "En file, en cours ou terminé : son préréglage ne peut plus changer"}
            onclick={() => encoder.releaseFilePresets([r.path])}>{active ? "Rendre aux règles" : "Revenir au global"}</Button>
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

<div class="ar" class:rl-wait={!active}>
  <!-- Liste des règles, par priorité -->
  <div class="ar-list">
    <div class="ar-list-head">
      <span class="section-title">Règles · par priorité</span>
      <span class="rl-hint">Glisser ou Alt+↑/↓ pour changer la priorité.</span>
    </div>

    <ol class="rl" use:listAnimate={{ add: false }} aria-label="Règles, par ordre de priorité">
      {#each rules as rule, i (rule.id)}
        {@const warn = !presetExists(rule.presetId) || shadowedBy(rules, i, presets) >= 0}
        <li
          class="rl-row"
          class:rl-row--off={!rule.enabled}
          class:rl-row--on={rule.id === selId}
          class:rl-row--over={dragOver === i && dragFrom !== i}
          class:rl-row--dragging={dragFrom === i}
          ondragover={(e) => { e.preventDefault(); dragOver = i; }}
          ondrop={() => onDrop(i)}
        >
          <span
            class="grip"
            role="button"
            tabindex="-1"
            aria-label="Glisser pour réordonner"
            draggable="true"
            ondragstart={() => (dragFrom = i)}
            ondragend={() => { dragFrom = null; dragOver = null; }}
          ><GripVertical class="ico-sm" /></span>
          <Switch checked={rule.enabled} label={`Règle ${i + 1} active`} onchange={(v) => patch(rule.id, { enabled: v })} />
          <!-- Maquette L4-03 : « Si le fichier… » puis ses critères en pastilles ; clic = ouvrir la règle à droite. -->
          <Button
            variant="ghost"
            class="rl-main"
            data-item={rule.id}
            aria-pressed={rule.id === selId}
            aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            title={`Règle ${i + 1} : ${describe(rule)} → ${presetLabel(rule.presetId)}`}
            onclick={() => (selectedId = rule.id)}
            onkeydown={(e: KeyboardEvent) => onItemKey(e, i, rule.id)}
          >
            <span class="rl-text">
              <span class="rl-if">Si le fichier…</span>
              <span class="rl-chips">
                {#each rule.conditions as c (c.kind)}<span class="rl-chip">{KIND_LABELS[c.kind]} : {valueLabel(c)}</span>{:else}<span class="rl-chip">Aucun critère</span>{/each}
              </span>
            </span>
          </Button>
          <Select size="md" class="rl-preset-sel" aria-label={`Préréglage de la règle ${i + 1}`} disabled={!rule.enabled}
            value={rule.presetId} onchange={(v) => patch(rule.id, { presetId: v })}
            options={presetExists(rule.presetId) ? presets.map((p) => ({ value: p.id, label: p.label })) : [{ value: rule.presetId, label: "Préréglage introuvable" }, ...presets.map((p) => ({ value: p.id, label: p.label }))]} />
          <span class="rl-count" class:rl-count--warn={warn} title={warn ? "Règle à vérifier (préréglage introuvable ou règle masquée par une autre)" : undefined}>
            <span class="rl-n">{#if warn}<TriangleAlert class="ico-sm" aria-label="Règle à vérifier" />{/if}{rule.enabled ? counts[i] : 0}</span>
            <span class="rl-pris">{!rule.enabled ? "inactive" : active ? "pris" : counts[i] > 1 ? "correspondent" : "correspond"}</span>
          </span>
        </li>
      {/each}
      {#if rules.length === 0}
        <li class="rl-empty">Aucune règle : tous les fichiers suivent « Sinon ».</li>
      {/if}
    </ol>
    <div class="rl-add"><Button variant="secondary" size="md" disabled={presets.length === 0} onclick={add}><Plus class="ico" aria-hidden="true" />Ajouter une règle</Button></div>

    <div class="rl-row rl-row--fallback" class:rl-row--on={selId === FALLBACK}>
      <Button
        variant="ghost"
        class="rl-main"
        data-item={FALLBACK}
        aria-pressed={selId === FALLBACK}
        onclick={() => (selectedId = FALLBACK)}
        onkeydown={onFallbackKey}
      >
        <span class="rl-text">
          <span class="rl-when">Sinon</span>
          <span class="rl-preset">Ce que reçoit un fichier qu'aucune règle ne prend : {fallbackLabel}</span>
        </span>
        <span class="rl-count"><span class="rl-n">{fallbackRows.length}</span><span class="rl-pris">{active ? "pris" : fallbackRows.length > 1 ? "autres" : "autre"}</span></span>
      </Button>
    </div>

    <div class="rl-foot">
      {#if confirmReset}
        <span class="confirm" role="alert">
          Remplacer vos règles par celles par défaut ?
          <Button variant="danger" size="sm" onclick={doReset}>Remplacer</Button>
          <Button variant="secondary" size="sm" onclick={() => (confirmReset = false)}>Annuler</Button>
        </span>
      {:else}
        {#if !isDefault}<Button variant="ghost" size="sm" onclick={() => (confirmReset = true)}>Rétablir par défaut</Button>{/if}
      {/if}
    </div>
  </div>

  <!-- Fiche de la sélection -->
  <div class="ar-edit">
    {#if sel}
      {@const i = selIndex}
      {@const missing = !presetExists(sel.presetId)}
      {@const shadow = shadowedBy(rules, i, presets)}
      <header class="ed-head">
        <div class="ed-title">
          <h3>Règle {i + 1}</h3>
          <p>Le fichier doit remplir tous les critères posés ; un critère sur « Tous » est ignoré.</p>
        </div>
        <Switch checked={sel.enabled} label="Règle active" onchange={(v) => patch(sel.id, { enabled: v })} />
        <span class="ed-on">Active</span>
        <Button variant="ghost" size="sm" disabled={i === 0} data-up={sel.id} onclick={() => move(i, -1, sel.id, "data-up")}
          aria-label="Monter la règle {i + 1}" title="Monter (priorité plus haute)"><ArrowUp class="ico-sm" /></Button>
        <Button variant="ghost" size="sm" disabled={i === rules.length - 1} data-down={sel.id} onclick={() => move(i, 1, sel.id, "data-down")}
          aria-label="Descendre la règle {i + 1}" title="Descendre (priorité plus basse)"><ArrowDown class="ico-sm" /></Button>
        <Button variant="secondary" size="sm" onclick={() => remove(sel.id)}><Trash2 class="ico-sm" aria-hidden="true" />Supprimer</Button>
      </header>

      {#if !active}<Note>Mode « un seul préréglage » : la règle est prête mais ne s'applique pas.</Note>
      {:else if !sel.enabled}<Note>Règle inactive : elle est ignorée tant que son interrupteur est coupé.</Note>{/if}
      {#if missing}<Note tone="warn">Ce préréglage n'existe plus : la règle est ignorée. Choisissez-en un autre.</Note>{/if}
      {#if shadow >= 0}
        <div class="ed-warn">
          <Note tone="warn">Jamais appliquée : la règle {shadow + 1} couvre déjà ces cas et passe avant.</Note>
          <Button variant="secondary" size="sm" onclick={() => (selectedId = rules[shadow].id)}>Voir la règle {shadow + 1}</Button>
        </div>
      {/if}

      <div class="ed-cols">
        <section class="ed-sec" aria-label="Critères de la règle {i + 1}">
          <h4 class="section-title">Si le fichier…</h4>
          {#each AUTO_RULE_KINDS as k (k)}
            {@const c = condOf(sel, k)}
            <SettingRow title={KIND_LABELS[k]} description={CRIT_HINTS[k]} class={c ? "" : "crit--any"}>
              <Select
                size="sm"
                class="w-48"
                value={c ? shownValue(c) : ANY}
                onchange={(v) => setCriterion(sel, k, v)}
                aria-label="{KIND_LABELS[k]} — règle {i + 1}"
                options={cellOptions(sel, k)}
              />
            </SettingRow>
          {/each}
          <SettingRow title="… il reçoit" description="Préréglage attribué au fichier.">
            <Select
              size="sm"
              class="w-48"
              value={sel.presetId}
              invalid={missing}
              onchange={(v) => patch(sel.id, { presetId: v })}
              aria-label="Préréglage attribué par la règle {i + 1}"
              options={[
                ...(missing ? [{ value: sel.presetId, label: "⚠ Préréglage introuvable" }] : []),
                ...presets.map((p) => ({ value: p.id, label: p.label })),
              ]}
            />
          </SettingRow>
        </section>

        <section class="ed-sec" aria-label="Fichiers de la règle {i + 1}">
          {#if rows.length === 0}
            <EmptyState title="Aucun fichier chargé" description="Ajoutez des fichiers à la file : ceux que cette règle prend s'affichent ici." />
          {:else}
            <h4 class="section-title">{active ? "Fichiers pris" : "Fichiers qui correspondent"} <span class="ed-n">· {takenRows.length} sur {rows.length}</span></h4>
            {#if takenRows.length > 0}{@render fileList(takenRows, sel)}
            {:else}<p class="ed-none">Aucun fichier chargé ne remplit tous ses critères.</p>{/if}
            {#if otherRows.length > 0}
              <h4 class="section-title ed-sub">Correspondent aussi, mais ne sont pas pris ici</h4>
              {@render fileList(otherRows, sel, whyNot)}
            {/if}
          {/if}
        </section>
      </div>
    {:else}
      <header class="ed-head">
        <div class="ed-title">
          <h3>Sinon</h3>
          <p>Ce que reçoit un fichier qu'aucune règle ne prend.</p>
        </div>
      </header>
      {#if fallbackMissing}<Note tone="warn">Le préréglage choisi n'existe plus : ces fichiers suivent le préréglage global.</Note>{/if}
      <div class="ed-cols">
      <section class="ed-sec" aria-label="Préréglage de « Sinon »">
        <h4 class="section-title">Si aucune règle ne correspond…</h4>
        <SettingRow
          title="… le fichier reçoit"
          description={fallbackId && !fallbackMissing
            ? "Ce préréglage, marqué « Auto » comme ceux des règles."
            : `Le préréglage global, celui de la barre d'outils (actuellement ${globalLabel}). Il suit ses changements.`}
        >
          <Select
            size="sm"
            class="w-48"
            value={fallbackId ?? GLOBAL}
            invalid={fallbackMissing}
            onchange={(v) => encoder.setAutoFallbackPreset(v || null)}
            aria-label="Préréglage reçu quand aucune règle ne correspond"
            options={[
              { value: GLOBAL, label: "Préréglage global" },
              ...(fallbackMissing && fallbackId ? [{ value: fallbackId, label: "⚠ Préréglage introuvable" }] : []),
              ...presets.map((p) => ({ value: p.id, label: p.label })),
            ]}
          />
        </SettingRow>
      </section>
      <section class="ed-sec" aria-label="Fichiers sans règle">
        {#if rows.length === 0}
          <EmptyState title="Aucun fichier chargé" description="Ajoutez des fichiers à la file : ceux qu'aucune règle ne prend s'affichent ici, avec ce qui a été détecté." />
        {:else}
          <h4 class="section-title">Aucune règle ne les prend <span class="ed-n">· {fallbackRows.length} sur {rows.length}</span></h4>
          {#if fallbackRows.length > 0}
            {@render fileList(fallbackRows, null)}
            <p class="ed-none">Comparez ce qui a été détecté avec les critères des règles. Un type de contenu faux se corrige par clic droit sur le fichier › Type de contenu.</p>
          {:else}<p class="ed-none">Chaque fichier chargé est pris par une règle ou choisi à la main.</p>{/if}
          {#if manualRows.length > 0}
            <h4 class="section-title ed-sub">Choisis à la main <span class="ed-n">· jamais remplacés</span></h4>
            {@render fileList(manualRows, null, (r) => (r.outcome.kind === "manual" ? presetLabel(r.outcome.presetId) : ""), true)}
          {/if}
        {/if}
      </section>
      </div>
    {/if}
  </div>
</div>

<style>
  /* Direction B : deux cartes de même hauteur (liste des règles | fiche), une colonne si la fenêtre est étroite. */
  .ar { flex: none; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: stretch; gap: var(--sp-5); }
  @media (max-width: 1100px) { .ar { grid-template-columns: minmax(0, 1fr); } }

  /* ── Liste ─────────────────────────────────────────────────────────────── */
  /* Maquette L4-03 : règles en cartes (couche 1, filet, rayon), « Ajouter une règle », carte « Sinon ». */
  .ar-list {
    min-width: 0; display: flex; flex-direction: column; gap: 0; overflow: hidden;
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .ar-list-head { flex: none; display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-4); padding: var(--sp-5) var(--sp-5) var(--sp-4); border-bottom: 1px solid var(--color-border); }
  .ar-list-head :global(.btn) { gap: var(--sp-2); }
  /* Règles à plat dans la carte, séparées par des filets ; la sélection prend le fond de ligne choisie. */
  .rl { flex: 0 1 auto; list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0; }
  .rl-row {
    position: relative; display: flex; align-items: center; gap: var(--sp-4); min-height: 60px; padding: 0 var(--sp-5) 0 var(--sp-4);
    background: none; border: 0; border-bottom: 1px solid var(--row-line); border-radius: 0;
    transition: opacity calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .rl-row:hover { background: var(--row-hover); }
  .rl-row--on, .rl-row--on:hover { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .rl-row--off .rl-text { opacity: 0.5; }
  /* Mode « un seul préréglage » : règles en attente, texte atténué mais lisible (pas d'opacité), toujours modifiables. */
  .rl-wait .rl-chip, .rl-wait .rl-n, .rl-wait .rl-when { color: var(--color-subtext); }
  .rl-wait .rl-count { min-width: 5.5rem; }
  .rl-row--dragging { opacity: 0.4; }
  .rl-row--over { box-shadow: var(--sh-drop-before); }
  .rl-row--fallback { flex: none; padding-left: var(--sp-5); border-top: 1px solid var(--color-border); }
  .rl-add { flex: none; padding: var(--sp-4) var(--sp-5); }
  .rl-add :global(.btn) { gap: var(--sp-3); }
  .rl-if { font-size: var(--fs-xs); color: var(--color-subtext); }
  .rl-chips { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
  .rl-chip { padding: var(--sp-1) var(--sp-4); border-radius: var(--radius-full); background: var(--color-layer-3); font-size: var(--fs-xs); color: var(--color-text); white-space: nowrap; }
  .rl-row :global(.rl-preset-sel) { flex: 0 0 10rem; width: 10rem; }
  .rl-n { display: inline-flex; align-items: center; gap: var(--sp-1); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .rl-pris { font-size: var(--fs-xs); color: var(--color-subtext); }
  .rl-row :global(.btn.rl-main) {
    flex: 1 1 auto; min-width: 0; height: auto; min-height: var(--ctl-h-lg);
    display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-4);
    padding: var(--sp-3) var(--sp-2); border: 0; background: transparent; box-shadow: none;
    font-weight: 400; text-align: left; white-space: normal;
  }
  .rl-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .rl-when { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-text); }
  .rl-preset { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .rl-count { flex: none; min-width: 2.5rem; display: inline-flex; flex-direction: column; align-items: flex-start; font-variant-numeric: tabular-nums; }
  .rl-count--warn .rl-n { color: var(--color-warning); }
  .rl-empty { padding: var(--sp-4) var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); }
  .grip { display: inline-flex; cursor: grab; color: var(--color-subtext); opacity: 0.6; }
  .grip:hover { opacity: 1; }
  .grip:active { cursor: grabbing; }
  .rl-foot { flex: none; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-start; gap: var(--sp-3); padding: var(--sp-3) var(--sp-5); }
  .rl-foot:empty { display: none; }
  .rl-hint { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .confirm { display: inline-flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2) var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }

  /* ── Fiche ─────────────────────────────────────────────────────────────── */
  .ar-edit { --sr-pad-x: 0px; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-5); padding: var(--sp-5); background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .ed-head { flex: none; display: flex; align-items: center; gap: var(--sp-3); padding-bottom: var(--sp-4); border-bottom: 1px solid var(--color-border); }
  .ed-head :global(.btn) { gap: var(--sp-2); }
  .ed-title { flex: 1 1 auto; min-width: 0; }
  .ed-title h3 { margin: 0; font-family: var(--font-display); font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .ed-title p { margin: 2px 0 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .ed-on { margin-right: var(--sp-4); font-size: var(--fs-sm); color: var(--color-subtext); }
  .ed-warn { display: flex; align-items: center; gap: var(--sp-4); }
  .ed-warn :global(.note) { flex: 1; min-width: 0; margin: 0; }

  .ed-cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(calc(var(--ctl-h-md) * 11), 1fr)); gap: var(--sp-6) var(--sp-7); align-items: start; }
  .ed-sec { min-width: 0; display: flex; flex-direction: column; }
  .ed-sec > :global(.setting-row) { border-top: 1px solid var(--row-line); }
  .ed-sec h4 { margin: 0 0 var(--sp-2); }
  .ed-sec h4.ed-sub { margin-top: var(--sp-6); }
  .ed-n { font-weight: 400; text-transform: none; letter-spacing: 0; }
  .ed-none { margin: 0; padding: var(--sp-3) 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  /* Critère ignoré : la liste se fait discrète tant qu'on ne la survole pas. */
  .ed-sec :global(.crit--any .select-value) { color: var(--color-subtext2); }

  /* Fichiers et valeurs détectées */
  .fl { list-style: none; margin: 0; padding: 0; }
  .fl-row { display: flex; flex-direction: column; gap: 2px; padding: var(--sp-3) 0; border-top: 1px solid var(--row-line); }
  .fl-row :global(.btn.fl-act) { align-self: flex-start; margin-top: var(--sp-1); }
  .fl-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-text); }
  .fl-meta { display: flex; justify-content: space-between; gap: var(--sp-4); font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .fl-tags { min-width: 0; }
  .fl-sep { padding: 0 var(--sp-2); }
  .fl-hit { color: var(--color-text); font-weight: 600; }
  .fl-why { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
