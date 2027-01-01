<!--
  TemplateEditor — Nommage › Nom de sortie. Trois onglets : « Modèle » (le fichier d'origine, le nom obtenu en blocs, puis
  les réglages du bloc choisi et l'origine de sa valeur), « Toutes les écritures » (un bloc par ligne) et « Modèle texte ».
  Un modèle par type de média ; les blocs montrent leur vraie valeur (« Severance », « S02E03 »), ceux qui n'en ont pas
  sont à part. Glisser (ou ← →) réordonne. Avec « Nom d'origine », aucun bloc ne sert.
-->
<script lang="ts">
  import { Button, Field, Menu, MenuItem, MenuSeparator, Note, Segmented } from "#components/base";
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
  import { CUSTOM_TEMPLATE_ID, OTHER_TEMPLATE_PRESETS, TEMPLATE_KIND_LABELS, matchTemplatePreset, nameCards } from "#lib/stores/app/namingMenuModel";
  import { GLOBAL_OPTIONS, blockDef, optionsFor } from "#lib/renaming/blockSettingsModel";
  import { describeRule, langList } from "#lib/renaming/langRuleText";
  import { originLabel, originSpan, splitAt } from "#lib/renaming/nameOrigin";
  import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
  import { nameExample } from "#lib/renaming/nameExample.svelte";
  import BlockOptionControl from "./BlockOptionControl.svelte";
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

  // ── Ce qui entoure un bloc (= modificateurs du template) : trois choix courants, les autres dans un menu ──
  const NONE = "none", OTHER = "other";
  const WRAPS = [{ id: NONE, label: "Sans" }, { id: "()", label: "( )" }, { id: "[]", label: "[ ]" }];
  const OTHER_FORMS = TEMPLATE_MODIFIERS.filter((m) => !WRAPS.some((w) => w.id === m.id));
  const SCOPES: Record<MediaKind, string> = { movie: "Films seulement", series: "Séries seulement", anime: "Animés seulement" };
  const ALL_KINDS = "Tous les types";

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
  const stored     = $derived(encoder.namingTemplates[activeKind]);
  let draft        = $state("");
  let tokens       = $state<Tok[]>([]);
  let dragIdx      = $state<number | null>(null);
  let newBlock     = $state("");
  let addingBlock  = $state(false); // affiche le petit champ « texte libre »
  let addingAt     = $state<number | null>(null); // position d'insertion du texte libre (fin si null)
  let seqEl: HTMLDivElement | undefined = $state();
  let newBlockEl: HTMLInputElement | undefined = $state();

  /** Valeur de chaque bloc pour l'exemple ; `""` = vide pour cet exemple (le bloc disparaîtra du nom). */
  const values = $derived(tokens.map((t) => (varsOf(t.text).length === 0 && !t.text.startsWith("<") ? t.text : nameExample.render(t.text))));
  /** Blocs affichés dans le nom, et blocs que ce fichier laisse vides. */
  const filled = $derived(tokens.map((t, i) => ({ t, i })).filter(({ i }) => values[i]));
  const absent = $derived(tokens.map((t, i) => ({ t, i })).filter(({ i }) => !values[i]));

  /** Bloc choisi (un nouveau bloc se place après lui) ; sans choix, le panneau montre le premier. */
  let selId = $state<number | null>(null);
  const selIndex = $derived(tokens.findIndex((t) => t.id === selId));
  const selTok = $derived(selIndex < 0 ? null : tokens[selIndex]);
  const shownIndex = $derived(selIndex >= 0 ? selIndex : Math.max(0, values.findIndex(Boolean)));
  const shown = $derived(tokens[shownIndex] ?? null);
  const shownVar = $derived(shown ? (varsOf(shown.text)[0] ?? null) : null);
  const shownDef = $derived(shown && !shown.text.startsWith("<") && shownVar ? (blockDef(shownVar) ?? null) : null);

  const shownOptions = $derived(shownDef ? optionsFor(shownDef, nameExample.read.cleaned.source) : []);

  /** D'où vient la valeur du bloc choisi : où elle a été trouvée, ce qui a été lu, ce qui est écrit. */
  const origin = $derived.by(() => {
    if (!shown) return null;
    const written = values[shownIndex] ?? "";
    if (!shownVar) return { from: "Votre modèle", read: shown.text, written, span: null };
    const { name, cleaned, hdr } = nameExample.read;
    const from = originLabel(shownVar, { cleaned, measuredHdr: hdr, tmdbTitle: encoder.titleSource !== "file", written });
    const span = from === "Nom du fichier" ? originSpan(name, shownVar, cleaned) : null;
    const langs = shownVar === "audio" && nameExample.ofFile ? nameExample.langs : null;
    return { from, written, span, read: span ? name.slice(span.start, span.end) : langs ? `Audio ${langList(langs.audio)} ; sous-titres ${langList(langs.subs)}` : written };
  });
  const source = $derived(splitAt(nameExample.read.name, original ? null : (origin?.span ?? null)));
  const langRule = $derived(nameExample.ofFile ? (prefs.langTagMapping.rules[nameExample.langRule] ?? null) : null);

  // ── Modèles ───────────────────────────────────────────────────────────────
  const cards = $derived(nameCards(encoder.namingTemplates, nameModels.savedCustom));
  const card = $derived(cards.find((c) => c.checked) ?? null);
  const head = $derived.by(() => {
    const title = `Modèle « ${shortLabel(card?.label ?? "Personnalisé")} »`;
    if (tab !== "model") return { title, detail: `Deviendra : ${headName || "Nom vide"}${nameExample.ext}` };
    if (original) return { title, detail: card?.description ?? "" };
    const n = filled.length, s = n > 1 ? "s" : "";
    return { title, detail: `${n} bloc${s} rempli${s} sur ${tokens.length} avec ${nameExample.ofFile ? "le fichier choisi" : "un exemple"}` };
  });

  /** Menu ouvert. */
  type MenuKind = "add" | "models" | "forms" | "reset";
  let menu = $state<{ kind: MenuKind; x: number; y: number } | null>(null);
  let formEl = $state<HTMLElement | null>(null);

  // Bloc demandé par le Banc d'essai : son type, puis le bloc lui-même une fois le modèle de ce type lu.
  $effect.pre(() => {
    const w = nameExample.wanted;
    if (w) untrack(() => { nameExample.kind = w.kind; tab = "model"; });
  });
  $effect(() => {
    const w = nameExample.wanted;
    if (!w || w.kind !== activeKind || draft !== stored) return;
    const t = tokens.find((x) => varsOf(x.text).includes(w.block));
    untrack(() => { selId = t?.id ?? null; nameExample.wanted = null; });
  });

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
    const near = tokens[i - 1] ?? tokens[i + 1];
    setTokens(tokens.filter((_, j) => j !== i), true);
    selId = near?.id ?? null;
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

  /** « Sans », « ( ) » ou « [ ] » s'appliquent ; « Autre » ouvre les écritures propres à ce bloc. */
  function pickWrap(id: string) {
    if (id !== OTHER) return setForm(shownIndex, id === NONE ? null : id);
    if (formEl) openMenu("forms", { currentTarget: formEl });
  }

  function openMenu(kind: MenuKind, e: { currentTarget: EventTarget | null }) {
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

  /** Place suivante d'un bloc : un bloc visible saute ceux que ce fichier laisse vides, sinon rien ne bougerait à l'écran. */
  function nextPlace(i: number, delta: -1 | 1): number {
    for (let j = i + delta; j >= 0 && j < tokens.length; j += delta) if (!values[i] || values[j]) return j;
    return -1;
  }

  async function moveBy(i: number, delta: -1 | 1, refocus = true) {
    const j = nextPlace(i, delta);
    if (j < 0) return;
    const next = [...tokens];
    const [m] = next.splice(i, 1);
    next.splice(j, 0, m);
    selId = m.id;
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

  const preview = $derived(nameExample.render(draft));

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
  <ServicePanel title="Aucun bloc à régler" note="Avec « Nom d'origine », le nom est repris lettre pour lettre.">
    <div class="nb-foot">
      <Button title={nameModels.savedCustom ? "Reprend votre modèle personnalisé" : "Part du « Nom propre » : le titre, avec l'année ou l'épisode"} onclick={compose}>Composer un nom avec des blocs</Button>
    </div>
  </ServicePanel>
{/snippet}

{#snippet kinds()}
  <Segmented options={KINDS.map((k) => ({ id: k, label: TEMPLATE_KIND_LABELS[k] }))} value={activeKind} onchange={selectKind} label="Type de média" />
{/snippet}

<ServicePage label="Nom de sortie" example idPrefix="template" tabs={TEMPLATE_TABS} {tab} ontab={(id) => (tab = id)}>
  {#snippet header()}
    <ServiceHeader title={head.title} detail={head.detail} color={!headName || unknownVars.length > 0 ? "var(--color-warning)" : "var(--color-success)"}>
      {#snippet mark()}<Tag class="ico" />{/snippet}
      {#snippet actions()}
        <Button title="Voir ce que deviennent des noms de votre choix" onclick={() => void windows.open({ id: "renaming-preview" })}>Essayer un nom…</Button>
        <Button aria-haspopup="menu" aria-expanded={menu?.kind === "reset"} onclick={(e) => openMenu("reset", e)}>Réinitialiser…</Button>
      {/snippet}
    </ServiceHeader>
  {/snippet}
  {#snippet tools()}{#if !original || tab === "model"}{@render kinds()}{/if}{/snippet}

  {#if tab === "model"}
    <ServiceGrid cols="stack">
      <ServicePanel title="Le nom">
        {#snippet actions()}
          <Button variant="ghost" aria-haspopup="menu" aria-expanded={menu?.kind === "models"} onclick={(e) => openMenu("models", e)}>
            Autres modèles <ChevronDown class="ico-sm" aria-hidden="true" />
          </Button>
        {/snippet}
        <div class="nm-line nm-line--mid">
          <span class="nm-lab">Modèle</span>
          <Segmented options={cards.map((c) => ({ id: c.id, label: shortLabel(c.label) }))} value={card?.id ?? CUSTOM_TEMPLATE_ID} onchange={(id) => nameModels.pick(id)} label="Modèle du nom" />
          <span class="nb-hint">{card?.description}</span>
        </div>
        <div class="nm-line">
          <span class="nm-lab">{nameExample.ofFile ? "Fichier d'origine" : "Exemple"}</span>
          <span class="nm-src">{#each source as s, i (i)}<span class={[s.on && "nm-hot"]}>{s.text}</span>{/each}</span>
        </div>
        <div class="nm-line">
          <span class="nm-lab nm-lab--tall">Deviendra</span>
          <div class="nb-seq" class:nb-seq--dragging={dragIdx !== null}>
            {#if original}
              <span class="nm-whole"><span class="nb-role">Repris lettre pour lettre</span><span class="nb-val">{originalNameOf(nameExample.read.name)}</span></span>
            {:else}
              <div class="nb-list" role="list" aria-label="Blocs du nom : {preview || 'nom vide'}" bind:this={seqEl}>
                {#each filled as { t, i }, n (t.id)}
                  <div class="nb-tok" role="listitem" data-tok={i}>
                    <Button
                      variant="ghost"
                      class="nb-blk {dragIdx === i ? 'nb-blk--drag' : ''} {t.id === shown?.id ? 'nb-blk--sel' : ''}"
                      title="{roleOf(t.text)} · {t.text}"
                      aria-label="{roleOf(t.text)} : {values[i]}. Entrée pour les réglages, flèches gauche et droite pour déplacer, Suppr pour retirer."
                      aria-pressed={t.id === shown?.id}
                      onpointerdown={(e) => startDrag(e, i)}
                      onkeydown={(e) => onTokKey(e, i)}
                      onclick={() => onBlockClick(i)}
                    >
                      <span class="nb-role">{roleOf(t.text)}</span>
                      <span class="nb-val">{values[i]}</span>
                    </Button>
                  </div>
                  {#if encoder.tagSeparator !== " " && n < filled.length - 1}<span class="nb-ext">{encoder.tagSeparator}</span>{/if}
                {/each}
              </div>
            {/if}
            {#if original || filled.length > 0}<span class="nb-ext">{nameExample.ext}</span>{:else}<p class="nb-hint">Nom vide : ajoutez un bloc.</p>{/if}
            {#if !original}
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
            {/if}
          </div>
        </div>
        <div class="nm-line nm-line--mid">
          <span class="nm-lab">Absents ici</span>
          <div class="nm-chips">
            {#each absent as { t, i } (t.id)}
              <Button variant="ghost" size="sm" class="nm-chip {t.id === shown?.id ? 'nm-chip--sel' : ''}" aria-pressed={t.id === shown?.id}
                title={i > 0 ? `Sa place : après « ${roleOf(tokens[i - 1].text)} »` : "Sa place : au début du nom"}
                onkeydown={(e) => onTokKey(e, i)} onclick={() => onBlockClick(i)}>{roleOf(t.text)}</Button>
            {/each}
            <span class="nb-hint">{original ? "Aucun bloc avec ce modèle." : absent.length > 0 ? "Ils apparaîtront sur les fichiers qui les contiennent." : "Tous les blocs sont remplis."}</span>
          </div>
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
          <span class="nb-hint">Ces deux réglages valent pour tous les types.</span>
        </div>
      </ServicePanel>

      <div class="nm-pair">
        <ServiceGrid>
          {#if original}
            {@render originalPanel()}
            <ServicePanel title="D'où vient ce nom" note="Du fichier source, sans aucun changement.">
              <p class="nb-text">Un original déjà en {nameExample.ext.slice(1).toUpperCase()}, encodé dans son propre dossier, donnerait le même nom : le nouveau s'appellera <b>{originalNameOf(nameExample.read.name)} (1){nameExample.ext}</b>. L'original n'est jamais écrasé.</p>
            </ServicePanel>
          {:else if shown && origin}
            {@const pv = pureVar(shown.text)}
            {@const other = OTHER_FORMS.find((f) => f.id === pv?.mod)}
            <ServicePanel title="Bloc « {roleOf(shown.text)} »" note={shownDef?.description ?? (shown.text.startsWith("<") ? "Disparaît quand ses variables sont vides. Se modifie dans l'onglet Modèle texte." : "Repris tel quel dans le nom.")}>
              {#each shownOptions as o (o.id)}<BlockOptionControl option={o} scope={ALL_KINDS} />{/each}
              {#if pv}
                <ServiceRow label="Entourer" detail={SCOPES[activeKind]}>
                  <span bind:this={formEl}>
                    <Segmented compact label="Entourer le bloc" options={[...WRAPS, { id: OTHER, label: other ? other.label : "Autre…" }]} value={other ? OTHER : (pv.mod ?? NONE)} onchange={pickWrap} />
                  </span>
                </ServiceRow>
              {/if}
              <div class="nb-foot">
                <Button disabled={nextPlace(shownIndex, -1) < 0} title="Déplacer vers la gauche (←)" onclick={() => void moveBy(shownIndex, -1, false)}><ArrowLeft class="ico-sm" aria-hidden="true" />Avant</Button>
                <Button disabled={nextPlace(shownIndex, 1) < 0} title="Déplacer vers la droite (→)" onclick={() => void moveBy(shownIndex, 1, false)}>Après<ArrowRight class="ico-sm" aria-hidden="true" /></Button>
                <Button variant="danger" title="Retirer du nom (Suppr)" onclick={() => removeToken(shownIndex)}>Retirer</Button>
              </div>
            </ServicePanel>
            <ServicePanel title="D'où vient cette valeur" note={origin.written ? "De la source au nom de sortie" : "Rien pour ce bloc ici : il ne laisse aucun vide dans le nom"}>
              <ServiceRow label="Trouvé dans"><b class="nm-v">{origin.from}</b></ServiceRow>
              <ServiceRow label="Lu"><b class="nm-v">{origin.read || "Rien"}</b></ServiceRow>
              <ServiceRow label="Écrit dans le nom"><b class="nm-v">{origin.written || "Rien"}</b></ServiceRow>
              <div class="nb-foot nm-foot">
                {#if shownVar === "audio"}
                  <span class="nb-hint nb-gap">{langRule ? `Règle ${nameExample.langRule + 1} : ${describeRule(langRule.when)}` : "Choisi par les règles de langue"}</span>
                  <Button onclick={() => void windows.open({ id: "renaming-langtags", ...(langRule ? { anchor: `Règle ${nameExample.langRule + 1}` } : {}) })}>{langRule ? "Ouvrir la règle" : "Ouvrir Langues"}</Button>
                {:else if shownVar === "source" || shownVar === "provider"}
                  <span class="nb-hint nb-gap">Mal reconnu ?</span>
                  <Button onclick={() => void windows.open({ id: "renaming-exclusions", anchor: shownVar === "source" ? "Sources intégrées" : "Plateformes intégrées" })}>Ouvrir Mots exclus</Button>
                {/if}
              </div>
            </ServicePanel>
          {:else}
            <ServicePanel title="Bloc choisi" note="Ajoutez un bloc : ses réglages s'affichent ici."><span></span></ServicePanel>
            <ServicePanel title="D'où vient cette valeur" note="Aucun bloc choisi."><span></span></ServicePanel>
          {/if}
        </ServiceGrid>
      </div>
    </ServiceGrid>
  {:else if original}
    <ServiceGrid cols="stack">{@render originalPanel()}</ServiceGrid>
  {:else if tab === "formats"}
    <ServiceGrid cols="stack">
      <ServicePanel title="Tous les blocs et leurs écritures">
        <NameFormatPanel inName={panelBlocks} values={panelValues} selected={null} onadd={activateVar} />
      </ServicePanel>
    </ServiceGrid>
  {:else}
    <ServiceGrid>
      <ServicePanel title="Modèle en texte" note="Variables entre accolades, par exemple {'{title}'} ou {'({year})'}">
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
{:else if menu?.kind === "forms"}
  <Menu x={menu.x} y={menu.y} anchor="element" label="Écriture de ce bloc seulement" onclose={() => (menu = null)}>
    {#each OTHER_FORMS as f (f.id)}
      <MenuItem checked={pureVar(shown?.text ?? "")?.mod === f.id} onclick={() => { setForm(shownIndex, f.id); menu = null; }}>{f.label}</MenuItem>
    {/each}
  </Menu>
{:else if menu?.kind === "reset"}
  <Menu x={menu.x} y={menu.y} width={360} anchor="element" label="Réinitialiser" onclose={() => (menu = null)}>
    <MenuItem wrap disabled={isDefault || preset !== null} onclick={() => { resetKind(); menu = null; }}>
      <span class="nm-mi"><span>Les blocs : {SCOPES[activeKind].toLowerCase()}</span><span class="nb-role">{isDefault || preset !== null ? "Rien à rétablir : vos blocs sont ceux d'un modèle prêt" : "Reprend les blocs du modèle « Complet » et leur ordre"}</span></span>
    </MenuItem>
    <MenuItem wrap onclick={() => { encoder.resetFormatOptions(); menu = null; }}>
      <span class="nm-mi"><span>Les écritures : tous les types</span><span class="nb-role">Majuscules, formats et séparateur. Vos blocs et le nom de la team restent.</span></span>
    </MenuItem>
  </Menu>
{/if}

<style>
  .nb-hint { margin: 0; align-self: center; font-size: var(--fs-xs); color: var(--color-subtext); }
  .nb-text { margin: 0; padding-top: var(--sp-5); font-size: var(--fs-sm); line-height: 1.5; color: var(--color-subtext); overflow-wrap: anywhere; }
  .nb-text b { font-weight: 600; color: var(--color-text); }
  code { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--color-text); }
  .nb-gap { flex: 1 1 0; }
  .nb-foot { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4) var(--sp-5); margin-top: auto; padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }

  /* Le nom en blocs : rôle au-dessus, valeur en 600 dessous. */
  .nb-seq { display: flex; flex-wrap: wrap; align-items: stretch; gap: var(--sp-3); min-height: calc(44px * 2 + var(--sp-3)); align-content: flex-start; }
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
  .nb-ext { align-self: center; color: var(--color-subtext); }
  .nb-seq :global(.btn.nb-add) { height: auto; min-height: 44px; border: 1px solid var(--color-border2); font-size: var(--fs-xs); font-weight: 400; }
  /* Lignes du panneau « Le nom » : intitulé à gauche, contenu à droite. */
  .nm-line { display: flex; align-items: baseline; gap: var(--sp-5); padding: var(--sp-5) 0; border-top: 1px solid var(--color-border); }
  .nm-line--mid { align-items: center; flex-wrap: wrap; }
  .nm-lab { flex: none; width: calc(var(--ctl-h-lg) * 2.5); font-size: var(--fs-xs); color: var(--color-subtext); }
  .nm-lab--tall { align-self: flex-start; line-height: 44px; }
  .nm-src { min-width: 0; font-size: var(--fs-body-lg); overflow-wrap: anywhere; color: var(--color-subtext); }
  .nm-hot { border-radius: var(--r-ctl); background: var(--color-accent-fill); color: var(--color-on-accent); }
  .nm-whole { display: flex; flex-direction: column; justify-content: center; min-width: 0; min-height: 44px; padding: var(--sp-2) var(--sp-4); border-radius: var(--r-ctl); background: var(--color-layer-1); }
  .nm-whole .nb-val { white-space: normal; overflow-wrap: anywhere; }
  .nm-chips { flex: 1 1 0; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); min-height: var(--ctl-h-sm); }
  .nm-chips .nb-hint { margin-left: var(--sp-3); }
  .nm-chips :global(.btn.nm-chip) { border: 1px dashed var(--color-border2); font-weight: 400; color: var(--color-subtext); }
  .nm-chips :global(.btn.nm-chip--sel), .nm-chips :global(.btn.nm-chip--sel:hover) { border: 1px solid var(--color-accent); box-shadow: var(--sh-row-ring); color: var(--color-text); }
  /* Deux panneaux égaux, assez hauts pour que rien ne bouge d'un bloc à l'autre. */
  .nm-pair { display: flex; flex-direction: column; }
  .nm-pair :global(.svp) { min-height: calc(var(--ctl-h-lg) * 8); }
  .nm-v { flex: 0 1 auto; min-width: 0; font-weight: 600; text-align: right; overflow-wrap: anywhere; }
  .nm-foot { min-height: calc(var(--ctl-h-md) + var(--sp-5)); }
  .nm-mi { display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-1) 0; }
  .nm-mi .nb-role { white-space: normal; }
  .nb-add-inline { display: inline-flex; align-items: center; gap: var(--sp-2); }

  :global(textarea.ctl-input.te-raw) { font-family: var(--font-mono); flex: 1 1 auto; min-height: calc(var(--ctl-h-lg) * 4); margin-top: var(--sp-5); padding: var(--sp-5); line-height: 1.7; resize: none; overflow-wrap: anywhere; }
  .te-help { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--sp-4) var(--sp-7); margin: 0; font-size: var(--fs-body); color: var(--color-text); }
  .te-help dt { font-family: var(--font-mono); color: var(--color-subtext); }
  .te-help dd { margin: 0; }

  .nb-mi { display: grid; grid-template-columns: 120px minmax(0, 1fr); gap: var(--sp-4); width: 100%; }
  .nb-mi-ex { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
