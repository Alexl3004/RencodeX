<script lang="ts">
  import { tick, untrack } from "svelte";
  import { GripVertical, X, RotateCcw, Plus } from "@lucide/svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import {
    buildOutputNameFromTemplate,
    computeVideoCodecTag,
    findUnknownVariables,
    MEDIA_KIND_LABELS,
    TEMPLATE_VARIABLES,
    DEFAULT_TEMPLATES,
    DEFAULT_TAG_ORDER,
  } from "$lib/stores/naming";
  import type {
    CleanedName,
    MediaKind,
    NamingOptions,
    TagId,
  } from "$lib/stores/types";

  const KINDS: MediaKind[] = ["movie", "series", "anime"];

  // ── Exemples d'aperçu (un par type de média) ───────────────────────────────

  const MOCKS: Record<MediaKind, { cleaned: CleanedName; audioTag: string; tag: string }> = {
    movie: {
      cleaned: {
        title: "Inception", year: "2010", season_episode: "", edition: "IMAX",
        resolution: "1080P", source: "BluRay", hdr: "HDR10", provider: "AMZN",
        audio_tags: "", suggested: "",
      },
      tag: "MULTI",
      audioTag: "AAC",
    },
    series: {
      cleaned: {
        title: "Severance", year: "", season_episode: "S02E03", edition: "",
        resolution: "2160P", source: "WEB-DL", hdr: "DV", provider: "ATVP",
        audio_tags: "", suggested: "",
      },
      tag: "MULTI",
      audioTag: "EAC3",
    },
    anime: {
      cleaned: {
        title: "Jujutsu Kaisen", year: "", season_episode: "S03E01", edition: "",
        resolution: "1080P", source: "BluRay", hdr: "", provider: "NF",
        audio_tags: "", suggested: "",
      },
      tag: "VOSTFR",
      audioTag: "AAC",
    },
  };

  // ── Blocs : un bloc = un « mot » du template (séparé par des espaces) ──────
  // `{title}`, `({year})`, `[{team}]` ou un texte libre comme `-`.

  type Tok = { id: number; text: string };
  let uid = 0;

  const parse = (tpl: string): Tok[] =>
    tpl.split(/\s+/).filter(Boolean).map((text) => ({ id: ++uid, text }));
  const serialize = (t: Tok[]) => t.map((x) => x.text).join(" ");
  const varsOf = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  const isPureVar = (text: string) => /^\{\w+\}$/.test(text);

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

  /** Réinsère la variable à sa place « naturelle » (ordre par défaut des tags). */
  function activateVar(id: TagId) {
    const rankOf = (t: Tok) => {
      const v = varsOf(t.text)[0];
      return v ? DEFAULT_TAG_ORDER.indexOf(v as TagId) : -1;
    };
    const mine = DEFAULT_TAG_ORDER.indexOf(id);
    let at = tokens.findIndex((t) => rankOf(t) > mine);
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
    codecFormat:     computeVideoCodecTag([], encoder.videoMode, encoder.codecFormat) as NamingOptions["codecFormat"],
    sourceCase:      encoder.sourceCase,
    yearFormat:      encoder.yearFormat,
    webSourceFormat: encoder.webSourceFormat,
    tagSeparator:    encoder.tagSeparator,
    providerCase:    encoder.providerCase,
    keepJapaneseVer: encoder.keepJapaneseVer,
    videoMode:       encoder.videoMode,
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
    );
  });
</script>

