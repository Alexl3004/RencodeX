<script lang="ts">
  import { Badge, Button, Field, Note, Segmented, SettingGroup, SettingPage, SettingRow, Switch } from "#components/base";
  import { tick, untrack } from "svelte";
  import { GripVertical, X, RotateCcw, Plus, ChevronRight } from "@lucide/svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import TagOrderGroups from "./TagOrderGroups.svelte";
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
  const isPureVar = (text: string) => /^\{\w+(?::[^{}]*)?\}$/.test(text);
  /** Infobulle d'un bloc : libellé de sa variable (modificateur compris), sinon le texte. */
  const tokTitle = (text: string) => {
    const m = /^\{(\w+)(?::([^{}]*))?\}$/.exec(text);
    const label = m ? TEMPLATE_VARIABLES.find((v) => v.id === m[1])?.label : undefined;
    const mod = m?.[2] ? TEMPLATE_MODIFIERS.find((x) => x.id === m[2])?.label : undefined;
    return label ? (mod ? `${label} · ${mod}` : label) : text;
  };

  // ── État ───────────────────────────────────────────────────────────────────

  let activeKind   = $state<MediaKind>("series");
  let draft        = $state("");
  let tokens       = $state<Tok[]>([]);
  let dragIdx      = $state<number | null>(null);
  let newBlock     = $state("");
  let addingBlock  = $state(false); // affiche le petit champ « texte libre » dans le pool
  let seqEl: HTMLDivElement | undefined = $state();
  let newBlockEl: HTMLInputElement | undefined = $state();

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

  // ── Saisie texte (mode avancé) ─────────────────────────────────────────────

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

  // ── Toggle : désactiver / activer un bloc ──────────────────────────────────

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
    const next = [...tokens];
    next.splice(at, 0, { id: ++uid, text: `{${id}}` });
    setTokens(next, true);
  }

  function addBlocks() {
    const added = parse(newBlock);
    if (added.length === 0) return;
    newBlock = "";
    addingBlock = false;
    setTokens([...tokens, ...added], true);
  }

  async function openAddBlock() {
    addingBlock = true;
    await tick();
    newBlockEl?.focus();
  }

  // ── Réordonner : glisser-déposer (événements pointeur) ─────────────────────
  // Événements pointeur plutôt que le DnD HTML5 : ce dernier est intercepté par
  // Tauri quand le drop de fichiers est activé (Windows).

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
      if (moved) commit(activeKind, draft); // un seul rafraîchissement, au relâchement
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }

  async function moveBy(i: number, delta: -1 | 1) {
    const j = i + delta;
    if (j < 0 || j >= tokens.length) return;
    const next = [...tokens];
    [next[i], next[j]] = [next[j], next[i]];
    setTokens(next, true);
    await tick();
    seqEl?.querySelector<HTMLElement>(`[data-tok="${j}"] .te-tok-body`)?.focus();
  }

  function onTokKey(e: KeyboardEvent, i: number) {
    if (e.key === "ArrowLeft")  { e.preventDefault(); moveBy(i, -1); }
    if (e.key === "ArrowRight") { e.preventDefault(); moveBy(i, 1); }
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeToken(i); }
  }

  // ── Aperçu (indépendant du toggle : montre toujours le rendu du template) ──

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

  let preview = $derived.by(() => {
    const m = MOCKS[activeKind];
    return buildOutputNameFromTemplate(
      draft,
      m.cleaned,
      m.tag,
      encoder.seasonEpisodeFormat,
      m.audioTag,
      encoder.team,
      options,
      undefined,
      m.extras,
    );
  });

  // ── Accordéon des deux moteurs (template / tags) ───────────────────────────
  // Les deux restent MONTÉS (rien n'est supprimé, la recherche et la palette retrouvent chaque ligne : `revealElement` déplie
  // le <details> avant de scroller). Seul le moteur INACTIF est replié ; changer « Utiliser le template » ouvre l'actif et replie
  // l'autre. Un moteur replié à la main (ou déplié) le reste jusqu'au prochain changement d'interrupteur.
  let tplOpen = $state(encoder.useTemplate);
  let tagsOpen = $state(!encoder.useTemplate);
  $effect(() => {
    const on = encoder.useTemplate;
    tplOpen = on;
    tagsOpen = !on;
  });
</script>

