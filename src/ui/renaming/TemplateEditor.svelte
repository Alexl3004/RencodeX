<!--
  TemplateEditor — Nommage › Nom de sortie (ex-« Structure du nom » + « Mise en forme »). Le nom de sortie vient d'un modèle
  libre par type de média (l'ancien « Ordre des tags » a été converti en modèles). L'aperçu EST l'éditeur : le nom de l'exemple s'affiche en blocs qui montrent leur vraie
  valeur (« Severance », « S02E03 ») avec leur rôle dessous. Glisser (ou ← →) réordonne, « + » insère un bloc entre deux,
  un clic ouvre les options du bloc (forme, retirer). Les blocs inutilisés sont proposés sous le nom ; le modèle texte
  (variables, modificateurs, blocs optionnels) reste disponible, replié derrière « Modèle texte ».
  Sous le nom, NameFormatPanel range la mise en forme par bloc (la ligne du bloc cliqué est mise en avant).
-->
<script lang="ts">
  import { Button, Field, Menu, MenuItem, MenuSeparator, Note, Segmented, SettingPage, SettingStats } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
  import { tick, untrack } from "svelte";
  import { RotateCcw, Plus, ChevronRight } from "@lucide/svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import NameFormatPanel from "./NameFormatPanel.svelte";
  import { selectedFile } from "#lib/renamingPreview";
  import { fileMediaKind } from "#lib/fileTable/sortFilter";
  import {
    buildOutputNameFromTemplate,
    computeVideoCodecTag,
    findUnknownVariables,
    MEDIA_KIND_LABELS,
    TEMPLATE_MODIFIERS,
    TEMPLATE_VARIABLES,
    type TemplateExtras,
    DEFAULT_TEMPLATES,
    DEFAULT_TAG_ORDER,
  } from "#lib/stores/naming";
  import type {
    AppFile,
    CleanedName,
    MediaKind,
    NamingOptions,
    TagId,
  } from "#lib/stores/types";

  const KINDS: MediaKind[] = ["movie", "series", "anime"];

  // ── Exemples d'aperçu (un par type de média) ───────────────────────────────

  const MOCKS: Record<MediaKind, { cleaned: CleanedName; audioTag: string; tag: string; extras: TemplateExtras }> = {
    movie: {
      cleaned: {
        title: "Inception", year: "2010", season_episode: "", edition: "IMAX",
        resolution: "1080P", source: "BluRay", hdr: "HDR10", provider: "AMZN",
        audio_tags: "", suggested: "",
      },
      tag: "MULTI",
      audioTag: "AAC",
      extras: { channels: "5.1", container: "MKV", kind: MEDIA_KIND_LABELS.movie },
    },
    series: {
      cleaned: {
        title: "Severance", year: "", season_episode: "S02E03", edition: "",
        resolution: "2160P", source: "WEB-DL", hdr: "DV", provider: "ATVP",
        audio_tags: "", suggested: "",
      },
      tag: "MULTI",
      audioTag: "EAC3",
      extras: { channels: "5.1", container: "MKV", kind: MEDIA_KIND_LABELS.series },
    },
    anime: {
      cleaned: {
        title: "Jujutsu Kaisen", year: "", season_episode: "S03E01", edition: "",
        resolution: "1080P", source: "BluRay", hdr: "", provider: "NF",
        audio_tags: "", suggested: "",
      },
      tag: "VOSTFR",
      audioTag: "AAC",
      extras: { channels: "2.0", container: "MKV", kind: MEDIA_KIND_LABELS.anime },
    },
  };

  // ── Blocs : un bloc = un « mot » du template (séparé par des espaces) ──────
  // `{title}`, `{title:upper}`, `({year})`, `[{team}]`, un texte libre comme `-`, ou un bloc optionnel `<- {edition}>`
  // (gardé d'un seul tenant, espaces compris).

  type Tok = { id: number; text: string };
  let uid = 0;

  const parse = (tpl: string): Tok[] =>
    (tpl.match(/<[^>]*>?|[^\s<]+/g) ?? []).map((text) => ({ id: ++uid, text }));
  const serialize = (t: Tok[]) => t.map((x) => x.text).join(" ");
  const varsOf = (text: string) => [...text.matchAll(/\{(\w+)(?::[^{}]*)?\}/g)].map((m) => m[1]);
  /** `{var}` ou `{var:mod}` seul : seul cas où la forme se règle depuis le menu du bloc. */
  const pureVar = (text: string) => {
    const m = /^\{(\w+)(?::([^{}]*))?\}$/.exec(text);
    return m ? { id: m[1], mod: m[2] ?? null } : null;
  };
  const varLabel = (id: string) => TEMPLATE_VARIABLES.find((v) => v.id === id)?.label ?? id;
  /** Libellé court (sans les exemples entre parenthèses) : sous un bloc, sur les puces et dans les menus. */
  const shortLabel = (label: string) => label.replace(/\s*\(.*\)\s*$/, "") || label;

  /** Rôle affiché sous un bloc : libellé de sa variable, « Bloc optionnel », ou « Texte ». */
  function roleOf(text: string): string {
    if (text.startsWith("<")) return "Bloc optionnel";
    const v = varsOf(text)[0];
    return v ? shortLabel(varLabel(v)) : "Texte";
  }

  // ── Formes proposées dans le menu d'un bloc (= modificateurs du template) ──
  const FORMS: { mod: string | null; label: string }[] = [
    { mod: null, label: "Telle quelle" },
    ...TEMPLATE_MODIFIERS.map((m) => ({ mod: m.id as string | null, label: m.label })),
  ];

  // ── État ───────────────────────────────────────────────────────────────────

  // Exemple tiré du fichier sélectionné dans la file quand il y en a un (son titre, sa saison / son épisode, sa source),
  // pour le type de média de ce fichier ; les autres types gardent leur exemple neutre.
  const kindOfFile = (f: AppFile): MediaKind => {
    const k = fileMediaKind(f);
    return k === "movie" || k === "animation_movie" ? "movie" : k === "anime" ? "anime" : "series";
  };
  const selFile = $derived(selectedFile());
  const selKind = $derived<MediaKind | null>(selFile ? kindOfFile(selFile) : null);
  function exampleFor(kind: MediaKind) {
    return selFile?.cleaned && selKind === kind ? { ...MOCKS[kind], cleaned: selFile.cleaned } : MOCKS[kind];
  }

  let activeKind   = $state<MediaKind>(untrack(() => { const f = selectedFile(); return f ? kindOfFile(f) : "series"; }));
  const fromFile = $derived(!!selFile?.cleaned && selKind === activeKind);
  let draft        = $state("");
  let tokens       = $state<Tok[]>([]);
  let dragIdx      = $state<number | null>(null);
  let newBlock     = $state("");
  let addingBlock  = $state(false); // affiche le petit champ « texte libre »
  let addingAt     = $state<number | null>(null); // position d'insertion du texte libre (fin si null)
  let rawOpen      = $state(false); // « Modèle texte » déplié
  let seqEl: HTMLDivElement | undefined = $state();
  let newBlockEl: HTMLInputElement | undefined = $state();

  /** Bloc sélectionné (variable) : sa ligne est mise en avant dans les réglages des blocs. */
  let selectedBlock = $state<string | null>(null);

  /** Menu ouvert : options d'un bloc, ou insertion à une position. */
  let menu = $state<{ kind: "block" | "insert"; i: number; x: number; y: number } | null>(null);

  let stored       = $derived(encoder.namingTemplates[activeKind]);
  let unknownVars  = $derived(findUnknownVariables(draft));
  let isDefault    = $derived(draft === DEFAULT_TEMPLATES[activeKind]);
  let usedVars     = $derived(new Set(tokens.flatMap((t) => varsOf(t.text))));
  let inactiveVars = $derived(TEMPLATE_VARIABLES.filter((v) => !usedVars.has(v.id)));

  // Le brouillon suit le store (changement d'onglet, chargement…) uniquement
  // quand la valeur diffère : nos propres enregistrements ne recréent pas les blocs.
  let commitTimer: ReturnType<typeof setTimeout> | null = null;
  $effect(() => {
    const v = stored;
    if (commitTimer !== null) return;
    if (v !== untrack(() => draft)) {
      draft  = v;
      tokens = parse(v);
    }
  });

  function commit(kind: MediaKind, value: string) {
    if (commitTimer) clearTimeout(commitTimer);
    commitTimer = null;
    encoder.setNamingTemplate(kind, value);
  }

  function setTokens(next: Tok[], save: boolean) {
    tokens = next;
    draft  = serialize(next);
    if (save) commit(activeKind, draft);
  }

  // ── Saisie texte (modèle texte) ────────────────────────────────────────────

  function onRawInput(e: Event) {
    draft  = (e.currentTarget as HTMLInputElement).value;
    tokens = parse(draft);
    const kind  = activeKind;
    const value = draft;
    if (commitTimer) clearTimeout(commitTimer);
    commitTimer = setTimeout(() => commit(kind, value), 200);
  }

  function selectKind(kind: MediaKind) {
    if (kind === activeKind) return;
    if (commitTimer) commit(activeKind, draft); // ne pas perdre la saisie en cours
    activeKind = kind;
  }

  function resetKind() {
    if (commitTimer) clearTimeout(commitTimer);
    commitTimer = null;
    setTokens(parse(DEFAULT_TEMPLATES[activeKind]), false);
    encoder.resetNamingTemplate(activeKind);
  }

  // ── Retirer / insérer / mettre en forme ────────────────────────────────────

  function removeToken(i: number) {
    setTokens(tokens.filter((_, j) => j !== i), true);
  }

  /** Réinsère la variable à sa place « naturelle » (ordre par défaut des tags) ; une variable propre au gabarit va à la fin. */
  function activateVar(id: string) {
    const rankOf = (t: Tok) => {
      const v = varsOf(t.text)[0];
      return v ? DEFAULT_TAG_ORDER.indexOf(v as TagId) : -1;
    };
    const mine = DEFAULT_TAG_ORDER.indexOf(id as TagId);
    let at = mine < 0 ? -1 : tokens.findIndex((t) => rankOf(t) > mine);
    if (at < 0) at = tokens.length;
    insertAt(at, [{ id: ++uid, text: `{${id}}` }]);
  }

  function insertAt(at: number, added: Tok[]) {
    const next = [...tokens];
    next.splice(Math.max(0, Math.min(at, next.length)), 0, ...added);
    setTokens(next, true);
  }

  function setForm(i: number, mod: string | null) {
    const v = pureVar(tokens[i]?.text ?? "");
    if (!v) return;
    const next = [...tokens];
    next[i] = { ...next[i], text: mod ? `{${v.id}:${mod}}` : `{${v.id}}` };
    setTokens(next, true);
  }

  function addBlocks() {
    const added = parse(newBlock);
    if (added.length === 0) return;
    newBlock = "";
    addingBlock = false;
    insertAt(addingAt ?? tokens.length, added);
    addingAt = null;
  }

  async function openAddBlock(at: number | null = null) {
    menu = null;
    addingAt = at;
    addingBlock = true;
    await tick();
    newBlockEl?.focus();
  }

  function openMenu(kind: "block" | "insert", i: number, e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu = { kind, i, x: r.left, y: r.bottom + 4 };
  }

  // ── Réordonner : glisser-déposer (événements pointeur) ─────────────────────
  // Événements pointeur plutôt que le DnD HTML5 : ce dernier est intercepté par
  // Tauri quand le drop de fichiers est activé (Windows). Un glisser n'ouvre pas le menu du bloc.

  let suppressClick = false;

  function startDrag(e: PointerEvent, from: number) {
    if (e.button !== 0) return;
    dragIdx = from;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      if (dragIdx === null) return;
      const el = document
        .elementFromPoint(ev.clientX, ev.clientY)
        ?.closest<HTMLElement>("[data-tok]");
      if (!el || !seqEl?.contains(el)) return;
      const over = Number(el.dataset.tok);
      if (over === dragIdx) return;
      // Ne permute qu'après avoir dépassé le milieu du bloc survolé (anti-oscillation).
      const r   = el.getBoundingClientRect();
      const mid = r.left + r.width / 2;
      if (over > dragIdx && ev.clientX < mid) return;
      if (over < dragIdx && ev.clientX > mid) return;
      const next = [...tokens];
      const [m] = next.splice(dragIdx, 1);
      next.splice(over, 0, m);
      dragIdx = over;
      moved = true;
      setTokens(next, false);
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      dragIdx = null;
      if (moved) {
        suppressClick = true;
        commit(activeKind, draft); // un seul rafraîchissement, au relâchement
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  function onBlockClick(e: MouseEvent, i: number) {
    if (suppressClick) { suppressClick = false; return; }
    selectedBlock = varsOf(tokens[i]?.text ?? "")[0] ?? null;
    openMenu("block", i, e);
  }

  async function moveBy(i: number, delta: -1 | 1) {
    const j = i + delta;
    if (j < 0 || j >= tokens.length) return;
    const next = [...tokens];
    [next[i], next[j]] = [next[j], next[i]];
    setTokens(next, true);
    await tick();
    seqEl?.querySelector<HTMLElement>(`[data-tok="${j}"] .nb-blk`)?.focus();
  }

  function onTokKey(e: KeyboardEvent, i: number) {
    if (e.key === "ArrowLeft")  { e.preventDefault(); moveBy(i, -1); }
    if (e.key === "ArrowRight") { e.preventDefault(); moveBy(i, 1); }
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeToken(i); }
  }

  // ── Valeurs d'exemple (le moteur de nommage, appliqué à un bloc ou au modèle entier) ──

  let options = $derived({
    resolutionCase:  encoder.resolutionCase,
    titleCase:       encoder.titleCase,
    codecFormat:     computeVideoCodecTag([], encoder.videoMode, encoder.codecFormat, encoder.videoCodec) as NamingOptions["codecFormat"],
    sourceCase:      encoder.sourceCase,
    yearFormat:      encoder.yearFormat,
    webSourceFormat: encoder.webSourceFormat,
    tagSeparator:    encoder.tagSeparator,
    providerCase:    encoder.providerCase,
    keepJapaneseVer: encoder.keepJapaneseVer,
    stripAccents:    encoder.stripAccents,
    bitDepthFormat:  encoder.bitDepthFormat,
    audioCodecStyle: encoder.audioCodecStyle,
    videoMode:       encoder.videoMode,
    videoCodec:      encoder.videoCodec,
  } satisfies NamingOptions);

  function render(tpl: string): string {
    // Exemple tiré du fichier sélectionné : calculé sur le fichier réel (son préréglage, ses pistes, ses tags de
    // langue), comme dans la file ; sinon l'exemple fictif du type de média.
    if (fromFile && selFile) return encoder.getDisplayName(selFile, tpl);
    const m = exampleFor(activeKind);
    return buildOutputNameFromTemplate(tpl, m.cleaned, m.tag, encoder.seasonEpisodeFormat, m.audioTag, encoder.team, options, undefined, m.extras);
  }

  let preview = $derived(render(draft));
  /** Valeur de chaque bloc pour l'exemple ; `""` = vide pour cet exemple (le bloc disparaîtra du nom). */
  let values = $derived(tokens.map((t) => (varsOf(t.text).length === 0 && !t.text.startsWith("<") ? t.text : render(t.text))));

  // ── Réglages des blocs (bas de page) : blocs du nom et valeur d'exemple de chacun ─────────────────────────────
  let panelBlocks = $derived(tokens.flatMap((t) => varsOf(t.text)));
  let panelValues = $derived(Object.fromEntries(
    [...new Set([...panelBlocks, ...TEMPLATE_VARIABLES.map((v) => v.id)])].map((id) => [id, render(`{${id}}`)]),
  ));

  // Direction B : chiffres clés en tête de page.
  const stats = $derived.by((): StatItem[] => {
    const used = new Set(panelBlocks).size;
    const full = preview ? `${preview}.mkv` : "";
    return [
      { label: "Gabarit", value: MEDIA_KIND_LABELS[activeKind], detail: fromFile ? "Fichier sélectionné" : "Exemple intégré", tone: "ok" },
      { label: "Blocs dans le nom", value: `${used} / ${TEMPLATE_VARIABLES.length}`, detail: `${inactiveVars.length} non utilisé${inactiveVars.length > 1 ? "s" : ""}`, tone: used ? "ok" : "warn" },
      { label: "Modèle", value: isDefault ? "Par défaut" : "Personnalisé", detail: isDefault ? "Modèle d'origine de ce type" : "« Rétablir » revient à l'origine", tone: isDefault ? "ok" : "warn" },
      { label: "Nom d'exemple", value: full ? `${full.length} caractères` : "—", detail: full ? "Extension comprise" : "Nom vide", tone: full ? "ok" : "error" },
    ];
  });
</script>

{#snippet engineTemplate()}
    <div class="nb">
      <div class="nb-bar">
        <span class="nb-lbl">Gabarit</span>
        <Segmented
          options={KINDS.map((k) => ({ id: k, label: MEDIA_KIND_LABELS[k] }))}
          value={activeKind}
          onchange={selectKind}
          label="Type de média"
        />
        <span class="nb-hint" title="« Film » : pas de saison ni d'épisode. « Anime » : première piste audio japonaise.">
          {fromFile ? "Fichier sélectionné" : "Exemple"} : {exampleFor(activeKind).cleaned.title}{exampleFor(activeKind).cleaned.season_episode ? ` ${exampleFor(activeKind).cleaned.season_episode}` : ""}
        </span>
        <Button variant="ghost" size="sm" onclick={resetKind} disabled={isDefault} title="Rétablir le modèle par défaut de ce type">
          <RotateCcw class="ico-sm" /> Rétablir
        </Button>
      </div>

      <!-- Le nom, en blocs illustrés. -->
      <div
        class="nb-seq"
        class:nb-seq--dragging={dragIdx !== null}
        role="list"
        aria-label="Blocs du nom : {preview || 'nom vide'}"
        bind:this={seqEl}
      >
        {#each tokens as t, i (t.id)}
          {#if i > 0}
            <Button variant="ghost" size="sm" class="nb-plus" aria-label="Insérer un bloc ici" title="Insérer un bloc ici"
              aria-haspopup="menu" aria-expanded={menu?.kind === "insert" && menu.i === i}
              onclick={(e) => openMenu("insert", i, e)}><Plus class="ico-sm" aria-hidden="true" /></Button>
          {/if}
          <div class="nb-tok" role="listitem" data-tok={i}>
            <Button
              variant="ghost"
              class="nb-blk {dragIdx === i ? 'nb-blk--drag' : ''} {menu?.kind === 'block' && menu.i === i ? 'nb-blk--open' : ''} {selectedBlock && varsOf(t.text)[0] === selectedBlock ? 'nb-blk--sel' : ''} {values[i] ? '' : 'nb-blk--empty'}"
              title="{varsOf(t.text)[0] ? varLabel(varsOf(t.text)[0]) : roleOf(t.text)} · {t.text}"
              aria-label="{roleOf(t.text)} : {values[i] || 'vide pour cet exemple'}. Entrée pour les options, flèches gauche et droite pour déplacer, Suppr pour retirer."
              aria-haspopup="menu"
              onpointerdown={(e) => startDrag(e, i)}
              onkeydown={(e) => onTokKey(e, i)}
              onclick={(e) => onBlockClick(e, i)}
            >
              <span class="nb-role">{roleOf(t.text)}</span>
              <span class="nb-val">{values[i] || "vide"}</span>
            </Button>
          </div>
        {/each}
        {#if tokens.length === 0}
          <p class="nb-empty">Nom vide : ajoutez un bloc ci-dessous.</p>
        {:else}
          <span class="nb-ext">.mkv</span>
        {/if}
      </div>

      <!-- Blocs non utilisés, texte libre, modèle texte. -->
      <div class="nb-pool" role="group" aria-label="Blocs non utilisés">
        <span class="nb-pool-label">Non utilisés</span>
        {#each inactiveVars as v (v.id)}
          <Button variant="ghost" size="sm" class="nb-add" title="Ajouter « {v.label} » au nom" onclick={() => activateVar(v.id)}>
            <Plus class="ico-sm" aria-hidden="true" />{shortLabel(v.label)}
          </Button>
        {/each}
        {#if addingBlock}
          <span class="nb-add-inline">
            <Field
              size="sm"
              mono
              class="w-28"
              placeholder="ex : - ou [team]"
              aria-label="Texte libre"
              spellcheck="false"
              autocomplete="off"
              bind:el={newBlockEl}
              bind:value={newBlock}
              onkeydown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); addBlocks(); }
                if (e.key === "Escape") { e.preventDefault(); addingBlock = false; addingAt = null; newBlock = ""; }
              }}
              onblur={() => { if (!newBlock.trim()) { addingBlock = false; addingAt = null; } }}
            />
            <Button size="sm" onclick={addBlocks} disabled={!newBlock.trim()} aria-label="Ajouter ce texte">
              <Plus class="ico" />
            </Button>
          </span>
        {:else}
          <Button variant="ghost" size="sm" class="nb-add nb-add--free" onclick={() => openAddBlock(null)}>
            <Plus class="ico-sm" aria-hidden="true" />Texte libre
          </Button>
        {/if}
        <span class="nb-gap"></span>
        <Button variant="ghost" size="sm" class="nb-raw-toggle" aria-expanded={rawOpen} onclick={() => (rawOpen = !rawOpen)}>
          <ChevronRight class="ico-sm chev-toggle {rawOpen ? 'chev-toggle--open' : ''}" aria-hidden="true" />
          Modèle texte
        </Button>
      </div>

      {#if unknownVars.length > 0}
        <Note tone="warn">
          Variable{unknownVars.length > 1 ? "s" : ""} ou modificateur{unknownVars.length > 1 ? "s" : ""} inconnu{unknownVars.length > 1 ? "s" : ""} :
          {#each unknownVars as v, i}<code>{`{${v}}`}</code>{i < unknownVars.length - 1 ? ", " : ""}{/each}
          : le texte sera conservé tel quel dans le nom.
        </Note>
      {/if}

      {#if rawOpen}
        <div class="nb-raw">
          <label class="nb-raw-label" for="te-input">Modèle en texte (variables entre accolades, par exemple {"{title}"} ou {"({year})"})</label>
          <Field
            size="md"
            mono
            class="w-full"
            id="te-input"
            spellcheck="false"
            autocomplete="off"
            value={draft}
            oninput={onRawInput}
          />
          <Note>
            <code>{"{year}"}</code> suit le réglage « Année » ; <code>{"({year})"}</code> force les parenthèses.
            Les caractères <code>{': " / \\ | ? *'}</code> sont retirés du texte. Une variable vide disparaît avec les
            <code>()</code> / <code>[]</code> qui l'entourent.
          </Note>
          <Note>
            Modificateurs : <code>{"{title:upper}"}</code> MAJUSCULES, <code>{"{title:lower}"}</code> minuscules,
            <code>{"{title:title}"}</code> majuscule à chaque mot, <code>{"{edition:[]}"}</code> ou <code>{"{year:()}"}</code>
            entoure la valeur seulement si elle existe.
            Bloc optionnel : <code>{"<- {edition}>"}</code> disparaît entièrement quand ses variables sont vides.
          </Note>
        </div>
      {/if}
    </div>

  {#if menu?.kind === "block" && tokens[menu.i]}
    {@const i = menu.i}
    {@const pv = pureVar(tokens[i].text)}
    <Menu x={menu.x} y={menu.y} anchor="element" label="Options du bloc {roleOf(tokens[i].text)}" onclose={() => (menu = null)}>
      {#if pv}
        {#each FORMS as f (f.label)}
          <MenuItem checked={pv.mod === f.mod} onclick={() => { setForm(i, f.mod); menu = null; }}>{f.label}</MenuItem>
        {/each}
        <MenuSeparator />
      {/if}
      <!-- Agir AVANT de fermer : `i` et `at` se lisent dans `menu`, qui vaut null une fois le menu fermé. -->
      <MenuItem disabled={i === 0} hint="←" onclick={() => { void moveBy(i, -1); menu = null; }}>Déplacer à gauche</MenuItem>
      <MenuItem disabled={i === tokens.length - 1} hint="→" onclick={() => { void moveBy(i, 1); menu = null; }}>Déplacer à droite</MenuItem>
      <MenuSeparator />
      <MenuItem danger hint="Suppr" onclick={() => { removeToken(i); menu = null; }}>Retirer du nom</MenuItem>
    </Menu>
  {/if}

  {#if menu?.kind === "insert"}
    {@const at = menu.i}
    <Menu x={menu.x} y={menu.y} anchor="element" label="Insérer un bloc" onclose={() => (menu = null)}>
      {#each inactiveVars as v (v.id)}
        <MenuItem onclick={() => { insertAt(at, [{ id: ++uid, text: `{${v.id}}` }]); menu = null; }} title={v.label}>{shortLabel(v.label)}</MenuItem>
      {/each}
      {#if inactiveVars.length > 0}<MenuSeparator />{/if}
      <MenuItem onclick={() => void openAddBlock(at)}>Texte libre…</MenuItem>
    </Menu>
  {/if}
{/snippet}

<!-- Une seule page : l'éditeur du modèle, puis la mise en forme rangée par bloc. -->
<!-- Direction B : titre, chiffres clés, l'éditeur du gabarit en carte, puis les deux cartes de mise en forme. -->
<SettingPage title="Nom de sortie" heading description="Le nom du fichier encodé, bloc par bloc, pour chaque type de média ; et l'écriture de chaque bloc.">
  {#snippet intro()}<SettingStats items={stats} label="Nom de sortie" />{/snippet}
  {@render engineTemplate()}
  <NameFormatPanel inName={panelBlocks} values={panelValues} selected={selectedBlock} />
</SettingPage>

<style>
  .nb {
    display: flex; flex-direction: column; gap: 0; min-width: 0; overflow: hidden;
    background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
  }
  .nb > :global(.note) { margin: 0 var(--sp-5) var(--sp-4); }
  /* Maquette L4-09 : « Gabarit » en 14/600, segmenté, exemple à côté, « Rétablir » au bout. */
  .nb-bar { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-4) var(--sp-5); padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .nb-gap { flex: 1 1 0; }
  .nb-lbl { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); white-space: nowrap; }
  .nb-hint { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  .nb-bar :global(.btn) { gap: var(--sp-2); }

  /* Le nom en blocs, dans une carte : libellé du rôle au-dessus, valeur en 600 dessous. */
  .nb-seq {
    display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2);
    min-height: 64px; padding: var(--sp-5); box-sizing: border-box;
  }
  .nb-seq--dragging { cursor: grabbing; user-select: none; }
  .nb-tok { display: inline-flex; }
  .nb-seq :global(.btn.nb-blk) {
    display: inline-flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: var(--sp-1);
    height: auto; min-height: 0; padding: var(--sp-2) var(--sp-4);
    border: 1px solid transparent; border-radius: var(--r-ctl); background-color: var(--color-layer-2);
    font-weight: 400; text-align: left; touch-action: none; user-select: none;
  }
  .nb-seq :global(.btn.nb-blk:hover) { border-color: var(--color-border2); }
  .nb-seq :global(.btn.nb-blk--open), .nb-seq :global(.btn.nb-blk--sel) { border-color: var(--color-accent); box-shadow: var(--sh-focus-ring); }
  .nb-seq :global(.btn.nb-blk--drag) { opacity: 0.55; border-color: var(--color-subtext); }
  .nb-val { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); white-space: nowrap; }
  .nb-role { font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  /* Vide pour cet exemple (ex. l'année d'une série) : le bloc reste, en pointillés, il disparaîtra du nom. */
  .nb-seq :global(.btn.nb-blk--empty) { border: 1px dashed var(--color-border2); background-color: transparent; }
  :global(.btn.nb-blk--empty) .nb-val { font-weight: 400; font-style: italic; color: var(--color-subtext2); }
  /* « + » entre deux blocs : discret, il s'affirme au survol ou au focus. */
  .nb-seq :global(.btn.nb-plus) { min-width: 0; width: var(--sp-6); padding: 0; color: var(--color-subtext2); opacity: 0.6; }
  .nb-seq :global(.btn.nb-plus:hover), .nb-seq :global(.btn.nb-plus:focus-visible) { opacity: 1; color: var(--color-text); }
  .nb-ext { margin-left: var(--sp-2); font-size: var(--fs-sm); color: var(--color-subtext2); }
  .nb-empty { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }

  /* Blocs non utilisés : pastilles arrondies « + Libellé ». */
  .nb-pool { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); border-top: 1px solid var(--row-line); }
  .nb-pool-label { margin-right: var(--sp-4); font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .nb-pool :global(.btn.nb-add) {
    gap: var(--sp-1); min-height: var(--ctl-h-sm); padding: 0 var(--sp-4); border-radius: var(--radius-full);
    border: 1px solid var(--color-border2); font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext);
  }
  .nb-pool :global(.btn.nb-add:hover) { color: var(--color-text); }
  .nb-pool :global(.btn.nb-add--free) { border-style: dashed; }
  .nb-pool :global(.btn.nb-raw-toggle) { gap: var(--sp-1); font-weight: 400; color: var(--color-subtext); }
  .nb-pool :global(.btn.nb-raw-toggle:hover) { color: var(--color-text); }
  .nb-add-inline { display: inline-flex; align-items: stretch; gap: var(--sp-2); }

  /* Modèle texte (replié par défaut). */
  .nb-raw { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5) var(--sp-5); border-top: 1px solid var(--row-line); }
  .nb-raw-label { font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