<section class="te">
  <header class="te-head">
    <div>
      <h2 class="te-title">Template de nommage</h2>
      <p class="te-sub">
        Glissez les blocs pour changer l'ordre, cliquez sur le point pour en désactiver un.
        La casse et le séparateur de l'onglet Format s'appliquent toujours.
      </p>
    </div>

    <label class="te-switch">
      <input
        type="checkbox"
        checked={encoder.useTemplate}
        onchange={(e) => encoder.setUseTemplate(e.currentTarget.checked)}
      />
      <span class="te-switch-track" aria-hidden="true"></span>
      <span class="te-switch-label">{encoder.useTemplate ? "Activé" : "Désactivé"}</span>
    </label>
  </header>

  <p class="te-note">
    {#if encoder.useTemplate}
      Template actif : ce réglage remplace l'ordre et l'activation des tags de l'onglet Tags.
    {:else}
      Template désactivé : les noms suivent l'onglet Tags. Activez le switch ci-dessus pour l'appliquer.
    {/if}
  </p>

  <div class="te-tabs" role="tablist" aria-label="Type de média">
    {#each KINDS as kind}
      <button
        type="button"
        role="tab"
        class="te-tab"
        class:te-tab--active={activeKind === kind}
        aria-selected={activeKind === kind}
        onclick={() => selectKind(kind)}
      >
        {MEDIA_KIND_LABELS[kind]}
      </button>
    {/each}
  </div>

  <!-- Aperçu -->
  <div class="te-preview">
    <div class="te-label">Aperçu · {MEDIA_KIND_LABELS[activeKind]}</div>
    <div class="te-preview-name" class:te-preview-name--empty={!preview}>
      {preview || "Nom vide"}<span class="te-ext">.mkv</span>
    </div>
  </div>

  <!-- Blocs actifs (glisser pour réordonner) -->
  <div class="te-field">
    <div class="te-label" id="te-seq-label">
      Blocs actifs · glisser, ou ← → sur un bloc sélectionné
    </div>
    <div
      class="te-seq"
      class:te-seq--dragging={dragIdx !== null}
      role="list"
      aria-labelledby="te-seq-label"
      bind:this={seqEl}
    >
      {#each tokens as t, i (t.id)}
        {@const pure = isPureVar(t.text)}
        <div
          class="te-tok"
          class:te-tok--drag={dragIdx === i}
          role="listitem"
          data-tok={i}
        >
          <button
            type="button"
            class="te-tok-body"
            title={pure
              ? (TEMPLATE_VARIABLES.find((v) => v.token === t.text)?.label ?? t.text)
              : t.text}
            aria-label="{t.text} : glisser ou utiliser les flèches gauche et droite pour déplacer"
            onpointerdown={(e) => startDrag(e, i)}
            onkeydown={(e) => onTokKey(e, i)}
          >
            <GripVertical class="w-3 h-3" />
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
              <X class="w-3 h-3" />
            {/if}
          </button>
        </div>
      {/each}
      {#if tokens.length === 0}
        <p class="te-empty">Template vide : activez un tag ci-dessous.</p>
      {/if}
    </div>
  </div>

  <!-- Tags disponibles + texte libre : une seule zone d'ajout -->
  <div class="te-field">
    <div class="te-label" id="te-pool-label">Ajouter · cliquer sur un tag, ou un texte libre à droite</div>
    <div class="te-pool" role="group" aria-labelledby="te-pool-label">
      {#each inactiveVars as v (v.id)}
        <button
          type="button"
          class="te-tok te-tok--off"
          title={v.label}
          onclick={() => activateVar(v.id)}
        >
          <span class="te-dot te-dot--off"></span>
          <span class="te-tok-text">{v.token}</span>
        </button>
      {/each}

      {#if addingBlock}
        <span class="te-add-inline">
          <input
            class="te-add-input"
            type="text"
            placeholder="ex : - ou [team]"
            spellcheck="false"
            autocomplete="off"
            bind:this={newBlockEl}
            bind:value={newBlock}
            onkeydown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); addBlocks(); }
              if (e.key === "Escape") { e.preventDefault(); addingBlock = false; newBlock = ""; }
            }}
            onblur={() => { if (!newBlock.trim()) addingBlock = false; }}
          />
          <button type="button" class="te-tok" onclick={addBlocks} disabled={!newBlock.trim()} aria-label="Ajouter ce bloc">
            <Plus class="w-3 h-3" />
          </button>
        </span>
      {:else}
        <button type="button" class="te-tok te-tok--add" onclick={openAddBlock}>
          <Plus class="w-3 h-3" />
          <span class="te-tok-text">Texte libre</span>
        </button>
      {/if}
    </div>
  </div>

  <!-- Aide rapide : essentiel seulement, l'édition texte est repliée ci-dessous -->
  <ul class="te-help">
    <li>Une variable vide disparaît avec les <code>()</code> / <code>[]</code> qui l'entourent.</li>
    <li>« Film » = pas de saison/épisode ; « Anime » = 1ʳᵉ piste audio japonaise.</li>
  </ul>

  <!-- Mode avancé : repliable, pour l'édition texte directe (rarement nécessaire) -->
  <details class="te-advanced">
    <summary class="te-label">Éditer en texte brut (avancé)</summary>
    <div class="te-field te-advanced-body">
      <div class="te-row">
        <input
          id="te-input"
          class="te-input"
          type="text"
          spellcheck="false"
          autocomplete="off"
          value={draft}
          oninput={onRawInput}
        />
        <button
          type="button"
          class="te-btn"
          onclick={resetKind}
          disabled={isDefault}
          title="Rétablir le template par défaut"
        >
          <RotateCcw class="w-3.5 h-3.5" />
          Réinitialiser
        </button>
      </div>

      {#if unknownVars.length > 0}
        <p class="te-warn" role="alert">
          Variable{unknownVars.length > 1 ? "s" : ""} inconnue{unknownVars.length > 1 ? "s" : ""} :
          {#each unknownVars as v, i}
            <code>{`{${v}}`}</code>{i < unknownVars.length - 1 ? ", " : ""}
          {/each}
          : le texte sera conservé tel quel dans le nom.
        </p>
      {/if}

      <p class="te-sub" style="margin-top: 8px;">
        <code>{"{year}"}</code> suit le réglage « Année » ; <code>{"({year})"}</code> force les parenthèses.
        Les caractères <code>{'< > : " / \\ | ? *'}</code> sont retirés automatiquement.
      </p>
    </div>
  </details>
</section>

<style>
  .te {
    display: flex;
    flex-direction: column;
    gap: 20px;
    padding: 28px 24px;
    color: var(--color-text);
  }

  .te-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    padding-bottom: 20px;
    border-bottom: 1px solid var(--color-border);
  }
  .te-title {
    font-size: var(--fs-lg);
    font-weight: 600;
    letter-spacing: -0.02em;
    margin: 0 0 6px;
  }
  .te-sub {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    line-height: 1.6;
    max-width: 420px;
    margin: 0;
  }

  /* Interrupteur */
  .te-switch {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
    cursor: pointer;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .te-switch input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }
  .te-switch-track {
    position: relative;
    width: 28px;
    height: 16px;
    border-radius: 8px;
    background: var(--color-border);
    transition: background calc(0.12s * var(--motion-scale, 1));
  }
  .te-switch-track::after {
    content: "";
    position: absolute;
    top: 2px;
    left: 2px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--color-surface);
    transition: transform calc(0.12s * var(--motion-scale, 1));
  }
  .te-switch input:checked + .te-switch-track {
    background: var(--color-accent);
  }
  .te-switch input:checked + .te-switch-track::after {
    transform: translateX(12px);
  }
  .te-switch input:focus-visible + .te-switch-track {
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }

  .te-note {
    margin: 0;
    padding: 8px 10px;
    font-size: var(--fs-xs);
    line-height: 1.5;
    color: var(--color-subtext);
    border-left: 2px solid var(--color-border);
    background: color-mix(in srgb, var(--color-accent) 4%, transparent);
  }

  /* Onglets */
  .te-tabs {
    display: flex;
    gap: 2px;
    border-bottom: 1px solid var(--color-border);
    margin-bottom: -4px;
  }
  .te-tab {
    padding: 8px 14px;
    background: transparent;
    border: none;
    border-bottom: 2px solid transparent;
    margin-bottom: -1px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    cursor: pointer;
    transition: color calc(0.12s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1));
  }
  .te-tab:hover {
    color: var(--color-text);
  }
  .te-tab--active {
    color: var(--color-text);
    border-bottom-color: var(--color-accent);
  }

  .te-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
    margin-bottom: 8px;
  }
  .te-field {
    display: flex;
    flex-direction: column;
  }

  /* Aperçu */
  .te-preview {
    padding: 18px 20px;
    border-radius: var(--radius-sm);
    background: var(--color-panel);
    border: 1px solid var(--color-border);
  }
  .te-preview .te-label {
    margin-bottom: 8px;
  }
  .te-preview-name {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    font-weight: 600;
    line-height: 1.5;
    word-break: break-all;
  }
  .te-preview-name--empty {
    color: var(--color-subtext2);
    font-weight: 400;
    font-style: italic;
  }
  .te-ext {
    color: var(--color-subtext2);
    font-weight: 400;
  }

  /* Blocs */
  .te-seq,
  .te-pool {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .te-seq {
    min-height: 36px;
    padding: 8px;
    border: 1px dashed var(--color-border);
    border-radius: var(--radius-sm);
  }
  .te-seq--dragging {
    cursor: grabbing;
    user-select: none;
  }

  .te-tok {
    display: inline-flex;
    align-items: stretch;
    border-radius: var(--radius-full);
    border: 1px solid var(--color-border);
    background: var(--color-panel);
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    transition: opacity calc(0.15s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1));
  }
  .te-tok:hover {
    border-color: color-mix(in srgb, var(--color-accent) 50%, var(--color-border));
  }
  .te-tok--drag {
    opacity: 0.55;
    border-color: var(--color-accent);
  }
  .te-tok-body,
  .te-tok-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: transparent;
    border: none;
    color: inherit;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    cursor: pointer;
  }
  .te-tok-body {
    padding: 4px 4px 4px 8px;
    cursor: grab;
    touch-action: none;
    user-select: none;
    color: var(--color-text);
    border-radius: var(--radius-full) 0 0 var(--radius-full);
  }
  .te-tok-toggle {
    padding: 4px 9px 4px 5px;
    color: var(--color-subtext);
    border-radius: 0 var(--radius-full) var(--radius-full) 0;
  }
  .te-tok-toggle:hover {
    color: var(--color-text);
  }
  .te-tok-body:focus-visible,
  .te-tok-toggle:focus-visible,
  .te-tok--off:focus-visible,
  .te-tab:focus-visible,
  .te-btn:focus-visible,
  .te-input:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }

  .te-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--color-accent);
    flex-shrink: 0;
  }
  .te-dot--off {
    background: var(--color-subtext2);
  }

  /* Blocs inactifs : même rendu que les tags désactivés de l'onglet Aperçu */
  .te-tok--off {
    gap: 5px;
    align-items: center;
    padding: 4px 9px;
    font-family: var(--font-mono), monospace;
    opacity: 0.55;
    cursor: pointer;
  }
  .te-tok--off .te-tok-text {
    text-decoration: line-through;
  }
  .te-tok--off:hover {
    opacity: 1;
  }

  /* Chip "Texte libre" + champ inline */
  .te-tok--add {
    color: var(--color-subtext);
    border-style: dashed;
    background: transparent;
  }
  .te-tok--add:hover {
    color: var(--color-text);
    border-color: var(--color-accent);
  }
  .te-add-inline {
    display: inline-flex;
    align-items: stretch;
    gap: 4px;
  }
  .te-add-input {
    width: 110px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    padding: 4px 8px;
    border-radius: var(--radius-full);
    background: var(--color-surface);
    border: 1px solid var(--color-accent);
    color: var(--color-text);
  }
  .te-add-inline .te-tok {
    padding: 0 8px;
    cursor: pointer;
  }

  /* Mode avancé (repliable) */
  .te-advanced {
    border-top: 1px solid var(--color-border);
    padding-top: 12px;
  }
  .te-advanced summary {
    cursor: pointer;
    user-select: none;
  }
  .te-advanced summary:hover {
    color: var(--color-text);
  }
  .te-advanced-body {
    margin-top: 12px;
  }

  .te-empty {
    margin: 0;
    align-self: center;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
  }

  /* Champs */
  .te-row {
    display: flex;
    gap: 8px;
  }
  .te-input {
    flex: 1 1 0;
    min-width: 0;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    padding: 10px 12px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    color: var(--color-text);
    box-sizing: border-box;
    transition: border-color calc(0.15s * var(--motion-scale, 1));
  }
  .te-input:focus {
    border-color: var(--color-accent);
  }
  .te-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0 12px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    background: transparent;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    cursor: pointer;
    white-space: nowrap;
  }
  .te-btn:hover:not(:disabled) {
    color: var(--color-text);
    border-color: var(--color-accent);
  }
  .te-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .te-warn {
    margin: 8px 0 0;
    font-size: var(--fs-xs);
    line-height: 1.5;
    color: var(--color-danger);
  }
  .te-warn code {
    font-family: var(--font-mono), monospace;
    font-weight: 600;
  }

  .te-help {
    margin: 0;
    padding-left: 16px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: var(--fs-xs);
    line-height: 1.6;
    color: var(--color-subtext);
  }
  .te-help code {
    font-family: var(--font-mono), monospace;
    color: var(--color-text);
  }

  @media (max-width: 640px) {
    .te-head,
    .te-row {
      flex-direction: column;
    }
    .te-btn {
      padding: 8px 12px;
      justify-content: center;
    }
  }
</style>