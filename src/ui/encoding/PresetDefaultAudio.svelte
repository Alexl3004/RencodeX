<script lang="ts">
  import { Button, Field, Note, Segmented, Select, SettingGroup, SettingRow, Switch } from "#components/base";
  import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import { LANG_NAMES } from "#lib/stores/naming";
  import {
    ChevronDown, ChevronUp, GripVertical, Trash2, Plus, Play, SlidersHorizontal,
  } from "@lucide/svelte";
  import {
    MEDIA_KINDS,
    MEDIA_KIND_LABELS,
    pickDefaultAudio,
    whenMatches,
    cloneDefaultAudioRules,
    factoryDefaultAudioRules,
    type DefaultAudioRule,
    type DefaultAudioRules,
    type DefaultAudioWhen,
    type DefaultAudioIfNone,
  } from "#lib/stores/encoding/defaultAudio";
  import type { MediaKind } from "#lib/stores/types";

  let {
    part,
  }: {
    /** « rules » : interrupteur + règles + « si aucune règle » ; « start » : démarrage rapide + aperçu (accordéons) + note. */
    part: "rules" | "start";
  } = $props();

  let quickOpen = $state(false);
  let previewOpen = $state(false);

  let langOrder = $state<string[]>([...prefs.langOrder]);
  $effect(() => { langOrder = [...prefs.langOrder]; });

  function langLabel(code: string) {
    return LANG_NAMES[code] ?? code.toUpperCase();
  }

  const REGIONS = ["FR", "CA", "BE", "CH"];
  let audioRules = $derived(prefs.defaultAudioRules);

  /** Applique une mutation sur une copie des règles puis la persiste (assaini côté store). */
  function commit(mut: (r: DefaultAudioRules) => void) {
    const next = cloneDefaultAudioRules(audioRules);
    mut(next);
    prefs.setDefaultAudioRules(next);
  }
  function setEnabled(v: boolean) { commit((r) => { r.enabled = v; }); }
  function setIfNone(v: DefaultAudioIfNone) { commit((r) => { r.ifNone = v; }); }

  // ── Démarrages rapides : remplacent la liste par un jeu de règles prêt à l'emploi ──
  const mk = (lang: string, kind?: MediaKind): DefaultAudioRule => ({
    id: `${kind ?? "any"}-${lang}`,
    enabled: true,
    when: kind ? { kind } : {},
    pick: { lang },
  });
  const QUICK: { id: string; label: string; hint: string; build: () => DefaultAudioRule[] }[] = [
    {
      id: "vo",
      label: "VO d'abord",
      hint: "Animé → japonais, série/film → anglais, puis japonais › anglais › français",
      build: () => [mk("jpn", "anime"), mk("eng", "series"), mk("eng", "movie"), mk("jpn"), mk("eng"), mk("fre")],
    },
    {
      id: "vf",
      label: "VF d'abord",
      hint: "Français partout, puis anglais › japonais",
      build: () => [mk("fre"), mk("eng"), mk("jpn")],
    },
    {
      id: "factory",
      label: "Réglages d'usine",
      hint: "Animé → japonais, série/film → anglais, repli français › anglais › japonais",
      build: () => factoryDefaultAudioRules(),
    },
  ];
  function applyQuick(q: (typeof QUICK)[number]) {
    commit((r) => { r.rules = q.build(); r.ifNone = "first"; });
    openRules = new Set();
  }

  // ── Édition des règles ──
  function toggleRule(i: number) { commit((r) => { r.rules[i].enabled = !r.rules[i].enabled; }); }
  function removeRule(i: number) {
    const removed = cloneDefaultAudioRules(audioRules).rules[i];
    if (!removed) return;
    commit((r) => { r.rules.splice(i, 1); });
    // L'annulation relit l'état courant (la section a pu être fermée entre-temps).
    showUndo(`Règle audio ${i + 1} supprimée`, () => {
      const next = cloneDefaultAudioRules(prefs.defaultAudioRules);
      next.rules.splice(Math.min(i, next.rules.length), 0, removed);
      prefs.setDefaultAudioRules(next);
    });
  }
  function moveRule(from: number, to: number) {
    if (from === to || to < 0 || to >= audioRules.rules.length) return;
    commit((r) => {
      const [x] = r.rules.splice(from, 1);
      r.rules.splice(to, 0, x);
    });
  }
  function addRule() {
    const id = `custom-${Date.now().toString(36)}`;
    commit((r) => {
      r.rules.push({ id, enabled: true, when: {}, pick: { lang: langOrder[0] ?? "fre" } });
    });
    openRules = new Set([...openRules, id]);
  }
  function setWhen<K extends keyof DefaultAudioWhen>(i: number, key: K, value: DefaultAudioWhen[K] | "") {
    commit((r) => {
      if (value === "" || value === undefined) delete r.rules[i].when[key];
      else r.rules[i].when[key] = value as DefaultAudioWhen[K];
    });
  }
  function parseLangs(raw: string): string[] | "" {
    const list = raw.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    return list.length ? list : "";
  }
  function setPickLang(i: number, lang: string) { commit((r) => { r.rules[i].pick.lang = lang; }); }
  function setPickRegion(i: number, region: string) {
    commit((r) => {
      if (region) r.rules[i].pick.region = region;
      else delete r.rules[i].pick.region;
    });
  }

  let openRules = $state<Set<string>>(new Set());
  function toggleOpen(id: string) {
    const o = new Set(openRules);
    o.has(id) ? o.delete(id) : o.add(id);
    openRules = o;
  }

  let dragFrom = $state<number | null>(null);
  let dragOver = $state<number | null>(null);
  function onDrop(to: number) {
    if (dragFrom !== null) moveRule(dragFrom, to);
    dragFrom = null;
    dragOver = null;
  }

  /** Conditions autres que le type (le type est éditable directement dans la ligne). */
  function extraChips(w: DefaultAudioWhen): { kind: "audio" | "sub"; label: string }[] {
    const c: { kind: "audio" | "sub"; label: string }[] = [];
    if (w.audioCount) c.push({ kind: "audio", label: w.audioCount === "many" ? "plusieurs audios" : "1 audio" });
    if (w.audioInclude?.length) c.push({ kind: "audio", label: `audio avec ${w.audioInclude.join("/").toUpperCase()}` });
    if (w.subsInclude?.length) c.push({ kind: "sub", label: `ST avec ${w.subsInclude.join("/").toUpperCase()}` });
    if (w.subsCount) c.push({ kind: "sub", label: { none: "sans ST", one: "1 ST", many: "plusieurs ST" }[w.subsCount] });
    return c;
  }

  /** Phrase lisible d'une règle (utilisée dans l'aperçu). */
  function ruleSentence(r: DefaultAudioRule): string {
    const parts: string[] = [r.when.kind ? MEDIA_KIND_LABELS[r.when.kind] : "Tout fichier"];
    parts.push(...extraChips(r.when).map((c) => c.label));
    const region = r.pick.region ? ` ${r.pick.region}` : "";
    return `${parts.join(" · ")} → ${langLabel(r.pick.lang)}${region}`;
  }

  // ── Aperçu en direct ────────────────────────────────────────────────────
  type PvTrack = { lang: string; region: string; commentary: boolean };
  let pvKind = $state<MediaKind>("anime");
  let pvAudio = $state<PvTrack[]>([
    { lang: "jpn", region: "", commentary: false },
    { lang: "fre", region: "", commentary: false },
  ]);
  let pvSubs = $state<string[]>(["fre"]);

  const SCENARIOS: { label: string; kind: MediaKind; audio: [string, string][]; subs: string[] }[] = [
    { label: "Animé VO + VF", kind: "anime", audio: [["jpn", ""], ["fre", ""]], subs: ["fre"] },
    { label: "Série VF + VO", kind: "series", audio: [["fre", ""], ["eng", ""]], subs: [] },
    { label: "Film VF + VO", kind: "movie", audio: [["fre", ""], ["eng", ""]], subs: ["fre"] },
    { label: "Film VFQ + VFF", kind: "movie", audio: [["fre", "CA"], ["fre", "FR"]], subs: [] },
  ];
  function loadScenario(s: (typeof SCENARIOS)[number]) {
    pvKind = s.kind;
    pvAudio = s.audio.map(([lang, region]) => ({ lang, region, commentary: false }));
    pvSubs = [...s.subs];
  }
  function togglePvSub(l: string) {
    pvSubs = pvSubs.includes(l) ? pvSubs.filter((x) => x !== l) : [...pvSubs, l];
  }
  function pvInfo() {
    return pvAudio.map((a) => ({
      lang: a.lang,
      region: a.region || undefined,
      title: a.commentary ? "Commentary" : undefined,
    }));
  }
  let pvChoice = $derived(pickDefaultAudio(pvInfo(), { kind: pvKind, subs: pvSubs }, audioRules));
  let pvRuleIndex = $derived(audioRules.rules.findIndex((r) => r.id === pvChoice.ruleId));

  /** État de chaque règle face à l'aperçu : décide / conditions non remplies / piste absente / jamais évaluée. */
  type RuleState = "hit" | "nomatch" | "missing" | "skipped" | "off";
  function ruleState(r: DefaultAudioRule, i: number): RuleState {
    if (!r.enabled) return "off";
    if (pvRuleIndex >= 0 && i === pvRuleIndex) return "hit";
    if (pvRuleIndex >= 0 && i > pvRuleIndex) return "skipped";
    const tracks = pvInfo();
    if (!whenMatches(r.when, tracks, { kind: pvKind, subs: pvSubs })) return "nomatch";
    const found = pickDefaultAudio(tracks, { kind: pvKind, subs: pvSubs }, { rules: [r], ifNone: "keep" });
    return found.index === null ? "missing" : "skipped";
  }
  const STATE_LABEL: Record<RuleState, string> = {
    hit: "Choisie",
    nomatch: "Conditions non remplies",
    missing: "Piste absente",
    skipped: "",
    off: "",
  };

  const IF_NONE = [
    { id: "first", label: "Première piste" },
    { id: "keep", label: "Inchangé" },
  ] as const;
