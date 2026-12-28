<!--
  PresetLangTable — « Langues conservées » de l'onglet Pistes : un seul tableau, une ligne par cas, lu de haut en bas.
    · en tête, les exceptions selon le type de contenu (règles de pistes, par priorité : la première qui correspond
      l'emporte) ; le type se choisit dans la ligne, « Plus de critères » (menu ⋯) ajoute résolution et codecs ;
    · en bas, « Tous les autres » : les langues conservées par défaut (prefs.defaultAudioLangs / defaultSubLangs) ;
    · colonnes Audio / Sous-titres : résumé, un clic ouvre le choix des langues (LangPicker) ; une exception peut
      reprendre les langues de « Tous les autres » (« Comme les autres ») ;
    · colonne Fichiers : fichiers chargés pris par la ligne (évalués avec les règles en cours d'édition).
  L'interrupteur « Exceptions selon le type de contenu » coupe les règles (lignes atténuées, toujours modifiables).
  Ce sont les réglages EN COURS : « Mémoriser avec ce préréglage » les embarque dans le préréglage.
-->
<script lang="ts">
  import "./ruleTable.css";
  import { tick } from "svelte";
  import { Button, Flyout, Menu, MenuItem, MenuSeparator, Select, SettingGroup, SettingRow, Switch } from "#components/base";
  import { ArrowDown, ArrowUp, Ellipsis, GripVertical, ListFilter, Plus, Power, Trash2, TriangleAlert } from "@lucide/svelte";
  import { ALL_LANGS, keepsAllLangs } from "#lib/stores/encoding/allLangs";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { listAnimate } from "#lib/actions/listAnimate";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import { PROFILE_LABELS, detectProfileKey } from "#lib/stores/encoding/contentProfiles";
  import { sortedLangs } from "#lib/stores/naming";
  import { effectiveLangs } from "#lib/fileTable/langs";
  import {
    RESOLUTION_LABELS, CODEC_LABELS, KIND_LABELS, CONTENT_KIND_OPTIONS, sourceInfo,
    type AutoRuleKind, type CodecBucket, type ResolutionBucket, type SourceInfo,
  } from "#lib/stores/encoding/autoPreset";
  import {
    ANY_VALUE as ANY, EXTRA_KINDS, conditionOf, criterionOptions as critOptions, hasExtraCriteria, shownValue, withCriterion,
  } from "#lib/stores/encoding/ruleConditions";
  import {
    moveTrackRule, newTrackRuleId, previewTrackAssignments, resolveTrackSelection, trackRuleSelection, trackRuleShadowedBy,
    type TrackPreview, type TrackRule,
  } from "#lib/stores/encoding/autoTracks";
  import type { AppFile } from "#lib/stores/types";
  import LangPicker from "./LangPicker.svelte";

  let { memorized = false }: { memorized?: boolean } = $props();

  let on = $derived(encoder.autoTracksEnabled);
  let rules = $derived(encoder.autoTrackRules);
  let order = $derived(prefs.langOrder as string[]);
  let defAudio = $derived(prefs.defaultAudioLangs as string[]);
  let defSubs = $derived(prefs.defaultSubLangs as string[]);

  /** Langues proposées : ordre de priorité de l'app, plus celles des règles et des fichiers chargés. */
  let choices = $derived.by(() => {
    const set = new Set<string>(order);
    for (const r of rules) for (const l of [...(r.audio ?? []), ...(r.subs ?? [])]) if (l !== ALL_LANGS) set.add(l);
    for (const f of encoder.files) {
      for (const s of f.streams ?? []) {
        if ((s.codec_type === "audio" || s.codec_type === "subtitle") && s.language) set.add(s.language.toLowerCase());
      }
    }
    return sortedLangs([...set], order);
  });

  /* ── Fichiers chargés, évalués avec les règles en cours d'édition ─────────── */
  interface FileRow {
    path: string;
    filename: string;
    info: SourceInfo;
    preview: TrackPreview;
    audio: string[];
    subs: string[];
    /** Des pistes audio, mais aucune ne correspond : l'encodeur les garde toutes (repli). */
    audioFallback: boolean;
    /** Même repli pour les sous-titres (réglage « Garder les sous-titres… »). */
    subsFallback: boolean;
  }
  let files = $derived.by<FileRow[]>(() => {
    const keyOf = (f: unknown) => detectProfileKey(f as AppFile);
    const manual = (path: string, kind: "audio" | "subs") => (kind === "audio" ? encoder.fileSelAudio : encoder.fileSelSubs).has(path);
    const preview = previewTrackAssignments(encoder.files, rules, keyOf, manual, on);
    return encoder.files.map((f, i) => {
      const rule = trackRuleSelection(f.streams ?? [], keyOf(f), rules, on);
      const selA = resolveTrackSelection(encoder.fileSelAudio.get(f.path), rule.audio, encoder.selAudio).langs;
      const subs = encoder.trackSelFor(f, "subs");
      const presentA = effectiveLangs(f, "audio", encoder.audioOverrides, encoder.subOverrides);
      const presentS = effectiveLangs(f, "subtitle", encoder.audioOverrides, encoder.subOverrides);
      const audio = keepsAllLangs(selA) ? presentA : presentA.filter((l) => selA.has(l));
      return {
        path: f.path, filename: f.filename, info: sourceInfo(f.streams ?? [], keyOf(f)), preview: preview[i],
        audio, subs: presentS.filter((l) => subs.langs.has(l)), subsFallback: subs.unmatched !== undefined, audioFallback: presentA.length > 0 && audio.length === 0,
      };
    });
  });
  const isManual = (r: FileRow) => r.preview.audio === "manual" || r.preview.subs === "manual";
  const takenBy = (r: FileRow, i: number) => r.preview.ruleIndex === i && (r.preview.audio === "rule" || r.preview.subs === "rule");
  let ruleFiles = $derived(rules.map((_, i) => files.filter((r) => takenBy(r, i))));
  let otherFiles = $derived(files.filter((r) => !rules.some((_, i) => takenBy(r, i)) && !(r.preview.audio === "manual" && r.preview.subs === "manual")));
  let manualFiles = $derived(files.filter(isManual));

  /* ── Libellés ──────────────────────────────────────────────────────────────── */
  const condOf = (rule: TrackRule, kind: AutoRuleKind) => conditionOf(rule.conditions, kind);
  const actsOnNothing = (r: TrackRule) => r.audio === null && r.subs === null;

  function warning(rule: TrackRule, i: number): string | null {
    if (actsOnNothing(rule)) return "Audio et sous-titres « Comme les autres » : cette exception ne change rien.";
    const s = trackRuleShadowedBy(rules, i);
    return s >= 0 ? `Jamais appliquée : l'exception ${s + 1} couvre déjà ces cas et passe avant.` : null;
  }

  /* ── Édition ───────────────────────────────────────────────────────────────── */
  function patch(id: string, change: Partial<TrackRule>) {
    encoder.setAutoTrackRules(rules.map((r) => (r.id === id ? { ...r, ...change } : r)));
  }
  const criterionOptions = (rule: TrackRule, kind: AutoRuleKind) => critOptions(rule.conditions, kind);
  function setCriterion(rule: TrackRule, kind: AutoRuleKind, v: string | null) {
    const next = withCriterion(rule.conditions, kind, v);
    if (next) patch(rule.id, { conditions: next });
  }

  /** Lignes dépliées (« Plus de critères ») ; une ligne qui a déjà des critères en plus s'affiche dépliée. */
  let expanded = $state<Record<string, boolean>>({});
  const isExpanded = (r: TrackRule) => expanded[r.id] ?? hasExtraCriteria(r.conditions);

  async function add() {
    const taken = new Set(rules.map((r) => condOf(r, "contentKind")?.value).filter(Boolean));
    const type = CONTENT_KIND_OPTIONS.find((o) => !taken.has(o.value))?.value ?? "movie";
    const id = newTrackRuleId();
    encoder.setAutoTrackRules([...rules, { id, enabled: true, conditions: [{ kind: "contentKind", value: type }], audio: null, subs: null }]);
    if (!on) encoder.setAutoTracksEnabled(true);
    await tick();
    document.querySelector<HTMLElement>(`[data-rt-row="${CSS.escape(id)}"] .rt-type button`)?.focus();
  }

  function remove(id: string) {
    const i = rules.findIndex((r) => r.id === id);
    if (i < 0) return;
    const removed = rules[i];
    encoder.setAutoTrackRules(rules.filter((r) => r.id !== id));
    showUndo(`Exception ${i + 1} supprimée`, () => {
      const cur = encoder.autoTrackRules;
      if (cur.some((r) => r.id === id)) return;
      const back = [...cur];
      back.splice(Math.min(i, back.length), 0, removed);
      encoder.setAutoTrackRules(back);
    });
  }
  const reorder = (from: number, to: number) => encoder.setAutoTrackRules(moveTrackRule(rules, from, to));

  /* Glisser-déposer (poignée) et Alt+↑ / Alt+↓ (n'importe où dans la ligne). */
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
    const row = active?.closest<HTMLElement>("[data-rt-row]");
    const idx = row ? [...row.querySelectorAll<HTMLElement>("button")].indexOf(active as HTMLElement) : -1;
    reorder(i, i + delta);
    await tick();
    const next = document.querySelector<HTMLElement>(`[data-rt-row="${CSS.escape(id)}"]`);
    (idx >= 0 ? next?.querySelectorAll<HTMLElement>("button")[idx] : null)?.focus();
  }
  function onRowKey(e: KeyboardEvent, i: number) {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    void move(i, e.key === "ArrowUp" ? -1 : 1);
  }

  /* Menu ⋯ d'une ligne */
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

  /* Volet « fichiers » */
  const kindText = (info: SourceInfo) => [
    info.profileKey ? PROFILE_LABELS[info.profileKey] : "type inconnu",
    info.resolution ? RESOLUTION_LABELS[info.resolution as ResolutionBucket] : null,
    info.codec ? (CODEC_LABELS[info.codec as CodecBucket] ?? info.codec) : null,
  ].filter(Boolean).join(" · ");
  function keptText(r: FileRow): string {
    const tag = (o: TrackPreview["audio"]) => (o === "manual" ? " (à la main)" : "");
    const audio = r.audioFallback ? "toutes (aucune ne correspond)" : r.audio.join(", ") || "aucune";
    return `Audio ${audio}${tag(r.preview.audio)} · Sous-titres ${r.subsFallback ? "tous (aucun ne correspond)" : r.subs.join(", ") || "aucun"}${tag(r.preview.subs)}`;
  }
  const filesLabel = (n: number) => (n === 0 ? "—" : `${n} fichier${n > 1 ? "s" : ""}`);
</script>

{#snippet fileList(list: FileRow[], title: string, release = false)}
  {#if list.length > 0}
    <h4 class="section-title rt-fl-title">{title}</h4>
    <ul class="rt-fl">
      {#each list as r (r.path)}
        <li class="rt-fl-row">
          <span class="rt-fl-name" title={r.filename}>{r.filename}</span>
          <span class="rt-fl-meta">{kindText(r.info)}</span>
          <span class="rt-fl-meta">{keptText(r)}</span>
          {#if release}
            <Button variant="ghost" size="sm" class="rt-fl-act" disabled={encoder.encoding} onclick={() => encoder.clearFileLangSel(r.path)}>Rendre aux règles</Button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

{#snippet filesCell(list: FileRow[], label: string, extra: FileRow[] = [])}
  {#if list.length === 0 && extra.length === 0}
    <span class="rt-none">—</span>
  {:else}
    <Flyout label="Fichiers chargés : {label}" variant="ghost" triggerClass="rt-files" width={380} placement="bottom-end">
      {#snippet trigger()}{filesLabel(list.length)}{/snippet}
      {#if list.length === 0}<p class="rt-fl-empty">Aucun fichier chargé n'est pris par cette ligne.</p>{/if}
      {@render fileList(list, label)}
      {@render fileList(extra, "Choisis à la main · jamais remplacés", true)}
    </Flyout>
  {/if}
{/snippet}

<SettingGroup
  title="Langues conservées"
  description="Pistes gardées dans le fichier encodé. Lu de haut en bas : la première ligne qui correspond au fichier l'emporte. Une sélection choisie à la main pour un fichier n'est jamais remplacée."
>
  <SettingRow
    title="Exceptions selon le type de contenu"
    description={on
      ? memorized
        ? "Mémorisées avec ce préréglage : les fichiers qui l'utilisent suivent ces exceptions."
        : "Communes : elles s'appliquent aux fichiers dont le préréglage n'a pas les siennes."
      : "Coupé : tous les fichiers gardent les langues de la dernière ligne."}
  >
    <Switch checked={on} label="Exceptions selon le type de contenu" onchange={(v) => encoder.setAutoTracksEnabled(v)} />
  </SettingRow>
  <SettingRow
    title="Garder les sous-titres si aucun ne correspond"
    description={prefs.keepUnmatchedSubs
      ? "Une vidéo sans sous-titre dans ces langues garde tous les siens, comme pour l'audio."
      : "Strict : une vidéo sans sous-titre dans ces langues perd tous les siens."}
  >
    <Switch checked={prefs.keepUnmatchedSubs} label="Garder les sous-titres si aucun ne correspond" onchange={(v) => { prefs.setKeepUnmatchedSubs(v); filesStore.refreshOutputNames(); }} />
  </SettingRow>
</SettingGroup>

<div class="rt rt--two-values" role="table" use:listAnimate={{ add: false }} aria-label="Langues conservées, par ordre de priorité">
  <div class="rt-row rt-head" role="row">
    <span role="columnheader" aria-label="Priorité"></span>
    <span role="columnheader">Si le fichier est</span>
    <span role="columnheader">Audio</span>
    <span role="columnheader">Sous-titres</span>
    <span role="columnheader">Fichiers</span>
    <span role="columnheader" aria-label="Actions"></span>
  </div>

  {#each rules as rule, i (rule.id)}
    {@const warn = warning(rule, i)}
    {@const c = condOf(rule, "contentKind")}
    {@const dim = !on || !rule.enabled}
    <div
      class="rt-row rt-rule"
      class:rt-row--dim={dim}
      class:rt-row--over={dragOver === i && dragFrom !== i}
      class:rt-row--dragging={dragFrom === i}
      role="row"
      tabindex="-1"
      data-rt-row={rule.id}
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
        <Select
          size="sm"
          class="rt-select"
          value={c ? shownValue(c) : ANY}
          onchange={(v) => setCriterion(rule, "contentKind", v)}
          aria-label="Type de contenu — exception {i + 1}"
          options={criterionOptions(rule, "contentKind")}
        />
        {#if warn}<span class="rt-warn" title={warn}><TriangleAlert class="ico-sm" aria-label={warn} /></span>{/if}
        {#if !rule.enabled}<span class="rt-tag">inactive</span>{/if}
      </span>
      <span role="cell"><LangPicker label="Audio — exception {i + 1}" value={rule.audio} {choices} inherit={defAudio} allowAll muted={dim} onchange={(v) => patch(rule.id, { audio: v })} /></span>
      <span role="cell"><LangPicker label="Sous-titres — exception {i + 1}" value={rule.subs} {choices} inherit={defSubs} allowAll muted={dim} onchange={(v) => patch(rule.id, { subs: v })} /></span>
      <span role="cell" class="rt-count">{@render filesCell(ruleFiles[i] ?? [], `exception ${i + 1}`)}</span>
      <span role="cell" class="rt-act">
        <Button variant="ghost" size="sm" aria-label="Actions de l'exception {i + 1}" aria-haspopup="menu" onclick={(e: MouseEvent) => openMenu(e, i)}><Ellipsis class="ico-sm" /></Button>
      </span>

      {#if isExpanded(rule)}
        <div class="rt-more" role="cell">
          <span class="rt-more-lbl">et</span>
          {#each EXTRA_KINDS as k (k)}
            {@const ck = condOf(rule, k)}
            <label class="rt-crit" class:rt-crit--any={!ck}>
              <span>{KIND_LABELS[k]}</span>
              <Select size="sm" class="rt-select" value={ck ? shownValue(ck) : ANY} onchange={(v) => setCriterion(rule, k, v)}
                aria-label="{KIND_LABELS[k]} — exception {i + 1}" options={criterionOptions(rule, k)} />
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
      {#if rules.length === 0}<span class="rt-hint">Ex. : animé → audio japonais, sous-titres français.</span>{/if}
    </span>
  </div>

  <div class="rt-row rt-default" role="row">
    <span role="cell"></span>
    <span role="cell" class="rt-default-lbl">{on && rules.length > 0 ? "Tous les autres" : "Tous les fichiers"}</span>
    <span role="cell"><LangPicker label="Audio — tous les autres" value={defAudio} {choices} allowAll onchange={(v) => prefs.setDefaultAudioLangs(v ?? [])} /></span>
    <span role="cell"><LangPicker label="Sous-titres — tous les autres" value={defSubs} {choices} allowAll onchange={(v) => prefs.setDefaultSubLangs(v ?? [])} /></span>
    <span role="cell" class="rt-count">{@render filesCell(otherFiles, on && rules.length > 0 ? "tous les autres" : "tous les fichiers", manualFiles)}</span>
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
