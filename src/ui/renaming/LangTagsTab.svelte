<script lang="ts">
  /**
   * Onglet « Langues » : règles ordonnées (la première qui correspond gagne),
   * alias de région, aperçu en direct, restauration des défauts.
   * Toute modification passe par `prefs.setLangTagMapping` (assaini + persisté
   * + transmis au backend).
   */
  import { prefs } from "$lib/stores/prefs/prefs.store.svelte";
  import {
    computeLangTag,
    collapseByLang,
    cloneMapping,
    normalizeAliasKey,
  } from "$lib/stores/files/langTags";
  import type { LangTagMapping, LangTagWhen } from "$lib/stores/types";
  import {
    GripVertical,
    Trash2,
    Plus,
    RotateCcw,
    ChevronDown,
    Headphones,
    MessageSquare,
    MapPin,
  } from "@lucide/svelte";

  const LANGS = [
    "fre",
    "eng",
    "jpn",
    "kor",
    "chi",
    "ger",
    "spa",
    "ita",
    "por",
    "rus",
  ];
  const REGIONS = ["FR", "CA", "BE", "CH"];

  let mapping = $derived(prefs.langTagMapping);

  /** Applique une mutation sur une copie du mapping puis la persiste. */
  function commit(mut: (m: LangTagMapping) => void) {
    const m = cloneMapping(mapping);
    mut(m);
    prefs.setLangTagMapping(m);
  }

  // ── Règles ────────────────────────────────────────────────────────────────

  function setWhen<K extends keyof LangTagWhen>(
    i: number,
    key: K,
    value: LangTagWhen[K] | "",
  ) {
    commit((m) => {
      if (value === "" || value === undefined) delete m.rules[i].when[key];
      else m.rules[i].when[key] = value as LangTagWhen[K];
    });
  }
  function setSubsInclude(i: number, raw: string) {
    const list = raw
      .split(/[\s,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    setWhen(i, "subsInclude", list.length ? list : "");
  }
  function setTag(i: number, raw: string) {
    commit((m) => {
      m.rules[i].tag = raw;
    });
  }
  function toggle(i: number) {
    commit((m) => {
      m.rules[i].enabled = !m.rules[i].enabled;
    });
  }
  function remove(i: number) {
    commit((m) => {
      m.rules.splice(i, 1);
    });
  }
  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= mapping.rules.length) return;
    commit((m) => {
      const [r] = m.rules.splice(from, 1);
      m.rules.splice(to, 0, r);
    });
  }
  function addRule() {
    const id = `custom-${Date.now().toString(36)}`;
    commit((m) => {
      m.rules.push({
        id,
        enabled: true,
        when: { audioLang: "fre" },
        tag: "NOUVEAU",
      });
    });
    expanded = new Set([...expanded, id]);
  }

  // Dépliage de l'éditeur de conditions par règle
  let expanded = $state<Set<string>>(new Set());
  function toggleOpen(id: string) {
    const s = new Set(expanded);
    s.has(id) ? s.delete(id) : s.add(id);
    expanded = s;
  }

  // Réordonnancement par glisser-déposer natif (draggable.ts déplace des
  // panneaux, il ne sait pas trier une liste) + boutons ↑/↓ au clavier.
  let dragFrom = $state<number | null>(null);
  let dragOver = $state<number | null>(null);
  function onDrop(to: number) {
    if (dragFrom !== null) move(dragFrom, to);
    dragFrom = null;
    dragOver = null;
  }

  type Chip = { kind: "audio" | "region" | "sub" | "any"; label: string };
  function chips(w: LangTagWhen): Chip[] {
    const c: Chip[] = [];
    if (w.audioCount)
      c.push({
        kind: "audio",
        label: w.audioCount === "many" ? "plusieurs audios" : "1 audio",
      });
    if (w.audioLang)
      c.push({ kind: "audio", label: w.audioLang.toUpperCase() });
    if (w.audioRegion) c.push({ kind: "region", label: w.audioRegion });
    if (w.subsInclude?.length)
      c.push({ kind: "sub", label: `ST ∋ ${w.subsInclude.join(" / ")}` });
    if (w.subsCount)
      c.push({
        kind: "sub",
        label: { none: "sans ST", one: "1 ST", many: "plusieurs ST" }[
          w.subsCount
        ],
      });
    return c.length ? c : [{ kind: "any", label: "toujours" }];
  }

  // ── Alias ─────────────────────────────────────────────────────────────────

  let newAlias = $state({ key: "", lang: "fre", region: "CA" });
  let aliasEntries = $derived(Object.entries(mapping.aliases));

  function addAlias() {
    const key = normalizeAliasKey(newAlias.key);
    if (!key) return;
    commit((m) => {
      m.aliases[key] = {
        lang: newAlias.lang,
        region: newAlias.region || undefined,
      };
    });
    newAlias.key = "";
  }
  function removeAlias(key: string) {
    commit((m) => {
      delete m.aliases[key];
    });
  }

  // ── Aperçu en direct ──────────────────────────────────────────────────────

  let pvAudio = $state<{ lang: string; region: string }[]>([
    { lang: "fre", region: "CA" },
  ]);
  let pvSubs = $state<string[]>([]);

  let pvRaw = $derived(
    computeLangTag(
      {
        audio: collapseByLang(
          pvAudio.map((a) => ({ lang: a.lang, region: a.region || undefined })),
        ),
        subs: pvSubs.map((lang) => ({ lang })),
      },
      mapping,
    ),
  );
  let pvExample = $derived(
    ["Jujutsu Kaisen", "S03E01", pvRaw, "1080P", "H265", "AAC"]
      .filter(Boolean)
      .join(" "),
  );
  function togglePvSub(l: string) {
    pvSubs = pvSubs.includes(l)
      ? pvSubs.filter((x) => x !== l)
      : [...pvSubs, l];
  }
