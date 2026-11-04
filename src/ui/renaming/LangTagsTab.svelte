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
  import { GripVertical, Trash2, Plus, RotateCcw, ChevronDown, ChevronUp, Headphones, MessageSquare } from "@lucide/svelte";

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
  <!-- ── Aperçu : une seule ligne (pistes audio · sous-titres · tag produit), qui passe à la ligne si la fenêtre est étroite. ── -->
  <SettingGroup title="Aperçu en direct" padded>
    <div class="pv">
      <div class="pv-block" title="Pistes audio simulées">
        <Headphones class="ico-sm pv-ico" />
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
              <Button variant="ghost" size="sm" onclick={() => (pvAudio = pvAudio.filter((_, j) => j !== i))} aria-label="Retirer la piste">
                <Trash2 class="ico-sm" />
              </Button>
            {/if}
          </span>
        {/each}
        <Button size="sm" variant="ghost" onclick={() => (pvAudio = [...pvAudio, { lang: "eng", region: "" }])} aria-label="Ajouter une piste audio" title="Ajouter une piste audio">
          <Plus class="ico-sm" />
        </Button>
      </div>

      <div class="pv-block" title="Sous-titres simulés">
        <MessageSquare class="ico-sm pv-ico" />
        {#each ["fre", "eng", "jpn"] as l}
          <button type="button" class="pill" class:pill--on={pvSubs.includes(l)} aria-pressed={pvSubs.includes(l)} onclick={() => togglePvSub(l)}>{l.toUpperCase()}</button>
        {/each}
      </div>

      <div class="pv-result">
        <span class="pv-result-label">Tag produit</span>
        <span class="pv-tag font-mono" class:pv-tag--empty={!pvRaw}>{pvRaw || "aucun tag"}</span>
      </div>
    </div>
    <p class="pv-example font-mono" title="Exemple de nom">{pvExample}</p>
  </SettingGroup>

  <!-- ── Règles ──────────────────────────────────────────────────────────── -->
  <SettingGroup
    title="Règles"
    description="{mapping.rules.length} règle{mapping.rules.length > 1 ? 's' : ''} · la première qui correspond gagne."
  >
    <!-- Tableau dense : une ligne par règle, chaque condition est éditée sur place (aucun panneau à déplier, la hauteur ne bouge pas). -->
    <div class="rt" role="table" aria-label="Règles de tag de langue">
      <div class="rt-row rt-head" role="row">
        <span role="columnheader" class="c-grip"></span>
        <span role="columnheader" class="c-rank">#</span>
        <span role="columnheader" class="c-on">Actif</span>
        <span role="columnheader">Audios</span>
        <span role="columnheader">Langue</span>
        <span role="columnheader">Région</span>
        <span role="columnheader">ST contient</span>
        <span role="columnheader">Nb ST</span>
        <span role="columnheader">Tag</span>
        <span role="columnheader" class="c-act"></span>
      </div>
      <ol class="rt-body">
        {#each mapping.rules as rule, i (rule.id)}
          <li
            class="rt-row rule"
            role="row"
            class:rule--off={!rule.enabled}
            class:rule--over={dragOver === i && dragFrom !== i}
            class:rule--dragging={dragFrom === i}
            ondragover={(e) => {
              e.preventDefault();
              dragOver = i;
            }}
            ondrop={() => onDrop(i)}
          >
            <span
              class="grip c-grip"
              role="button"
              tabindex="-1"
              aria-label="Glisser pour réordonner"
              draggable="true"
              ondragstart={() => (dragFrom = i)}
              ondragend={() => {
                dragFrom = null;
                dragOver = null;
              }}><GripVertical class="ico-sm" /></span
            >
            <span class="rank c-rank">{i + 1}</span>
            <span class="c-on"><Switch checked={rule.enabled} onchange={() => toggle(i)} label="Activer la règle {i + 1}" /></span>

            <select
              class="ctl-input ctl-input--sm"
              aria-label="Nombre d'audios, règle {i + 1}"
              value={rule.when.audioCount ?? ""}
              onchange={(e) => setWhen(i, "audioCount", e.currentTarget.value as "one" | "many" | "")}
            >
              <option value="">—</option>
              <option value="one">1</option>
              <option value="many">plusieurs</option>
            </select>
            <select
              class="ctl-input ctl-input--sm"
              aria-label="Langue audio, règle {i + 1}"
              value={rule.when.audioLang ?? ""}
              onchange={(e) => setWhen(i, "audioLang", e.currentTarget.value)}
            >
              <option value="">—</option>
              {#each LANGS as l}<option value={l}>{l.toUpperCase()}</option>{/each}
              {#if rule.when.audioLang && !LANGS.includes(rule.when.audioLang)}
                <option value={rule.when.audioLang}>{rule.when.audioLang.toUpperCase()}</option>
              {/if}
            </select>
            <select
              class="ctl-input ctl-input--sm"
              aria-label="Région audio, règle {i + 1}"
              value={rule.when.audioRegion ?? ""}
              onchange={(e) => setWhen(i, "audioRegion", e.currentTarget.value)}
            >
              <option value="">—</option>
              {#each REGIONS as r}<option value={r}>{r}</option>{/each}
            </select>
            <Field
              size="sm"
              mono
              placeholder="—"
              aria-label="Sous-titres contenant, règle {i + 1}"
              value={(rule.when.subsInclude ?? []).join(", ")}
              onchange={(e) => setSubsInclude(i, e.currentTarget.value)}
            />
            <select
              class="ctl-input ctl-input--sm"
              aria-label="Nombre de sous-titres, règle {i + 1}"
              value={rule.when.subsCount ?? ""}
              onchange={(e) => setWhen(i, "subsCount", e.currentTarget.value as "none" | "one" | "many" | "")}
            >
              <option value="">—</option>
              <option value="none">aucun</option>
              <option value="one">1</option>
              <option value="many">plusieurs</option>
            </select>
            <Field
              size="sm"
              mono
              class="font-bold"
              value={rule.tag}
              placeholder="aucun tag"
              maxlength={32}
              onchange={(e) => setTag(i, e.currentTarget.value)}
              aria-label="Texte du tag, règle {i + 1}"
            />
            <span class="c-act">
              <Button variant="ghost" size="sm" disabled={i === 0} onclick={() => move(i, i - 1)} aria-label="Monter la règle" title="Monter"><ChevronUp class="ico-sm" /></Button>
              <Button variant="ghost" size="sm" disabled={i === mapping.rules.length - 1} onclick={() => move(i, i + 1)} aria-label="Descendre la règle" title="Descendre"><ChevronDown class="ico-sm" /></Button>
              <Button variant="ghost" size="sm" onclick={() => remove(i)} aria-label="Supprimer la règle" title="Supprimer"><Trash2 class="ico-sm" /></Button>
            </span>
          </li>
        {/each}
      </ol>
    </div>

    <div class="rules-foot">
      <Button variant="primary" size="sm" onclick={addRule}><Plus class="ico-sm" /> Ajouter une règle</Button>
      <span class="rules-hint">Ajoutée en bas : remontez-la avant les règles plus générales.</span>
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
  description="La région (FR, CA) est lue sur le tag langue ou le titre de la piste ; les métadonnées du fichier encodé ne sont jamais modifiées."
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
  .pv { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-6); }
  .pv-block { display: inline-flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); }
  :global(.pv-ico) { color: var(--color-subtext); }
  .pv-track { display: inline-flex; align-items: center; gap: var(--sp-2); }
  .pv-result { display: inline-flex; align-items: baseline; gap: var(--sp-3); margin-left: auto; }
  .pv-result-label { font-size: var(--fs-xs); color: var(--color-subtext); }
  .pv-example { margin: var(--sp-2) 0 0; font-size: var(--fs-xs); color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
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
  .pv-tag { font-size: var(--fs-md); font-weight: 600; color: var(--color-text); line-height: 1.2; }
  .pv-tag--empty { font-size: var(--fs-sm); font-weight: 400; color: var(--color-subtext); }

  /* ── Règles : tableau dense ────────────────────────────────────────────── */
  .rt { --rt-cols: 16px 20px 40px minmax(64px, 0.8fr) minmax(56px, 0.7fr) minmax(52px, 0.6fr) minmax(70px, 1.1fr) minmax(64px, 0.8fr) minmax(84px, 1fr) 84px; }
  .rt-row {
    display: grid; grid-template-columns: var(--rt-cols); align-items: center; gap: var(--sp-3);
    padding: 1px var(--sp-5); min-height: calc(var(--ctl-h-sm) + 2px);
  }
  .rt-head {
    position: sticky; top: 0; z-index: 1; min-height: 22px;
    font-size: var(--fs-xs); color: var(--color-subtext); background: var(--color-layer-1);
    border-bottom: 1px solid var(--color-border);
  }
  /* ~8 lignes visibles, puis défilement interne : la fenêtre ne grandit plus avec le nombre de règles. */
  .rt-body { list-style: none; margin: 0; padding: 0; max-height: calc(8 * (var(--ctl-h-sm) + 2px)); overflow-y: auto; }
  .rt-body > .rule { transition: opacity calc(0.12s * var(--motion-scale, 1)) var(--ease); }
  .rt-body > .rule + .rule { border-top: 1px solid var(--color-border); }
  .rule--off > :global(*:not(.c-on):not(.c-grip):not(.c-rank):not(.c-act)) { opacity: 0.5; }
  .rule--dragging { opacity: 0.4; }
  .rule--over { box-shadow: inset 0 2px 0 0 var(--color-border2); }
  .rt :global(select), .rt :global(input) { min-width: 0; width: 100%; }
  .grip { display: inline-flex; cursor: grab; color: var(--color-subtext); opacity: 0.6; }
  .grip:hover { opacity: 1; }
  .grip:active { cursor: grabbing; }
  .rank { text-align: center; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .c-on { display: inline-flex; }
  .c-act { display: inline-flex; justify-content: flex-end; }
  .rules-foot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); padding: var(--sp-3) var(--sp-5); border-top: 1px solid var(--color-border); }
  .rules-hint { font-size: var(--fs-xs); color: var(--color-subtext); }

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
