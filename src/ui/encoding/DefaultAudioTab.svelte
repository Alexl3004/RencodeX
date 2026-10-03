<script lang="ts">
  import { prefs } from "$lib/stores/prefs.store.svelte";
  import { LANG_NAMES } from "$lib/stores/naming";
  import { Volume2, ChevronDown, GripVertical, Trash2, Plus, RotateCcw } from "@lucide/svelte";
  import {
    MEDIA_KINDS,
    MEDIA_KIND_LABELS,
    pickDefaultAudio,
    cloneDefaultAudioRules,
    factoryDefaultAudioRules,
    type DefaultAudioRules,
    type DefaultAudioWhen,
    type DefaultAudioIfNone,
  } from "$lib/stores/defaultAudio";
  import type { MediaKind } from "$lib/stores/types";

  let langOrder = $state<string[]>([...prefs.langOrder]);
  $effect(() => { langOrder = [...prefs.langOrder]; });

  function langLabel(code: string) {
    return LANG_NAMES[code] ?? code.toUpperCase();
  }

  // ── Piste audio « par défaut » : règles ordonnées (même principe que Nommage → Langues) ──
  const REGIONS = ["FR", "CA", "BE", "CH"];
  let audioRules = $derived(prefs.defaultAudioRules);

  /** Applique une mutation sur une copie des règles puis la persiste (assaini côté store). */
  function commit(mut: (r: DefaultAudioRules) => void) {
    const next = cloneDefaultAudioRules(audioRules);
    mut(next);
    prefs.setDefaultAudioRules(next);
  }
  function toggleAudioRules() {
    commit((r) => { r.enabled = !r.enabled; });
  }
  function setIfNone(v: DefaultAudioIfNone) {
    commit((r) => { r.ifNone = v; });
  }
  function resetRules() {
    commit((r) => { r.rules = factoryDefaultAudioRules(); r.ifNone = "first"; });
  }

  function toggleRule(i: number) {
    commit((r) => { r.rules[i].enabled = !r.rules[i].enabled; });
  }
  function removeRule(i: number) {
    commit((r) => { r.rules.splice(i, 1); });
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
  function setPickLang(i: number, lang: string) {
    commit((r) => { r.rules[i].pick.lang = lang; });
  }
  function setPickRegion(i: number, region: string) {
    commit((r) => {
      if (region) r.rules[i].pick.region = region;
      else delete r.rules[i].pick.region;
    });
  }

  // Dépliage de l'éditeur de conditions par règle
  let openRules = $state<Set<string>>(new Set());
  function toggleOpen(id: string) {
    const o = new Set(openRules);
    o.has(id) ? o.delete(id) : o.add(id);
    openRules = o;
  }

  // Réordonnancement par glisser-déposer natif + boutons Monter / Descendre au clavier
  let dragFrom = $state<number | null>(null);
  let dragOver = $state<number | null>(null);
  function onDrop(to: number) {
    if (dragFrom !== null) moveRule(dragFrom, to);
    dragFrom = null;
    dragOver = null;
  }

  type Chip = { kind: "type" | "audio" | "sub" | "any"; label: string };
  function chips(w: DefaultAudioWhen): Chip[] {
    const c: Chip[] = [];
    if (w.kind) c.push({ kind: "type", label: MEDIA_KIND_LABELS[w.kind] });
    if (w.audioCount) c.push({ kind: "audio", label: w.audioCount === "many" ? "plusieurs audios" : "1 audio" });
    if (w.audioInclude?.length) c.push({ kind: "audio", label: `audio ∋ ${w.audioInclude.join(" / ").toUpperCase()}` });
    if (w.subsInclude?.length) c.push({ kind: "sub", label: `ST ∋ ${w.subsInclude.join(" / ").toUpperCase()}` });
    if (w.subsCount) c.push({ kind: "sub", label: { none: "sans ST", one: "1 ST", many: "plusieurs ST" }[w.subsCount] });
    return c.length ? c : [{ kind: "any", label: "toujours" }];
  }

  // ── Aperçu en direct ────────────────────────────────────────────────────
  let pvKind = $state<MediaKind>("anime");
  let pvAudio = $state<{ lang: string; region: string }[]>([
    { lang: "jpn", region: "" },
    { lang: "fre", region: "" },
  ]);
  let pvSubs = $state<string[]>([]);
  function togglePvSub(l: string) {
    pvSubs = pvSubs.includes(l) ? pvSubs.filter((x) => x !== l) : [...pvSubs, l];
  }
  let pvChoice = $derived(
    pickDefaultAudio(
      pvAudio.map((a) => ({ lang: a.lang, region: a.region || undefined })),
      { kind: pvKind, subs: pvSubs },
      audioRules,
    ),
  );
  let pvResult = $derived.by(() => {
    if (pvChoice.index === null) return "Inchangé (flags de la source)";
    const t = pvAudio[pvChoice.index];
    const rank = audioRules.rules.findIndex((r) => r.id === pvChoice.ruleId) + 1;
    return `Piste ${pvChoice.index + 1} · ${langLabel(t.lang)}${t.region ? ` ${t.region}` : ""}${
      rank > 0 ? ` — règle n°${rank}` : " — aucune règle : première piste"
    }`;
  });
</script>

<section class="tab">
  <header class="tab-header">
    <h2 class="tab-title">Audio par défaut</h2>
    <p class="tab-desc">
      Piste audio que les lecteurs jouent d'office dans le fichier encodé.
    </p>
  </header>

  <!-- Piste audio lue automatiquement : règles ordonnées -->
  <div class="default-audio default-audio--first">
    <div class="lang-col-header">
      <Volume2 class="w-3.5 h-3.5" />
      <span>Audio activé d'office dans le fichier</span>
    </div>
    <p class="default-sub-desc">
      Marque une piste audio « par défaut » : les lecteurs la jouent directement. La première
      règle activée dont les conditions correspondent <em>et</em> dont la piste existe dans le
      fichier gagne.
    </p>

    <button
      type="button"
      class="lang-row {audioRules.enabled ? 'lang-row--on' : ''}"
      onclick={toggleAudioRules}
      aria-pressed={audioRules.enabled}
    >
      <span class="lang-name">Choisir la piste audio par défaut</span>
      <span class="lang-code">{audioRules.enabled ? "activé" : "inchangé"}</span>
      <span class="pill" aria-hidden="true"><span class="pill-thumb"></span></span>
    </button>

    {#if audioRules.enabled}
      <div class="rules-head">
        <span class="kind-label">Règles <span class="count">{audioRules.rules.length}</span></span>
        <div class="rules-head-actions">
          <button type="button" class="btn" onclick={resetRules} title="Revenir aux règles d'usine">
            <RotateCcw class="w-3 h-3" /> Défauts
          </button>
          <button type="button" class="btn btn--accent" onclick={addRule}>
            <Plus class="w-3 h-3" /> Ajouter une règle
          </button>
        </div>
      </div>

      <ol class="rules">
        {#each audioRules.rules as rule, i (rule.id)}
          <li
            class="rule {rule.enabled ? '' : 'rule--off'} {dragOver === i && dragFrom !== i ? 'rule--over' : ''} {dragFrom === i ? 'rule--dragging' : ''}"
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

              <button
                type="button"
                class="conds"
                onclick={() => toggleOpen(rule.id)}
                aria-expanded={openRules.has(rule.id)}
                title="Modifier les conditions"
              >
                {#each chips(rule.when) as c}
                  <span class="chip-tag chip-tag--{c.kind}">{c.label}</span>
                {/each}
                <ChevronDown class="w-3 h-3 chev {openRules.has(rule.id) ? 'chev--open' : ''}" />
              </button>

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

              <button type="button" class="icon-btn" onclick={() => removeRule(i)}
                aria-label="Supprimer la règle">
                <Trash2 class="w-3.5 h-3.5" />
              </button>
            </div>

            {#if openRules.has(rule.id)}
              <div class="rule-edit">
                <label class="field">
                  <span>Type de contenu</span>
                  <select class="sel" value={rule.when.kind ?? ""}
                    onchange={(e) => setWhen(i, "kind", e.currentTarget.value as DefaultAudioWhen["kind"] | "")}>
                    <option value="">Indifférent</option>
                    {#each MEDIA_KINDS as k (k)}<option value={k}>{MEDIA_KIND_LABELS[k]}</option>{/each}
                  </select>
                </label>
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
                <label class="field">
                  <span>Région de la piste visée</span>
                  <select class="sel" value={rule.pick.region ?? ""}
                    onchange={(e) => setPickRegion(i, e.currentTarget.value)}>
                    <option value="">Toutes</option>
                    {#each REGIONS as r (r)}<option value={r}>{r}</option>{/each}
                  </select>
                </label>
                <div class="field">
                  <span>Priorité</span>
                  <div class="order">
                    <button type="button" class="btn" disabled={i === 0} onclick={() => moveRule(i, i - 1)}>Monter</button>
                    <button type="button" class="btn" disabled={i === audioRules.rules.length - 1}
                      onclick={() => moveRule(i, i + 1)}>Descendre</button>
                  </div>
                </div>
              </div>
            {/if}
          </li>
        {/each}
      </ol>
      <p class="default-sub-hint">
        Si la piste visée par une règle n'existe pas dans le fichier, on passe à la règle suivante.
        Une nouvelle règle est ajoutée en bas : remontez-la pour qu'elle passe avant les règles plus
        générales. Un commentaire ou une audiodescription n'est choisi que s'il n'existe pas de
        piste normale dans la même langue.
      </p>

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

      <div class="preview">
        <span class="kind-label">Aperçu en direct</span>
        <div class="pv-line">
          <span class="pv-label">Type</span>
          <div class="chip-row" role="radiogroup" aria-label="Type de contenu simulé">
            {#each MEDIA_KINDS as k (k)}
              <button type="button" role="radio" aria-checked={pvKind === k}
                class="chip {pvKind === k ? 'chip--on' : ''}"
                onclick={() => (pvKind = k)}>{MEDIA_KIND_LABELS[k]}</button>
            {/each}
          </div>
        </div>
        <div class="pv-line">
          <span class="pv-label">Audio</span>
          <div class="pv-tracks">
            {#each pvAudio as a, i}
              <span class="pv-track">
                <select class="sel sel--sm" bind:value={a.lang} aria-label="Langue">
                  {#each langOrder as code (code)}<option value={code}>{code.toUpperCase()}</option>{/each}
                </select>
                <select class="sel sel--sm" bind:value={a.region} aria-label="Région">
                  <option value="">—</option>
                  {#each REGIONS as r (r)}<option value={r}>{r}</option>{/each}
                </select>
                {#if pvAudio.length > 1}
                  <button type="button" class="icon-btn" aria-label="Retirer la piste"
                    onclick={() => (pvAudio = pvAudio.filter((_, j) => j !== i))}>
                    <Trash2 class="w-3 h-3" />
                  </button>
                {/if}
              </span>
            {/each}
            <button type="button" class="btn"
              onclick={() => (pvAudio = [...pvAudio, { lang: "eng", region: "" }])}>
              <Plus class="w-3 h-3" /> piste
            </button>
          </div>
        </div>
        <div class="pv-line">
          <span class="pv-label">ST</span>
          <div class="chip-row">
            {#each ["fre", "eng", "jpn"] as l (l)}
              <button type="button" class="chip {pvSubs.includes(l) ? 'chip--on' : ''}"
                aria-pressed={pvSubs.includes(l)} onclick={() => togglePvSub(l)}>{l.toUpperCase()}</button>
            {/each}
          </div>
        </div>
        <div class="pv-result">
          <span class="kind-label">Piste par défaut</span>
          <strong>{pvResult}</strong>
        </div>
        <p class="default-sub-hint">
          Le type est détecté d'après le nom (saison/épisode) et les pistes audio (une piste
          japonaise sans anglais, ou en première position → animé).
        </p>
      </div>
    {:else}
      <p class="default-sub-hint">
        Inchangé : les marques « par défaut » de la source sont conservées.
      </p>
    {/if}
  </div>
</section>

<style>
  .tab {
    padding: 24px 28px;
    max-width: 560px;
  }
  .tab-header {
    margin-bottom: 20px;
    padding-bottom: 16px;
    border-bottom: 1px solid var(--color-border);
  }
  .tab-title {
    font-size: 15px;
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
    margin: 0 0 4px;
  }
  .tab-desc {
    font-size: 12px;
    color: var(--color-subtext);
    margin: 0;
  }
  .lang-col {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .lang-col-header {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    font-weight: 600;
    color: var(--color-subtext2);
    padding-bottom: 6px;
    border-bottom: 1px solid var(--color-border);
    margin-bottom: 2px;
  }
  .lang-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    cursor: pointer;
    transition: border-color 0.12s, background 0.12s;
    user-select: none;
  }
  .lang-row:hover {
    border-color: var(--color-subtext2);
    background: color-mix(in srgb, var(--color-accent) 3%, var(--color-surface));
  }
  .lang-row--on {
    border-color: color-mix(in srgb, var(--color-accent) 45%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 6%, var(--color-surface));
  }
  .lang-row--on:hover {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 10%, var(--color-surface));
  }
  .lang-name {
    flex: 1;
    font-size: 12px;
    font-weight: 500;
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    text-align: left;
  }
  .lang-code {
    font-family: var(--font-mono), monospace;
    font-size: 10px;
    color: var(--color-subtext2);
    flex-shrink: 0;
  }
  .pill {
    position: relative;
    width: 28px;
    height: 16px;
    border-radius: 999px;
    background: var(--color-border);
    flex-shrink: 0;
    transition: background 0.18s;
  }
  .lang-row--on .pill { background: var(--color-accent); }
  /* ── Piste de sous-titres par défaut ───────────────────────────────────── */
  .default-sub {
    margin-top: 20px;
    padding-top: 16px;
    border-top: 1px solid var(--color-border);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .chip-row { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip {
    padding: 5px 10px;
    border-radius: 999px;
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    transition: border-color 0.12s, background 0.12s, color 0.12s;
  }
  .chip:hover { border-color: var(--color-subtext2); }
  .chip--on {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 10%, var(--color-surface));
    color: var(--color-accent);
  }
  .pill-thumb {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: white;
    box-shadow: 0 1px 3px rgba(0,0,0,0.25);
    transition: transform 0.18s;
  }
  .lang-row--on .pill-thumb { transform: translateX(12px); }
  /* ── Piste audio par défaut : règles ordonnées ────────────────────────── */
  .default-audio {
    margin-top: 20px;
    padding-top: 16px;
    border-top: 1px solid var(--color-border);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .kind-label {
    font-size: 11px;
    font-weight: 600;
    color: var(--color-subtext2);
  }
  .count {
    margin-left: 4px;
    padding: 0 6px;
    border-radius: 999px;
    background: var(--color-border);
    font-family: var(--font-mono), monospace;
    font-size: 10px;
  }
  .rules-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 4px; }
  .rules-head-actions { display: flex; gap: 6px; }
  .btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 9px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
  }
  .btn:hover:not(:disabled) { border-color: var(--color-subtext2); color: var(--color-text); }
  .btn:disabled { opacity: 0.4; cursor: default; }
  .btn--accent {
    border-color: color-mix(in srgb, var(--color-accent) 45%, var(--color-border));
    color: var(--color-accent);
  }
  .rules { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
  .rule {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-surface);
  }
  .rule--off { opacity: 0.55; }
  .rule--over { border-color: var(--color-accent); }
  .rule--dragging { opacity: 0.4; }
  .rule-main { display: flex; align-items: center; gap: 6px; padding: 6px 8px; flex-wrap: wrap; }
  .grip { display: inline-flex; cursor: grab; color: var(--color-subtext2); }
  .rank {
    width: 14px;
    font-family: var(--font-mono), monospace;
    font-size: 10px;
    color: var(--color-subtext2);
    text-align: center;
  }
  .mini-switch {
    position: relative;
    width: 24px;
    height: 14px;
    border-radius: 999px;
    border: none;
    background: var(--color-border);
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.18s;
  }
  .mini-switch--on { background: var(--color-accent); }
  .mini-knob {
    position: absolute;
    top: 2px;
    left: 2px;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: white;
    transition: transform 0.18s;
  }
  .mini-switch--on .mini-knob { transform: translateX(10px); }
  .conds {
    flex: 1;
    min-width: 120px;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    padding: 2px 4px;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    cursor: pointer;
    text-align: left;
  }
  .conds:hover { border-color: var(--color-border); }
  .chip-tag {
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 600;
    background: var(--color-border);
    color: var(--color-subtext);
  }
  .chip-tag--type { background: color-mix(in srgb, var(--color-accent) 14%, var(--color-surface)); color: var(--color-accent); }
  .chip-tag--audio { background: color-mix(in srgb, var(--color-success, #3fb950) 14%, var(--color-surface)); }
  .chip-tag--sub { background: color-mix(in srgb, var(--color-warning, #d29922) 14%, var(--color-surface)); }
  .chip-tag--any { font-style: italic; font-weight: 500; }
  :global(.chev) { transition: transform 0.15s; color: var(--color-subtext2); }
  :global(.chev--open) { transform: rotate(180deg); }
  .arrow { color: var(--color-subtext2); font-size: 12px; }
  .sel {
    padding: 4px 6px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-text);
    font-size: 11px;
    min-width: 0;
  }
  .sel--sm { padding: 3px 4px; }
  .rule-edit {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px 12px;
    padding: 8px 10px 10px;
    border-top: 1px dashed var(--color-border);
  }
  .field { display: flex; flex-direction: column; gap: 3px; font-size: 10px; color: var(--color-subtext2); }
  .order { display: flex; gap: 6px; }
  .if-none { display: flex; flex-direction: column; gap: 6px; margin-top: 4px; }
  .preview {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 4px;
    padding: 10px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
  }
  .pv-line { display: flex; align-items: flex-start; gap: 10px; }
  .pv-label { width: 36px; padding-top: 5px; font-size: 10px; color: var(--color-subtext2); flex-shrink: 0; }
  .pv-tracks { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .pv-track { display: inline-flex; align-items: center; gap: 3px; }
  .pv-result {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding-top: 8px;
    border-top: 1px dashed var(--color-border);
  }
  .pv-result strong { font-size: 12px; color: var(--color-text); }
  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 3px;
    border: 1px solid transparent;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
  }
  .icon-btn:hover:not(:disabled) { border-color: var(--color-border); color: var(--color-text); }
  .default-audio--first { margin-top: 0; padding-top: 0; border-top: none; }
</style>
