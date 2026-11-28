<script lang="ts">
  import { Badge, Button, Field, Note, Select, SettingGroup, SettingPage, SettingRow, SettingStats, Switch } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
  /**
   * Nommage › Langues : règles ordonnées (la première qui correspond gagne) en liste lisible + éditeur de la règle
   * choisie, test sur pistes simulées, alias de région, restauration des défauts.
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
  // panneaux, il ne sait pas trier une liste) + boutons Monter/Descendre au clavier.
  let dragFrom = $state<number | null>(null);
  let dragOver = $state<number | null>(null);
  function onDrop(to: number) {
    if (dragFrom !== null) move(dragFrom, to);
    dragFrom = null;
    dragOver = null;
  }

  // ── Liste + éditeur : la règle choisie (suivie par id, elle reste choisie quand elle bouge) ──
  const LANG_NAMES: Record<string, string> = {
    fre: "français", eng: "anglais", jpn: "japonais", kor: "coréen", chi: "chinois",
    ger: "allemand", spa: "espagnol", ita: "italien", por: "portugais", rus: "russe",
  };
  const REGION_NAMES: Record<string, string> = { FR: "France", CA: "Canada", BE: "Belgique", CH: "Suisse" };
  const langName = (l: string) => LANG_NAMES[l] ?? l.toUpperCase();
  const regionName = (r: string) => REGION_NAMES[r] ?? r;

  /** La règle en une phrase lisible : « Audio français · Canada », « Audio japonais · ST contient fre ». */
  function describe(w: LangTagWhen): string {
    const parts: string[] = [];
    if (w.audioCount === "many") parts.push("Plusieurs audios");
    else if (w.audioCount === "one") parts.push("Un seul audio");
    if (w.audioLang) parts.push(`Audio ${langName(w.audioLang)}`);
    if (w.audioRegion) parts.push(w.audioLang ? regionName(w.audioRegion) : `Région ${regionName(w.audioRegion)}`);
    if (w.subsInclude?.length) parts.push(`ST contient ${w.subsInclude.join(", ")}`);
    if (w.subsCount === "none") parts.push("sans ST");
    else if (w.subsCount === "one") parts.push("un ST");
    else if (w.subsCount === "many") parts.push("plusieurs ST");
    return parts.length ? parts.join(" · ") : "Toujours";
  }

  let selectedId = $state<string | null>(null);
  let selIndex = $derived.by(() => {
    const i = mapping.rules.findIndex((r) => r.id === selectedId);
    return i >= 0 ? i : mapping.rules.length > 0 ? 0 : -1;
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

  // ── Tester les règles (pistes simulées) ───────────────────────────────────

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
  // Direction B : chiffres clés au-dessus des onglets.
  const stats = $derived.by((): StatItem[] => {
    const rules = mapping.rules;
    const on = rules.filter((r) => r.enabled).length;
    const tags = new Set(rules.filter((r) => r.enabled && r.tag).map((r) => r.tag)).size;
    const n = aliasEntries.length;
    return [
      { label: "Règles actives", value: `${on} / ${rules.length}`, detail: "La première qui correspond gagne", tone: on ? "ok" : "off" },
      { label: "Tags différents", value: String(tags), detail: "Produits par les règles actives", tone: tags ? "ok" : "off" },
      { label: "Alias de région", value: String(n), detail: "Reconnus dans les pistes", tone: n ? "ok" : "off" },
      { label: "Règle choisie", value: sel ? sel.tag || "aucun tag" : "—", detail: sel ? `Règle ${selIndex + 1}${sel.enabled ? "" : " · désactivée"}` : "Aucune règle", tone: sel?.enabled ? "ok" : "off" },
    ];
  });

  function togglePvSub(l: string) {
    pvSubs = pvSubs.includes(l)
      ? pvSubs.filter((x) => x !== l)
      : [...pvSubs, l];
  }
</script>

<!-- Page à navigation : Règles (liste lisible + éditeur de la règle choisie) · Alias de région · Réinitialisation. -->
<SettingPage title="Langues" nav="tabs" heading description="Le tag de langue du nom (VFF, VOSTFR, MULTI…), choisi d'après les pistes audio et sous-titres du fichier.">
  {#snippet intro()}<SettingStats items={stats} label="Langues" />{/snippet}
  <!-- Direction B : une carte par section ; Règles = liste | règle choisie, séparées par un filet. -->
  <SettingGroup
    boxed
    fill
    title="Règles"
    description="{mapping.rules.length} règle{mapping.rules.length > 1 ? 's' : ''} · la première qui correspond gagne ; glissez pour réordonner."
  >
    <div class="ld sg-flush">
      <!-- Liste : une phrase par règle. -->
      <div class="ld-list">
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
                }}><GripVertical class="ico-sm" /></span
              >
              <Switch checked={rule.enabled} onchange={() => toggle(i)} label="Activer la règle {i + 1}" />
              <Button variant="ghost" class="rl-main" onclick={() => (selectedId = rule.id)} aria-pressed={i === selIndex}>
                <span class="rl-rank">{i + 1}</span>
                <span class="rl-cond">{describe(rule.when)}</span>
                <span class="rl-tag" class:rl-tag--empty={!rule.tag}>{rule.tag || "aucun tag"}</span>
              </Button>
            </li>
          {/each}
        </ol>
        <div class="rl-foot">
          <Button variant="primary" size="sm" onclick={addAndSelect}><Plus class="ico-sm" /> Ajouter une règle</Button>
          <span class="rl-hint">Ajoutée en bas : remontez-la avant les règles plus générales.</span>
        </div>
      </div>

      <!-- Éditeur de la règle choisie, puis le test des règles sur des pistes simulées. -->
      <div class="ld-edit">
        {#if sel}
          {@const i = selIndex}
          <header class="ed-head">
            <span class="ed-kicker">Règle {i + 1}{sel.enabled ? "" : " · désactivée"}</span>
            <span class="ed-title">{describe(sel.when)} → <span>{sel.tag || "aucun tag"}</span></span>
          </header>
          <div class="ed-grid">
            <div class="ed-f">
              <span class="ed-l">Langue audio</span>
              <Select
                size="sm"
                aria-label="Langue audio, règle {i + 1}"
                value={sel.when.audioLang ?? ""}
                onchange={(v) => setWhen(i, "audioLang", v)}
                options={[
                  { value: "", label: "Peu importe" },
                  ...LANGS.map((l) => ({ value: l, label: `${l.toUpperCase()} · ${langName(l)}` })),
                  ...(sel.when.audioLang && !LANGS.includes(sel.when.audioLang) ? [{ value: sel.when.audioLang, label: sel.when.audioLang.toUpperCase() }] : []),
                ]}
              />
            </div>
            <div class="ed-f">
              <span class="ed-l">Région</span>
              <Select
                size="sm"
                aria-label="Région audio, règle {i + 1}"
                value={sel.when.audioRegion ?? ""}
                onchange={(v) => setWhen(i, "audioRegion", v)}
                options={[{ value: "", label: "Peu importe" }, ...REGIONS.map((r) => ({ value: r, label: `${r} · ${regionName(r)}` }))]}
              />
            </div>
            <div class="ed-f">
              <span class="ed-l">Nombre d'audios</span>
              <Select
                size="sm"
                aria-label="Nombre d'audios, règle {i + 1}"
                value={sel.when.audioCount ?? ""}
                onchange={(v) => setWhen(i, "audioCount", v as "one" | "many" | "")}
                options={[{ value: "", label: "Peu importe" }, { value: "one", label: "Un seul" }, { value: "many", label: "Plusieurs" }]}
              />
            </div>
            <div class="ed-f">
              <span class="ed-l">Nombre de sous-titres</span>
              <Select
                size="sm"
                aria-label="Nombre de sous-titres, règle {i + 1}"
                value={sel.when.subsCount ?? ""}
                onchange={(v) => setWhen(i, "subsCount", v as "none" | "one" | "many" | "")}
                options={[{ value: "", label: "Peu importe" }, { value: "none", label: "Aucun" }, { value: "one", label: "Un seul" }, { value: "many", label: "Plusieurs" }]}
              />
            </div>
            <div class="ed-f ed-f--wide">
              <span class="ed-l">Sous-titres contenant</span>
              <Field
                size="sm"
                mono
                placeholder="ex. fre, eng"
                aria-label="Sous-titres contenant, règle {i + 1}"
                value={(sel.when.subsInclude ?? []).join(", ")}
                onchange={(e) => setSubsInclude(i, e.currentTarget.value)}
              />
            </div>
            <div class="ed-f ed-f--wide">
              <span class="ed-l">Tag produit</span>
              <Field
                size="sm"
                mono
                class="font-bold"
                value={sel.tag}
                placeholder="aucun tag"
                maxlength={32}
                onchange={(e) => setTag(i, e.currentTarget.value)}
                aria-label="Texte du tag, règle {i + 1}"
              />
            </div>
          </div>
          <div class="ed-actions">
            <Button size="sm" disabled={i === 0} onclick={() => move(i, i - 1)}><ChevronUp class="ico-sm" /> Monter</Button>
            <Button size="sm" disabled={i === mapping.rules.length - 1} onclick={() => move(i, i + 1)}><ChevronDown class="ico-sm" /> Descendre</Button>
            <Button size="sm" variant="ghost" class="btn-del ed-del" onclick={() => remove(i)}><Trash2 class="ico-sm" /> Supprimer</Button>
          </div>
        {:else}
          <p class="ed-empty">Aucune règle : ajoutez-en une.</p>
        {/if}

        <!-- Tester les règles : pistes simulées → tag produit (toutes règles confondues). -->
        <section class="pv-box" aria-label="Tester les règles">
          <span class="ed-kicker">Tester les règles</span>
          <div class="pv-block" title="Pistes audio simulées">
            <Headphones class="ico-sm pv-ico" />
            {#each pvAudio as a, j}
              <span class="pv-track">
                <Select size="sm" bind:value={a.lang} aria-label="Langue" options={LANG_OPTIONS} />
                <Select size="sm" bind:value={a.region} aria-label="Région" options={[NONE, ...REGION_OPTIONS]} />
                {#if pvAudio.length > 1}
                  <Button variant="ghost" size="sm" class="btn-del" onclick={() => (pvAudio = pvAudio.filter((_, k) => k !== j))} aria-label="Retirer la piste">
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
              <Button variant="ghost" size="sm" class={pvSubs.includes(l) ? "pill pill--on" : "pill"} aria-pressed={pvSubs.includes(l)} onclick={() => togglePvSub(l)}>{l.toUpperCase()}</Button>
            {/each}
          </div>
          <p class="pv-result">Tag produit <span class="pv-tag" class:pv-tag--empty={!pvRaw}>{pvRaw || "aucun tag"}</span></p>
        </section>
      </div>
    </div>
  </SettingGroup>

  <SettingGroup boxed fill title="Alias de région" description="{aliasEntries.length} alias" padded>
    <div class="alias-body">
      <Note>
        Reconnu tel quel dans le tag langue brut (<code>fr-ca</code>) ou comme mot entier dans le titre de la piste
        (<code>VFQ</code>, <code>Québec</code>). Appliqué à la prochaine analyse des fichiers.
      </Note>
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
      <div class="aliases">
        {#each aliasEntries as [key, a] (key)}
          <span class="alias">
            <code>{key}</code>
            <Badge tone="muted">{a.lang.toUpperCase()}{a.region ? ` · ${a.region}` : ""}</Badge>
            <Button variant="ghost" class="btn-chip-x btn-del" onclick={() => removeAlias(key)} aria-label={`Supprimer l'alias ${key}`} title="Supprimer"><X class="ico-sm" /></Button>
          </span>
        {/each}
      </div>
    </div>
  </SettingGroup>

  <SettingGroup boxed title="Réinitialisation">
    <SettingRow title="Valeurs par défaut" description="Rétablit les règles et les alias d'origine. Vos règles personnalisées sont perdues.">
      <Button onclick={() => prefs.resetLangTagMapping()}><RotateCcw class="ico" /> Réinitialiser règles et alias</Button>
    </SettingRow>
  </SettingGroup>
</SettingPage>

<style>
  code { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); }

  /* ── Règles : liste lisible + éditeur ──────────────────────────────────── */
  .ld { height: 100%; min-height: 0; display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 4fr); }
  .ld-list { min-height: 0; display: flex; flex-direction: column; }
  /* Maquette L4-11 : règles dans une carte (couche 1, filet, rayon), lignes de 40 px. */
  .rl { flex: 0 1 auto; min-height: 0; overflow-y: auto; list-style: none; margin: 0; padding: 0; border-bottom: 1px solid var(--row-line); }
  .rl-row {
    position: relative; display: flex; align-items: center; gap: var(--sp-3);
    min-height: var(--ctl-h-lg); padding: 0 var(--sp-4) 0 var(--sp-4);
    transition: opacity calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .rl-row + .rl-row { border-top: 1px solid var(--row-line); }
  .rl-row:hover { background: var(--row-hover); }
  .rl-row--on, .rl-row--on:hover { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .rl-row--off .rl-cond, .rl-row--off .rl-tag { opacity: 0.5; }
  .rl-row--dragging { opacity: 0.4; }
  .rl-row--over { box-shadow: var(--sh-drop-before); }
  .rl-row :global(.btn.rl-main) {
    flex: 1 1 auto; min-width: 0; height: var(--ctl-h-md);
    display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-4);
    padding: 0 var(--sp-2); border: 0; background: transparent; box-shadow: none;
    font-weight: 400; text-align: left;
  }
  .rl-rank { flex: none; min-width: var(--sp-6); font-size: var(--fs-xs); color: var(--color-subtext2); font-variant-numeric: tabular-nums; }
  .rl-cond { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-body-lg); color: var(--color-text); }
  .rl-tag { flex: none; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .rl-tag--empty { font-weight: 400; color: var(--color-subtext2); }
  .grip { display: inline-flex; cursor: grab; color: var(--color-subtext); opacity: 0.6; }
  .grip:hover { opacity: 1; }
  .grip:active { cursor: grabbing; }
  .rl-foot { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); padding: var(--sp-4) var(--sp-5); }
  .rl-hint { font-size: var(--fs-xs); color: var(--color-subtext); }

  .ld { gap: 0; }
  .ld-edit {
    box-sizing: border-box; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--sp-5);
    padding: var(--sp-5); border-left: 1px solid var(--color-border);
  }
  .ed-head { display: flex; flex-direction: column; gap: var(--sp-1); }
  .ed-kicker { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ed-title { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); overflow-wrap: anywhere; }
  .ed-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-4) var(--sp-5); }
  .ed-f { min-width: 0; display: flex; flex-direction: column; gap: var(--sp-2); }
  .ed-f--wide { grid-column: span 2; }
  .ed-l { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ed-f :global(input), .ed-f :global(select), .ed-f :global(.select) { width: 100%; min-width: 0; }
  .ed-actions { display: flex; flex-wrap: wrap; gap: var(--sp-3); }
  .ed-actions :global(.btn.ed-del) { margin-left: auto; }
  .ed-empty { margin: 0; font-size: var(--fs-sm); color: var(--color-subtext); }

  /* ── Tester les règles ─────────────────────────────────────────────────── */
  /* « Tester les règles » : titre 14/600 au-dessus d'un filet, comme une carte dans la carte de l'éditeur. */
  .pv-box { display: flex; flex-direction: column; gap: var(--sp-3); padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }
  .pv-box > .ed-kicker { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .pv-block { display: inline-flex; align-items: center; flex-wrap: wrap; gap: var(--sp-2); }
  :global(.pv-ico) { color: var(--color-subtext); }
  .pv-track { display: inline-flex; align-items: center; gap: var(--sp-2); }
  /* Le Select se dimensionne sur son conteneur : sans largeur mini, « FRE » est tronqué dans la ligne qui passe à la ligne. */
  .pv-track :global(.select) { min-width: calc(var(--ctl-h-md) * 2); }
  .pv-result { margin: 0; display: flex; align-items: baseline; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Pastilles à bascule = <Button> : mêmes mesures qu'avant (filet, champ, police normale). */
  .pv-block :global(.btn.pill) {
    padding: var(--sp-1) var(--sp-4);
    min-height: var(--ctl-h-sm);
    font-size: var(--fs-xs);
    font-weight: 400;
    border-radius: var(--r-ctl);
    border: 1px solid var(--color-border2);
    background-color: var(--color-field);
    color: var(--color-subtext);
  }
  .pv-block :global(.btn.pill:hover) { color: var(--color-text); }
  .pv-block :global(.btn.pill--on),
  .pv-block :global(.btn.pill--on:hover) { color: var(--color-text); background-color: var(--color-border2); }
  .pv-tag { font-size: var(--fs-md); font-weight: 600; color: var(--color-text); line-height: 1.2; }
  .pv-tag--empty { font-size: var(--fs-sm); font-weight: 400; color: var(--color-subtext); }

  @container win (max-width: 900px) {
    .ld { grid-template-columns: minmax(0, 1fr); height: auto; }
    .rl { flex: none; }
    .ld-edit { border-left: 0; border-top: 1px solid var(--color-border); }
  }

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
