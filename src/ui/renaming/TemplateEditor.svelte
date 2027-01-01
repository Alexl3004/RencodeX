<!--
  TemplateEditor — Nommage › Nom de sortie. En-tête : le nom obtenu. Trois onglets : « Modèle » (choix simples, puis les
  blocs du nom et les réglages du bloc choisi), « Toutes les écritures » (un bloc par ligne) et « Modèle texte ».
  Un modèle par type de média ; les blocs montrent leur vraie valeur (« Severance », « S02E03 »). Glisser (ou ← →)
  réordonne. Avec « Nom d'origine », aucun bloc ne sert : la page dit seulement ce qu'il faut savoir.
-->
<script lang="ts">
  import { Button, Field, Menu, MenuItem, MenuSeparator, Note, Segmented, Select } from "#components/base";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { templateTab } from "#lib/ui/settingCells";
  import { TEMPLATE_TABS, type TemplateTabId } from "#lib/ui/windowTabs";
  import { tick, untrack } from "svelte";
  import { ArrowLeft, ArrowRight, ChevronDown, Plus, Tag } from "@lucide/svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { nameModels } from "#lib/stores/app/nameModels.svelte";
  import { CUSTOM_TEMPLATE_ID, OTHER_TEMPLATE_PRESETS, TEMPLATE_KIND_LABELS, matchTemplatePreset } from "#lib/stores/app/namingMenuModel";
  import { BLOCKS, GLOBAL_OPTIONS, blockDef } from "#lib/renaming/blockSettingsModel";
  import { nameExample } from "#lib/renaming/nameExample.svelte";
  import BlockOptionControl from "./BlockOptionControl.svelte";
  import NameChoice from "./NameChoice.svelte";
  import NameFormatPanel from "./NameFormatPanel.svelte";
  import {
    findUnknownVariables,
    originalNameOf,
    TEMPLATE_MODIFIERS,
    TEMPLATE_VARIABLES,
    DEFAULT_TEMPLATES,
    DEFAULT_TAG_ORDER,
  } from "#lib/stores/naming";
  import type { MediaKind, TagId } from "#lib/stores/types";

  const KINDS: MediaKind[] = ["movie", "series", "anime"];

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

  // ── Onglets ───────────────────────────────────────────────────────────────

  let tab = $state<TemplateTabId>("model");
  // Réglage choisi dans la palette ou la recherche : ouvre son onglet avant que l'espace n'y défile.
  $effect(() => {
    const p = windows.pendingAnchor;
    const id = p?.id === "renaming-template" ? templateTab(p.anchor) : null;
    if (id) untrack(() => { tab = id; });
  });
  const headName = $derived(nameExample.nameWith(encoder.namingTemplates));

  // ── État ───────────────────────────────────────────────────────────────────

  // Type dont on montre les blocs : partagé avec le bandeau et les cartes ; suit le fichier sélectionné.
  const activeKind = $derived(nameExample.kind);
  $effect.pre(() => {
    void nameExample.file?.path;
    untrack(() => nameExample.follow());
  });
  /** Modèle prêt en cours ; `null` = personnalisé. */
  const preset = $derived(matchTemplatePreset(encoder.namingTemplates));
  /** « Nom d'origine » : aucun bloc ne sert. */
  const original = $derived(preset?.id === "original");
  let draft        = $state("");
  let tokens       = $state<Tok[]>([]);
  let dragIdx      = $state<number | null>(null);
  let newBlock     = $state("");
  let addingBlock  = $state(false); // affiche le petit champ « texte libre »
  let addingAt     = $state<number | null>(null); // position d'insertion du texte libre (fin si null)
  let seqEl: HTMLDivElement | undefined = $state();
  let newBlockEl: HTMLInputElement | undefined = $state();

  /** Bloc choisi (un nouveau bloc se place après lui) ; sans choix, le panneau montre le premier. */
  let selId = $state<number | null>(null);
  const selIndex = $derived(tokens.findIndex((t) => t.id === selId));
  const selTok = $derived(selIndex < 0 ? null : tokens[selIndex]);
  const shownIndex = $derived(Math.max(0, selIndex));
  const shown = $derived(tokens[shownIndex] ?? null);
  const shownVar = $derived(shown ? (varsOf(shown.text)[0] ?? null) : null);
  const shownDef = $derived(shown && !shown.text.startsWith("<") && shownVar ? (blockDef(shownVar) ?? null) : null);

  /** Menu ouvert : ajouter un bloc, ou autres modèles. */
  let menu = $state<{ kind: "add" | "models"; x: number; y: number } | null>(null);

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
    draft  = (e.currentTarget as HTMLTextAreaElement).value.replace(/\s*\n\s*/g, " "); // un nom tient sur une ligne
    tokens = parse(draft);
    const kind  = activeKind;
    const value = draft;
    if (commitTimer) clearTimeout(commitTimer);
    commitTimer = setTimeout(() => commit(kind, value), 200);
  }

  function selectKind(kind: MediaKind) {
    if (kind === activeKind) return;
    if (commitTimer) commit(activeKind, draft); // ne pas perdre la saisie en cours
    selId = null;
    nameExample.kind = kind;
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

  /** Ajoute la variable après le bloc choisi, sinon à sa place « naturelle » (ordre par défaut des tags) ; une variable propre au gabarit va à la fin. */
  function activateVar(id: string) {
    const rankOf = (t: Tok) => {
      const v = varsOf(t.text)[0];
      return v ? DEFAULT_TAG_ORDER.indexOf(v as TagId) : -1;
    };
    const mine = DEFAULT_TAG_ORDER.indexOf(id as TagId);
    let at = selTok ? selIndex + 1 : mine < 0 ? -1 : tokens.findIndex((t) => rankOf(t) > mine);
    if (at < 0) at = tokens.length;
    const added = { id: ++uid, text: `{${id}}` };
    insertAt(at, [added]);
    selId = added.id;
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

  async function openAddBlock() {
    addingAt = selTok ? selIndex + 1 : null;
    menu = null;
    addingBlock = true;
    await tick();
    newBlockEl?.focus();
  }

  function openMenu(kind: "add" | "models", e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu = { kind, x: r.left, y: r.bottom + 4 };
  }

  /** « Composer un nom avec des blocs » : retour au modèle personnalisé mis de côté, sinon départ du nom propre. */
  const compose = () => nameModels.pick(nameModels.savedCustom ? CUSTOM_TEMPLATE_ID : "plex");

  // ── Réordonner : glisser-déposer (événements pointeur) ─────────────────────
  // Événements pointeur plutôt que le DnD HTML5 : ce dernier est intercepté par
  // Tauri quand le drop de fichiers est activé (Windows). Un glisser n'ouvre pas le menu du bloc.

  let suppressClick = false;

  function startDrag(e: PointerEvent, from: number) {
    suppressClick = false; // un glisser lâché hors du bloc ne produit pas de clic : ne pas avaler le suivant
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

  function onBlockClick(i: number) {
    if (suppressClick) { suppressClick = false; return; }
    selId = tokens[i]?.id ?? null;
  }

  async function moveBy(i: number, delta: -1 | 1, refocus = true) {
    const j = i + delta;
    if (j < 0 || j >= tokens.length) return;
    const next = [...tokens];
    [next[i], next[j]] = [next[j], next[i]];
    setTokens(next, true);
    if (!refocus) return;
    await tick();
    seqEl?.querySelector<HTMLElement>(`[data-tok="${j}"] .nb-blk`)?.focus();
  }

  function onTokKey(e: KeyboardEvent, i: number) {
    if (e.key === "ArrowLeft")  { e.preventDefault(); moveBy(i, -1); }
    if (e.key === "ArrowRight") { e.preventDefault(); moveBy(i, 1); }
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeToken(i); }
  }

  // ── Valeurs d'exemple ─────────────────────────────────────────────────────

  let preview = $derived(nameExample.render(draft));
  /** Valeur de chaque bloc pour l'exemple ; `""` = vide pour cet exemple (le bloc disparaîtra du nom). */
  let values = $derived(tokens.map((t) => (varsOf(t.text).length === 0 && !t.text.startsWith("<") ? t.text : nameExample.render(t.text))));

  // Tableau de tous les blocs : blocs du nom et valeur d'exemple de chacun (`{original}` seul est rendu tel quel).
  let panelBlocks = $derived(tokens.flatMap((t) => varsOf(t.text)));
  let panelValues = $derived(Object.fromEntries([...new Set(panelBlocks)].map((id) => [id, nameExample.render(`{${id}}`)])));

  const HELP = [
    { code: "{original}", text: "Seul dans le modèle : garde le nom d'origine" },
    { code: "{title:upper}", text: "MAJUSCULES" },
    { code: "{title:lower}", text: "minuscules" },
    { code: "{title:title}", text: "Majuscule à chaque mot" },
    { code: "{edition:[]}", text: "Entre crochets, si la valeur existe" },
    { code: "{year:()}", text: "Entre parenthèses, si la valeur existe" },
    { code: "{year}", text: "Suit le réglage « Année »" },
    { code: "({year})", text: "Force les parenthèses" },
    { code: "<- {edition}>", text: "Bloc optionnel : disparaît entièrement quand ses variables sont vides" },
  ];
</script>

{#snippet originalPanel()}
  <ServicePanel title="Nom d'origine" note="Les blocs ne servent pas avec ce choix : le nom est repris lettre pour lettre.">
    {#snippet actions()}
      <Button title={nameModels.savedCustom ? "Reprend votre modèle personnalisé" : "Part du « Nom propre » : le titre, avec l'année ou l'épisode"} onclick={compose}>Composer un nom avec des blocs</Button>
    {/snippet}
    <p class="nb-text">Un original déjà en {nameExample.ext.slice(1).toUpperCase()}, encodé dans son propre dossier, donnerait le même nom : le nouveau s'appellera <b>{originalNameOf(nameExample.sourceName)} (1){nameExample.ext}</b>. L'original n'est jamais écrasé.</p>
  </ServicePanel>
{/snippet}

{#snippet kinds()}
  <Segmented options={KINDS.map((k) => ({ id: k, label: TEMPLATE_KIND_LABELS[k] }))} value={activeKind} onchange={selectKind} label="Type de média" />
{/snippet}

<ServicePage label="Nom de sortie" idPrefix="template" tabs={TEMPLATE_TABS} {tab} ontab={(id) => (tab = id)}>
  {#snippet header()}
    <ServiceHeader title="{headName || 'Nom vide'}{nameExample.ext}" detail="{nameExample.file ? 'Fichier choisi :' : 'Exemple, depuis'} {nameExample.sourceName}"
      color={!headName || unknownVars.length > 0 ? "var(--color-warning)" : "var(--color-success)"}>
      {#snippet mark()}<Tag class="ico" />{/snippet}
      {#snippet actions()}<Button title="Voir ce que deviennent des noms de votre choix" onclick={() => void windows.open({ id: "renaming-preview" })}>Essayer un nom…</Button>{/snippet}
    </ServiceHeader>
  {/snippet}

  {#if tab === "model"}
    <ServiceGrid cols="stack">
      <ServicePanel title="Comment nommer vos fichiers ?"><NameChoice /></ServicePanel>
      {#if original}{@render originalPanel()}
      {:else}
        <ServiceGrid cols="main">
          <ServicePanel title="Blocs du nom" note={nameExample.ofFile || !nameExample.file ? "Chaque type a ses propres blocs. Glissez-les pour changer l'ordre." : `Exemple : ${nameExample.workLabel}`}>
            <div class="nb-bar">
              {@render kinds()}
              <span class="nb-gap"></span>
              <Button variant="ghost" aria-haspopup="menu" aria-expanded={menu?.kind === "models"} onclick={(e) => openMenu("models", e)}>
                Autres modèles <ChevronDown class="ico-sm" aria-hidden="true" />
              </Button>
              <Button variant="ghost" onclick={resetKind} disabled={isDefault || preset !== null} title="Remettre les blocs du modèle « Complet » pour ce type">Rétablir</Button>
            </div>
            <!-- Le nom, en blocs illustrés. -->
            <div class="nb-seq" class:nb-seq--dragging={dragIdx !== null}>
              <div class="nb-list" role="list" aria-label="Blocs du nom : {preview || 'nom vide'}" bind:this={seqEl}>
                {#each tokens as t, i (t.id)}
                  <div class="nb-tok" role="listitem" data-tok={i}>
                    <Button
                      variant="ghost"
                      class="nb-blk {dragIdx === i ? 'nb-blk--drag' : ''} {t.id === shown?.id ? 'nb-blk--sel' : ''} {values[i] ? '' : 'nb-blk--empty'}"
                      title="{roleOf(t.text)} · {t.text}{values[i] ? '' : ' · absent de cet exemple'}"
                      aria-label="{roleOf(t.text)} : {values[i] || 'absent de cet exemple'}. Entrée pour les réglages, flèches gauche et droite pour déplacer, Suppr pour retirer."
                      aria-pressed={t.id === shown?.id}
                      onpointerdown={(e) => startDrag(e, i)}
                      onkeydown={(e) => onTokKey(e, i)}
                      onclick={() => onBlockClick(i)}
                    >
                      <span class="nb-role">{roleOf(t.text)}</span>
                      {#if values[i]}<span class="nb-val">{values[i]}</span>{/if}
                    </Button>
                  </div>
                {/each}
              </div>
              {#if tokens.length === 0}
                <p class="nb-hint">Nom vide : ajoutez un bloc.</p>
              {:else}
                <span class="nb-ext">{nameExample.ext}</span>
              {/if}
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
                <Button variant="ghost" class="nb-add" aria-haspopup="menu" aria-expanded={menu?.kind === "add"}
                  title={selTok ? `Ajouter un bloc après « ${roleOf(selTok.text)} »` : "Ajouter un bloc"} onclick={(e) => openMenu("add", e)}>
                  <Plus class="ico-sm" aria-hidden="true" />Ajouter un bloc
                </Button>
              {/if}
            </div>
            {#if unknownVars.length > 0}
              <Note tone="warn">
                Variable{unknownVars.length > 1 ? "s" : ""} ou modificateur{unknownVars.length > 1 ? "s" : ""} inconnu{unknownVars.length > 1 ? "s" : ""} :
                {#each unknownVars as v, i}<code>{`{${v}}`}</code>{i < unknownVars.length - 1 ? ", " : ""}{/each}
                : le texte sera conservé tel quel dans le nom.
              </Note>
            {/if}
            <div class="nb-foot">
              {#each GLOBAL_OPTIONS as o (o.id)}<BlockOptionControl option={o} />{/each}
              <span class="nb-gap"></span>
              <Button variant="ghost" title="Casse et formats de tous les blocs ; le nom de la team est conservé" onclick={() => encoder.resetFormatOptions()}>Réinitialiser les écritures</Button>
            </div>
          </ServicePanel>

          {#if shown}
            {@const pv = pureVar(shown.text)}
            <ServicePanel title="Bloc « {roleOf(shown.text)} »" note={shownDef?.description ?? (shown.text.startsWith("<") ? "Disparaît quand ses variables sont vides. Se modifie dans l'onglet Modèle texte." : "Repris tel quel dans le nom.")}>
              {#each shownDef?.options ?? [] as o (o.id)}<BlockOptionControl option={o} row />{/each}
              {#if pv}
                <ServiceRow label="Forme" detail="Dans ce modèle seulement">
                  <Select class="w-40" options={FORMS.map((f) => ({ value: f.mod, label: f.label }))} value={pv.mod} aria-label="Forme du bloc dans ce modèle" onchange={(v) => setForm(shownIndex, v)} />
                </ServiceRow>
              {/if}
              {#if shownDef?.link}
                {@const link = shownDef.link}
                <ServiceRow label="Règles de langue" detail={link.label} wrap><Button onclick={() => void windows.open({ id: link.window })}>Ouvrir Langues</Button></ServiceRow>
              {/if}
              <div class="nb-foot">
                <Button disabled={shownIndex === 0} title="Déplacer vers la gauche (←)" onclick={() => void moveBy(shownIndex, -1, false)}><ArrowLeft class="ico-sm" aria-hidden="true" />Avant</Button>
                <Button disabled={shownIndex === tokens.length - 1} title="Déplacer vers la droite (→)" onclick={() => void moveBy(shownIndex, 1, false)}>Après<ArrowRight class="ico-sm" aria-hidden="true" /></Button>
                <Button variant="danger" title="Retirer du nom (Suppr)" onclick={() => removeToken(shownIndex)}>Retirer</Button>
              </div>
            </ServicePanel>
          {:else}
            <ServicePanel title="Bloc choisi" note="Ajoutez un bloc : ses réglages s'affichent ici."><span></span></ServicePanel>
          {/if}
        </ServiceGrid>
      {/if}
    </ServiceGrid>
  {:else if original}
    <ServiceGrid cols="stack">{@render originalPanel()}</ServiceGrid>
  {:else if tab === "formats"}
    <ServiceGrid cols="stack">
      <ServicePanel title="Tous les blocs et leurs écritures">
        {#snippet actions()}{@render kinds()}{/snippet}
        <NameFormatPanel inName={panelBlocks} values={panelValues} selected={null} onadd={activateVar} />
      </ServicePanel>
    </ServiceGrid>
  {:else}
    <ServiceGrid>
      <ServicePanel title="Modèle en texte" note="Variables entre accolades, par exemple {'{title}'} ou {'({year})'}">
        {#snippet actions()}{@render kinds()}{/snippet}
        <Field multiline mono class="te-raw" aria-label="Modèle en texte" spellcheck="false" autocomplete="off" value={draft} oninput={onRawInput}
          onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter") e.preventDefault(); }} />
        {#if unknownVars.length > 0}
          <Note tone="warn">
            Variable{unknownVars.length > 1 ? "s" : ""} ou modificateur{unknownVars.length > 1 ? "s" : ""} inconnu{unknownVars.length > 1 ? "s" : ""} :
            {#each unknownVars as v, i}<code>{`{${v}}`}</code>{i < unknownVars.length - 1 ? ", " : ""}{/each}
            : le texte sera conservé tel quel dans le nom.
          </Note>
        {/if}
      </ServicePanel>
      <ServicePanel title="Aide-mémoire">
        <dl class="te-help">
          {#each HELP as h (h.code)}<dt>{h.code}</dt><dd>{h.text}</dd>{/each}
        </dl>
        <p class="nb-text">Les caractères <code>{': " / \\ | ? *'}</code> sont retirés du texte. Une variable vide disparaît avec les <code>()</code> ou <code>[]</code> qui l'entourent.</p>
      </ServicePanel>
    </ServiceGrid>
  {/if}
</ServicePage>

{#if menu?.kind === "add"}
  <Menu x={menu.x} y={menu.y} width={420} anchor="element" label={selTok ? `Ajouter un bloc après ${roleOf(selTok.text)}` : "Ajouter un bloc"} onclose={() => (menu = null)}>
    {#each inactiveVars as v (v.id)}
      <MenuItem onclick={() => { activateVar(v.id); menu = null; }}>
        <span class="nb-mi"><span>{shortLabel(v.label)}</span><span class="nb-mi-ex">{blockDef(v.id)?.example}</span></span>
      </MenuItem>
    {/each}
    {#if inactiveVars.length > 0}<MenuSeparator />{/if}
    <MenuItem onclick={() => void openAddBlock()}>
      <span class="nb-mi"><span>Texte libre…</span><span class="nb-mi-ex">Un tiret, un mot, des crochets</span></span>
    </MenuItem>
  </Menu>
{:else if menu?.kind === "models"}
  <Menu x={menu.x} y={menu.y} anchor="element" label="Autres modèles" onclose={() => (menu = null)}>
    {#each OTHER_TEMPLATE_PRESETS as p (p.id)}
      <MenuItem checked={preset?.id === p.id} title={nameExample.nameWith(p.templates)} onclick={() => { nameModels.pick(p.id); menu = null; }}>{p.label}</MenuItem>
    {/each}
    {#if nameModels.savedCustom && preset}
      <MenuItem checked={false} title={nameExample.nameWith(nameModels.savedCustom)} onclick={() => { nameModels.pick(CUSTOM_TEMPLATE_ID); menu = null; }}>Personnalisé</MenuItem>
    {/if}
  </Menu>
{/if}

<style>
  .nb-hint { margin: 0; align-self: center; font-size: var(--fs-xs); color: var(--color-subtext); }
  .nb-text { margin: 0; padding-top: var(--sp-5); font-size: var(--fs-sm); line-height: 1.5; color: var(--color-subtext); overflow-wrap: anywhere; }
  .nb-text b { font-weight: 600; color: var(--color-text); }
  code { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--color-text); }
  .nb-bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-4); padding-top: var(--sp-5); }
  .nb-gap { flex: 1 1 0; }
  .nb-foot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4) var(--sp-5); margin-top: auto; padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }

  /* Le nom en blocs : rôle au-dessus, valeur en 600 dessous. */
  .nb-seq { display: flex; flex-wrap: wrap; align-items: stretch; gap: var(--sp-3); padding: var(--sp-5) 0; }
  .nb-seq--dragging { user-select: none; }
  .nb-list { display: contents; }
  .nb-tok { display: inline-flex; min-width: 0; max-width: 100%; }
  .nb-seq :global(.btn.nb-blk) {
    display: inline-flex; flex-direction: column; align-items: flex-start; justify-content: center; gap: 0;
    height: auto; min-height: 44px; min-width: 0; padding: var(--sp-2) var(--sp-4);
    border: 1px solid transparent; border-radius: var(--r-ctl); background-color: var(--color-layer-1);
    font-weight: 400; text-align: left; touch-action: none; user-select: none;
  }
  .nb-seq :global(.btn.nb-blk:hover) { border-color: var(--color-border2); }
  .nb-seq :global(.btn.nb-blk--sel), .nb-seq :global(.btn.nb-blk--sel:hover) { border-color: var(--color-accent); box-shadow: var(--sh-row-ring); }
  .nb-seq :global(.btn.nb-blk:focus-visible) { box-shadow: var(--sh-focus-ring); }
  .nb-seq :global(.btn.nb-blk--drag) { opacity: 0.55; border-color: var(--color-subtext); }
  .nb-val { max-width: 100%; overflow: hidden; text-overflow: ellipsis; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); white-space: nowrap; }
  .nb-role { font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; }
  /* Absent de cet exemple (ex. l'année d'une série) : le bloc reste, en pointillés ; il disparaîtra du nom. */
  .nb-seq :global(.btn.nb-blk--empty) { border: 1px dashed var(--color-border2); background-color: transparent; }
  .nb-ext { align-self: center; color: var(--color-subtext); }
  .nb-seq :global(.btn.nb-add) { height: auto; min-height: 44px; border: 1px solid var(--color-border2); font-size: var(--fs-xs); font-weight: 400; }
  .nb-add-inline { display: inline-flex; align-items: center; gap: var(--sp-2); }

  :global(textarea.ctl-input.te-raw) { font-family: var(--font-mono); flex: 1 1 auto; min-height: calc(var(--ctl-h-lg) * 4); margin-top: var(--sp-5); padding: var(--sp-5); line-height: 1.7; resize: none; overflow-wrap: anywhere; }
  .te-help { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--sp-4) var(--sp-7); margin: 0; font-size: var(--fs-body); color: var(--color-text); }
  .te-help dt { font-family: var(--font-mono); color: var(--color-subtext); }
  .te-help dd { margin: 0; }

  .nb-mi { display: grid; grid-template-columns: 120px minmax(0, 1fr); gap: var(--sp-4); width: 100%; }
  .nb-mi-ex { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