</script>

<div class="tab">
  <!-- ── En-tête ─────────────────────────────────────────────────────────── -->
  <header class="head">
    <div class="head-left">
      <div class="head-accent"></div>
      <div class="head-text">
        <h2>Tags de langue</h2>
        <p>
          La première règle activée qui correspond gagne. La région (FR, CA) est
          lue sur le tag langue ou le titre de la piste ; elle ne modifie jamais
          les métadonnées du fichier encodé.
        </p>
      </div>
    </div>
    <button
      type="button"
      class="btn btn--ghost"
      onclick={() => prefs.resetLangTagMapping()}
    >
      <RotateCcw class="ico" /> Valeurs par défaut
    </button>
  </header>

  <!-- ── Aperçu ──────────────────────────────────────────────────────────── -->
  <section class="card preview">
    <div class="card-title">Aperçu en direct</div>
    <div class="pv-grid">
      <div class="pv-inputs">
        <div class="pv-line">
          <span class="pv-label"><Headphones class="ico-sm" /> Audio</span>
          <div class="pv-tracks">
            {#each pvAudio as a, i}
              <span class="pv-track">
                <select
                  class="sel sel--sm"
                  bind:value={a.lang}
                  aria-label="Langue"
                >
                  {#each LANGS as l}<option value={l}>{l.toUpperCase()}</option
                    >{/each}
                </select>
                <select
                  class="sel sel--sm"
                  bind:value={a.region}
                  aria-label="Région"
                >
                  <option value="">—</option>
                  {#each REGIONS as r}<option value={r}>{r}</option>{/each}
                </select>
                {#if pvAudio.length > 1}
                  <button
                    type="button"
                    class="icon"
                    onclick={() =>
                      (pvAudio = pvAudio.filter((_, j) => j !== i))}
                    aria-label="Retirer la piste"
                    ><Trash2 class="ico-sm" /></button
                  >
                {/if}
              </span>
            {/each}
            <button
              type="button"
              class="btn btn--tiny"
              onclick={() =>
                (pvAudio = [...pvAudio, { lang: "eng", region: "" }])}
            >
              <Plus class="ico-sm" /> piste
            </button>
          </div>
        </div>
        <div class="pv-line">
          <span class="pv-label"
            ><MessageSquare class="ico-sm" /> Sous-titres</span
          >
          <div class="pv-subs">
            {#each ["fre", "eng", "jpn"] as l}
              <button
                type="button"
                class="pill"
                class:pill--on={pvSubs.includes(l)}
                onclick={() => togglePvSub(l)}>{l.toUpperCase()}</button
              >
            {/each}
          </div>
        </div>
      </div>

      <div class="pv-result">
        <span class="pv-result-label">Tag produit</span>
        <span class="pv-tag" class:pv-tag--empty={!pvRaw}
          >{pvRaw || "aucun tag"}</span
        >
        <span class="pv-example">{pvExample}</span>
      </div>
    </div>
  </section>

  <!-- ── Règles ──────────────────────────────────────────────────────────── -->
  <section class="card">
    <div class="card-head">
      <div class="card-title">
        Règles <span class="count">{mapping.rules.length}</span>
      </div>
      <button type="button" class="btn btn--accent" onclick={addRule}
        ><Plus class="ico" /> Ajouter une règle</button
      >
    </div>

    <ol class="rules">
      {#each mapping.rules as rule, i (rule.id)}
        <li
          class="rule"
          class:rule--off={!rule.enabled}
          class:rule--over={dragOver === i && dragFrom !== i}
          class:rule--dragging={dragFrom === i}
          ondragover={(e) => {
            e.preventDefault();
            dragOver = i;
          }}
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
              ondragend={() => {
                dragFrom = null;
                dragOver = null;
              }}><GripVertical class="ico" /></span
            >

            <span class="rank">{i + 1}</span>

            <button
              type="button"
              role="switch"
              aria-checked={rule.enabled}
              aria-label="Activer la règle"
              class="switch"
              class:switch--on={rule.enabled}
              onclick={() => toggle(i)}
              ><span class="switch-knob"></span></button
            >

            <button
              type="button"
              class="conds"
              onclick={() => toggleOpen(rule.id)}
              aria-expanded={expanded.has(rule.id)}
              title="Modifier les conditions"
            >
              {#each chips(rule.when) as c}
                <span class="chip chip--{c.kind}">{c.label}</span>
              {/each}
              <ChevronDown
                class="ico-sm chev {expanded.has(rule.id) ? 'chev--open' : ''}"
              />
            </button>

            <span class="arrow" aria-hidden="true">→</span>

            <input
              class="tag"
              value={rule.tag}
              placeholder="aucun tag"
              maxlength="32"
              onchange={(e) => setTag(i, e.currentTarget.value)}
              aria-label="Texte du tag"
            />

            <button
              type="button"
              class="icon icon--danger"
              onclick={() => remove(i)}
              aria-label="Supprimer la règle"><Trash2 class="ico" /></button
            >
          </div>

          {#if expanded.has(rule.id)}
            <div class="rule-edit">
              <label class="field">
                <span>Nombre d'audios</span>
                <select
                  class="sel"
                  value={rule.when.audioCount ?? ""}
                  onchange={(e) =>
                    setWhen(
                      i,
                      "audioCount",
                      e.currentTarget.value as "one" | "many" | "",
                    )}
                >
                  <option value="">Indifférent</option><option value="one"
                    >Un seul</option
                  ><option value="many">Plusieurs</option>
                </select>
              </label>
              <label class="field">
                <span>Langue audio</span>
                <select
                  class="sel"
                  value={rule.when.audioLang ?? ""}
                  onchange={(e) =>
                    setWhen(i, "audioLang", e.currentTarget.value)}
                >
                  <option value="">Toutes</option>
                  {#each LANGS as l}<option value={l}>{l.toUpperCase()}</option
                    >{/each}
                  {#if rule.when.audioLang && !LANGS.includes(rule.when.audioLang)}<option
                      value={rule.when.audioLang}
                      >{rule.when.audioLang.toUpperCase()}</option
                    >{/if}
                </select>
              </label>
              <label class="field">
                <span>Région audio</span>
                <select
                  class="sel"
                  value={rule.when.audioRegion ?? ""}
                  onchange={(e) =>
                    setWhen(i, "audioRegion", e.currentTarget.value)}
                >
                  <option value="">Toutes</option>
                  {#each REGIONS as r}<option value={r}>{r}</option>{/each}
                </select>
              </label>
              <label class="field">
                <span>Sous-titres contenant</span>
                <input
                  class="sel"
                  placeholder="fre, eng…"
                  value={(rule.when.subsInclude ?? []).join(", ")}
                  onchange={(e) => setSubsInclude(i, e.currentTarget.value)}
                />
              </label>
              <label class="field">
                <span>Nombre de sous-titres</span>
                <select
                  class="sel"
                  value={rule.when.subsCount ?? ""}
                  onchange={(e) =>
                    setWhen(
                      i,
                      "subsCount",
                      e.currentTarget.value as "none" | "one" | "many" | "",
                    )}
                >
                  <option value="">Indifférent</option><option value="none"
                    >Aucun</option
                  ><option value="one">Un seul</option><option value="many"
                    >Plusieurs</option
                  >
                </select>
              </label>
              <div class="field field--order">
                <span>Priorité</span>
                <div class="order">
                  <button
                    type="button"
                    class="btn btn--tiny"
                    disabled={i === 0}
                    onclick={() => move(i, i - 1)}>Monter</button
                  >
                  <button
                    type="button"
                    class="btn btn--tiny"
                    disabled={i === mapping.rules.length - 1}
                    onclick={() => move(i, i + 1)}>Descendre</button
                  >
                </div>
              </div>
            </div>
          {/if}
        </li>
      {/each}
    </ol>
    <p class="hint">
      Une nouvelle règle est ajoutée en bas : remontez-la pour qu'elle passe
      avant les règles plus générales.
    </p>
  </section>

  <!-- ── Alias ───────────────────────────────────────────────────────────── -->
  <section class="card">
    <div class="card-title">
      <MapPin class="ico-sm" /> Alias de région
      <span class="count">{aliasEntries.length}</span>
    </div>
    <p class="hint">
      Reconnu tel quel dans le tag langue brut (<code>fr-ca</code>) ou comme mot
      entier dans le titre de la piste (<code>VFQ</code>, <code>Québec</code>).
      Appliqué à la prochaine analyse des fichiers.
    </p>
    <div class="aliases">
      {#each aliasEntries as [key, a] (key)}
        <span class="alias alias--{(a.region ?? '').toLowerCase()}">
          <code>{key}</code>
          <span class="alias-target"
            >{a.lang.toUpperCase()}{a.region ? ` · ${a.region}` : ""}</span
          >
          <button
            type="button"
            class="alias-x"
            onclick={() => removeAlias(key)}
            aria-label={`Supprimer l'alias ${key}`}>×</button
          >
        </span>
      {/each}
    </div>
    <div class="alias-add">
      <input
        class="sel sel--grow"
        placeholder="Nouvel alias (ex. vfq)"
        bind:value={newAlias.key}
        onkeydown={(e) => e.key === "Enter" && addAlias()}
      />
      <select class="sel" bind:value={newAlias.lang}
        >{#each LANGS as l}<option value={l}>{l.toUpperCase()}</option
          >{/each}</select
      >
      <select class="sel" bind:value={newAlias.region}
        >{#each REGIONS as r}<option value={r}>{r}</option>{/each}</select
      >
      <button type="button" class="btn" onclick={addAlias}
        ><Plus class="ico" /> Ajouter</button
      >
    </div>
  </section>
</div>

<style>
  .tab {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 20px 22px 28px;
    height: 100%;
    overflow-y: auto;
    color: var(--color-text);
    scrollbar-width: thin;
    scrollbar-color: var(--color-border) transparent;
  }

  /* ── En-tête ───────────────────────────────────────────────────────────── */
  .head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
  }
  .head-left {
    display: flex;
    gap: 10px;
    min-width: 0;
  }
  .head-accent {
    width: 3px;
    border-radius: 2px;
    background: var(--color-accent);
    flex-shrink: 0;
  }
  h2 {
    margin: 0 0 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
  }
  .head-text p,
  .hint {
    margin: 0;
    font-size: var(--fs-xs);
    line-height: 1.55;
    color: var(--color-subtext);
    max-width: 64ch;
  }
  .hint {
    opacity: 0.85;
  }
  code {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
  }

  /* ── Cartes ────────────────────────────────────────────────────────────── */
  .card {
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .card-title {
    display: flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-subtext);
  }
  .count {
    font-size: var(--fs-2xs);
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--color-panel2);
    color: var(--color-subtext);
    border: 1px solid var(--color-border);
  }

  /* ── Contrôles communs ─────────────────────────────────────────────────── */
  .sel {
    background: var(--color-surface);
    color: var(--color-text);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-xs);
    padding: 5px 8px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    min-width: 0;
    transition:
      border-color calc(0.12s * var(--motion-scale, 1)),
      box-shadow calc(0.12s * var(--motion-scale, 1));
  }
  .sel--sm {
    padding: 3px 6px;
  }
  .sel--grow {
    flex: 1 1 160px;
  }
  .sel:hover {
    border-color: var(--color-subtext);
  }
  .sel:focus-visible,
  .tag:focus-visible {
    outline: none;
    border-color: var(--color-accent);
    box-shadow: 0 0 0 2px
      color-mix(in srgb, var(--color-accent) 22%, transparent);
  }

  .btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    letter-spacing: 0.04em;
    padding: 6px 11px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-text);
    cursor: pointer;
    white-space: nowrap;
    transition: all calc(0.12s * var(--motion-scale, 1));
  }
  .btn:hover:not(:disabled) {
    border-color: var(--color-subtext);
  }
  .btn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }
  .btn--ghost {
    background: transparent;
    color: var(--color-subtext);
  }
  .btn--tiny {
    padding: 3px 8px;
    font-size: var(--fs-2xs);
  }
  .btn--accent {
    background: var(--color-accent);
    border-color: var(--color-accent);
    color: var(--color-on-accent);
  }
  .btn--accent:hover:not(:disabled) {
    color: var(--color-on-accent);
    border-color: var(--color-accent);
    opacity: 0.88;
  }

  .icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--radius-xs);
    color: var(--color-subtext);
    cursor: pointer;
    transition: all calc(0.1s * var(--motion-scale, 1));
  }
  .icon:hover {
    background: var(--color-panel2);
    border-color: var(--color-border);
    color: var(--color-text);
  }
  .icon--danger:hover {
    color: var(--color-danger);
    border-color: color-mix(
      in srgb,
      var(--color-danger) 50%,
      var(--color-border)
    );
    background: color-mix(in srgb, var(--color-danger) 8%, transparent);
  }
  :global(.ico) {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
  }
  :global(.ico-sm) {
    width: 12px;
    height: 12px;
    flex-shrink: 0;
  }

  /* ── Aperçu ────────────────────────────────────────────────────────────── */
  .pv-grid {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 18px;
    align-items: center;
  }
  @media (max-width: 720px) {
    .pv-grid {
      grid-template-columns: 1fr;
    }
  }
  .pv-inputs {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .pv-line {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }
  .pv-label {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    width: 104px;
    flex-shrink: 0;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-subtext);
  }
  .pv-tracks,
  .pv-subs {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .pv-track {
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }
  .pill {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    padding: 3px 10px;
    border-radius: var(--r-ctl);
    cursor: pointer;
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    transition: all calc(0.12s * var(--motion-scale, 1));
  }
  .pill:hover {
    color: var(--color-text);
  }
  .pill--on {
    color: var(--color-text);
    background: var(--color-panel2);
    border-color: var(--color-subtext);
  }
  .pv-result {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    min-width: 200px;
    padding: 12px 18px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }
  .pv-result-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
  }
  .pv-tag {
    font-family: var(--font-mono), monospace;
    font-size: 22px;
    font-weight: 800;
    letter-spacing: 0.02em;
    color: var(--color-accent);
    line-height: 1.1;
  }
  .pv-tag--empty {
    font-size: var(--fs-sm);
    font-weight: 500;
    color: var(--color-subtext);
    opacity: 0.6;
  }
  .pv-example {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
    text-align: center;
    word-break: break-word;
    opacity: 0.85;
  }

  /* ── Règles ────────────────────────────────────────────────────────────── */
  .rules {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .rule {
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    transition:
      border-color calc(0.12s * var(--motion-scale, 1)),
      opacity calc(0.12s * var(--motion-scale, 1)),
      box-shadow calc(0.12s * var(--motion-scale, 1));
  }
  .rule:hover {
    border-color: var(--color-subtext);
  }
  .rule--off {
    opacity: 0.5;
  }
  .rule--dragging {
    opacity: 0.4;
  }
  .rule--over {
    border-color: var(--color-accent);
    box-shadow: 0 -2px 0 0 var(--color-accent);
  }
  .rule-main {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 10px;
  }
  .grip {
    display: inline-flex;
    cursor: grab;
    color: var(--color-subtext);
    opacity: 0.5;
  }
  .grip:hover {
    opacity: 1;
  }
  .grip:active {
    cursor: grabbing;
  }
  .rank {
    width: 18px;
    text-align: center;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    color: var(--color-subtext);
    opacity: 0.6;
  }

  .switch {
    position: relative;
    width: 28px;
    height: 16px;
    flex-shrink: 0;
    padding: 0;
    cursor: pointer;
    border-radius: 999px;
    border: 1px solid var(--color-border);
    background: var(--color-panel2);
    transition:
      background calc(0.15s * var(--motion-scale, 1)),
      border-color calc(0.15s * var(--motion-scale, 1));
  }
  .switch-knob {
    position: absolute;
    top: 1px;
    left: 1px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--color-subtext);
    transition:
      transform calc(0.15s * var(--motion-scale, 1)),
      background calc(0.15s * var(--motion-scale, 1));
  }
  .switch--on {
    background: var(--color-accent);
    border-color: var(--color-accent);
  }
  .switch--on .switch-knob {
    transform: translateX(12px);
    background: var(--color-on-accent);
  }

  .conds {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    padding: 3px 6px;
    border-radius: var(--radius-xs);
    background: transparent;
    border: 1px solid transparent;
    cursor: pointer;
    color: inherit;
    text-align: left;
    transition:
      background calc(0.1s * var(--motion-scale, 1)),
      border-color calc(0.1s * var(--motion-scale, 1));
  }
  .conds:hover {
    background: var(--color-panel2);
    border-color: var(--color-border);
  }
  :global(.chev) {
    margin-left: auto;
    color: var(--color-subtext);
    transition: transform calc(0.15s * var(--motion-scale, 1));
  }
  :global(.chev--open) {
    transform: rotate(180deg);
  }

  .chip {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    padding: 2px 8px;
    border-radius: var(--r-ctl);
    border: 1px solid transparent;
    white-space: nowrap;
  }
  .chip--audio,
  .chip--sub,
  .chip--region {
    color: var(--color-text);
    background: var(--color-panel2);
    border-color: var(--color-border);
  }
  .chip--region {
    font-weight: 700;
  }
  .chip--any {
    color: var(--color-subtext);
    background: transparent;
    border: 1px dashed var(--color-border);
  }

  .arrow {
    color: var(--color-subtext);
    opacity: 0.5;
    font-size: var(--fs-sm);
  }
  .tag {
    width: 116px;
    flex-shrink: 0;
    text-align: center;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    letter-spacing: 0.03em;
    color: var(--color-text);
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--r-ctl);
    padding: 4px 10px;
    transition:
      border-color calc(0.12s * var(--motion-scale, 1)),
      box-shadow calc(0.12s * var(--motion-scale, 1));
  }
  .tag::placeholder {
    color: var(--color-subtext);
    font-weight: 400;
    opacity: 0.6;
  }

  .rule-edit {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 10px;
    padding: 10px 12px 12px 44px;
    border-top: 1px dashed var(--color-border);
    background: color-mix(in srgb, var(--color-panel) 60%, transparent);
    border-radius: 0 0 var(--radius-sm) var(--radius-sm);
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .field > span {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    color: var(--color-subtext);
  }
  .field .sel {
    width: 100%;
  }
  .order {
    display: flex;
    gap: 6px;
  }

  /* ── Alias ─────────────────────────────────────────────────────────────── */
  .aliases {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .alias {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 4px 3px 9px;
    border-radius: var(--r-ctl);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    font-size: var(--fs-xs);
  }
  .alias-target {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    padding: 1px 7px;
    border-radius: var(--r-ctl);
    color: var(--color-subtext);
    background: var(--color-panel2);
  }
  .alias-x {
    width: 16px;
    height: 16px;
    line-height: 14px;
    padding: 0;
    text-align: center;
    border-radius: 50%;
    border: none;
    background: transparent;
    color: var(--color-subtext);
    font-size: var(--fs-md);
    cursor: pointer;
  }
  .alias-x:hover {
    color: var(--color-danger);
    background: color-mix(in srgb, var(--color-danger) 10%, transparent);
  }
  .alias-add {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
</style>
