<!--
  PresetDefaultSubTable — « Sous-titres par défaut » de l'onglet Pistes par défaut : même tableau que les langues
  conservées (PresetLangTable), une ligne par cas, lu de haut en bas.
    · en tête, les exceptions selon le type de contenu (par priorité : la première qui correspond l'emporte) ; le type
      se choisit dans la ligne, « Plus de critères » (menu ⋯) ajoute résolution et codecs ;
    · en bas, « Tous les autres » : la valeur commune (prefs.defaultSubLang) ;
    · colonne « Piste par défaut » : Inchangée (flags de la source), Aucune, ou une langue ;
    · colonne Fichiers : fichiers chargés pris par la ligne, avec la piste qui serait marquée.
  Ce sont les réglages EN COURS : « Mémoriser avec ce préréglage » (onglet Pistes) les embarque dans le préréglage.
-->
<script lang="ts">
  import { keepsAllLangs } from "#lib/stores/encoding/allLangs";
  import "./ruleTable.css";
  import { tick } from "svelte";
  import { Button, Flyout, Menu, MenuItem, MenuSeparator, Select, SettingGroup, SettingRow, Switch } from "#components/base";
  import { ArrowDown, ArrowUp, Ellipsis, GripVertical, ListFilter, Plus, Power, Trash2, TriangleAlert } from "@lucide/svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { listAnimate } from "#lib/actions/listAnimate";
  import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import { PROFILE_LABELS, detectProfileKey } from "#lib/stores/encoding/contentProfiles";
  import { langName, sortedLangs } from "#lib/stores/naming";
  import { effectiveLangs } from "#lib/fileTable/langs";
  import {
    CODEC_LABELS, CONTENT_KIND_OPTIONS, KIND_LABELS, RESOLUTION_LABELS, sourceInfo,
    type AutoRuleKind, type CodecBucket, type ResolutionBucket, type SourceInfo,
  } from "#lib/stores/encoding/autoPreset";
  import {
    ANY_VALUE, EXTRA_KINDS, conditionOf, criterionOptions, hasExtraCriteria, moveAt, shownValue, withCriterion,
  } from "#lib/stores/encoding/ruleConditions";
  import {
    defaultSubShadowedBy, newDefaultSubRuleId, pickDefaultSubLang, type DefaultSubRule, type DefaultSubRulesState,
  } from "#lib/stores/encoding/autoDefaultSub";
  import type { AppFile } from "#lib/stores/types";

  let { memorized = false }: { memorized?: boolean } = $props();

  const NONE = "__none__";
  const KEEP = "";

  let subRules = $derived(prefs.defaultSubRules);
  let on = $derived(subRules.enabled);
  let rules = $derived(subRules.rules);
  let fallback = $derived(prefs.defaultSubLang);
  let order = $derived(prefs.langOrder as string[]);

  function commit(next: Partial<DefaultSubRulesState>) {
    prefs.setDefaultSubRules({ ...subRules, ...next });
  }
  const setRules = (next: DefaultSubRule[]) => commit({ rules: next });
  function patch(id: string, change: Partial<DefaultSubRule>) {
    setRules(rules.map((r) => (r.id === id ? { ...r, ...change } : r)));
  }

  /** Langues proposées : ordre de l'app, plus celles des règles et des sous-titres des fichiers chargés. */
  let choices = $derived.by(() => {
    const set = new Set<string>(order);
    for (const r of rules) if (r.lang && r.lang !== NONE) set.add(r.lang);
    if (fallback && fallback !== NONE) set.add(fallback);
    for (const f of encoder.files) for (const s of f.streams ?? []) if (s.codec_type === "subtitle" && s.language) set.add(s.language.toLowerCase());
    return sortedLangs([...set], order);
  });
  let valueOptions = $derived([
    { value: KEEP, label: "Inchangée (source)" },
    { value: NONE, label: "Aucune" },
    ...choices.map((c) => ({ value: c, label: `${langName(c)} · ${c}` })),
  ]);

  /** Langues de sous-titres gardées quelque part (ligne commune ou une exception des langues conservées). */
  let keptSomewhere = $derived(new Set<string>([...(prefs.defaultSubLangs as string[]), ...encoder.autoTrackRules.flatMap((r) => r.subs ?? [])]));
  let keepsAll = $derived(keepsAllLangs(keptSomewhere));
  function warning(rule: DefaultSubRule, i: number): string | null {
    const s = defaultSubShadowedBy(rules, i);
    if (s >= 0) return `Jamais appliquée : l'exception ${s + 1} couvre déjà ces cas et passe avant.`;
    if (rule.lang && rule.lang !== NONE && !keepsAll && !keptSomewhere.has(rule.lang)) {
      return `« ${langName(rule.lang)} » n'est gardée par aucune ligne des langues conservées (onglet Pistes) : rien ne serait marqué.`;
    }
    return null;
  }
  let fallbackWarn = $derived(
    fallback && fallback !== NONE && !keepsAll && !keptSomewhere.has(fallback)
      ? `« ${langName(fallback)} » n'est gardée par aucune ligne des langues conservées (onglet Pistes) : rien ne serait marqué.`
      : null,
  );

  /* ── Fichiers chargés, évalués avec les exceptions en cours d'édition ──────── */
  interface FileRow { path: string; filename: string; info: SourceInfo; ruleIndex: number; lang: string; present: boolean }
  let files = $derived.by<FileRow[]>(() =>
    encoder.files.map((f) => {
      const key = detectProfileKey(f as AppFile);
      const pick = pickDefaultSubLang(f.streams ?? [], key, subRules, fallback);
      const kept = encoder.subSelFor(f);
      const out = [
        ...effectiveLangs(f, "subtitle", encoder.audioOverrides, encoder.subOverrides).filter((l) => kept.has(l)),
        ...(f.external_subs ?? []).map((e) => e.language),
      ];
      return {
        path: f.path, filename: f.filename, info: sourceInfo(f.streams ?? [], key),
        ruleIndex: pick.ruleIndex, lang: pick.lang, present: out.includes(pick.lang),
      };
    }),
  );
  let ruleFiles = $derived(rules.map((_, i) => files.filter((r) => r.ruleIndex === i)));
  let otherFiles = $derived(files.filter((r) => r.ruleIndex < 0));

  const valueText = (lang: string) => (lang === KEEP ? "inchangée (source)" : lang === NONE ? "aucune" : langName(lang));
  function resultText(r: FileRow): string {
    if (r.lang === KEEP || r.lang === NONE) return `Par défaut : ${valueText(r.lang)}`;
    return r.present ? `Par défaut : ${langName(r.lang)}` : `${langName(r.lang)} absente de la sortie : rien n'est marqué`;
  }
  const kindText = (info: SourceInfo) => [
    info.profileKey ? PROFILE_LABELS[info.profileKey] : "type inconnu",
    info.resolution ? RESOLUTION_LABELS[info.resolution as ResolutionBucket] : null,
    info.codec ? (CODEC_LABELS[info.codec as CodecBucket] ?? info.codec) : null,
  ].filter(Boolean).join(" · ");
  const filesLabel = (n: number) => `${n} fichier${n > 1 ? "s" : ""}`;

  /* ── Édition ───────────────────────────────────────────────────────────────── */
  function setCriterion(rule: DefaultSubRule, kind: AutoRuleKind, v: string | null) {
    const next = withCriterion(rule.conditions, kind, v);
    if (next) patch(rule.id, { conditions: next });
  }
  let expanded = $state<Record<string, boolean>>({});
  const isExpanded = (r: DefaultSubRule) => expanded[r.id] ?? hasExtraCriteria(r.conditions);

  async function add() {
    const taken = new Set(rules.map((r) => conditionOf(r.conditions, "contentKind")?.value).filter(Boolean));
    const type = CONTENT_KIND_OPTIONS.find((o) => !taken.has(o.value))?.value ?? "movie";
    const id = newDefaultSubRuleId();
    commit({ enabled: true, rules: [...rules, { id, enabled: true, conditions: [{ kind: "contentKind", value: type }], lang: fallback }] });
    await tick();
    document.querySelector<HTMLElement>(`[data-ds-row="${CSS.escape(id)}"] .rt-type button`)?.focus();
  }
  function remove(id: string) {
    const i = rules.findIndex((r) => r.id === id);
    if (i < 0) return;
    const removed = rules[i];
    setRules(rules.filter((r) => r.id !== id));
    showUndo(`Exception ${i + 1} supprimée`, () => {
      const cur = prefs.defaultSubRules;
      if (cur.rules.some((r) => r.id === id)) return;
      const back = [...cur.rules];
      back.splice(Math.min(i, back.length), 0, removed);
      prefs.setDefaultSubRules({ ...cur, rules: back });
    });
  }
  const reorder = (from: number, to: number) => setRules(moveAt(rules, from, to));

  let dragFrom = $state<number | null>(null);
  let dragOver = $state<number | null>(null);
  function onDrop(to: number) {
    if (dragFrom !== null) reorder(dragFrom, to);
    dragFrom = null;
    dragOver = null;
  }
  async function move(i: number, delta: -1 | 1) {
    if (i + delta < 0 || i + delta >= rules.length) return;
    const id = rules[i].id;
    const active = document.activeElement as HTMLElement | null;
    const row = active?.closest<HTMLElement>("[data-ds-row]");
    const idx = row ? [...row.querySelectorAll<HTMLElement>("button")].indexOf(active as HTMLElement) : -1;
    reorder(i, i + delta);
    await tick();
    const next = document.querySelector<HTMLElement>(`[data-ds-row="${CSS.escape(id)}"]`);
    (idx >= 0 ? next?.querySelectorAll<HTMLElement>("button")[idx] : null)?.focus();
  }
  function onRowKey(e: KeyboardEvent, i: number) {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    void move(i, e.key === "ArrowUp" ? -1 : 1);
  }

  let menu = $state<{ x: number; y: number; index: number } | null>(null);
  function openMenu(e: MouseEvent, index: number) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu = { x: r.right, y: r.bottom + 2, index };
  }
  let menuRule = $derived(menu ? rules[menu.index] ?? null : null);
  function act(fn: () => void) {
    fn();
    menu = null;
  }
