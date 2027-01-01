<!--
  AutoPresetRules — règles d'attribution, en deux panneaux :
    · à gauche, les règles par priorité (la première qui correspond gagne) : critères posés, préréglage attribué,
      nombre de fichiers chargés pris ; glisser ou Alt+↑/↓ pour réordonner ; la ligne « Sinon » en bas ;
    · à droite, la fiche de la règle choisie : ordre, suppression, les 4 critères (« Tous » = ignoré), le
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
  import { Button, Note, Select, Switch } from "#components/base";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { tick } from "svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import { ArrowDown, ArrowUp, GripVertical, TriangleAlert } from "@lucide/svelte";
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

{#snippet count(n: number)}{n} fichier{n > 1 ? "s" : ""} chargé{n > 1 ? "s" : ""}{/snippet}

<ServiceGrid>
  <ServicePanel title="Règles" note="La première qui correspond gagne. Glissez, ou Alt+↑ ↓, pour changer l'ordre.">
    {#snippet actions()}<Button variant="primary" disabled={presets.length === 0} onclick={add}>Ajouter une règle</Button>{/snippet}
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
          ><GripVertical class="ico-sm" />{i + 1}</span>
          <Switch checked={rule.enabled} label={`Règle ${i + 1} active`} onchange={(v) => patch(rule.id, { enabled: v })} />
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
              <span class="rl-when">{describe(rule)}</span>
              <span class={["rl-sub", warn && "rl-sub--warn"]}>
                {#if warn}<TriangleAlert class="ico-sm" aria-hidden="true" />Règle à vérifier{:else if !rule.enabled}Inactive{:else}{@render count(counts[i])}{/if}
              </span>
            </span>
          </Button>
          <Select size="md" class="rl-preset-sel" aria-label={`Préréglage de la règle ${i + 1}`} disabled={!rule.enabled}
            value={rule.presetId} onchange={(v) => patch(rule.id, { presetId: v })}
            options={presetExists(rule.presetId) ? presets.map((p) => ({ value: p.id, label: p.label })) : [{ value: rule.presetId, label: "Préréglage introuvable" }, ...presets.map((p) => ({ value: p.id, label: p.label }))]} />
        </li>
      {:else}
        <li class="rl-empty">Aucune règle : tous les fichiers suivent « Sinon ».</li>
      {/each}
    </ol>
    <div class="rl-row" class:rl-row--on={selId === FALLBACK}>
      <Button variant="ghost" class="rl-main" data-item={FALLBACK} aria-pressed={selId === FALLBACK} onclick={() => (selectedId = FALLBACK)} onkeydown={onFallbackKey}>
        <span class="rl-text"><span class="rl-when">Sinon</span><span class="rl-sub">{@render count(fallbackRows.length)}</span></span>
        <span class="rl-sub">{fallbackLabel}</span>
      </Button>
    </div>
    <div class="rl-foot">
      {#if confirmReset}
        <span role="alert">Remplacer vos règles par celles par défaut ?</span>
        <Button variant="danger" size="sm" onclick={doReset}>Remplacer</Button>
        <Button variant="secondary" size="sm" onclick={() => (confirmReset = false)}>Annuler</Button>
      {:else if !isDefault}<Button variant="ghost" size="sm" onclick={() => (confirmReset = true)}>Rétablir par défaut</Button>{/if}
    </div>
  </ServicePanel>

  {#if sel}
    {@const i = selIndex}
    {@const missing = !presetExists(sel.presetId)}
    {@const shadow = shadowedBy(rules, i, presets)}
    <ServicePanel title="Règle {i + 1}" note="Le fichier doit remplir tous les critères. « Tous » : critère ignoré.">
      {#snippet actions()}
        <Button variant="ghost" disabled={i === 0} data-up={sel.id} onclick={() => move(i, -1, sel.id, "data-up")}
          aria-label="Monter la règle {i + 1}" title="Monter (priorité plus haute)"><ArrowUp class="ico" /></Button>
        <Button variant="ghost" disabled={i === rules.length - 1} data-down={sel.id} onclick={() => move(i, 1, sel.id, "data-down")}
          aria-label="Descendre la règle {i + 1}" title="Descendre (priorité plus basse)"><ArrowDown class="ico" /></Button>
        <Button variant="danger" onclick={() => remove(sel.id)}>Supprimer</Button>
      {/snippet}
      {#if !active || !sel.enabled || missing || shadow >= 0}
        <div class="ed-notes">
          {#if !active}<Note>Mode « un seul préréglage » : la règle est prête mais ne s'applique pas.</Note>
          {:else if !sel.enabled}<Note>Règle inactive : elle est ignorée tant que son interrupteur est coupé.</Note>{/if}
          {#if missing}<Note tone="warn">Ce préréglage n'existe plus : la règle est ignorée. Choisissez-en un autre.</Note>{/if}
          {#if shadow >= 0}
            <div class="ed-warn">
              <Note tone="warn">Jamais appliquée : la règle {shadow + 1} couvre déjà ces cas et passe avant.</Note>
              <Button variant="secondary" size="sm" onclick={() => (selectedId = rules[shadow].id)}>Voir la règle {shadow + 1}</Button>
            </div>
          {/if}
        </div>
      {/if}
      {#each AUTO_RULE_KINDS as k (k)}
        {@const c = condOf(sel, k)}
        <ServiceRow label={KIND_LABELS[k]} detail={CRIT_HINTS[k]} wrap>
          <Select class="w-48" value={c ? shownValue(c) : ANY} onchange={(v) => setCriterion(sel, k, v)}
            aria-label="{KIND_LABELS[k]} — règle {i + 1}" options={cellOptions(sel, k)} />
        </ServiceRow>
      {/each}
      <ServiceRow label="Il reçoit" detail="Préréglage attribué au fichier">
        <Select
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
      </ServiceRow>
      {#if rows.length > 0}
        <section class="ed-files" aria-label="Fichiers de la règle {i + 1}">
          <h3>{active ? "Fichiers pris" : "Fichiers qui correspondent"} : {takenRows.length} sur {rows.length}</h3>
          {#if takenRows.length > 0}{@render fileList(takenRows, sel)}
          {:else}<p>Aucun fichier chargé ne remplit tous ses critères.</p>{/if}
          {#if otherRows.length > 0}
            <h3>Correspondent aussi, mais ne sont pas pris ici</h3>
            {@render fileList(otherRows, sel, whyNot)}
          {/if}
        </section>
      {/if}
    </ServicePanel>
  {:else}
    <ServicePanel title="Sinon" note="Ce que reçoit un fichier qu'aucune règle ne prend">
      {#if fallbackMissing}<div class="ed-notes"><Note tone="warn">Le préréglage choisi n'existe plus : ces fichiers suivent le préréglage global.</Note></div>{/if}
      <ServiceRow
        wrap
        label="Il reçoit"
        detail={fallbackId && !fallbackMissing
          ? "Ce préréglage, marqué « Auto » comme ceux des règles."
          : `Le préréglage global, celui de la barre d'outils (actuellement ${globalLabel}). Il suit ses changements.`}
      >
        <Select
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
      </ServiceRow>
      {#if rows.length > 0}
        <section class="ed-files" aria-label="Fichiers sans règle">
          <h3>Aucune règle ne les prend : {fallbackRows.length} sur {rows.length}</h3>
          {#if fallbackRows.length > 0}
            {@render fileList(fallbackRows, null)}
            <p>Comparez ce qui a été détecté avec les critères des règles. Un type de contenu faux se corrige par clic droit sur le fichier › Type de contenu.</p>
          {:else}<p>Chaque fichier chargé est pris par une règle ou choisi à la main.</p>{/if}
          {#if manualRows.length > 0}
            <h3>Choisis à la main, jamais remplacés</h3>
            {@render fileList(manualRows, null, (r) => (r.outcome.kind === "manual" ? presetLabel(r.outcome.presetId) : ""), true)}
          {/if}
        </section>
      {/if}
    </ServicePanel>
  {/if}
</ServiceGrid>

<style>
  /* ── Liste ─────────────────────────────────────────────────────────────── */
  .rl { flex: none; list-style: none; margin: var(--sp-5) 0 0; padding: 0; border-top: 1px solid var(--color-border); }
  .rl-row {
    display: flex; align-items: center; gap: var(--sp-4); min-height: 60px; padding: 0 var(--sp-4);
    border-bottom: 1px solid var(--color-border); transition: opacity calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .rl-row:hover { background: var(--row-hover); }
  .rl-row--on, .rl-row--on:hover { background: var(--row-selected); }
  .rl-row--off .rl-text { opacity: 0.6; }
  .rl-row--dragging { opacity: 0.4; }
  .rl-row--over { box-shadow: var(--sh-drop-before); }
  .rl-row :global(.rl-preset-sel) { flex: 0 0 10rem; width: 10rem; }
  .rl-row :global(.btn.rl-main) {
    flex: 1 1 0; min-width: 0; height: auto; min-height: var(--ctl-h-lg); display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-4);
    padding: var(--sp-3) var(--sp-2); border: 0; background: transparent; box-shadow: none; font-weight: 400; text-align: left; white-space: normal;
  }
  .rl-text { flex: 1 1 0; min-width: 0; }
  .rl-when { display: block; font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text); }
  .rl-sub { display: flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-xs); line-height: 1.42; font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .rl-sub--warn { color: var(--color-warning); }
  .rl-empty { padding: var(--sp-5) 0; border-bottom: 1px solid var(--color-border); font-size: var(--fs-sm); color: var(--color-subtext); }
  .grip { display: inline-flex; align-items: center; gap: var(--sp-2); cursor: grab; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .grip:hover { color: var(--color-text); }
  .grip:active { cursor: grabbing; }
  .rl-foot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-4); min-height: var(--ctl-h-sm); margin-top: auto; padding-top: var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); }

  /* ── Fiche ─────────────────────────────────────────────────────────────── */
  .ed-notes { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-5) 0; }
  .ed-warn { display: flex; align-items: center; gap: var(--sp-4); }
  .ed-warn :global(.note) { flex: 1; min-width: 0; margin: 0; }
  .ed-files { padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }
  h3 { margin: 0 0 var(--sp-3); font-size: var(--fs-body); font-weight: 600; color: var(--color-text); }
  .fl + h3, p + h3 { margin-top: var(--sp-6); }
  p { margin: 0; padding: var(--sp-3) 0; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }

  /* Fichiers et valeurs détectées */
  .fl { list-style: none; margin: 0; padding: 0; }
  .fl-row { display: flex; flex-direction: column; gap: 2px; padding: var(--sp-3) 0; border-top: 1px solid var(--color-border); }
  .fl-row :global(.btn.fl-act) { align-self: flex-start; margin-top: var(--sp-1); }
  .fl-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-text); }
  .fl-meta { display: flex; justify-content: space-between; gap: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
  .fl-tags { min-width: 0; }
  .fl-sep { padding: 0 var(--sp-2); }
  .fl-hit { color: var(--color-text); font-weight: 600; }
  .fl-why { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