{#snippet engineTemplate()}
  <details class="eng" bind:open={tplOpen}>
    <summary class="eng-summary">
      <ChevronRight class="ico-sm eng-chevron" aria-hidden="true" />
      <span class="eng-title">Mode template</span>
      <Badge tone={encoder.useTemplate ? "on" : "muted"}>{encoder.useTemplate ? "Actif" : "Inactif"}</Badge>
    </summary>
    <div class="eng-body">
      <SettingGroup title="Modèle" description="Un template par type de média. Glissez les blocs pour changer l'ordre, cliquez sur le point pour en désactiver un.">
        <SettingRow title="Type de média" description="« Film » : pas de saison ni d'épisode. « Anime » : première piste audio japonaise.">
          <Segmented
            options={KINDS.map((k) => ({ id: k, label: MEDIA_KIND_LABELS[k] }))}
            value={activeKind}
            onchange={selectKind}
            label="Type de média"
          />
        </SettingRow>

        <SettingRow title="Aperçu" description="Rendu du template, qu'il soit actif ou non." stacked>
          <div class="te-preview-name font-mono" class:te-preview-name--empty={!preview}>
            {preview || "Nom vide"}<span class="te-ext">.mkv</span>
          </div>
        </SettingRow>

        <SettingRow title="Blocs actifs" description="Glisser, ou ← → sur un bloc sélectionné." stacked>
          <div
            class="te-seq"
            class:te-seq--dragging={dragIdx !== null}
            role="list"
            aria-label="Blocs actifs"
            bind:this={seqEl}
          >
            {#each tokens as t, i (t.id)}
              {@const pure = isPureVar(t.text)}
              <div class="te-tok" class:te-tok--drag={dragIdx === i} role="listitem" data-tok={i}>
                <button
                  type="button"
                  class="te-tok-body"
                  title={pure ? tokTitle(t.text) : t.text}
                  aria-label="{t.text} : glisser ou utiliser les flèches gauche et droite pour déplacer"
                  onpointerdown={(e) => startDrag(e, i)}
                  onkeydown={(e) => onTokKey(e, i)}
                >
                  <GripVertical class="ico-sm" />
                  <span class="te-tok-text">{t.text}</span>
                </button>
                <button
                  type="button"
                  class="te-tok-toggle"
                  aria-label={pure ? `Désactiver ${t.text}` : `Supprimer ${t.text}`}
                  title={pure ? "Désactiver" : "Supprimer"}
                  onclick={() => removeToken(i)}
                >
                  {#if pure}
                    <span class="te-dot"></span>
                  {:else}
                    <X class="ico-sm" />
                  {/if}
                </button>
              </div>
            {/each}
            {#if tokens.length === 0}
              <p class="te-empty">Template vide : activez un tag ci-dessous.</p>
            {/if}
          </div>
        </SettingRow>

        <SettingRow title="Ajouter un bloc" description="Cliquez sur un tag, ou ajoutez un texte libre." stacked>
          <div class="te-pool" role="group" aria-label="Blocs disponibles">
            {#each inactiveVars as v (v.id)}
              <button type="button" class="te-tok te-tok--off" title={v.label} onclick={() => activateVar(v.id)}>
                <span class="te-dot te-dot--off"></span>
                <span class="te-tok-text">{v.token}</span>
              </button>
            {/each}

            {#if addingBlock}
              <span class="te-add-inline">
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
                    if (e.key === "Escape") { e.preventDefault(); addingBlock = false; newBlock = ""; }
                  }}
                  onblur={() => { if (!newBlock.trim()) addingBlock = false; }}
                />
                <Button size="sm" onclick={addBlocks} disabled={!newBlock.trim()} aria-label="Ajouter ce bloc">
                  <Plus class="ico" />
                </Button>
              </span>
            {:else}
              <button type="button" class="te-tok te-tok--add" onclick={openAddBlock}>
                <Plus class="ico-sm" />
                <span class="te-tok-text">Texte libre</span>
              </button>
            {/if}
          </div>
        </SettingRow>
      </SettingGroup>

      <SettingGroup title="Édition avancée">
        <SettingRow
          title="Éditer le template en texte brut"
          description="Variables entre accolades, par exemple {'{title}'} ou {'({year})'}. Sert aussi aux modificateurs et aux blocs optionnels ci-dessous."
          for="te-input"
          stacked
        >
          <div class="te-row">
            <Field
              size="lg"
              mono
              class="flex-1 min-w-0"
              id="te-input"
              spellcheck="false"
              autocomplete="off"
              value={draft}
              oninput={onRawInput}
            />
            <Button size="lg" onclick={resetKind} disabled={isDefault} title="Rétablir le template par défaut">
              <RotateCcw class="ico" /> Réinitialiser
            </Button>
          </div>
          {#snippet below()}
            {#if unknownVars.length > 0}
              <Note tone="warn">
                Variable{unknownVars.length > 1 ? "s" : ""} ou modificateur{unknownVars.length > 1 ? "s" : ""} inconnu{unknownVars.length > 1 ? "s" : ""} :
                {#each unknownVars as v, i}<code>{`{${v}}`}</code>{i < unknownVars.length - 1 ? ", " : ""}{/each}
                : le texte sera conservé tel quel dans le nom.
              </Note>
            {/if}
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
          {/snippet}
        </SettingRow>
      </SettingGroup>

    </div>
  </details>
{/snippet}

{#snippet engineTags()}
  <details class="eng" bind:open={tagsOpen}>
    <summary class="eng-summary">
      <ChevronRight class="ico-sm eng-chevron" aria-hidden="true" />
      <span class="eng-title">Mode tags</span>
      <Badge tone={encoder.useTemplate ? "muted" : "on"}>{encoder.useTemplate ? "Inactif" : "Actif"}</Badge>
    </summary>
    <div class="eng-body">
      <TagOrderGroups />
    </div>
  </details>
{/snippet}

<SettingPage
  title="Template de nommage"
  description="Deux façons de composer le nom : l'ordre des tags (par défaut) ou un template libre. La casse et le séparateur de l'onglet Format s'appliquent dans les deux cas."
>
  <SettingGroup title="Activation">
    <SettingRow
      title="Utiliser le template"
      description={encoder.useTemplate
        ? "Template actif : il remplace l'ordre et l'activation des tags (groupe « Ordre des tags », en bas de page)."
        : "Template désactivé : les noms suivent l'ordre des tags (groupe « Ordre des tags », ci-dessous)."}
    >
      <Switch
        checked={encoder.useTemplate}
        onchange={(v) => encoder.setUseTemplate(v)}
        label="Utiliser le template"
      />
    </SettingRow>
  </SettingGroup>


  <!-- Actif d'abord : même ordre qu'avant (tags avant le modèle quand le template est inactif, après sinon). -->
  {#if encoder.useTemplate}
    {@render engineTemplate()}
    {@render engineTags()}
  {:else}
    {@render engineTags()}
    {@render engineTemplate()}
  {/if}
</SettingPage>

<style>
  /* Accordéon des moteurs : <details> (comme Animations › Réglages par famille). Le corps est un bloc flex à part : `display: flex`
     sur <details> lui-même est évité (comportement du contenu replié variable selon le moteur). */
  .eng-summary {
    display: flex; align-items: center; gap: var(--sp-4);
    min-height: min(var(--sr-min-h, 36px), 36px); padding: var(--sp-3) var(--sp-4);
    list-style: none; user-select: none;
    border-bottom: 1px solid var(--color-border);
  }
  .eng-summary::-webkit-details-marker { display: none; }
  .eng-summary:hover { background: color-mix(in srgb, var(--color-text) 4%, transparent); }
  .eng-title { font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .eng-summary :global(.eng-chevron) { flex-shrink: 0; color: var(--color-subtext); transition: transform calc(0.15s * var(--motion-scale, 1)); }
  .eng[open] > .eng-summary :global(.eng-chevron) { transform: rotate(90deg); }
  .eng-body { display: flex; flex-direction: column; gap: var(--win-gap, 24px); padding-top: var(--win-gap, 24px); }

  .te-preview-name {
    width: 100%;
    padding: var(--sp-4) var(--sp-5);
    font-size: var(--fs-sm);
    font-weight: 600;
    line-height: 1.5;
    word-break: break-all;
    background: var(--color-field);
    border: 1px solid var(--color-border2);
    border-radius: var(--r-ctl);
  }
  .te-preview-name--empty { color: var(--color-subtext2); font-weight: 400; font-style: italic; }
  .te-ext { color: var(--color-subtext2); font-weight: 400; }

  /* Blocs */
  .te-seq,
  .te-pool { display: flex; flex-wrap: wrap; gap: var(--sp-3); width: 100%; }
  .te-seq {
    min-height: 36px;
    padding: var(--sp-4);
    border: 1px dashed var(--color-border2);
    border-radius: var(--r-ctl);
  }
  .te-seq--dragging { cursor: grabbing; user-select: none; }

  .te-tok {
    display: inline-flex;
    align-items: stretch;
    border-radius: var(--r-ctl);
    border: 1px solid var(--color-border2);
    background: var(--color-field);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    transition: opacity calc(0.12s * var(--motion-scale, 1)) var(--ease), border-color calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .te-tok:hover { border-color: var(--color-subtext2); }
  .te-tok--drag { opacity: 0.55; border-color: var(--color-subtext); }
  .te-tok-body,
  .te-tok-toggle {
    display: inline-flex;
    align-items: center;
    gap: var(--sp-3);
    background: transparent;
    border: none;
    color: inherit;
    font-family: inherit;
    font-size: var(--fs-xs);
  }
  .te-tok-body {
    padding: 4px 4px 4px 8px;
    cursor: grab;
    touch-action: none;
    user-select: none;
    color: var(--color-text);
  }
  .te-tok-toggle { padding: 4px 9px 4px 5px; color: var(--color-subtext); }
  .te-tok-toggle:hover { color: var(--color-text); }

  .te-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--color-text); flex-shrink: 0; }
  .te-dot--off { background: var(--color-subtext2); }

  /* Blocs inactifs */
  .te-tok--off { gap: var(--sp-3); align-items: center; padding: 4px 9px; opacity: 0.6; }
  .te-tok--off .te-tok-text { text-decoration: line-through; }
  .te-tok--off:hover { opacity: 1; }

  /* « Texte libre » + champ inline */
  .te-tok--add { gap: var(--sp-3); align-items: center; padding: 4px 9px; border-style: dashed; background: transparent; }
  .te-tok--add:hover { color: var(--color-text); }
  .te-add-inline { display: inline-flex; align-items: stretch; gap: var(--sp-2); }

  .te-empty { margin: 0; align-self: center; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .te-row { display: flex; gap: var(--sp-4); width: 100%; }

  @media (max-width: 640px) {
    .te-row { flex-direction: column; }
  }
</style>
