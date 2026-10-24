<script lang="ts">
  import { Badge, Button, Field, Note, SettingGroup, SettingPage, SettingRow, Switch, TabView } from "#components/base";
  import { WINDOW_TABS } from "#lib/ui/windowTabs";
  /**
   * Onglet « Langues » : règles ordonnées (la première qui correspond gagne),
   * alias de région, aperçu en direct, restauration des défauts.
   * Toute modification passe par `prefs.setLangTagMapping` (assaini + persisté
   * + transmis au backend).
   */
  import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
  import {
    computeLangTag,
    collapseByLang,
    cloneMapping,
    normalizeAliasKey,
  } from "#lib/stores/files/langTags";
  import type { LangTagMapping, LangTagWhen } from "#lib/stores/types";
  import { GripVertical, Trash2, Plus, RotateCcw, ChevronDown, Headphones, MessageSquare } from "@lucide/svelte";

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

{#snippet tabRules()}
  <!-- ── Aperçu ──────────────────────────────────────────────────────────── -->
  <SettingGroup title="Aperçu en direct" description="Simulez des pistes pour voir le tag produit par les règles ci-dessous.">
    <SettingRow title="Audio" stacked>
      {#snippet icon()}<Headphones class="ico-sm" />{/snippet}
      <div class="pv-tracks">
        {#each pvAudio as a, i}
          <span class="pv-track">
            <select class="ctl-input ctl-input--sm" bind:value={a.lang} aria-label="Langue">
              {#each LANGS as l}<option value={l}>{l.toUpperCase()}</option>{/each}
            </select>
            <select class="ctl-input ctl-input--sm" bind:value={a.region} aria-label="Région">
              <option value="">—</option>
              {#each REGIONS as r}<option value={r}>{r}</option>{/each}
            </select>
            {#if pvAudio.length > 1}
              <Button
                variant="ghost"
                size="sm"
                onclick={() => (pvAudio = pvAudio.filter((_, j) => j !== i))}
                aria-label="Retirer la piste"
              >
                <Trash2 class="ico-sm" />
              </Button>
            {/if}
          </span>
        {/each}
        <Button size="sm" onclick={() => (pvAudio = [...pvAudio, { lang: "eng", region: "" }])}>
          <Plus class="ico-sm" /> piste
        </Button>
      </div>
    </SettingRow>

    <SettingRow title="Sous-titres" stacked>
      {#snippet icon()}<MessageSquare class="ico-sm" />{/snippet}
      <div class="pv-subs">
        {#each ["fre", "eng", "jpn"] as l}
          <button
            type="button"
            class="pill"
            class:pill--on={pvSubs.includes(l)}
            aria-pressed={pvSubs.includes(l)}
            onclick={() => togglePvSub(l)}>{l.toUpperCase()}</button
          >
        {/each}
      </div>
    </SettingRow>

    <SettingRow title="Tag produit" description={pvExample}>
      <span class="pv-tag font-mono" class:pv-tag--empty={!pvRaw}>{pvRaw || "aucun tag"}</span>
    </SettingRow>
  </SettingGroup>

  <!-- ── Règles ──────────────────────────────────────────────────────────── -->
  <SettingGroup
    title="Règles"
    description="{mapping.rules.length} règle{mapping.rules.length > 1 ? 's' : ''}, évaluées de haut en bas."
  >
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

            <Switch checked={rule.enabled} onchange={() => toggle(i)} label="Activer la règle {i + 1}" />

            <button
              type="button"
              class="conds"
              onclick={() => toggleOpen(rule.id)}
              aria-expanded={expanded.has(rule.id)}
              title="Modifier les conditions"
            >
              {#each chips(rule.when) as c}
                <Badge tone={c.kind === "any" ? "muted" : "default"}>{c.label}</Badge>
              {/each}
              <ChevronDown class="ico-sm chev {expanded.has(rule.id) ? 'chev--open' : ''}" />
            </button>

            <span class="arrow" aria-hidden="true">→</span>

            <Field
              size="sm"
              mono
              class="w-29 shrink-0 text-center font-bold"
              value={rule.tag}
              placeholder="aucun tag"
              maxlength={32}
              onchange={(e) => setTag(i, e.currentTarget.value)}
              aria-label="Texte du tag"
            />

            <Button variant="ghost" size="sm" onclick={() => remove(i)} aria-label="Supprimer la règle">
              <Trash2 class="ico" />
            </Button>
          </div>

          {#if expanded.has(rule.id)}
            <div class="rule-edit">
              <label class="field">
                <span>Nombre d'audios</span>
                <select
                  class="ctl-input ctl-input--sm w-full"
                  value={rule.when.audioCount ?? ""}
                  onchange={(e) => setWhen(i, "audioCount", e.currentTarget.value as "one" | "many" | "")}
                >
                  <option value="">Indifférent</option>
                  <option value="one">Un seul</option>
                  <option value="many">Plusieurs</option>
                </select>
              </label>
              <label class="field">
                <span>Langue audio</span>
                <select
                  class="ctl-input ctl-input--sm w-full"
                  value={rule.when.audioLang ?? ""}
                  onchange={(e) => setWhen(i, "audioLang", e.currentTarget.value)}
                >
                  <option value="">Toutes</option>
                  {#each LANGS as l}<option value={l}>{l.toUpperCase()}</option>{/each}
                  {#if rule.when.audioLang && !LANGS.includes(rule.when.audioLang)}
                    <option value={rule.when.audioLang}>{rule.when.audioLang.toUpperCase()}</option>
                  {/if}
                </select>
              </label>
              <label class="field">
                <span>Région audio</span>
                <select
                  class="ctl-input ctl-input--sm w-full"
                  value={rule.when.audioRegion ?? ""}
                  onchange={(e) => setWhen(i, "audioRegion", e.currentTarget.value)}
                >
                  <option value="">Toutes</option>
                  {#each REGIONS as r}<option value={r}>{r}</option>{/each}
                </select>
              </label>
              <label class="field">
                <span>Sous-titres contenant</span>
                <Field
                  size="sm"
                  mono
                  class="w-full"
                  placeholder="fre, eng…"
                  value={(rule.when.subsInclude ?? []).join(", ")}
                  onchange={(e) => setSubsInclude(i, e.currentTarget.value)}
                />
              </label>
              <label class="field">
                <span>Nombre de sous-titres</span>
                <select
                  class="ctl-input ctl-input--sm w-full"
                  value={rule.when.subsCount ?? ""}
                  onchange={(e) => setWhen(i, "subsCount", e.currentTarget.value as "none" | "one" | "many" | "")}
                >
                  <option value="">Indifférent</option>
                  <option value="none">Aucun</option>
                  <option value="one">Un seul</option>
                  <option value="many">Plusieurs</option>
                </select>
              </label>
              <div class="field field--order">
                <span>Priorité</span>
                <div class="order">
                  <Button size="sm" disabled={i === 0} onclick={() => move(i, i - 1)}>Monter</Button>
                  <Button size="sm" disabled={i === mapping.rules.length - 1} onclick={() => move(i, i + 1)}>Descendre</Button>
                </div>
              </div>
            </div>
          {/if}
        </li>
      {/each}
    </ol>

    <div class="rules-foot">
      <Button variant="primary" onclick={addRule}><Plus class="ico" /> Ajouter une règle</Button>
      <Note>Une nouvelle règle est ajoutée en bas : remontez-la pour qu'elle passe avant les règles plus générales.</Note>
    </div>
  </SettingGroup>
{/snippet}

{#snippet tabAliases()}
  <!-- ── Alias ───────────────────────────────────────────────────────────── -->
  <SettingGroup
    title="Alias de région"
    description="{aliasEntries.length} alias"
    padded
  >
    <div class="alias-body">
      <Note>
        Reconnu tel quel dans le tag langue brut (<code>fr-ca</code>) ou comme mot entier dans le titre de la piste
        (<code>VFQ</code>, <code>Québec</code>). Appliqué à la prochaine analyse des fichiers.
      </Note>
      <div class="aliases">
        {#each aliasEntries as [key, a] (key)}
          <span class="alias">
            <code>{key}</code>
            <Badge tone="muted">{a.lang.toUpperCase()}{a.region ? ` · ${a.region}` : ""}</Badge>
            <button type="button" class="alias-x" onclick={() => removeAlias(key)} aria-label={`Supprimer l'alias ${key}`}>×</button>
          </span>
        {/each}
      </div>
      <div class="alias-add">
        <Field
          size="sm"
          mono
          class="flex-1 min-w-40"
          placeholder="Nouvel alias (ex. vfq)"
          aria-label="Nouvel alias"
          bind:value={newAlias.key}
          onkeydown={(e) => e.key === "Enter" && addAlias()}
        />
        <select class="ctl-input ctl-input--sm" bind:value={newAlias.lang} aria-label="Langue de l'alias">
          {#each LANGS as l}<option value={l}>{l.toUpperCase()}</option>{/each}
        </select>
        <select class="ctl-input ctl-input--sm" bind:value={newAlias.region} aria-label="Région de l'alias">
          {#each REGIONS as r}<option value={r}>{r}</option>{/each}
        </select>
        <Button size="sm" onclick={addAlias}><Plus class="ico-sm" /> Ajouter</Button>
      </div>
    </div>
  </SettingGroup>

  <SettingGroup title="Réinitialisation">
    <SettingRow title="Valeurs par défaut" description="Rétablit les règles et les alias d'origine. Vos règles personnalisées sont perdues.">
      <Button onclick={() => prefs.resetLangTagMapping()}><RotateCcw class="ico" /> Réinitialiser règles et alias</Button>
    </SettingRow>
  </SettingGroup>
{/snippet}

<SettingPage
  title="Tags de langue"
  description="La première règle activée qui correspond gagne. La région (FR, CA) est lue sur le tag langue ou le titre de la piste ; elle ne modifie jamais les métadonnées du fichier encodé."
>
  <TabView
    label="Sections des tags de langue"
    tabs={[
      { ...WINDOW_TABS["renaming-langtags"][0], content: tabRules },
      { ...WINDOW_TABS["renaming-langtags"][1], content: tabAliases },
    ]}
  />
</SettingPage>

<style>
  code { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); }

  /* ── Aperçu ────────────────────────────────────────────────────────────── */
  .pv-tracks,
  .pv-subs { display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap; }
  .pv-track { display: inline-flex; align-items: center; gap: var(--sp-2); }
  .pill {
    padding: 2px 10px;
    min-height: var(--ctl-h-sm);
    font-family: inherit;
    font-size: var(--fs-xs);
    border-radius: var(--r-ctl);
    border: 1px solid var(--color-border2);
    background: var(--color-field);
    color: var(--color-subtext);
    transition: background calc(0.1s * var(--motion-scale, 1)) var(--ease), color calc(0.1s * var(--motion-scale, 1)) var(--ease);
  }
  .pill:hover { color: var(--color-text); }
  .pill--on,
  .pill--on:hover { color: var(--color-text); background: var(--color-border2); }
  .pv-tag { font-size: var(--fs-lg); font-weight: 600; color: var(--color-text); line-height: 1.2; }
  .pv-tag--empty { font-size: var(--fs-sm); font-weight: 400; color: var(--color-subtext); }

  /* ── Règles ────────────────────────────────────────────────────────────── */
  .rules { list-style: none; margin: 0; padding: 0; }
  .rule { transition: opacity calc(0.12s * var(--motion-scale, 1)) var(--ease); }
  .rule + .rule { border-top: 1px solid var(--color-border); }
  .rule--off .conds,
  .rule--off .arrow { opacity: 0.5; }
  .rule--dragging { opacity: 0.4; }
  .rule--over { box-shadow: inset 0 2px 0 0 var(--color-border2); }
  /* Une ligne par règle. Hauteur de ligne = --sr-min-h (fenêtre : 40 px, dense : 32 px ; 44 px hors fenêtre = valeur d'origine) ;
     le retrait vertical est déduit de la hauteur des champs (--ctl-h-sm), de sorte que la ligne ne dépasse jamais ce minimum. */
  .rule-main {
    display: flex; align-items: center; gap: var(--sp-5);
    padding: calc((var(--sr-min-h, 44px) - var(--ctl-h-sm)) / 2) var(--sp-6);
    min-height: var(--sr-min-h, 44px);
  }
  .grip { display: inline-flex; cursor: grab; color: var(--color-subtext); opacity: 0.6; }
  .grip:hover { opacity: 1; }
  .grip:active { cursor: grabbing; }
  .rank { width: 18px; text-align: center; font-size: var(--fs-xs); color: var(--color-subtext2); }

  .conds {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: var(--sp-2);
    padding: 3px 6px;
    border-radius: var(--r-ctl);
    background: transparent;
    border: 1px solid transparent;
    color: inherit;
    text-align: left;
    transition: background calc(0.1s * var(--motion-scale, 1)) var(--ease), border-color calc(0.1s * var(--motion-scale, 1)) var(--ease);
  }
  .conds:hover { background: var(--color-panel2); border-color: var(--color-border); }
  :global(.chev) { margin-left: auto; color: var(--color-subtext); transition: transform calc(0.12s * var(--motion-scale, 1)) var(--ease); }
  :global(.chev--open) { transform: rotate(180deg); }
  .arrow { color: var(--color-subtext2); font-size: var(--fs-sm); }

  .rule-edit {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: var(--sp-5);
    padding: var(--sp-5) var(--sp-6) var(--sp-6) 52px;
    border-top: 1px dashed var(--color-border);
    background: var(--color-panel2);
  }
  /* .field = conteneur de label (ne pas utiliser la classe globale de champ). */
  .field { display: flex; flex-direction: column; gap: var(--sp-2); min-height: 0; padding: 0; }
  .field > span { font-size: var(--fs-xs); color: var(--color-subtext); }
  .order { display: flex; gap: var(--sp-3); }
  .rules-foot { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-4); padding: var(--sp-5) var(--sp-6); border-top: 1px solid var(--color-border); }

  /* ── Alias ─────────────────────────────────────────────────────────────── */
  .alias-body { display: flex; flex-direction: column; gap: min(var(--win-gap, var(--sp-5)), var(--sp-5)); }
  .aliases { display: flex; flex-wrap: wrap; gap: var(--sp-3); }
  .alias {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-3);
    padding: 2px 4px 2px 9px;
    border-radius: var(--r-ctl);
    background: var(--color-field);
    border: 1px solid var(--color-border2);
    font-size: var(--fs-xs);
  }
  .alias-x {
    width: 18px;
    height: 18px;
    line-height: 16px;
    padding: 0;
    text-align: center;
    border-radius: var(--r-ctl);
    border: none;
    background: transparent;
    color: var(--color-subtext);
    font-size: var(--fs-md);
  }
  .alias-x:hover { color: var(--color-danger); background: color-mix(in srgb, var(--color-danger) 10%, transparent); }
  .alias-add { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); }
</style>
