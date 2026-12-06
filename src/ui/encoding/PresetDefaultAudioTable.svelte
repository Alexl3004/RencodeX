<!--
  PresetDefaultAudioTable — « Audio par défaut » de l'onglet Pistes par défaut : même tableau que les sous-titres par
  défaut (PresetDefaultSubTable), une ligne par règle, lu de haut en bas.
    · une règle s'applique si ses conditions correspondent ET si la piste visée existe : plusieurs lignes « Tout
      fichier » (fre, puis eng…) forment donc une chaîne de repli ;
    · le type se choisit dans la ligne ; « Plus de critères » (menu ⋯) : nombre d'audios, audio / sous-titres contenant,
      nombre de sous-titres ;
    · la piste visée : une langue, et une région facultative (VFF / VFQ) ;
    · « Sinon » : première piste, ou marques de la source conservées (`ifNone`) ;
    · colonne Fichiers : piste que chaque fichier chargé recevrait (même algorithme que le backend, `pickDefaultAudio`).
  Les règles (`prefs.defaultAudioRules`) gardent leur format : c'est le backend Rust qui marque la piste.
  Ce sont les réglages EN COURS : « Mémoriser avec ce préréglage » (onglet Pistes) les embarque dans le préréglage.
-->
<script lang="ts">
  import "./ruleTable.css";
  import { tick } from "svelte";
  import { Button, Flyout, Menu, MenuItem, MenuSeparator, Select, SettingGroup, SettingRow, Switch } from "#components/base";
  import { ArrowDown, ArrowUp, ChevronDown, Ellipsis, GripVertical, ListFilter, Plus, Power, Trash2, TriangleAlert } from "@lucide/svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { listAnimate } from "#lib/actions/listAnimate";
  import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import { langName, sortedLangs } from "#lib/stores/naming";
  import { effectiveLangs } from "#lib/fileTable/langs";
  import { resolveDetection } from "#lib/stores/files/resolveDetection";
  import { moveAt } from "#lib/stores/encoding/ruleConditions";
  import {
    MEDIA_KINDS, MEDIA_KIND_LABELS, cloneDefaultAudioRules, defaultAudioShadowedBy, factoryDefaultAudioRules, pickDefaultAudio,
    type AudioTrackInfo, type DefaultAudioIfNone, type DefaultAudioRule, type DefaultAudioRules, type DefaultAudioWhen,
  } from "#lib/stores/encoding/defaultAudio";
  import type { AppFile, MediaKind } from "#lib/stores/types";
  import LangPicker from "./LangPicker.svelte";

  let cfg = $derived(prefs.defaultAudioRules);
  let on = $derived(cfg.enabled);
  let rules = $derived(cfg.rules);
  let order = $derived(prefs.langOrder as string[]);

  /** Applique une mutation sur une copie des règles puis l'enregistre (assaini côté store). */
  function commit(mut: (r: DefaultAudioRules) => void) {
    const next = cloneDefaultAudioRules(cfg);
    mut(next);
    prefs.setDefaultAudioRules(next);
  }

  const ANY = "";
  const REGIONS = ["FR", "CA", "BE", "CH"];
  const KIND_OPTIONS = [{ value: ANY, label: "Tout fichier" }, ...MEDIA_KINDS.map((k) => ({ value: k as string, label: MEDIA_KIND_LABELS[k] }))];
  const REGION_OPTIONS = [{ value: ANY, label: "Toutes régions" }, ...REGIONS.map((r) => ({ value: r, label: r }))];
  const AUDIO_COUNT_OPTIONS = [{ value: ANY, label: "Indifférent" }, { value: "one", label: "Un seul" }, { value: "many", label: "Plusieurs" }];
  const SUBS_COUNT_OPTIONS = [{ value: ANY, label: "Indifférent" }, { value: "none", label: "Aucun" }, { value: "one", label: "Un seul" }, { value: "many", label: "Plusieurs" }];
  const IF_NONE_OPTIONS = [{ value: "first", label: "Première piste" }, { value: "keep", label: "Inchangée (source)" }];

  /** Langues proposées : ordre de l'app, plus celles des règles et des pistes audio des fichiers chargés. */
  let choices = $derived.by(() => {
    const set = new Set<string>(order);
    for (const r of rules) {
      set.add(r.pick.lang);
      for (const l of [...(r.when.audioInclude ?? []), ...(r.when.subsInclude ?? [])]) set.add(l);
    }
    for (const f of encoder.files) for (const s of f.streams ?? []) if (s.codec_type === "audio" && s.language) set.add(s.language.toLowerCase());
    return sortedLangs([...set], order);
  });
  let langOptions = $derived(choices.map((c) => ({ value: c, label: `${langName(c)} · ${c}` })));

  /* ── Fichiers chargés : piste qui serait marquée ───────────────────────────── */
  interface FileRow { path: string; filename: string; kind: MediaKind; ruleIndex: number; result: string }
  /** Pistes audio de SORTIE d'un fichier (langues conservées ; aucune ne correspond → toutes, comme le backend). */
  function outputAudio(f: AppFile): AudioTrackInfo[] {
    const ov = encoder.audioOverrides[f.path] ?? {};
    const reg = encoder.regionOverrides[f.path] ?? {};
    const sel = encoder.audioSelFor(f);
    const all = (f.streams ?? []).filter((s) => s.codec_type === "audio").map((s) => ({
      lang: ov[s.index] || s.language,
      region: (String(s.index) in reg ? reg[s.index] : s.region) || undefined,
      title: s.title,
    }));
    const kept = all.filter((t) => sel.has(t.lang));
    return kept.length > 0 ? kept : all;
  }
  let files = $derived.by<FileRow[]>(() =>
    encoder.files.map((f) => {
      const kind = resolveDetection(f).kind;
      const tracks = outputAudio(f);
      const keptSubs = encoder.subSelFor(f);
      const subs = [
        ...effectiveLangs(f, "subtitle", encoder.audioOverrides, encoder.subOverrides).filter((l) => keptSubs.has(l)),
        ...(f.external_subs ?? []).map((e) => e.language),
      ];
      if (!on) return { path: f.path, filename: f.filename, kind, ruleIndex: -1, result: "Inchangée (source) : choix coupé" };
      const choice = pickDefaultAudio(tracks, { kind, subs }, cfg);
      const ruleIndex = rules.findIndex((r) => r.id === choice.ruleId);
      const t = choice.index !== null ? tracks[choice.index] : null;
      const result = tracks.length === 0
        ? "Aucune piste audio"
        : t
          ? `Piste ${choice.index! + 1} · ${langName(t.lang)}${t.region ? ` ${t.region}` : ""}`
          : "Inchangée (source)";
      return { path: f.path, filename: f.filename, kind, ruleIndex, result };
    }),
  );
  let ruleFiles = $derived(rules.map((_, i) => files.filter((r) => r.ruleIndex === i)));
  let otherFiles = $derived(files.filter((r) => r.ruleIndex < 0));
  const filesLabel = (n: number) => `${n} fichier${n > 1 ? "s" : ""}`;

  function warning(i: number): string | null {
    const s = defaultAudioShadowedBy(rules, i);
    return s >= 0 ? `Jamais utile : la ligne ${s + 1} vise la même piste avec des conditions plus larges et passe avant.` : null;
  }

  /* ── Édition ───────────────────────────────────────────────────────────────── */
  function setWhen<K extends keyof DefaultAudioWhen>(i: number, key: K, value: DefaultAudioWhen[K] | "" | undefined) {
    commit((r) => {
      const empty = value === "" || value === undefined || (Array.isArray(value) && value.length === 0);
      if (empty) delete r.rules[i].when[key];
      else r.rules[i].when[key] = value as DefaultAudioWhen[K];
    });
  }
  function setPickLang(i: number, lang: string | null) { if (lang) commit((r) => { r.rules[i].pick.lang = lang; }); }
  function setPickRegion(i: number, region: string | null) {
    commit((r) => {
      if (region) r.rules[i].pick.region = region;
      else delete r.rules[i].pick.region;
    });
  }
  const setIfNone = (v: string | null) => commit((r) => { r.ifNone = (v === "keep" ? "keep" : "first") as DefaultAudioIfNone; });

  /** Conditions autres que le type : la ligne s'affiche dépliée si elle en a. */
  const hasExtras = (w: DefaultAudioWhen) => !!(w.audioCount || w.audioInclude?.length || w.subsInclude?.length || w.subsCount);
  let expanded = $state<Record<string, boolean>>({});
  const isExpanded = (r: DefaultAudioRule) => expanded[r.id] ?? hasExtras(r.when);

  async function add() {
    const id = `custom-${Date.now().toString(36)}`;
    commit((r) => {
      r.enabled = true;
      r.rules.push({ id, enabled: true, when: {}, pick: { lang: order[0] ?? "fre" } });
    });
    await tick();
    document.querySelector<HTMLElement>(`[data-da-row="${CSS.escape(id)}"] .rt-type button`)?.focus();
  }
  function remove(i: number) {
    const removed = cloneDefaultAudioRules(cfg).rules[i];
    if (!removed) return;
    commit((r) => { r.rules.splice(i, 1); });
    showUndo(`Règle audio ${i + 1} supprimée`, () => {
      const next = cloneDefaultAudioRules(prefs.defaultAudioRules);
      if (next.rules.some((x) => x.id === removed.id)) return;
      next.rules.splice(Math.min(i, next.rules.length), 0, removed);
      prefs.setDefaultAudioRules(next);
    });
  }
  const reorder = (from: number, to: number) => commit((r) => { r.rules = moveAt(r.rules, from, to); });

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
    const row = active?.closest<HTMLElement>("[data-da-row]");
    const idx = row ? [...row.querySelectorAll<HTMLElement>("button")].indexOf(active as HTMLElement) : -1;
    reorder(i, i + delta);
    await tick();
    const next = document.querySelector<HTMLElement>(`[data-da-row="${CSS.escape(id)}"]`);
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

  /* Jeux prêts à l'emploi : remplacent la liste (annulable) */
  const mk = (lang: string, kind?: MediaKind): DefaultAudioRule => ({ id: `${kind ?? "any"}-${lang}`, enabled: true, when: kind ? { kind } : {}, pick: { lang } });
  const QUICK: { id: string; label: string; hint: string; build: () => DefaultAudioRule[] }[] = [
    { id: "vo", label: "VO d'abord", hint: "Animé → japonais, série / film → anglais, puis japonais › anglais › français", build: () => [mk("jpn", "anime"), mk("eng", "series"), mk("eng", "movie"), mk("jpn"), mk("eng"), mk("fre")] },
    { id: "vf", label: "VF d'abord", hint: "Français partout, puis anglais › japonais", build: () => [mk("fre"), mk("eng"), mk("jpn")] },
    { id: "factory", label: "Réglages d'usine", hint: "Animé → japonais, série / film → anglais, repli français › anglais › japonais", build: () => factoryDefaultAudioRules() },
  ];
  let quickMenu = $state<{ x: number; y: number } | null>(null);
  function openQuick(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    quickMenu = { x: r.right, y: r.bottom + 2 };
  }
  function applyQuick(q: (typeof QUICK)[number]) {
    const before = cloneDefaultAudioRules(cfg);
    commit((r) => { r.enabled = true; r.rules = q.build(); r.ifNone = "first"; });
    expanded = {};
    quickMenu = null;
    showUndo(`Règles « ${q.label} » appliquées`, () => prefs.setDefaultAudioRules(before));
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
            <span class="rt-fl-meta">{MEDIA_KIND_LABELS[r.kind]}</span>
            <span class="rt-fl-meta">{r.result}</span>
          </li>
        {/each}
      </ul>
    </Flyout>
  {/if}
{/snippet}

<SettingGroup
  title="Audio par défaut"
  description="Piste audio que les lecteurs jouent d'office. Lu de haut en bas : la première ligne dont les conditions correspondent ET dont la piste existe l'emporte ; sinon on passe à la suivante. Un commentaire ou une audiodescription n'est choisi que faute de piste normale dans la même langue."
>
  <SettingRow
    title="Choisir la piste audio par défaut"
    description={on ? "Les lignes ci-dessous désignent la piste marquée « par défaut »." : "Coupé : les marques « par défaut » de la source sont conservées."}
  >
    <Switch checked={on} label="Choisir la piste audio par défaut" onchange={(v) => commit((r) => { r.enabled = v; })} />
  </SettingRow>
</SettingGroup>

<div class="rt rt--narrow-crits" role="table" use:listAnimate={{ add: false }} aria-label="Audio par défaut, par ordre de priorité">
  <div class="rt-row rt-head" role="row">
    <span role="columnheader" aria-label="Priorité"></span>
    <span role="columnheader">Si le fichier est</span>
    <span role="columnheader">Piste par défaut</span>
    <span role="columnheader">Fichiers</span>
    <span role="columnheader" class="rt-head-act">
      <Button variant="ghost" size="sm" aria-haspopup="menu" onclick={openQuick} title="Remplacer les lignes par un jeu prêt à l'emploi">
        Jeux prêts à l'emploi<ChevronDown class="ico-sm" aria-hidden="true" />
      </Button>
    </span>
  </div>

  {#each rules as rule, i (rule.id)}
    {@const warn = warning(i)}
    {@const dim = !on || !rule.enabled}
    <div
      class="rt-row rt-rule"
      class:rt-row--dim={dim}
      class:rt-row--over={dragOver === i && dragFrom !== i}
      class:rt-row--dragging={dragFrom === i}
      role="row"
      tabindex="-1"
      data-da-row={rule.id}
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
        <Select size="sm" class="rt-select" value={rule.when.kind ?? ANY} onchange={(v) => setWhen(i, "kind", (v || "") as MediaKind | "")}
          aria-label="Type de contenu — règle audio {i + 1}" options={KIND_OPTIONS} />
        {#if warn}<span class="rt-warn" title={warn}><TriangleAlert class="ico-sm" aria-label={warn} /></span>{/if}
        {#if !rule.enabled}<span class="rt-tag">inactive</span>{/if}
      </span>
      <span role="cell" class="rt-pick">
        <Select size="sm" class="rt-lang" value={rule.pick.lang} onchange={(v) => setPickLang(i, v)}
          aria-label="Langue de la piste par défaut — règle audio {i + 1}"
          options={langOptions.some((o) => o.value === rule.pick.lang) ? langOptions : [{ value: rule.pick.lang, label: rule.pick.lang }, ...langOptions]} />
        <Select size="sm" class="rt-region" value={rule.pick.region ?? ANY} onchange={(v) => setPickRegion(i, v)}
          aria-label="Région de la piste visée — règle audio {i + 1}" options={REGION_OPTIONS} />
      </span>
      <span role="cell" class="rt-count">{@render filesCell(ruleFiles[i] ?? [], `règle ${i + 1}`)}</span>
      <span role="cell" class="rt-act">
        <Button variant="ghost" size="sm" aria-label="Actions de la règle audio {i + 1}" aria-haspopup="menu" onclick={(e: MouseEvent) => openMenu(e, i)}><Ellipsis class="ico-sm" /></Button>
      </span>

      {#if isExpanded(rule)}
        <div class="rt-more" role="cell">
          <span class="rt-more-lbl">et</span>
          <label class="rt-crit" class:rt-crit--any={!rule.when.audioCount}>
            <span>Nombre d'audios</span>
            <Select size="sm" class="rt-select" value={rule.when.audioCount ?? ANY} onchange={(v) => setWhen(i, "audioCount", (v || "") as "one" | "many" | "")}
              aria-label="Nombre d'audios — règle audio {i + 1}" options={AUDIO_COUNT_OPTIONS} />
          </label>
          <span class="rt-crit">
            <span>Audio contenant</span>
            <span class="rt-pickwrap"><LangPicker label="Audio contenant — règle audio {i + 1}" value={rule.when.audioInclude ?? []} {choices} emptyLabel="Indifférent"
              onchange={(v) => setWhen(i, "audioInclude", v ?? [])} /></span>
          </span>
          <span class="rt-crit">
            <span>Sous-titres contenant</span>
            <span class="rt-pickwrap"><LangPicker label="Sous-titres contenant — règle audio {i + 1}" value={rule.when.subsInclude ?? []} {choices} emptyLabel="Indifférent"
              onchange={(v) => setWhen(i, "subsInclude", v ?? [])} /></span>
          </span>
          <label class="rt-crit" class:rt-crit--any={!rule.when.subsCount}>
            <span>Nombre de sous-titres</span>
            <Select size="sm" class="rt-select" value={rule.when.subsCount ?? ANY} onchange={(v) => setWhen(i, "subsCount", (v || "") as "none" | "one" | "many" | "")}
              aria-label="Nombre de sous-titres — règle audio {i + 1}" options={SUBS_COUNT_OPTIONS} />
          </label>
        </div>
      {/if}
    </div>
  {/each}

  <div class="rt-row rt-add" role="row">
    <span role="cell"></span>
    <span role="cell" class="rt-add-cell">
      <Button variant="ghost" size="sm" onclick={add}><Plus class="ico-sm" aria-hidden="true" />Règle</Button>
      {#if rules.length === 0}<span class="rt-hint">Ex. : animé → japonais, puis tout fichier → français.</span>{/if}
    </span>
  </div>

  <div class="rt-row rt-default" role="row">
    <span role="cell"></span>
    <span role="cell" class="rt-default-lbl">Sinon</span>
    <span role="cell" class="rt-pick">
      <Select size="sm" class="rt-lang" value={cfg.ifNone} onchange={setIfNone}
        aria-label="Piste audio par défaut quand aucune règle ne désigne de piste" options={IF_NONE_OPTIONS} />
    </span>
    <span role="cell" class="rt-count">{@render filesCell(otherFiles, on ? "sinon" : "tous les fichiers")}</span>
    <span role="cell"></span>
  </div>
</div>

{#if menu && menuRule}
  {@const i = menu.index}
  {@const rule = menuRule}
  <Menu x={menu.x} y={menu.y} alignEnd label="Actions de la règle audio {i + 1}" onclose={() => (menu = null)}>
    <MenuItem onclick={() => act(() => (expanded = { ...expanded, [rule.id]: !isExpanded(rule) }))}>
      <ListFilter class="ico-sm" aria-hidden="true" />{isExpanded(rule) ? "Moins de critères" : "Plus de critères"}
    </MenuItem>
    <MenuItem disabled={i === 0} hint="Alt+↑" onclick={() => act(() => reorder(i, i - 1))}><ArrowUp class="ico-sm" aria-hidden="true" />Monter</MenuItem>
    <MenuItem disabled={i === rules.length - 1} hint="Alt+↓" onclick={() => act(() => reorder(i, i + 1))}><ArrowDown class="ico-sm" aria-hidden="true" />Descendre</MenuItem>
    <MenuItem onclick={() => act(() => commit((r) => { r.rules[i].enabled = !r.rules[i].enabled; }))}><Power class="ico-sm" aria-hidden="true" />{rule.enabled ? "Désactiver" : "Activer"}</MenuItem>
    <MenuSeparator />
    <MenuItem danger onclick={() => act(() => remove(i))}><Trash2 class="ico-sm" aria-hidden="true" />Supprimer</MenuItem>
  </Menu>
{/if}

{#if quickMenu}
  <Menu x={quickMenu.x} y={quickMenu.y} alignEnd width={340} label="Jeux de règles prêts à l'emploi" onclose={() => (quickMenu = null)}>
    {#each QUICK as q (q.id)}
      <MenuItem wrap note={q.hint} onclick={() => applyQuick(q)}>{q.label}</MenuItem>
    {/each}
  </Menu>
{/if}
