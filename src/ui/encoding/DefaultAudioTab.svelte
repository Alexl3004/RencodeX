<script lang="ts">
  import { prefs } from "$lib/stores/prefs/prefs.store.svelte";
  import { LANG_NAMES } from "$lib/stores/naming";
  import {
    Volume2, ChevronDown, ChevronUp, GripVertical, Trash2, Plus, RotateCcw, Play, SlidersHorizontal,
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
  } from "$lib/stores/encoding/defaultAudio";
  import type { MediaKind } from "$lib/stores/types";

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
  function toggleAudioRules() { commit((r) => { r.enabled = !r.enabled; }); }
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
  function removeRule(i: number) { commit((r) => { r.rules.splice(i, 1); }); }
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
</script>

<section class="tab">
  <header class="tab-header">
    <h2 class="tab-title">Audio par défaut</h2>
    <p class="tab-desc">Choisissez la piste audio que les lecteurs jouent d'office dans le fichier encodé.</p>
  </header>

  <button
    type="button"
    class="lang-row {audioRules.enabled ? 'lang-row--on' : ''}"
    onclick={toggleAudioRules}
    aria-pressed={audioRules.enabled}
  >
    <Volume2 class="w-3.5 h-3.5 lead-ico" />
    <span class="lang-name">Choisir la piste audio par défaut</span>
    <span class="lang-code">{audioRules.enabled ? "activé" : "inchangé"}</span>
    <span class="pill" aria-hidden="true"><span class="pill-thumb"></span></span>
  </button>

  {#if !audioRules.enabled}
    <p class="hint">Inchangé : les marques « par défaut » de la source sont conservées.</p>
  {:else}
    <!-- 1 · Démarrage rapide -->
    <div class="block">
      <div class="block-head"><span class="kind-label">Démarrage rapide</span></div>
      <div class="chip-row">
        {#each QUICK as q (q.id)}
          <button type="button" class="chip" title={q.hint} onclick={() => applyQuick(q)}>{q.label}</button>
        {/each}
      </div>
    </div>

    <!-- 2 · Aperçu -->
    <div class="preview">
      <div class="preview-head">
        <span class="kind-label">Aperçu en direct</span>
        <div class="chip-row">
          {#each SCENARIOS as s (s.label)}
            <button type="button" class="chip chip--sm" onclick={() => loadScenario(s)}>{s.label}</button>
          {/each}
        </div>
      </div>

      <div class="pv-grid">
        <span class="pv-label">Contenu</span>
        <div class="chip-row" role="radiogroup" aria-label="Type de contenu simulé">
          {#each MEDIA_KINDS as k (k)}
            <button type="button" role="radio" aria-checked={pvKind === k}
              class="chip chip--sm {pvKind === k ? 'chip--on' : ''}"
              onclick={() => (pvKind = k)}>{MEDIA_KIND_LABELS[k]}</button>
          {/each}
        </div>

        <span class="pv-label">Sous-titres</span>
        <div class="chip-row">
          {#each ["fre", "eng", "jpn"] as l (l)}
            <button type="button" class="chip chip--sm {pvSubs.includes(l) ? 'chip--on' : ''}"
              aria-pressed={pvSubs.includes(l)} onclick={() => togglePvSub(l)}>{l.toUpperCase()}</button>
          {/each}
          {#if pvSubs.length === 0}<span class="muted">aucun</span>{/if}
        </div>
      </div>

      <ul class="tracks" aria-label="Pistes audio simulées">
        {#each pvAudio as a, i}
          {@const chosen = pvChoice.index === i}
          <li class="track {chosen ? 'track--chosen' : ''}">
            <span class="track-idx">{i + 1}</span>
            <select class="sel sel--sm" bind:value={a.lang} aria-label="Langue">
              {#each langOrder as code (code)}<option value={code}>{langLabel(code)}</option>{/each}
            </select>
            <select class="sel sel--sm" bind:value={a.region} aria-label="Région">
              <option value="">Région —</option>
              {#each REGIONS as r (r)}<option value={r}>{r}</option>{/each}
            </select>
            <button type="button" class="chip chip--sm {a.commentary ? 'chip--on' : ''}"
              aria-pressed={a.commentary} title="Piste de commentaire / audiodescription"
              onclick={() => (a.commentary = !a.commentary)}>Commentaire</button>
            <span class="track-badge" aria-live="polite">
              {#if chosen}<Play class="w-2.5 h-2.5" /> Par défaut{/if}
            </span>
            {#if pvAudio.length > 1}
              <button type="button" class="icon-btn" aria-label="Retirer la piste"
                onclick={() => (pvAudio = pvAudio.filter((_, j) => j !== i))}>
                <Trash2 class="w-3 h-3" />
              </button>
            {/if}
          </li>
        {/each}
        <li>
          <button type="button" class="btn"
            onclick={() => (pvAudio = [...pvAudio, { lang: "eng", region: "", commentary: false }])}>
            <Plus class="w-3 h-3" /> Ajouter une piste
          </button>
        </li>
      </ul>

      <div class="pv-result {pvChoice.index === null ? 'pv-result--none' : ''}">
        {#if pvChoice.index === null}
          <strong>Inchangé</strong>
          <span class="muted">Aucune règle ne correspond : les flags de la source sont conservés.</span>
        {:else}
          {@const t = pvAudio[pvChoice.index]}
          <strong>Piste {pvChoice.index + 1} · {langLabel(t.lang)}{t.region ? ` ${t.region}` : ""}</strong>
          <span class="muted">
            {#if pvRuleIndex >= 0}
              Règle n°{pvRuleIndex + 1} : {ruleSentence(audioRules.rules[pvRuleIndex])}
            {:else}
              Aucune règle ne correspond : première piste utilisée.
            {/if}
          </span>
        {/if}
      </div>
    </div>

    <!-- 3 · Règles -->
    <div class="block">
      <div class="block-head">
        <span class="kind-label">Règles <span class="count">{audioRules.rules.length}</span></span>
        <button type="button" class="btn btn--accent" onclick={addRule}>
          <Plus class="w-3 h-3" /> Ajouter
        </button>
      </div>
      <p class="hint">
        Les règles sont lues de haut en bas : la première dont les conditions correspondent
        <em>et</em> dont la piste existe l'emporte.
      </p>

      <ol class="rules">
        {#each audioRules.rules as rule, i (rule.id)}
          {@const st = ruleState(rule, i)}
          {@const extras = extraChips(rule.when)}
          <li
            class="rule rule--{st} {dragOver === i && dragFrom !== i ? 'rule--over' : ''} {dragFrom === i ? 'rule--dragging' : ''}"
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
              ><GripVertical class="w-3.5 h-3.5" /></span>

              <span class="rank">{i + 1}</span>

              <button
                type="button"
                role="switch"
                aria-checked={rule.enabled}
                aria-label="Activer la règle"
                class="mini-switch {rule.enabled ? 'mini-switch--on' : ''}"
                onclick={() => toggleRule(i)}
              ><span class="mini-knob"></span></button>

              <span class="word">Si</span>
              <select class="sel" value={rule.when.kind ?? ""}
                aria-label="Type de contenu"
                onchange={(e) => setWhen(i, "kind", e.currentTarget.value as DefaultAudioWhen["kind"] | "")}>
                <option value="">tout fichier</option>
                {#each MEDIA_KINDS as k (k)}<option value={k}>{MEDIA_KIND_LABELS[k]}</option>{/each}
              </select>

              {#each extras as c}
                <button type="button" class="chip-tag chip-tag--{c.kind}" onclick={() => toggleOpen(rule.id)}
                  title="Modifier les conditions">{c.label}</button>
              {/each}

              <span class="arrow" aria-hidden="true">→</span>

              <select
                class="sel"
                value={rule.pick.lang}
                onchange={(e) => setPickLang(i, e.currentTarget.value)}
                aria-label="Langue de la piste par défaut"
              >
                {#each langOrder as code (code)}
                  <option value={code}>{langLabel(code)}</option>
                {/each}
                {#if !langOrder.includes(rule.pick.lang)}
                  <option value={rule.pick.lang}>{rule.pick.lang.toUpperCase()}</option>
                {/if}
              </select>
              {#if rule.pick.region}<span class="chip-tag">{rule.pick.region}</span>{/if}

              <span class="rule-actions">
                {#if STATE_LABEL[st]}
                  <span class="state state--{st}">{STATE_LABEL[st]}</span>
                {/if}
                <button type="button" class="icon-btn" onclick={() => toggleOpen(rule.id)}
                  aria-expanded={openRules.has(rule.id)} aria-label="Conditions avancées" title="Conditions avancées">
                  <SlidersHorizontal class="w-3.5 h-3.5" />
                </button>
                <button type="button" class="icon-btn" disabled={i === 0} onclick={() => moveRule(i, i - 1)}
                  aria-label="Monter" title="Monter"><ChevronUp class="w-3.5 h-3.5" /></button>
                <button type="button" class="icon-btn" disabled={i === audioRules.rules.length - 1}
                  onclick={() => moveRule(i, i + 1)} aria-label="Descendre" title="Descendre">
                  <ChevronDown class="w-3.5 h-3.5" /></button>
                <button type="button" class="icon-btn" onclick={() => removeRule(i)}
                  aria-label="Supprimer la règle" title="Supprimer"><Trash2 class="w-3.5 h-3.5" /></button>
              </span>
            </div>

            {#if openRules.has(rule.id)}
              <div class="rule-edit">
                <label class="field">
                  <span>Nombre d'audios</span>
                  <select class="sel" value={rule.when.audioCount ?? ""}
                    onchange={(e) => setWhen(i, "audioCount", e.currentTarget.value as "one" | "many" | "")}>
                    <option value="">Indifférent</option>
                    <option value="one">Un seul</option>
                    <option value="many">Plusieurs</option>
                  </select>
                </label>
                <label class="field">
                  <span>Région de la piste visée</span>
                  <select class="sel" value={rule.pick.region ?? ""}
                    onchange={(e) => setPickRegion(i, e.currentTarget.value)}>
                    <option value="">Toutes</option>
                    {#each REGIONS as r (r)}<option value={r}>{r}</option>{/each}
                  </select>
                </label>
                <label class="field">
                  <span>Audio contenant</span>
                  <input class="sel" placeholder="jpn, kor…"
                    value={(rule.when.audioInclude ?? []).join(", ")}
                    onchange={(e) => setWhen(i, "audioInclude", parseLangs(e.currentTarget.value))} />
                </label>
                <label class="field">
                  <span>Sous-titres contenant</span>
                  <input class="sel" placeholder="fre, eng…"
                    value={(rule.when.subsInclude ?? []).join(", ")}
                    onchange={(e) => setWhen(i, "subsInclude", parseLangs(e.currentTarget.value))} />
                </label>
                <label class="field">
                  <span>Nombre de sous-titres</span>
                  <select class="sel" value={rule.when.subsCount ?? ""}
                    onchange={(e) => setWhen(i, "subsCount", e.currentTarget.value as "none" | "one" | "many" | "")}>
                    <option value="">Indifférent</option>
                    <option value="none">Aucun</option>
                    <option value="one">Un seul</option>
                    <option value="many">Plusieurs</option>
                  </select>
                </label>
              </div>
            {/if}
          </li>
        {/each}
      </ol>

      <div class="if-none">
        <span class="kind-label">Si aucune règle ne désigne de piste</span>
        <div class="chip-row" role="radiogroup" aria-label="Comportement sans règle applicable">
          <button type="button" role="radio" aria-checked={audioRules.ifNone === "first"}
            class="chip {audioRules.ifNone === 'first' ? 'chip--on' : ''}"
            onclick={() => setIfNone("first")}>Première piste</button>
          <button type="button" role="radio" aria-checked={audioRules.ifNone === "keep"}
            class="chip {audioRules.ifNone === 'keep' ? 'chip--on' : ''}"
            onclick={() => setIfNone("keep")}
            title="Ne touche pas aux réglages de la source">Inchangé</button>
        </div>
      </div>

      <p class="hint">
        Un commentaire ou une audiodescription n'est choisi que s'il n'existe pas de piste normale
        dans la même langue. Le type de contenu est détecté d'après le nom (saison/épisode) et les
        pistes audio (japonais sans anglais, ou en première position → animé).
      </p>
    </div>
  {/if}
</section>

<style>
  .tab { padding: 24px 28px; max-width: 640px; display: flex; flex-direction: column; gap: 14px; }
  .tab-header { padding-bottom: 14px; border-bottom: 1px solid var(--color-border); }
  .tab-title { font-size: var(--fs-lg); font-weight: 600; color: var(--color-text); letter-spacing: -0.02em; margin: 0 0 4px; }
  .tab-desc { font-size: var(--fs-sm); color: var(--color-subtext); margin: 0; }
  .hint { font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext2); margin: 0; }
  .muted { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .block { display: flex; flex-direction: column; gap: 8px; }
  .block-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .kind-label { font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext2); }
  .count {
    margin-left: 4px; padding: 0 6px; border-radius: 999px; background: var(--color-border);
    font-family: var(--font-mono), monospace; font-size: var(--fs-xs);
  }

  /* Interrupteur principal */
  .lang-row {
    display: flex; align-items: center; gap: 8px; width: 100%; padding: 9px 12px;
    border-radius: var(--radius-sm); border: 1px solid var(--color-border);
    background: var(--color-surface); cursor: pointer; user-select: none;
    transition: border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .lang-row:hover { border-color: var(--color-subtext2); }
  .lang-row--on {
    border-color: color-mix(in srgb, var(--color-accent) 45%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 6%, var(--color-surface));
  }
  :global(.lead-ico) { color: var(--color-subtext2); flex-shrink: 0; }
  .lang-row--on :global(.lead-ico) { color: var(--color-accent); }
  .lang-name { flex: 1; font-size: var(--fs-sm); font-weight: 500; color: var(--color-text); text-align: left; }
  .lang-code { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .pill { position: relative; width: 28px; height: 16px; border-radius: var(--r-ctl); background: var(--color-border); flex-shrink: 0; transition: background calc(0.18s * var(--motion-scale, 1)); }
  .lang-row--on .pill { background: var(--color-accent); }
  .pill-thumb { position: absolute; top: 2px; left: 2px; width: 12px; height: 12px; border-radius: 50%; background: white; box-shadow: 0 1px 3px rgba(0,0,0,0.25); transition: transform calc(0.18s * var(--motion-scale, 1)); }
  .lang-row--on .pill-thumb { transform: translateX(12px); }

  /* Chips & boutons */
  .chip-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .chip {
    padding: 5px 10px; border-radius: var(--r-ctl); border: 1px solid var(--color-border);
    background: var(--color-surface); color: var(--color-subtext); font-size: var(--fs-xs); font-weight: 500;
    cursor: pointer; transition: border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1));
  }
  .chip--sm { padding: 3px 8px; font-size: var(--fs-xs); }
  .chip:hover { border-color: var(--color-subtext2); }
  .chip--on {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 10%, var(--color-surface));
    color: var(--color-accent);
  }
  .btn {
    display: inline-flex; align-items: center; gap: 4px; padding: 4px 9px; border-radius: var(--radius-sm);
    border: 1px solid var(--color-border); background: var(--color-surface); color: var(--color-subtext);
    font-size: var(--fs-xs); font-weight: 500; cursor: pointer;
  }
  .btn:hover:not(:disabled) { border-color: var(--color-subtext2); color: var(--color-text); }
  .btn--accent { border-color: color-mix(in srgb, var(--color-accent) 45%, var(--color-border)); color: var(--color-accent); }
  .icon-btn {
    display: inline-flex; align-items: center; justify-content: center; padding: 3px;
    border: 1px solid transparent; border-radius: var(--radius-sm); background: transparent;
    color: var(--color-subtext); cursor: pointer;
  }
  .icon-btn:hover:not(:disabled) { border-color: var(--color-border); color: var(--color-text); }
  .icon-btn:disabled { opacity: 0.3; cursor: default; }
  .sel {
    padding: 4px 6px; border-radius: var(--radius-sm); border: 1px solid var(--color-border);
    background: var(--color-surface); color: var(--color-text); font-size: var(--fs-xs); min-width: 0;
  }
  .sel--sm { padding: 3px 4px; }

  /* Aperçu */
  .preview {
    display: flex; flex-direction: column; gap: 10px; padding: 12px;
    border: 1px solid color-mix(in srgb, var(--color-accent) 30%, var(--color-border));
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--color-accent) 3%, var(--color-surface));
  }
  .preview-head { display: flex; flex-direction: column; gap: 6px; }
  .pv-grid { display: grid; grid-template-columns: 74px 1fr; gap: 8px 10px; align-items: center; }
  .pv-label { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .tracks { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .track {
    display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding: 6px 8px;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface);
    transition: border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .track--chosen {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 10%, var(--color-surface));
  }
  .track-idx { width: 14px; text-align: center; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .track-badge {
    margin-left: auto; display: inline-flex; align-items: center; gap: 3px;
    font-size: var(--fs-xs); font-weight: 600; color: var(--color-accent);
  }
  .pv-result {
    display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border-radius: var(--radius-sm);
    border-left: 3px solid var(--color-accent); background: var(--color-surface);
  }
  .pv-result--none { border-left-color: var(--color-subtext2); }
  .pv-result strong { font-size: var(--fs-sm); color: var(--color-text); }

  /* Règles */
  .rules { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .rule {
    border: 1px solid var(--color-border); border-left-width: 3px; border-radius: var(--radius-sm);
    background: var(--color-surface); transition: border-color calc(0.12s * var(--motion-scale, 1)), opacity calc(0.12s * var(--motion-scale, 1));
  }
  .rule--hit { border-color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 7%, var(--color-surface)); }
  .rule--nomatch { opacity: 0.6; }
  .rule--off { opacity: 0.45; }
  .rule--over { border-color: var(--color-accent); }
  .rule--dragging { opacity: 0.4; }
  .rule-main { display: flex; align-items: center; gap: 6px; padding: 6px 8px; flex-wrap: wrap; }
  .grip { display: inline-flex; cursor: grab; color: var(--color-subtext2); }
  .rank { width: 14px; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext2); text-align: center; }
  .word { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .arrow { color: var(--color-subtext2); font-size: var(--fs-sm); }
  .mini-switch { position: relative; width: 24px; height: 14px; border-radius: 999px; border: none; background: var(--color-border); cursor: pointer; flex-shrink: 0; transition: background calc(0.18s * var(--motion-scale, 1)); }
  .mini-switch--on { background: var(--color-accent); }
  .mini-knob { position: absolute; top: 2px; left: 2px; width: 10px; height: 10px; border-radius: 50%; background: white; transition: transform calc(0.18s * var(--motion-scale, 1)); }
  .mini-switch--on .mini-knob { transform: translateX(10px); }
  .chip-tag {
    padding: 2px 7px; border-radius: var(--r-ctl); border: none; font-size: var(--fs-xs); font-weight: 600;
    background: var(--color-border); color: var(--color-subtext);
  }
  button.chip-tag { cursor: pointer; }
  .chip-tag--audio { background: color-mix(in srgb, var(--color-success, #3fb950) 14%, var(--color-surface)); }
  .chip-tag--sub { background: color-mix(in srgb, var(--color-warning, #d29922) 14%, var(--color-surface)); }
  .rule-actions { margin-left: auto; display: inline-flex; align-items: center; gap: 2px; }
  .state { margin-right: 4px; font-size: var(--fs-xs); font-weight: 600; white-space: nowrap; color: var(--color-subtext2); }
  .state--hit { color: var(--color-accent); }
  .state--missing { color: var(--color-warning, #d29922); }
  .rule-edit {
    display: grid; grid-template-columns: 1fr 1fr; gap: 8px 12px; padding: 8px 10px 10px;
    border-top: 1px dashed var(--color-border);
  }
  .field { display: flex; flex-direction: column; gap: 3px; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .if-none { display: flex; flex-direction: column; gap: 6px; margin-top: 4px; }
</style>