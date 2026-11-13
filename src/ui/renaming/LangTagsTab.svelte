<script lang="ts">
  import { Badge, Button, Field, Note, Select, SettingColumn, SettingGroup, SettingPage, SettingRow, Switch } from "#components/base";
  /**
   * Onglet « Langues » : règles ordonnées (la première qui correspond gagne),
   * alias de région, aperçu en direct, restauration des défauts.
   * Toute modification passe par `prefs.setLangTagMapping` (assaini + persisté
   * + transmis au backend).
   */
  import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
  import { showUndo } from "#lib/stores/app/notice.svelte";
  import {
    computeLangTag,
    collapseByLang,
    cloneMapping,
    normalizeAliasKey,
  } from "#lib/stores/files/langTags";
  import type { LangTagMapping, LangTagWhen } from "#lib/stores/types";
  import { GripVertical, Trash2, X, Plus, RotateCcw, ChevronDown, ChevronUp, Headphones, MessageSquare } from "@lucide/svelte";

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
  // Options des listes déroulantes : codes en majuscules ; « — » (valeur vide) = indifférent / aucune.
  const NONE = { value: "", label: "—" };
  const LANG_OPTIONS = LANGS.map((l) => ({ value: l, label: l.toUpperCase() }));
  const REGION_OPTIONS = REGIONS.map((r) => ({ value: r, label: r }));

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
    const removed = cloneMapping(mapping).rules[i];
    if (!removed) return;
    commit((m) => {
      m.rules.splice(i, 1);
    });
    showUndo(`Règle « ${removed.tag || "sans tag"} » supprimée`, () => {
      const m = cloneMapping(prefs.langTagMapping);
      if (m.rules.some((r) => r.id === removed.id)) return;
      m.rules.splice(Math.min(i, m.rules.length), 0, removed);
      prefs.setLangTagMapping(m);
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
    const removed = cloneMapping(mapping).aliases[key];
    if (!removed) return;
    commit((m) => {
      delete m.aliases[key];
    });
    showUndo(`Alias « ${key} » supprimé`, () => {
      const m = cloneMapping(prefs.langTagMapping);
      if (m.aliases[key]) return;
      m.aliases[key] = removed;
      prefs.setLangTagMapping(m);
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
            <Select size="sm" bind:value={a.lang} aria-label="Langue" options={LANG_OPTIONS} />
            <Select size="sm" bind:value={a.region} aria-label="Région" options={[NONE, ...REGION_OPTIONS]} />
            {#if pvAudio.length > 1}
              <Button variant="ghost" size="sm" class="btn-del" onclick={() => (pvAudio = pvAudio.filter((_, j) => j !== i))} aria-label="Retirer la piste">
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
    fill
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

            <Select
              size="sm"
              aria-label="Nombre d'audios, règle {i + 1}"
              value={rule.when.audioCount ?? ""}
              onchange={(v) => setWhen(i, "audioCount", v as "one" | "many" | "")}
              options={[NONE, { value: "one", label: "1" }, { value: "many", label: "plusieurs" }]}
            />
            <Select
              size="sm"
              aria-label="Langue audio, règle {i + 1}"
              value={rule.when.audioLang ?? ""}
              onchange={(v) => setWhen(i, "audioLang", v)}
              options={[
                NONE,
                ...LANG_OPTIONS,
                ...(rule.when.audioLang && !LANGS.includes(rule.when.audioLang) ? [{ value: rule.when.audioLang, label: rule.when.audioLang.toUpperCase() }] : []),
              ]}
            />
            <Select
              size="sm"
              aria-label="Région audio, règle {i + 1}"
              value={rule.when.audioRegion ?? ""}
              onchange={(v) => setWhen(i, "audioRegion", v)}
              options={[NONE, ...REGION_OPTIONS]}
            />
            <Field
              size="sm"
              mono
              placeholder="—"
              aria-label="Sous-titres contenant, règle {i + 1}"
              value={(rule.when.subsInclude ?? []).join(", ")}
              onchange={(e) => setSubsInclude(i, e.currentTarget.value)}
            />
            <Select
              size="sm"
              aria-label="Nombre de sous-titres, règle {i + 1}"
              value={rule.when.subsCount ?? ""}
              onchange={(v) => setWhen(i, "subsCount", v as "none" | "one" | "many" | "")}
              options={[NONE, { value: "none", label: "aucun" }, { value: "one", label: "1" }, { value: "many", label: "plusieurs" }]}
            />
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
              <Button variant="ghost" size="sm" class="btn-del" onclick={() => remove(i)} aria-label="Supprimer la règle" title="Supprimer"><Trash2 class="ico-sm" /></Button>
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
    fill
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
            <Button variant="ghost" class="btn-chip-x btn-del" onclick={() => removeAlias(key)} aria-label={`Supprimer l'alias ${key}`} title="Supprimer"><X class="ico-sm" /></Button>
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
        <Select size="sm" bind:value={newAlias.lang} aria-label="Langue de l'alias" options={LANG_OPTIONS} />
        <Select size="sm" bind:value={newAlias.region} aria-label="Région de l'alias" options={REGION_OPTIONS} />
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

<!-- Sans défilement : aperçu et règles (tableau large) sur deux tiers, alias et réinitialisation sur le dernier tiers.
     Les listes (règles, alias) défilent dans leur cadre si elles dépassent. -->
<SettingPage
  title="Tags de langue"
  description="La région (FR, CA) est lue sur le tag langue ou le titre de la piste ; les métadonnées du fichier encodé ne sont jamais modifiées."
  fit
  cols={3}
>
  <SettingColumn span={2}>{@render tabRules()}</SettingColumn>
  <SettingColumn>{@render tabAliases()}</SettingColumn>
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
    padding: var(--sp-1) var(--sp-4);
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
  /* Un seul défilement : celui de la fenêtre (plafonnée entre barre du haut et barre d'état). Pas de liste interne qui défile. */
  .rt-body { list-style: none; margin: 0; padding: 0; }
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
    padding: var(--sp-1) var(--sp-2) var(--sp-1) var(--sp-4);
    border-radius: var(--r-ctl);
    background: var(--color-field);
    border: 1px solid var(--color-border2);
    font-size: var(--fs-xs);
  }
  .alias-add { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); }
</style>
