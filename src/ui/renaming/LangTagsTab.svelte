<script lang="ts">
  import { untrack } from "svelte";
  import { Badge, Button, Field, Segmented, Select, Switch } from "#components/base";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  /**
   * Nommage › Langues : en-tête (règles actives, tags, alias ; restauration des défauts), puis deux onglets. « Règles » :
   * liste ordonnée (la première qui correspond gagne), règle choisie (au départ, celle du fichier choisi dans la file) et
   * test sur les pistes de ce fichier ou sur des pistes simulées. « Alias de région ».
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
    winningRule,
  } from "#lib/stores/files/langTags";
  import type { LangTagMapping, LangTagWhen } from "#lib/stores/types";
  import { describeRule as describe, langList, langName, regionName } from "#lib/renaming/langRuleText";
  import { nameExample } from "#lib/renaming/nameExample.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { langTagsTab } from "#lib/ui/settingCells";
  import { LANGTAGS_TABS, type LangTagsTabId } from "#lib/ui/windowTabs";
  import { Globe, GripVertical, Trash2, X } from "@lucide/svelte";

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
  /** Bloc Langue du modèle de nom. */
  const LANG_VAR = /\{audio(?::[^{}]*)?\}/;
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
  // panneaux, il ne sait pas trier une liste) + boutons Monter/Descendre au clavier.
  let dragFrom = $state<number | null>(null);
  let dragOver = $state<number | null>(null);
  function onDrop(to: number) {
    if (dragFrom !== null) move(dragFrom, to);
    dragFrom = null;
    dragOver = null;
  }

  // ── Liste + éditeur : la règle choisie (suivie par id, elle reste choisie quand elle bouge) ──
  /** Règle qui s'applique au fichier choisi dans la file ; -1 : pas de fichier, ou aucune ne correspond. */
  const fileRule = $derived(nameExample.langRule);

  let selectedId = $state<string | null>(null);
  let selIndex = $derived.by(() => {
    const i = mapping.rules.findIndex((r) => r.id === selectedId);
    return i >= 0 ? i : fileRule >= 0 ? fileRule : mapping.rules.length > 0 ? 0 : -1;
  });
  let sel = $derived(selIndex >= 0 ? mapping.rules[selIndex] : null);

  function addAndSelect() {
    addRule();
    const last = prefs.langTagMapping.rules.at(-1);
    if (last) selectedId = last.id;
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

  // ── Tester les règles : pistes du fichier choisi, ou simulées ─────────────

  let simulate = $state(false);
  const useFile = $derived(!!nameExample.langs && !simulate);

  let pvAudio = $state<{ lang: string; region: string }[]>([
    { lang: "fre", region: "CA" },
  ]);
  let pvSubs = $state<string[]>([]);

  const pvInput = $derived(useFile && nameExample.langs ? nameExample.langs : {
    audio: collapseByLang(pvAudio.map((a) => ({ lang: a.lang, region: a.region || undefined }))),
    subs: pvSubs.map((lang) => ({ lang })),
  });
  const pvRule = $derived(winningRule(pvInput, mapping));
  const fileTag = $derived(nameExample.file ? encoder.nameWithTemplates(nameExample.file, { movie: "{audio}", series: "{audio}", anime: "{audio}" }) : "");
  const pvRaw = $derived(useFile ? fileTag : computeLangTag(pvInput, mapping));
  /** Le tag obtenu, placé dans le nom de l'exemple ; vide quand le modèle n'a pas de bloc Langue. */
  const pvName = $derived.by(() => {
    if (useFile) return LANG_VAR.test(encoder.namingTemplates[nameExample.nameKind]) ? nameExample.nameWith(encoder.namingTemplates) + nameExample.ext : "";
    const tpl = encoder.namingTemplates[nameExample.kind];
    return LANG_VAR.test(tpl) ? nameExample.render(tpl.replace(LANG_VAR, pvRaw)) + nameExample.ext : "";
  });

  // ── En-tête et onglets ────────────────────────────────────────────────────

  let tab = $state<LangTagsTabId>("rules");
  // Réglage choisi dans la palette ou la recherche : ouvre son onglet avant que l'espace n'y défile.
  $effect(() => {
    const p = windows.pendingAnchor;
    const id = p?.id === "renaming-langtags" ? langTagsTab(p.anchor) : null;
    if (id) untrack(() => { tab = id; });
  });
  const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
  const head = $derived.by(() => {
    const on = mapping.rules.filter((r) => r.enabled);
    const off = mapping.rules.length - on.length;
    const tags = new Set(on.filter((r) => r.tag).map((r) => r.tag)).size;
    return {
      ok: on.length > 0,
      title: on.length ? plural(on.length, "règle choisit le tag de langue", "règles choisissent le tag de langue") : "Aucune règle active : pas de tag de langue",
      detail: nameExample.langs
        ? fileRule >= 0 ? `Fichier choisi : la règle ${fileRule + 1} donne « ${fileTag || "aucun tag"} »` : `Fichier choisi : aucune règle ne correspond${fileTag ? `, le tag est « ${fileTag} »` : ""}`
        : [plural(tags, "tag différent", "tags différents"), plural(aliasEntries.length, "alias de région", "alias de région"), off && plural(off, "règle désactivée", "règles désactivées")].filter(Boolean).join(", "),
    };
  });

  /** Retour aux valeurs d'origine, confirmé dans l'en-tête. */
  let confirmReset = $state(false);
  function doReset() {
    prefs.resetLangTagMapping();
    confirmReset = false;
    selectedId = null;
  }

  function togglePvSub(l: string) {
    pvSubs = pvSubs.includes(l)
      ? pvSubs.filter((x) => x !== l)
      : [...pvSubs, l];
  }
</script>

<ServicePage label="Langues" example idPrefix="langtags" tabs={LANGTAGS_TABS} {tab} ontab={(id) => (tab = id)}>
  {#snippet header()}
    <ServiceHeader title={head.title} detail={head.detail} color={head.ok ? "var(--color-success)" : "var(--color-warning)"}
      alert={confirmReset ? { title: "Rétablir les règles et les alias d'origine ?", text: "Vos règles et vos alias personnalisés seront perdus.", tone: "warning" } : null}>
      {#snippet mark()}<Globe class="ico" />{/snippet}
      {#snippet actions()}
        <Button title="Voir ce que deviennent des noms de votre choix" onclick={() => void windows.open({ id: "renaming-preview" })}>Essayer un nom…</Button>
        <Button disabled={confirmReset} onclick={() => (confirmReset = true)}>Valeurs par défaut…</Button>
      {/snippet}
      {#snippet alertActions()}
        <Button variant="danger" size="sm" onclick={doReset}>Rétablir</Button>
        <Button size="sm" onclick={() => (confirmReset = false)}>Annuler</Button>
      {/snippet}
    </ServiceHeader>
  {/snippet}

  {#if tab === "rules"}
    <ServiceGrid cols="third">
      <ServicePanel title="Règles" note="La première qui correspond gagne. Glissez pour changer l'ordre.">
        {#snippet actions()}<Button variant="primary" title="Ajoutée en bas : remontez-la avant les règles plus générales" onclick={addAndSelect}>Ajouter une règle</Button>{/snippet}
      <ol class="rl" aria-label="Règles de tag de langue">
        {#each mapping.rules as rule, i (rule.id)}
          <li
            class="rl-row"
            class:rl-row--off={!rule.enabled}
            class:rl-row--on={i === selIndex}
            class:rl-row--over={dragOver === i && dragFrom !== i}
            class:rl-row--dragging={dragFrom === i}
            ondragover={(e) => {
              e.preventDefault();
              dragOver = i;
            }}
            ondrop={() => onDrop(i)}
          >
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
              }}><GripVertical class="ico-sm" />{i + 1}</span
            >
            <Switch checked={rule.enabled} onchange={() => toggle(i)} label="Activer la règle {i + 1}" />
            <Button variant="ghost" class="rl-main" onclick={() => (selectedId = rule.id)} aria-pressed={i === selIndex}>
              <span class="rl-cond">{describe(rule.when)}{#if i === fileRule}<small>Utilisée par le fichier choisi</small>{/if}</span>
              <span class="rl-tag" class:rl-tag--empty={!rule.tag}>{rule.tag || "aucun tag"}</span>
            </Button>
          </li>
        {/each}
      </ol>
      </ServicePanel>

      {#if sel}
        {@const i = selIndex}
        <ServicePanel title="Règle {i + 1}" note="{describe(sel.when)} → {sel.tag || 'aucun tag'}{sel.enabled ? '' : ' (désactivée)'}">
          <ServiceRow label="Langue audio">
            <Select class="w-40" aria-label="Langue audio, règle {i + 1}" value={sel.when.audioLang ?? ""}
              onchange={(v) => setWhen(i, "audioLang", v)}
              options={[
                { value: "", label: "Peu importe" },
                ...LANGS.map((l) => ({ value: l, label: `${l.toUpperCase()} · ${langName(l)}` })),
                ...(sel.when.audioLang && !LANGS.includes(sel.when.audioLang) ? [{ value: sel.when.audioLang, label: sel.when.audioLang.toUpperCase() }] : []),
              ]} />
          </ServiceRow>
          <ServiceRow label="Région">
            <Select class="w-40" aria-label="Région audio, règle {i + 1}" value={sel.when.audioRegion ?? ""}
              onchange={(v) => setWhen(i, "audioRegion", v)}
              options={[{ value: "", label: "Peu importe" }, ...REGIONS.map((r) => ({ value: r, label: `${r} · ${regionName(r)}` }))]} />
          </ServiceRow>
          <ServiceRow label="Nombre d'audios">
            <Select class="w-40" aria-label="Nombre d'audios, règle {i + 1}" value={sel.when.audioCount ?? ""}
              onchange={(v) => setWhen(i, "audioCount", v as "one" | "many" | "")}
              options={[{ value: "", label: "Peu importe" }, { value: "one", label: "Un seul" }, { value: "many", label: "Plusieurs" }]} />
          </ServiceRow>
          <ServiceRow label="Nombre de sous-titres">
            <Select class="w-40" aria-label="Nombre de sous-titres, règle {i + 1}" value={sel.when.subsCount ?? ""}
              onchange={(v) => setWhen(i, "subsCount", v as "none" | "one" | "many" | "")}
              options={[{ value: "", label: "Peu importe" }, { value: "none", label: "Aucun" }, { value: "one", label: "Un seul" }, { value: "many", label: "Plusieurs" }]} />
          </ServiceRow>
          <ServiceRow label="Sous-titres contenant">
            <Field mono class="w-40" placeholder="ex. fre, eng" aria-label="Sous-titres contenant, règle {i + 1}"
              value={(sel.when.subsInclude ?? []).join(", ")} onchange={(e) => setSubsInclude(i, e.currentTarget.value)} />
          </ServiceRow>
          <ServiceRow label="Tag produit">
            <Field mono class="w-40 font-bold" value={sel.tag} placeholder="aucun tag" maxlength={32}
              onchange={(e) => setTag(i, e.currentTarget.value)} aria-label="Texte du tag, règle {i + 1}" />
          </ServiceRow>
          <div class="foot">
            <Button disabled={i === 0} onclick={() => move(i, i - 1)}>Monter</Button>
            <Button disabled={i === mapping.rules.length - 1} onclick={() => move(i, i + 1)}>Descendre</Button>
            <Button variant="danger" onclick={() => remove(i)}>Supprimer</Button>
          </div>
        </ServicePanel>
      {:else}
        <ServicePanel title="Règle choisie" note="Aucune règle : ajoutez-en une."><span></span></ServicePanel>
      {/if}

      <ServicePanel title="Tester les règles" note="Montre la règle qui gagne, et pourquoi">
        <ServiceRow label="Pistes">
          <Segmented compact label="Pistes à tester" value={useFile ? "file" : "sim"} onchange={(v) => (simulate = v === "sim")}
            options={[{ id: "file", label: "Fichier choisi", disabled: !nameExample.langs }, { id: "sim", label: "Simulées" }]} />
        </ServiceRow>
        {#if useFile}
          <ServiceRow label="Audio"><b class="pv-v">{langList(pvInput.audio)}</b></ServiceRow>
          <ServiceRow label="Sous-titres"><b class="pv-v">{langList(pvInput.subs)}</b></ServiceRow>
        {:else}
          {#each pvAudio as a, j}
            <ServiceRow label="Audio {j + 1}">
              <div class="pv-track">
                <Select size="sm" class="w-20" bind:value={a.lang} aria-label="Langue de la piste {j + 1}" options={LANG_OPTIONS} />
                <Select size="sm" class="w-20" bind:value={a.region} aria-label="Région de la piste {j + 1}" options={[NONE, ...REGION_OPTIONS]} />
                {#if pvAudio.length > 1}
                  <Button variant="ghost" size="sm" class="btn-del" onclick={() => (pvAudio = pvAudio.filter((_, k) => k !== j))} aria-label="Retirer la piste {j + 1}" title="Retirer la piste"><Trash2 class="ico-sm" /></Button>
                {/if}
              </div>
            </ServiceRow>
          {/each}
          <ServiceRow label="Sous-titres">
            <div class="pv-subs">
              {#each ["fre", "eng", "jpn"] as l}
                <Button size="sm" class={pvSubs.includes(l) ? "pill pill--on" : "pill"} aria-pressed={pvSubs.includes(l)} onclick={() => togglePvSub(l)}>{l.toUpperCase()}</Button>
              {/each}
            </div>
          </ServiceRow>
        {/if}
        <ServiceRow label="Règle gagnante">
          {#if pvRule >= 0}<Button size="sm" class="pv-rule" title="Afficher cette règle" onclick={() => (selectedId = mapping.rules[pvRule].id)}>Règle {pvRule + 1} : {describe(mapping.rules[pvRule].when)}</Button>
          {:else}<span class="pv-none">Aucune</span>{/if}
        </ServiceRow>
        <ServiceRow label="Tag produit"><strong class={["pv-tag", !pvRaw && "pv-none"]} role="status" aria-live="polite">{pvRaw || "aucun tag"}</strong></ServiceRow>
        <div class="foot">
          <span class="pv-name">{pvName || "Votre modèle de nom n'a pas de bloc Langue : le tag n'y apparaît pas."}</span>
          {#if !useFile}<Button onclick={() => (pvAudio = [...pvAudio, { lang: "eng", region: "" }])}>Ajouter une piste</Button>{/if}
        </div>
      </ServicePanel>
    </ServiceGrid>
  {:else}
    <ServiceGrid>
      <ServicePanel title="Ajouter un alias" note="Reconnu dans le tag de langue brut (fr-ca) ou comme mot entier dans le titre de la piste (VFQ, Québec).">
        <ServiceRow label="Mot à reconnaître">
          <Field mono class="w-40" placeholder="ex : québécois" aria-label="Nouvel alias" bind:value={newAlias.key} onkeydown={(e) => e.key === "Enter" && addAlias()} />
        </ServiceRow>
        <ServiceRow label="Langue"><Select class="w-40" bind:value={newAlias.lang} aria-label="Langue de l'alias" options={LANG_OPTIONS} /></ServiceRow>
        <ServiceRow label="Région"><Select class="w-40" bind:value={newAlias.region} aria-label="Région de l'alias" options={REGION_OPTIONS} /></ServiceRow>
        <div class="foot">
          <Button disabled={!newAlias.key.trim()} onclick={addAlias}>Ajouter</Button>
          <span class="foot-note">Appliqué à la prochaine analyse des fichiers.</span>
        </div>
      </ServicePanel>
      <ServicePanel title="Alias de région" note="{aliasEntries.length} alias reconnu{aliasEntries.length > 1 ? 's' : ''}">
        <div class="aliases">
          {#each aliasEntries as [key, a] (key)}
            <div class="alias">
              <code>{key}</code>
              <Badge tone="muted">{a.lang.toUpperCase()}{a.region ? ` · ${a.region}` : ""}</Badge>
              <Button variant="ghost" class="btn-chip-x btn-del" onclick={() => removeAlias(key)} aria-label={`Supprimer l'alias ${key}`} title="Supprimer"><X class="ico-sm" /></Button>
            </div>
          {/each}
        </div>
      </ServicePanel>
    </ServiceGrid>
  {/if}
</ServicePage>

<style>
  /* ── Règles ────────────────────────────────────────────────────────────── */
  .rl { flex: 1 1 0; min-height: calc(var(--ctl-h-lg) * 9); overflow-y: auto; list-style: none; margin: var(--sp-5) 0 0; padding: 0; border-top: 1px solid var(--color-border); }
  .rl-row {
    position: relative; display: flex; align-items: center; gap: var(--sp-3); min-height: calc(var(--ctl-h-lg) + var(--sp-2)); padding: 0 var(--sp-4) 0 var(--sp-2);
    border-bottom: 1px solid var(--color-border); transition: opacity calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .rl-row:hover { background: var(--row-hover); }
  .rl-row--on, .rl-row--on:hover { background: var(--row-selected); }
  .rl-row--off .rl-cond, .rl-row--off .rl-tag { opacity: 0.6; }
  .rl-row--dragging { opacity: 0.4; }
  .rl-row--over { box-shadow: var(--sh-drop-before); }
  .rl-row :global(.btn.rl-main) {
    flex: 1 1 auto; min-width: 0; height: auto; min-height: var(--ctl-h-lg); display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-4);
    padding: var(--sp-2); border: 0; background: transparent; box-shadow: none; font-weight: 400; text-align: left; white-space: normal;
  }
  .rl-cond { flex: 1 1 auto; min-width: 0; font-size: var(--fs-body); line-height: 1.35; color: var(--color-text); }
  .rl-cond small { display: block; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .rl-tag { flex: none; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .rl-tag--empty { font-weight: 400; color: var(--color-subtext); }
  .grip { display: inline-flex; align-items: center; gap: var(--sp-1); min-width: var(--sp-7); cursor: grab; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .grip:hover { color: var(--color-text); }
  .grip:active { cursor: grabbing; }
  .foot-note { font-size: var(--fs-xs); color: var(--color-subtext); }
  .foot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); margin-top: auto; padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }

  /* ── Test ──────────────────────────────────────────────────────────────── */
  .pv-track { display: flex; gap: var(--sp-3); }
  .pv-subs { display: flex; flex-wrap: wrap; gap: var(--sp-3); }
  .pv-subs :global(.btn.pill--on), .pv-subs :global(.btn.pill--on:hover) { background-color: var(--row-selected); border-color: var(--color-accent); }
  .pv-v { min-width: 0; font-weight: 600; text-align: right; overflow-wrap: anywhere; }
  .pv-tag { font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.25; }
  .pv-none { font-weight: 400; color: var(--color-subtext); }
  .pv-name { flex: 1 1 0; min-width: 0; min-height: var(--ctl-h-md); align-content: center; font-size: var(--fs-xs); overflow-wrap: anywhere; color: var(--color-subtext); }

  /* ── Alias ─────────────────────────────────────────────────────────────── */
  .aliases { flex: 1 1 0; min-height: calc(var(--ctl-h-lg) * 8); margin-top: var(--sp-4); overflow-y: auto; }
  .alias { display: flex; align-items: center; gap: var(--sp-5); min-height: var(--ctl-h-lg); padding: 0 var(--sp-4); border-bottom: 1px solid var(--color-border); font-size: var(--fs-body-lg); }
  .alias:hover { background: var(--row-hover); }
  .alias code { flex: 1 1 0; min-width: 0; overflow-wrap: anywhere; }
  code { font-family: var(--font-mono); font-size: var(--fs-sm); }
</style>