</script>

{#snippet filesCell(list: FileRow[], label: string)}
  {#if list.length === 0}
    <span class="rt-none">—</span>
  {:else}
    <Flyout label="Fichiers chargés : {label}" variant="ghost" triggerClass="rt-files" width={380} placement="bottom-end">
      {#snippet trigger()}{filesLabel(list.length)}{/snippet}
      <h4 class="section-title rt-fl-title">{label}</h4>
      <ul class="rt-fl">
        {#each list as r (r.path)}
          <li class="rt-fl-row">
            <span class="rt-fl-name" title={r.filename}>{r.filename}</span>
            <span class="rt-fl-meta">{kindText(r.info)}</span>
            <span class="rt-fl-meta" class:rt-fl-warn={!r.present && r.lang !== KEEP && r.lang !== NONE}>{resultText(r)}</span>
          </li>
        {/each}
      </ul>
    </Flyout>
  {/if}
{/snippet}

<SettingGroup
  title="Sous-titres par défaut"
  description="Piste de sous-titres que les lecteurs affichent d'office. Lu de haut en bas : la première ligne qui correspond au fichier l'emporte. Si plusieurs pistes ont la langue choisie, la piste complète est préférée à une piste « forcée » ou pour sourds et malentendants."
>
  <SettingRow
    title="Exceptions selon le type de contenu"
    description={on
      ? memorized
        ? "Mémorisées avec ce préréglage (onglet Pistes) : les fichiers qui l'utilisent suivent ces exceptions."
        : "Communes : elles s'appliquent aux fichiers dont le préréglage n'a pas les siennes."
      : "Coupé : tous les fichiers prennent la valeur de la dernière ligne."}
  >
    <Switch checked={on} label="Exceptions des sous-titres par défaut selon le type de contenu" onchange={(v) => commit({ enabled: v })} />
  </SettingRow>
</SettingGroup>

<div class="rt" role="table" use:listAnimate={{ add: false }} aria-label="Sous-titres par défaut, par ordre de priorité">
  <div class="rt-row rt-head" role="row">
    <span role="columnheader" aria-label="Priorité"></span>
    <span role="columnheader">Si le fichier est</span>
    <span role="columnheader">Piste par défaut</span>
    <span role="columnheader">Fichiers</span>
    <span role="columnheader" aria-label="Actions"></span>
  </div>

  {#each rules as rule, i (rule.id)}
    {@const warn = warning(rule, i)}
    {@const c = conditionOf(rule.conditions, "contentKind")}
    {@const dim = !on || !rule.enabled}
    <div
      class="rt-row rt-rule"
      class:rt-row--dim={dim}
      class:rt-row--over={dragOver === i && dragFrom !== i}
      class:rt-row--dragging={dragFrom === i}
      role="row"
      tabindex="-1"
      data-ds-row={rule.id}
      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
      onkeydown={(e) => onRowKey(e, i)}
      ondragover={(e) => { e.preventDefault(); dragOver = i; }}
      ondrop={() => onDrop(i)}
    >
      <span role="cell" class="rt-rank">
        <span
          class="rt-grip"
          role="button"
          tabindex="-1"
          aria-label="Glisser pour changer la priorité (Alt+↑ / Alt+↓)"
          title="Glisser pour changer la priorité (Alt+↑ / Alt+↓)"
          draggable="true"
          ondragstart={() => (dragFrom = i)}
          ondragend={() => { dragFrom = null; dragOver = null; }}
        ><GripVertical class="ico-sm" aria-hidden="true" /></span>
        <span class="rt-n">{i + 1}</span>
      </span>
      <span role="cell" class="rt-type">
        <Select size="sm" class="rt-select" value={c ? shownValue(c) : ANY_VALUE} onchange={(v) => setCriterion(rule, "contentKind", v)}
          aria-label="Type de contenu — exception {i + 1}" options={criterionOptions(rule.conditions, "contentKind")} />
        {#if warn}<span class="rt-warn" title={warn}><TriangleAlert class="ico-sm" aria-label={warn} /></span>{/if}
        {#if !rule.enabled}<span class="rt-tag">inactive</span>{/if}
      </span>
      <span role="cell">
        <Select size="sm" class="rt-value" value={rule.lang} onchange={(v) => patch(rule.id, { lang: v ?? KEEP })}
          aria-label="Piste de sous-titres par défaut — exception {i + 1}" options={valueOptions} />
      </span>
      <span role="cell" class="rt-count">{@render filesCell(ruleFiles[i] ?? [], `exception ${i + 1}`)}</span>
      <span role="cell" class="rt-act">
        <Button variant="ghost" size="sm" aria-label="Actions de l'exception {i + 1}" aria-haspopup="menu" onclick={(e: MouseEvent) => openMenu(e, i)}><Ellipsis class="ico-sm" /></Button>
      </span>

      {#if isExpanded(rule)}
        <div class="rt-more" role="cell">
          <span class="rt-more-lbl">et</span>
          {#each EXTRA_KINDS as k (k)}
            {@const ck = conditionOf(rule.conditions, k)}
            <label class="rt-crit" class:rt-crit--any={!ck}>
              <span>{KIND_LABELS[k]}</span>
              <Select size="sm" class="rt-select" value={ck ? shownValue(ck) : ANY_VALUE} onchange={(v) => setCriterion(rule, k, v)}
                aria-label="{KIND_LABELS[k]} — exception {i + 1}" options={criterionOptions(rule.conditions, k)} />
            </label>
          {/each}
        </div>
      {/if}
    </div>
  {/each}

  <div class="rt-row rt-add" role="row">
    <span role="cell"></span>
    <span role="cell" class="rt-add-cell">
      <Button variant="ghost" size="sm" onclick={add}><Plus class="ico-sm" aria-hidden="true" />Exception</Button>
      {#if rules.length === 0}<span class="rt-hint">Ex. : animé → sous-titres français affichés d'office.</span>{/if}
    </span>
  </div>

  <div class="rt-row rt-default" role="row">
    <span role="cell"></span>
    <span role="cell" class="rt-type">
      <span class="rt-default-lbl">{on && rules.length > 0 ? "Tous les autres" : "Tous les fichiers"}</span>
      {#if fallbackWarn}<span class="rt-warn" title={fallbackWarn}><TriangleAlert class="ico-sm" aria-label={fallbackWarn} /></span>{/if}
    </span>
    <span role="cell">
      <Select size="sm" class="rt-value" value={fallback} onchange={(v) => prefs.setDefaultSubLang(v ?? KEEP)}
        aria-label="Piste de sous-titres par défaut — tous les autres" options={valueOptions} />
    </span>
    <span role="cell" class="rt-count">{@render filesCell(otherFiles, on && rules.length > 0 ? "tous les autres" : "tous les fichiers")}</span>
    <span role="cell"></span>
  </div>
</div>

{#if menu && menuRule}
  {@const i = menu.index}
  {@const rule = menuRule}
  <Menu x={menu.x} y={menu.y} alignEnd label="Actions de l'exception {i + 1}" onclose={() => (menu = null)}>
    <MenuItem onclick={() => act(() => (expanded = { ...expanded, [rule.id]: !isExpanded(rule) }))}>
      <ListFilter class="ico-sm" aria-hidden="true" />{isExpanded(rule) ? "Moins de critères" : "Plus de critères"}
    </MenuItem>
    <MenuItem disabled={i === 0} hint="Alt+↑" onclick={() => act(() => reorder(i, i - 1))}><ArrowUp class="ico-sm" aria-hidden="true" />Monter</MenuItem>
    <MenuItem disabled={i === rules.length - 1} hint="Alt+↓" onclick={() => act(() => reorder(i, i + 1))}><ArrowDown class="ico-sm" aria-hidden="true" />Descendre</MenuItem>
    <MenuItem onclick={() => act(() => patch(rule.id, { enabled: !rule.enabled }))}><Power class="ico-sm" aria-hidden="true" />{rule.enabled ? "Désactiver" : "Activer"}</MenuItem>
    <MenuSeparator />
    <MenuItem danger onclick={() => act(() => remove(rule.id))}><Trash2 class="ico-sm" aria-hidden="true" />Supprimer</MenuItem>
  </Menu>
{/if}