</script>

{#if part === "rules"}
<SettingGroup title="Audio par défaut" description="Piste audio que les lecteurs jouent d'office dans le fichier encodé.">
    <SettingRow
      title="Choisir la piste audio par défaut"
      description={audioRules.enabled
        ? "Les règles ci-dessous désignent la piste marquée « par défaut »."
        : "Inchangé : les marques « par défaut » de la source sont conservées."}
    >
      <Switch checked={audioRules.enabled} label="Choisir la piste audio par défaut" onchange={setEnabled} />
    </SettingRow>
  </SettingGroup>


  {#if audioRules.enabled}
    <!-- 3 · Règles -->
    <SettingGroup
      title="Règles de la piste audio par défaut"
      description="Les règles sont lues de haut en bas : la première dont les conditions correspondent et dont la piste existe l'emporte."
      padded
    >
      <!-- Tableau compact : une ligne par règle, colonnes alignées (en-tête), actions au survol / focus. -->
      <div class="rules-head" aria-hidden="true">
        <span></span><span>#</span><span></span><span>Si le contenu est</span><span></span><span>Piste par défaut</span><span>Conditions</span><span></span>
      </div>
      <ol class="rules">
        {#each audioRules.rules as rule, i (rule.id)}
          {@const st = ruleState(rule, i)}
          {@const extras = extraChips(rule.when)}
          <li
            class="rule rule--{st}"
            class:rule--over={dragOver === i && dragFrom !== i}
            class:rule--dragging={dragFrom === i}
            ondragover={(e) => { e.preventDefault(); dragOver = i; }}
            ondrop={() => onDrop(i)}
          >
            <div class="rule-main">
              <span
                class="grip"
                role="button"
                tabindex="-1"
                aria-label="Glisser pour réordonner"
                draggable="true"
                ondragstart={() => (dragFrom = i)}
                ondragend={() => { dragFrom = null; dragOver = null; }}
              ><GripVertical class="ico-sm" /></span>

              <span class="rank">{i + 1}</span>

              <Switch checked={rule.enabled} label="Activer la règle" onchange={() => toggleRule(i)} />

              <Select size="sm" value={rule.when.kind ?? ""}
                aria-label="Type de contenu"
                onchange={(v) => setWhen(i, "kind", v as DefaultAudioWhen["kind"] | "")}
                options={[{ value: "", label: "tout fichier" }, ...MEDIA_KINDS.map((k) => ({ value: k as string, label: MEDIA_KIND_LABELS[k] }))]}
              />

              <span class="arrow" aria-hidden="true">→</span>

              <Select
                size="sm"
                value={rule.pick.lang}
                onchange={(v) => setPickLang(i, v)}
                aria-label="Langue de la piste par défaut"
                options={[
                  ...langOrder.map((code) => ({ value: code, label: langLabel(code) })),
                  ...(langOrder.includes(rule.pick.lang) ? [] : [{ value: rule.pick.lang, label: rule.pick.lang.toUpperCase() }]),
                ]}
              />
              <span class="rule-conds">
                {#each extras as c}
                  <button type="button" class="chip-tag" onclick={() => toggleOpen(rule.id)}
                    title="Modifier les conditions">{c.label}</button>
                {/each}
                {#if rule.pick.region}<span class="chip-tag">{rule.pick.region}</span>{/if}
                {#if STATE_LABEL[st]}
                  <span class="state state--{st}">{STATE_LABEL[st]}</span>
                {/if}
              </span>

              <span class="rule-actions">
                <Button variant="ghost" size="sm" onclick={() => toggleOpen(rule.id)}
                  aria-expanded={openRules.has(rule.id)} aria-label="Conditions avancées" title="Conditions avancées">
                  <SlidersHorizontal class="ico" />
                </Button>
                <Button variant="ghost" size="sm" class="rule-move" disabled={i === 0} onclick={() => moveRule(i, i - 1)}
                  aria-label="Monter" title="Monter"><ChevronUp class="ico" /></Button>
                <Button variant="ghost" size="sm" class="rule-move" disabled={i === audioRules.rules.length - 1}
                  onclick={() => moveRule(i, i + 1)} aria-label="Descendre" title="Descendre">
                  <ChevronDown class="ico" /></Button>
                <Button variant="ghost" size="sm" class="btn-del" onclick={() => removeRule(i)}
                  aria-label="Supprimer la règle" title="Supprimer"><Trash2 class="ico" /></Button>
              </span>
            </div>

            {#if openRules.has(rule.id)}
              <div class="rule-edit">
                <label class="field">
                  <span>Nombre d'audios</span>
                  <Select size="sm" value={rule.when.audioCount ?? ""}
                    onchange={(v) => setWhen(i, "audioCount", v as "one" | "many" | "")}
                    options={[{ value: "", label: "Indifférent" }, { value: "one", label: "Un seul" }, { value: "many", label: "Plusieurs" }]}
                  />
                </label>
                <label class="field">
                  <span>Région de la piste visée</span>
                  <Select size="sm" value={rule.pick.region ?? ""}
                    onchange={(v) => setPickRegion(i, v)}
                    options={[{ value: "", label: "Toutes" }, ...REGIONS.map((r) => ({ value: r as string, label: r }))]}
                  />
                </label>
                <label class="field">
                  <span>Audio contenant</span>
                  <Field size="sm"
                    placeholder="jpn, kor…"
                    value={(rule.when.audioInclude ?? []).join(", ")}
                    onchange={(e) => setWhen(i, "audioInclude", parseLangs(e.currentTarget.value))}
                  />
                </label>
                <label class="field">
                  <span>Sous-titres contenant</span>
                  <Field size="sm"
                    placeholder="fre, eng…"
                    value={(rule.when.subsInclude ?? []).join(", ")}
                    onchange={(e) => setWhen(i, "subsInclude", parseLangs(e.currentTarget.value))}
                  />
                </label>
                <label class="field">
                  <span>Nombre de sous-titres</span>
                  <Select size="sm" value={rule.when.subsCount ?? ""}
                    onchange={(v) => setWhen(i, "subsCount", v as "none" | "one" | "many" | "")}
                    options={[{ value: "", label: "Indifférent" }, { value: "none", label: "Aucun" }, { value: "one", label: "Un seul" }, { value: "many", label: "Plusieurs" }]}
                  />
                </label>
              </div>
            {/if}
          </li>
        {/each}
      </ol>
      <!-- Pied du tableau : ajout, et ce qui se passe quand aucune règle ne désigne de piste. -->
      <div class="add">
        <Button variant="ghost" size="sm" onclick={addRule}><Plus class="ico" /> Ajouter une règle</Button>
        <span class="add-gap"></span>
        <span class="muted" title={audioRules.ifNone === "first" ? "La première piste est marquée par défaut." : "Ne touche pas aux réglages de la source."}>Sans règle applicable</span>
        <Segmented compact options={IF_NONE} value={audioRules.ifNone} onchange={setIfNone} label="Comportement sans règle applicable" />
      </div>
    </SettingGroup>

  {/if}
{:else}
  {#if audioRules.enabled}
    <!-- 1 · Démarrage rapide -->
    <SettingGroup title="Démarrage rapide" description="Remplace la liste de règles par un jeu prêt à l'emploi.">
      <SettingRow title="Jeux de règles prêts à l'emploi" description="{QUICK.length} propositions.">
        <Button variant="secondary" size="sm" aria-expanded={quickOpen} onclick={() => (quickOpen = !quickOpen)}>
          <ChevronDown class={quickOpen ? "ico-sm" : "ico-sm chev--closed"} /> {quickOpen ? "Masquer" : "Afficher"}
        </Button>
      </SettingRow>
      {#if quickOpen}
      {#each QUICK as q (q.id)}
        <SettingRow title={q.label} description={q.hint}>
          <Button variant="secondary" onclick={() => applyQuick(q)}>Appliquer</Button>
        </SettingRow>
      {/each}
      {/if}
    </SettingGroup>

    <!-- 2 · Aperçu -->
    <SettingGroup title="Aperçu en direct" description="Simulez des pistes pour voir laquelle serait choisie." padded>
      <Button variant="secondary" size="sm" aria-expanded={previewOpen} onclick={() => (previewOpen = !previewOpen)}>
        <ChevronDown class={previewOpen ? "ico-sm" : "ico-sm chev--closed"} /> {previewOpen ? "Masquer l'aperçu" : "Afficher l'aperçu"}
      </Button>
      {#if previewOpen}
      <!-- Fichier simulé : lignes alignées (exemple, contenu, sous-titres), puis tableau des pistes, puis verdict. -->
      <div class="pv">
        <div class="pv-line">
          <span class="pv-label">Exemple</span>
          <span class="pv-chips">
            {#each SCENARIOS as s (s.label)}
              <Button variant="ghost" size="sm" class="pv-chip" onclick={() => loadScenario(s)}>{s.label}</Button>
            {/each}
          </span>
        </div>
        <div class="pv-line">
          <span class="pv-label">Contenu</span>
          <Segmented
            compact
            options={MEDIA_KINDS.map((k) => ({ id: k, label: MEDIA_KIND_LABELS[k] }))}
            value={pvKind}
            onchange={(k) => (pvKind = k)}
            label="Type de contenu simulé"
          />
        </div>
        <div class="pv-line">
          <span class="pv-label">Sous-titres</span>
          <span class="pv-chips">
            {#each ["fre", "eng", "jpn"] as l (l)}
              <Button variant="ghost" size="sm" class="pv-chip {pvSubs.includes(l) ? 'pv-chip--on' : ''}"
                aria-pressed={pvSubs.includes(l)} onclick={() => togglePvSub(l)}>{l.toUpperCase()}</Button>
            {/each}
            {#if pvSubs.length === 0}<span class="muted">aucun</span>{/if}
          </span>
        </div>

        <div class="pv-head" aria-hidden="true"><span>#</span><span>Langue</span><span>Région</span><span>Type</span><span></span></div>
        <ul class="tracks" aria-label="Pistes audio simulées">
          {#each pvAudio as a, i}
            {@const chosen = pvChoice.index === i}
            <li class="track" class:track--chosen={chosen}>
              <span class="track-idx">{i + 1}</span>
              <Select size="sm" bind:value={a.lang} aria-label="Langue" options={langOrder.map((code) => ({ value: code, label: langLabel(code) }))} />
              <Select size="sm" bind:value={a.region} aria-label="Région"
                options={[{ value: "", label: "—" }, ...REGIONS.map((r) => ({ value: r as string, label: r }))]} />
              <Select size="sm" value={a.commentary ? "commentary" : "normal"} aria-label="Type de piste"
                onchange={(v) => (a.commentary = v === "commentary")}
                options={[{ value: "normal", label: "Normale" }, { value: "commentary", label: "Commentaire / AD" }]} />
              <span class="track-end">
                <span class="track-badge" aria-live="polite">{#if chosen}<Play class="ico-sm" aria-hidden="true" /> Par défaut{/if}</span>
                {#if pvAudio.length > 1}
                  <Button variant="ghost" size="sm" class="track-del" aria-label="Retirer la piste" title="Retirer la piste"
                    onclick={() => (pvAudio = pvAudio.filter((_, j) => j !== i))}>
                    <Trash2 class="ico" />
                  </Button>
                {/if}
              </span>
            </li>
          {/each}
        </ul>
        <div class="pv-add">
          <Button variant="ghost" size="sm" onclick={() => (pvAudio = [...pvAudio, { lang: "eng", region: "", commentary: false }])}>
            <Plus class="ico" /> Ajouter une piste
          </Button>
        </div>

        <div class="pv-result" class:pv-result--none={pvChoice.index === null} aria-live="polite">
          {#if pvChoice.index === null}
            <strong>Inchangé</strong>
            <span class="muted">Aucune règle ne correspond : les marques de la source sont conservées.</span>
          {:else}
            {@const t = pvAudio[pvChoice.index]}
            <strong>Piste {pvChoice.index + 1} · {langLabel(t.lang)}{t.region ? ` ${t.region}` : ""}</strong>
            <span class="muted">
              {#if pvRuleIndex >= 0}
                Choisie par la règle {pvRuleIndex + 1} : {ruleSentence(audioRules.rules[pvRuleIndex])}
              {:else}
                Aucune règle ne correspond : première piste utilisée.
              {/if}
            </span>
          {/if}
        </div>
      </div>
      {/if}
    </SettingGroup>

    <Note>
      Un commentaire ou une audiodescription n'est choisi que s'il n'existe pas de piste normale
      dans la même langue. Le type de contenu est détecté d'après le nom (saison/épisode) et les
      pistes audio (japonais sans anglais, ou en première position → animé).
    </Note>
  {:else}
    <Note>Activez « Choisir la piste audio par défaut » dans la section « Audio : règles » ci-dessus pour accéder au démarrage rapide et à l'aperçu.</Note>
  {/if}
{/if}

<style>
  .muted { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .chip-row { display: flex; flex-wrap: wrap; gap: var(--sp-3); align-items: center; }
  .chip {
    display: inline-flex; align-items: center; min-height: var(--ctl-h-sm); padding: 0 var(--sp-4); font-family: inherit;
    border-radius: var(--r-ctl); border: 1px solid var(--color-border2); background: var(--color-field);
    color: var(--color-subtext); font-size: var(--fs-xs); font-weight: 500;
    transition: border-color calc(0.12s * var(--motion-scale, 1)) var(--ease), background calc(0.12s * var(--motion-scale, 1)) var(--ease), color calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .chip:hover { border-color: var(--color-subtext2); color: var(--color-text); }
  .chip--on { border-color: var(--color-subtext2); background: var(--color-muted); color: var(--color-text); }

  /* Aperçu : même grammaire que le tableau de règles (lignes alignées, filets fins, ligne choisie teintée). */
  .pv { display: flex; flex-direction: column; margin-top: var(--sp-4); }
  .pv-line {
    display: grid; grid-template-columns: 84px minmax(0, 1fr); align-items: center; gap: var(--sp-4);
    min-height: var(--ctl-h-md); padding: var(--sp-1) var(--sp-4); border-bottom: 1px solid var(--row-line);
  }
  .pv-label { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .pv-line > :global(.segmented) { justify-self: start; }
  .pv-chips { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
  .pv :global(.btn.pv-chip) { min-height: var(--ctl-h-sm); padding: 0 var(--sp-4); border: 1px solid var(--color-border2); font-size: var(--fs-xs); font-weight: 500; color: var(--color-subtext); }
  .pv :global(.btn.pv-chip:hover) { color: var(--color-text); }
  .pv :global(.btn.pv-chip--on) { background-color: var(--color-muted); border-color: var(--color-subtext2); color: var(--color-text); }
  .pv-head, .track {
    display: grid; grid-template-columns: 16px minmax(0, 1.4fr) minmax(0, 0.8fr) minmax(0, 1.2fr) auto;
    align-items: center; gap: var(--sp-4); padding: 0 var(--sp-4);
  }
  .pv-head {
    height: var(--ctl-h-sm); margin-top: var(--sp-5); border-bottom: 1px solid var(--color-border);
    font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap;
  }
  .tracks { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  .track { min-height: var(--ctl-h-md); padding-top: var(--sp-1); padding-bottom: var(--sp-1); border-bottom: 1px solid var(--row-line); }
  .track:hover { background: var(--row-hover); }
  /* Piste choisie : teinte et liseré de la ligne sélectionnée (comme la règle choisie). */
  .track--chosen, .track--chosen:hover { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .track-idx { text-align: center; font-size: var(--fs-xs); color: var(--color-subtext2); font-variant-numeric: tabular-nums; }
  .track-end { display: inline-flex; align-items: center; justify-content: flex-end; gap: var(--sp-2); min-width: 120px; }
  .track-badge { display: inline-flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); white-space: nowrap; }
  /* Retirer : place réservée, visible au survol ou au focus. */
  .track :global(.btn.track-del) { visibility: hidden; }
  .track:hover :global(.btn.track-del), .track:focus-within :global(.btn.track-del) { visibility: visible; }
  .pv-add { margin-top: var(--sp-2); }
  .pv-result {
    display: flex; flex-direction: column; gap: var(--sp-1); margin-top: var(--sp-4); padding: var(--sp-4);
    border-top: 1px solid var(--color-border);
  }
  .pv-result--none strong { color: var(--color-subtext); }
  .pv-result strong { font-size: var(--fs-sm); color: var(--color-text); }

  /* Règles : tableau compact. Même gabarit de colonnes pour l'en-tête et chaque ligne. */
  .rules-head, .rule-main {
    display: grid;
    grid-template-columns: 14px 16px auto 150px 12px 140px minmax(0, 1fr) auto;
    align-items: center; gap: var(--sp-4);
  }
  .rules-head {
    height: var(--ctl-h-sm); padding: 0 var(--sp-4); border-bottom: 1px solid var(--color-border);
    font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap;
  }
  .rules { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
  :global(.chev--closed) { transform: rotate(-90deg); }
  .rule {
    position: relative; border-bottom: 1px solid var(--row-line);
    transition: opacity calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .rule:hover { background: var(--row-hover); }
  /* Règle choisie par l'aperçu : même teinte et même liseré que la ligne sélectionnée de la file. */
  .rule--hit { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .rule--nomatch { opacity: 0.6; }
  .rule--off { opacity: 0.45; }
  .rule--over { box-shadow: var(--sh-drop-before); }
  .rule--dragging { opacity: 0.4; }
  .rule-main { min-height: var(--ctl-h-md); padding: var(--sp-1) var(--sp-4); }
  /* Actions (conditions, monter, descendre, supprimer) : place réservée, visibles au survol ou au focus clavier. */
  .rule-actions { display: inline-flex; align-items: center; gap: var(--sp-1); visibility: hidden; }
  .rule:hover .rule-actions, .rule:focus-within .rule-actions { visibility: visible; }
  .grip { display: inline-flex; cursor: grab; color: var(--color-subtext2); }
  .rank { font-size: var(--fs-xs); color: var(--color-subtext2); text-align: center; font-variant-numeric: tabular-nums; }
  .arrow { color: var(--color-subtext2); font-size: var(--fs-sm); text-align: center; }
  .rule-conds { min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); }
  .chip-tag { padding: var(--sp-1) var(--sp-4); border-radius: var(--r-ctl); border: none; font-family: inherit; font-size: var(--fs-xs); font-weight: 600; background: var(--color-border); color: var(--color-subtext); white-space: nowrap; }
  .state { margin-left: auto; font-size: var(--fs-xs); font-weight: 600; white-space: nowrap; color: var(--color-subtext2); }
  .state--hit { color: var(--color-text); }
  .state--missing { color: var(--color-warning); }
  .rule-edit { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-4) var(--sp-5); padding: var(--sp-3) var(--sp-4) var(--sp-4) calc(var(--sp-4) + 14px + 16px + var(--sp-4) * 2); }
  .field { display: flex; flex-direction: column; gap: var(--sp-2); font-size: var(--fs-xs); color: var(--color-subtext2); }
  .add { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-4); margin-top: var(--sp-3); }
  .add-gap { flex: 1 1 0; }
</style>
