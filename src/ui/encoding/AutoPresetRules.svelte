<!--
  AutoPresetRules — règles d'attribution, en trois panneaux :
    · les règles par priorité (la première qui correspond gagne) : glisser ou Alt+↑/↓ pour réordonner, « Sinon » en bas ;
    · la règle choisie : ses 4 critères (« Tous » = ignoré), le préréglage reçu, son ordre ;
    · le test : la règle gagnante pour le fichier pris en exemple, ou pour un fichier simulé.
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
  import { Button, Note, Segmented, Select, Switch } from "#components/base";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { tick } from "svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import { GripVertical, TriangleAlert } from "@lucide/svelte";
  import { exampleFile } from "#lib/exampleFile.svelte";
  import { plural } from "#lib/utils";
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

  /* ── Fichier pris en exemple ─────────────────────────────────────────── */
  const example = $derived(rows.find((r) => r.path === exampleFile.file?.path) ?? null);
  /** Règle qui prend le fichier pris en exemple (-1 : aucune, ou règles en pause). */
  const usedIndex = $derived(active && example?.outcome.kind === "rule" ? example.outcome.ruleIndex : -1);

  /* ── Sélection (règle ou « Sinon ») ──────────────────────────────────── */
  const FALLBACK = "fallback";
  let selectedId = $state<string | null>(null);
  /** Sélection effective : la règle choisie si elle existe encore, sinon celle du fichier pris en exemple, sinon la première. */
  let selId = $derived(
    selectedId === FALLBACK || rules.some((r) => r.id === selectedId) ? (selectedId as string) : (rules[usedIndex]?.id ?? rules[0]?.id ?? FALLBACK),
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

  /* ── Fichiers par règle ──────────────────────────────────────────────── */
  let counts = $derived(rules.map((_, i) => rows.filter((r) => r.outcome.kind === "rule" && r.outcome.ruleIndex === i).length));
  let fallbackCount = $derived(rows.filter((r) => r.outcome.kind === "fallback").length);
  let manualRows = $derived(rows.filter((r) => r.outcome.kind === "manual"));

  /* ── Test : le fichier pris en exemple, ou un fichier simulé ─────────── */
  let simulate = $state(false);
  let sim = $state<SourceInfo>({ profileKey: "movie", resolution: "1080p", codec: "hevc", audioCodecs: ["aac"] });
  const simulated = $derived(simulate || !example);
  const tested = $derived<SourceInfo>(simulated || !example ? sim : example.info);
  /** Choisi à la main : aucune règle ne remplace ce préréglage. */
  const manualId = $derived(!simulated && example?.outcome.kind === "manual" ? example.outcome.presetId : null);
  const hits = $derived(rules.flatMap((r, i) => (r.enabled && presetExists(r.presetId) && ruleMatches(r, tested) ? [i] : [])));
  const winner = $derived(active && !manualId ? (hits[0] ?? -1) : -1);
  const received = $derived(manualId ? presetLabel(manualId) : winner >= 0 ? presetLabel(rules[winner].presetId) : active && fallbackId && !fallbackMissing ? presetLabel(fallbackId) : globalLabel);
  const others = $derived(hits.slice(1).map((i) => i + 1));
  const winnerNote = $derived(
    manualId ? "Choisi à la main, les règles ne le remplacent pas"
    : !active ? "Les règles sont en pause"
    : others.length ? `${others.length > 1 ? "Règles" : "Règle"} ${others.join(", ")} : aussi valable${others.length > 1 ? "s" : ""}, mais après`
    : winner < 0 ? "« Sinon » s'applique" : "La seule qui correspond",
  );
  /** Valeur lue, critère par critère, telle qu'affichée. */
  const DETECTED: Record<AutoRuleKind, (i: SourceInfo) => string> = {
    contentKind: (i) => (i.profileKey ? PROFILE_LABELS[i.profileKey] : "Inconnu"),
    resolution: (i) => (i.resolution ? RESOLUTION_LABELS[i.resolution as ResolutionBucket] : "Inconnue"),
    codec: (i) => (i.codec ? (CODEC_LABELS[i.codec as CodecBucket] ?? i.codec) : "Inconnu"),
    audioCodec: (i) => i.audioCodecs.map((a) => valueOptions("audioCodec").find((o) => o.value === a)?.label ?? a.toUpperCase()).join(", ") || "Sans audio",
  };
  const simValue = (k: AutoRuleKind) => (k === "contentKind" ? sim.profileKey : k === "resolution" ? sim.resolution : k === "codec" ? sim.codec : sim.audioCodecs[0]) ?? "";
  function setSim(k: AutoRuleKind, v: string | null) {
    if (!v) return;
    if (k === "contentKind") sim.profileKey = v as SourceInfo["profileKey"];
    else if (k === "resolution") sim.resolution = v as SourceInfo["resolution"];
    else if (k === "codec") sim.codec = v as SourceInfo["codec"];
    else sim.audioCodecs = [v] as SourceInfo["audioCodecs"];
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
      { value: ANY, label: kind === "resolution" ? "Toutes" : "Tous", disabled: only, title: only ? "Une règle garde au moins un critère" : undefined },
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
  const CRIT_HINTS: Record<AutoRuleKind, string | undefined> = {
    contentKind: "Lu dans le nom du fichier",
    resolution: undefined,
    codec: undefined,
    audioCodec: "Au moins une piste",
  };
</script>

<ServiceGrid cols="third">
  <ServicePanel title="Règles" note="La première qui correspond gagne. Glissez pour changer l'ordre.">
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
                {#if warn}<TriangleAlert class="ico-sm" aria-hidden="true" />Règle à vérifier{:else if !rule.enabled}Coupée{:else if i === usedIndex}Utilisée par le fichier choisi{counts[i] > 1 ? `, et ${plural(counts[i] - 1, "autre")}` : ""}{:else if counts[i] > 0}{plural(counts[i], "fichier")} de la file{/if}
              </span>
            </span>
            <span class="rl-preset">{presetLabel(rule.presetId)}</span>
          </Button>
        </li>
      {:else}
        <li class="rl-empty">Aucune règle : tous les fichiers suivent « Sinon ».</li>
      {/each}
    </ol>
    <div class="rl-row" class:rl-row--on={selId === FALLBACK}>
      <Button variant="ghost" class="rl-main" data-item={FALLBACK} aria-pressed={selId === FALLBACK} onclick={() => (selectedId = FALLBACK)} onkeydown={onFallbackKey}>
        <span class="rl-text"><span class="rl-when">Sinon</span><span class="rl-sub">Aucune règle ne correspond{fallbackCount > 0 && active ? `, ${plural(fallbackCount, "fichier")} de la file` : ""}</span></span>
        <span class="rl-preset">{fallbackLabel}</span>
      </Button>
    </div>
    <div class="rl-foot">
      {#if confirmReset}
        <span role="alert">Remplacer vos règles par celles par défaut ?</span>
        <Button variant="danger" onclick={doReset}>Remplacer</Button>
        <Button variant="secondary" onclick={() => (confirmReset = false)}>Annuler</Button>
      {:else}<Button variant="ghost" disabled={isDefault} onclick={() => (confirmReset = true)}>Rétablir par défaut…</Button>{/if}
    </div>
  </ServicePanel>

  {#if sel}
    {@const i = selIndex}
    {@const missing = !presetExists(sel.presetId)}
    {@const shadow = shadowedBy(rules, i, presets)}
    <ServicePanel title="Règle {i + 1}" note="{describe(sel)} → {presetLabel(sel.presetId)}">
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
      <ServiceRow label="Le fichier reçoit">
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
      <div class="foot">
        <Button variant="secondary" disabled={i === 0} data-up={sel.id} onclick={() => move(i, -1, sel.id, "data-up")} title="Priorité plus haute (Alt+↑ dans la liste)">Monter</Button>
        <Button variant="secondary" disabled={i === rules.length - 1} data-down={sel.id} onclick={() => move(i, 1, sel.id, "data-down")} title="Priorité plus basse (Alt+↓ dans la liste)">Descendre</Button>
        <Button variant="danger" onclick={() => remove(sel.id)}>Supprimer</Button>
      </div>
    </ServicePanel>
  {:else}
    <ServicePanel title="Sinon" note="Ce que reçoit un fichier qu'aucune règle ne prend">
      {#if fallbackMissing}<div class="ed-notes"><Note tone="warn">Le préréglage choisi n'existe plus : ces fichiers suivent le préréglage global.</Note></div>{/if}
      <ServiceRow
        wrap
        label="Le fichier reçoit"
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
    </ServicePanel>
  {/if}

  <ServicePanel title="Tester les règles" note="Montre la règle qui gagne, et pourquoi">
    <ServiceRow label="Fichier">
      <Segmented options={[{ id: "file", label: "Fichier choisi", disabled: !example }, { id: "sim", label: "Simulé" }]} value={simulated ? "sim" : "file"} onchange={(v) => (simulate = v === "sim")} label="Fichier testé" />
    </ServiceRow>
    {#each AUTO_RULE_KINDS as k (k)}
      <ServiceRow label={KIND_LABELS[k]}>
        {#if simulated}<Select class="w-48" value={simValue(k)} options={valueOptions(k).map((o) => ({ ...o }))} onchange={(v) => setSim(k, v)} aria-label="{KIND_LABELS[k]} du fichier simulé" />
        {:else}<b class="val">{DETECTED[k](tested)}</b>{/if}
      </ServiceRow>
    {/each}
    <ServiceRow label="Règle gagnante" detail={winnerNote} wrap>
      {#if winner >= 0}<Button variant="secondary" onclick={() => (selectedId = rules[winner].id)}>Règle {winner + 1}</Button>{:else}<b class="val">Aucune</b>{/if}
    </ServiceRow>
    <ServiceRow label="Préréglage reçu"><b class="got">{received}</b></ServiceRow>
    <div class="foot">
      <span>{manualRows.length > 0 ? `${plural(manualRows.length, "fichier")} de la file ${manualRows.length > 1 ? "ont un préréglage choisi" : "a un préréglage choisi"} à la main, jamais remplacé.` : "Un choix fait à la main n'est jamais remplacé."}</span>
      {#if manualId && example}
        <Button variant="secondary" disabled={!example.editable || encoder.encoding}
          title={example.editable ? undefined : "En file, en cours ou terminé : son préréglage ne peut plus changer"}
          onclick={() => encoder.releaseFilePresets([example.path])}>{active ? "Rendre aux règles" : "Revenir au global"}</Button>
      {/if}
    </div>
  </ServicePanel>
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
  .rl-foot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-4); min-height: calc(var(--ctl-h-md) + var(--sp-5)); margin-top: auto; padding-top: var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); }

  /* ── Fiche ─────────────────────────────────────────────────────────────── */
  .ed-notes { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-5) 0; }
  .ed-warn { display: flex; align-items: center; gap: var(--sp-4); }
  .ed-warn :global(.note) { flex: 1; min-width: 0; margin: 0; }
  .rl-preset { flex: 0 1 auto; max-width: 45%; text-align: right; font-size: var(--fs-body-lg); font-weight: 600; line-height: 1.42; color: var(--color-text); }
  .foot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-4); min-height: calc(var(--ctl-h-md) + var(--sp-5)); margin-top: auto; padding-top: var(--sp-5); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .foot > span { flex: 1 1 0; }
  .val { font-weight: 600; text-align: right; }
  .got { font-size: var(--fs-display); font-weight: 600; text-align: right; }
</style>
