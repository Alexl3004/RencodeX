<!--
  PisteTable — liste des pistes d'UN fichier, en tableau compact façon « Pistes, chapitres et balises »
  de MKVToolNix GUI : une ligne par piste, dans l'ordre de la source, colonnes
  N° · Copier · Type · Codec · Langue · Nom · Défaut · Forcé.

  · Copier : case à cocher (audio / sous-titres) = piste dans la sortie, via `onIncludedChange` ;
    la vidéo est toujours incluse (case cochée, grisée).
  · Nom : double-clic (ou F2 sur la ligne) pour renommer sur place ; Entrée valide, Échap annule.
  · Défaut / Forcé : cellules cliquables quand `editable` (audio et sous-titres), valeurs ABSOLUES émises
    via `onFlagChange`. La vidéo n'a pas de drapeau éditable : cellule vide.
  · Ligne sélectionnée (`selected`) : ses propriétés détaillées s'affichent dans PisteProps, sous le tableau.
    Clic ou ↑ / ↓ pour changer de ligne.
  · Mode « diff » : langue / codec modifiés en accent avec l'ancienne barrée ; un changement de nom ajoute
    une sous-ligne « − ancien » (barré) / « + nouveau » ; une autre liste les indicateurs ajoutés / retirés. Mode « avant » : état source.
  · Largeur : pas de défilement horizontal ; seules les colonnes Codec et Nom s'adaptent, et le N° disparaît sous 400 px.
    Container query « inspector » (largeur de l'INSPECTEUR, voir InspectorPanel) : au-delà de 520 px, colonnes
    Canaux (vidéo : résolution) et Débit après le codec ; au-delà de 680 px, colonne Détails après le nom
    (fréquence / profil, profondeur / profil). Valeurs : `extras` (pisteColumns.ts), sans toucher à `TrackView`.
    En dessous : affichage compact d'origine.
  Composant de présentation : aucun accès aux stores.
-->
<script lang="ts">
  import { AudioLines, Captions, Film, Flag, Shapes, Star, TriangleAlert } from "@lucide/svelte";
  import { Badge } from "#components/base";
  import {
    KIND_LABEL,
    deltaOf,
    displayCodec,
    flagChips,
    flagValue,
    fmtDelta,
    isExcluded,
    langCode,
    warningTip,
    type PisteCardMode,
    type TrackFlag,
  } from "#lib/inspector/pisteCardModel";
  import { computeDelta } from "#lib/inspector/trackDelta";
  import { NO_VALUE, type PisteExtraCells } from "#lib/inspector/pisteColumns";
  import { validateName } from "#lib/inspector/tracksValidate";
  import type { TrackView } from "#lib/inspector/tracksModel";

  type Props = {
    tracks: readonly TrackView[];
    mode: PisteCardMode;
    /** Vues « source » par index de flux (modes Avant / Diff). */
    before?: ReadonlyMap<number, TrackView>;
    editable?: boolean;
    /** Index de flux de la ligne sélectionnée (`null` = aucune, ou tableau sans sélection). */
    selected?: number | null;
    onSelect?: (index: number) => void;
    /** Valeurs des colonnes élargies (Canaux, Débit, Détails) par index de flux ; absentes : « — ». */
    extras?: ReadonlyMap<number, PisteExtraCells>;
    onFlagChange?: (track: TrackView, flag: TrackFlag, value: boolean) => void;
    /** Active / désactive une piste audio ou sous-titre (colonne Copier). */
    onIncludedChange?: (track: TrackView, included: boolean) => void;
    /** Renommage inline (double-clic ou F2 sur le nom). */
    onNameChange?: (track: TrackView, name: string) => void;
    warningsOf?: (track: TrackView) => readonly string[];
    /** Libellé accessible du tableau. */
    label?: string;
    /** Message quand il n'y a aucune ligne (défaut : filtre sans résultat). */
    emptyText?: string;
  };

  let {
    tracks,
    mode,
    before,
    editable = false,
    selected = null,
    onSelect,
    extras,
    onFlagChange,
    onIncludedChange,
    onNameChange,
    warningsOf,
    label = "Pistes",
    emptyText = "Aucune piste ne correspond au filtre.",
  }: Props = $props();

  /** « und » (langue indéterminée) : tiret estompé plutôt qu'un code technique. */
  const isUnd = (lang: string) => langCode(lang) === "und";
  const langText = (lang: string) => (isUnd(lang) ? "—" : langCode(lang));

  const diff = $derived(mode === "diff");
  const selectable = $derived(onSelect !== undefined);
  const KIND_ICON = { video: Film, audio: AudioLines, subtitle: Captions } as const;

  /** Piste affichée pour une ligne : « avant » = source, sinon la vue après. */
  const shown = (t: TrackView): TrackView => (mode === "before" ? (before?.get(t.index) ?? t) : t);
  const deltaFor = (t: TrackView) => {
    const b = before?.get(t.index);
    return diff && b ? computeDelta(b, t) : undefined;
  };

  // ── Renommage inline : `editing` = index de flux de la piste en cours de saisie ──
  let editing = $state<number | null>(null);
  let draft = $state("");
  const draftCheck = $derived(validateName(draft));
  const canRename = (t: TrackView) => editable && mode !== "before" && onNameChange !== undefined && t !== undefined;

  function startRename(t: TrackView) {
    if (!canRename(t)) return;
    onSelect?.(t.index);
    draft = t.title;
    editing = t.index;
  }
  function commitRename(t: TrackView) {
    if (editing !== t.index) return;
    if (!draftCheck.valid) return; // reste en saisie, le champ est marqué invalide
    editing = null;
    if (draft !== t.title) onNameChange?.(t, draft);
  }
  function cancelRename() {
    editing = null;
  }
  /** Donne le focus au champ dès son apparition et sélectionne le texte. */
  function focusSelect(node: HTMLInputElement) {
    node.focus();
    node.select();
  }
  function onRenameKey(e: KeyboardEvent, t: TrackView) {
    e.stopPropagation(); // ni flèches de navigation ni Espace de la ligne
    if (e.key === "Enter") commitRename(t);
    else if (e.key === "Escape") cancelRename();
  }

  function onKey(e: KeyboardEvent, i: number) {
    if (e.key === "F2" && e.target === e.currentTarget) {
      e.preventDefault();
      startRename(tracks[i]);
      return;
    }
    if (!selectable) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const next = tracks[i + (e.key === "ArrowDown" ? 1 : -1)];
      if (!next) return;
      e.preventDefault();
      onSelect?.(next.index);
      // Le focus suit la sélection (la ligne suivante existe déjà dans le DOM).
      (e.currentTarget as HTMLElement).parentElement
        ?.querySelector<HTMLElement>(`[data-row="${next.index}"]`)
        ?.focus();
    } else if (e.key === "Enter" || e.key === " ") {
      if (e.target !== e.currentTarget) return; // laisse les boutons des cellules agir
      e.preventDefault();
      onSelect?.(tracks[i].index);
    }
  }

  function toggle(e: Event, t: TrackView, flag: TrackFlag) {
    e.stopPropagation();
    onFlagChange?.(t, flag, !flagValue(t, flag));
  }
</script>

<div class="tbl" role="grid" aria-label={label} aria-rowcount={tracks.length + 1}>
  <div class="row head" role="row">
    <span class="c-id" role="columnheader" title="Numéro de la piste (ID)" aria-label="Numéro">#</span>
    <span class="c-copy" role="columnheader" title="Piste incluse dans le fichier de sortie">Copier</span>
    <span class="c-type" role="columnheader" title="Type de piste (vidéo, audio, sous-titres)" aria-label="Type"><Shapes class="ico-sm" aria-hidden="true" /></span>
    <span class="c-codec" role="columnheader">Codec</span>
    <span class="c-chan x-wide" role="columnheader" title="Canaux audio · résolution vidéo">Canaux</span>
    <span class="c-rate x-wide" role="columnheader" title="Débit de la piste dans la source">Débit</span>
    <span class="c-lang" role="columnheader" title="Langue" aria-label="Langue">Lang.</span>
    <span class="c-name" role="columnheader">Nom</span>
    <span class="c-det x-xwide" role="columnheader" title="Fréquence d'échantillonnage, profondeur de bits, profil">Détails</span>
    <span class="c-flag" role="columnheader" title="Piste par défaut">Défaut</span>
    <span class="c-flag" role="columnheader" title="Affichage forcé">Forcé</span>
  </div>

  {#each tracks as t, i (t.index)}
    {@const v = shown(t)}
    {@const d = deltaFor(t)}
    {@const dLang = diff ? deltaOf(d, "lang") : undefined}
    {@const dTitle = diff ? deltaOf(d, "title") : undefined}
    {@const dCodec = diff ? deltaOf(d, "codec") : undefined}
    {@const dIncluded = diff ? deltaOf(d, "included") : undefined}
    {@const excluded = isExcluded(v)}
    {@const ex = extras?.get(t.index)}
    {@const Icon = KIND_ICON[t.kind]}
    {@const chips = diff ? flagChips(t, mode, d).filter((c) => c.flag !== "default" && c.flag !== "forced") : []}
    {@const flagsEditable = editable && mode !== "before" && t.kind !== "video"}
    {@const includeEditable = flagsEditable && onIncludedChange !== undefined}

    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div
      class={["row", "body", excluded && "row--excluded", selected === t.index && "row--selected", selectable && "row--pick"]}
      role="row"
      tabindex={selectable ? 0 : undefined}
      aria-selected={selectable ? selected === t.index : undefined}
      data-row={t.index}
      data-track-key={t.index}
      aria-label={`Piste ${t.index} — ${KIND_LABEL[t.kind]}`}
      onclick={() => onSelect?.(t.index)}
      onkeydown={(e) => onKey(e, i)}
    >
      <!-- N° de piste : première colonne (comme MKVToolNix), ancre de lecture de la ligne -->
      <span class="c-id" role="gridcell">{t.index}</span>

      <!-- Copier : case à cocher = piste dans la sortie (audio / sous-titres ; la vidéo est toujours incluse) -->
      <span class="c-copy" role="gridcell">
        <input
          type="checkbox"
          class={["chk", dIncluded && "chk--changed"]}
          checked={!excluded}
          disabled={!includeEditable}
          aria-label={`Copier la piste ${t.index}`}
          title={t.kind === "video"
            ? "La vidéo est toujours incluse"
            : excluded
              ? "Piste exclue — cocher pour l'inclure"
              : "Piste incluse — décocher pour l'exclure"}
          onclick={(e) => e.stopPropagation()}
          onkeydown={(e) => e.stopPropagation()}
          onchange={(e) => onIncludedChange?.(t, e.currentTarget.checked)}
        />
      </span>

      <!-- Type : vraie icône Lucide, teintée par type -->
      <span class={["c-type", `kind--${t.kind}`]} role="gridcell" title={KIND_LABEL[t.kind]}>
        <Icon size={14} aria-hidden="true" />
      </span>

      <!-- Codec -->
      <span class={["c-codec", "txt", dCodec && "text-accent-ink"]} role="gridcell" title={displayCodec(v, mode)}>
        {#if dCodec}
          <span class="text-subtext line-through">{fmtDelta(dCodec.from)}</span> {fmtDelta(dCodec.to)}
        {:else}
          {displayCodec(v, mode)}
        {/if}
      </span>

      <!-- Canaux · Débit : colonnes élargies (inspecteur > 520 px), valeurs de la source -->
      <span class="c-chan x-wide txt" role="gridcell" title={ex?.channels ?? NO_VALUE}>{ex?.channels ?? NO_VALUE}</span>
      <span class="c-rate x-wide txt" role="gridcell" title={ex?.bitrate ?? NO_VALUE}>{ex?.bitrate ?? NO_VALUE}</span>

      <!-- Langue -->
      <span class={["c-lang", "txt", dLang && "text-accent-ink", !dLang && isUnd(v.lang) && "text-subtext2"]} role="gridcell" title={isUnd(v.lang) ? "Langue non définie (und)" : v.langLabel}>
        {#if dLang}
          <span class="text-subtext line-through">{langText(fmtDelta(dLang.from))}</span> {langText(fmtDelta(dLang.to))}
        {:else}
          {langText(v.lang)}
        {/if}
      </span>

      <!-- Nom (+ avertissement) : double-clic ou F2 pour renommer -->
      <span class="c-name" role="gridcell">
        {#if editing === t.index}
          <input
            class="ctl-input ctl-input--sm rename"
            type="text"
            placeholder="Sans titre"
            aria-label={`Nom de la piste ${t.index}`}
            aria-invalid={!draftCheck.valid || undefined}
            title={draftCheck.valid ? "Entrée : valider · Échap : annuler" : draftCheck.message}
            bind:value={draft}
            use:focusSelect
            onclick={(e) => e.stopPropagation()}
            ondblclick={(e) => e.stopPropagation()}
            onkeydown={(e) => onRenameKey(e, t)}
            onblur={() => (draftCheck.valid ? commitRename(t) : cancelRename())}
          />
        {:else}
          <!-- svelte-ignore a11y_no_static_element_interactions -- F2 sur la ligne = équivalent clavier -->
          <span
            class={["txt", dTitle && "text-accent-ink", !v.title && !dTitle && "text-subtext", canRename(t) && "renamable"]}
            title={canRename(t) ? `${v.title || "Sans titre"} — double-clic pour renommer` : v.title}
            ondblclick={() => startRename(t)}
          >
            {#if dTitle}
              {fmtDelta(dTitle.to) || "Sans titre"}
            {:else}
              {v.title || "—"}
            {/if}
          </span>
          {#if t.warned && mode !== "before"}
            <span class="text-warning shrink-0" role="img" aria-label="Avertissement" title={warningTip(warningsOf?.(t))}>
              <TriangleAlert size={14} aria-hidden="true" />
            </span>
          {/if}
        {/if}
      </span>

      <!-- Détails : colonne élargie (inspecteur > 680 px) -->
      <span class="c-det x-xwide txt" role="gridcell" title={ex?.detail ?? NO_VALUE}>{ex?.detail ?? NO_VALUE}</span>

      <!-- Défaut / Forcé -->
      {#each ["default", "forced"] as const as flag (flag)}
        {@const on = flagValue(v, flag)}
        {@const dFlag = diff ? deltaOf(d, flag) : undefined}
        <span class="c-flag" role="gridcell">
          {#if t.kind === "video"}
            <span class="text-subtext" aria-hidden="true"></span>
          {:else if flagsEditable}
            <button
              type="button"
              class={["flag", dFlag && "flag--changed"]}
              role="switch"
              aria-checked={on}
              aria-label={flag === "default" ? "Piste par défaut" : "Affichage forcé"}
              title={flag === "default" ? "Piste par défaut" : "Affichage forcé"}
              onclick={(e) => toggle(e, t, flag)}
              onkeydown={(e) => e.stopPropagation()}
            >
              <span class={["flag-glyph", on && "flag-glyph--on"]} aria-hidden="true">
                {#if flag === "default"}<Star size={14} />{:else}<Flag size={14} />{/if}
              </span>
            </button>
          {:else}
            <span class={["flag flag--ro", dFlag && "flag--changed"]}>
              {#if on}
                <span class="flag-glyph flag-glyph--on" aria-hidden="true">{#if flag === "default"}<Star size={14} />{:else}<Flag size={14} />{/if}</span>
                <span class="sr-only">Oui</span>
              {:else}<span class="sr-only">Non</span>{/if}
            </span>
          {/if}
        </span>
      {/each}
    </div>

    {#if dTitle}
      <div class="sub sub--title" aria-label="Changement de nom">
        <span class="old" title={fmtDelta(dTitle.from)}><span class="sign" aria-hidden="true">−</span><span class="sr-only">Avant : </span><span class="txt">{fmtDelta(dTitle.from) || "Sans titre"}</span></span>
        <span class="new" title={fmtDelta(dTitle.to)}><span class="sign" aria-hidden="true">+</span><span class="sr-only">Après : </span><span class="txt">{fmtDelta(dTitle.to) || "Sans titre"}</span></span>
      </div>
    {/if}

    {#if chips.length > 0}
      <div class="sub">
        {#each chips as chip (chip.flag)}
          <Badge
            tone={chip.status === "removed" ? "off" : "on"}
            class={chip.status === "added" ? "text-accent-ink" : chip.status === "removed" ? "text-subtext line-through" : ""}
            title={chip.hint}
          >
            {chip.short}
          </Badge>
        {/each}
      </div>
    {/if}
  {:else}
    <p class="m-0 py-4 text-center text-meta text-subtext">{emptyText}</p>
  {/each}
</div>

<style>
  .tbl {
    container-type: inline-size;
    overflow-x: hidden; /* jamais de défilement horizontal : les colonnes de texte rétrécissent, les icônes restent */
    min-width: 0;
    display: flex;
    flex-direction: column;
    font-size: var(--fs-xs);
  }
  /* Colonnes élargies : masquées d'office (compact = affichage d'origine), révélées par les container queries ci-dessous. */
  .x-wide, .x-xwide { display: none; }
  /* Grille commune à l'en-tête et aux lignes ; adaptée à la largeur du conteneur en bas de fichier. */
  .row {
    display: grid;
    --cols: 24px 40px 24px minmax(48px, 0.9fr) 34px minmax(0, 1.5fr) 44px 44px;
    grid-template-columns: var(--cols);
    align-items: center;
    column-gap: var(--sp-3);
    padding: 0 var(--sp-5);
    min-width: 0;
  }
  .head {
    height: 26px;
    color: var(--color-subtext);
    font-weight: 500;
    background: var(--color-layer-0);  /* sous-niveau : le bandeau plein est réservé aux onglets, pour ne pas empiler deux aplats */
    box-shadow: var(--sh-head);
    position: sticky;
    top: 0;
    z-index: 1;
  }
  .head > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .body {
    min-height: 26px;
    border-bottom: 1px solid var(--row-line);
    outline: none; /* ligne focalisable (role=row) : son focus est l'inset 1 px de .row--pick:focus-visible */
  }
  .row--pick { cursor: default; }
  .row--pick:hover { background: var(--row-hover); }
  .row--selected,
  .row--selected:hover { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .row--pick:focus-visible,
  .row--selected:focus-visible { box-shadow: var(--sh-row-ring); }
  /* Piste exclue : texte grisé par la COULEUR (pas d'opacité : le contraste reste ≥ 4,5:1 sur tous les thèmes). */
  .row--excluded .txt,
  .row--excluded .c-id { color: var(--color-subtext); }

  .c-copy, .c-type, .c-flag { display: flex; align-items: center; gap: 4px; min-width: 0; }
  .c-flag { justify-content: flex-start; }
  .c-id { color: var(--color-subtext); font-variant-numeric: tabular-nums; text-align: right; }
  .c-lang, .c-chan, .c-rate, .c-det { color: var(--color-subtext); }
  .c-rate { text-align: right; }
  .c-name { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }

  /* Le type de piste n'est pas une anomalie : icônes neutres (la couleur est réservée aux vrais signaux). */
  .kind--video, .kind--audio, .kind--subtitle { color: var(--color-subtext); }
  .renamable { cursor: text; }
  .rename { width: 100%; min-width: 0; height: 20px; min-height: 20px; padding: 0 var(--sp-3); font-size: var(--fs-xs); }

  .flag {
    display: inline-flex; align-items: center; gap: 4px;
    padding: 2px; margin: -2px; border: 0; border-radius: 3px;
    background: transparent; color: inherit; font: inherit;
  }
  .flag:hover { background: color-mix(in srgb, var(--color-text) 10%, transparent); }
  /* Drapeau absent : cellule vide (seuls les ✓ se voient), mais la zone de clic de 14 px reste. */
  /* Bascule icône : étoile = défaut, drapeau = forcé. Éteint : contour pâle (affordance) ; allumé : plein, couleur du texte. */
  .flag-glyph { display: inline-flex; color: var(--color-control-stroke); } /* éteint : contour ≥ 3:1 (jeton des contrôles), sans opacité */
  .flag-glyph--on { color: var(--color-text); }
  .flag-glyph--on :global(svg) { fill: currentColor; }
  .flag:hover .flag-glyph:not(.flag-glyph--on) { color: var(--color-subtext); }
  .flag--ro { cursor: default; }
  .flag--ro:hover { background: transparent; }
  .flag--changed { box-shadow: var(--shadow-mark); }

  .chk { margin: 0; width: 14px; height: 14px; accent-color: var(--color-accent); }
  .chk:disabled { cursor: default; opacity: 0.6; }
  .chk--changed { box-shadow: var(--shadow-mark); }

  /* Diff du nom : deux lignes, ancien (barré, grisé) puis nouveau (texte plein), signes − / +. Aucune teinte sémantique. */
  .sub--title { flex-direction: column; gap: 2px; }
  .sub--title .old, .sub--title .new {
    display: flex; align-items: center; gap: var(--sp-3); min-width: 0;
    padding: 1px var(--sp-3);
  }
  .sub--title .sign { width: 8px; text-align: center; font-weight: 600; flex: none; }
  .sub--title .old { color: var(--color-subtext); text-decoration: line-through; }
  .sub--title .new { color: var(--color-text); }
  .sub--title .old .sign { text-decoration: none; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

  .sub { display: flex; flex-wrap: wrap; gap: 4px; padding: 2px var(--sp-5) 4px calc(var(--sp-5) + 70px); }

  /* Étroit (< 400 px de tableau) : l'ID disparaît. La grille est posée sur .row (et non .tbl) pour que cette requête,
     sans nom, mesure bien le tableau. */
  @container (max-width: 399px) {
    .row { --cols: 40px 24px minmax(44px, 0.9fr) 34px minmax(0, 1.5fr) 44px 44px; }
    .c-id { display: none; }
  }
  /* Inspecteur > 520 px : Canaux + Débit entre Codec et Langue. */
  @container inspector (min-width: 521px) {
    .x-wide { display: block; }
    .row { --cols: 24px 40px 24px minmax(48px, 0.9fr) 48px 58px 34px minmax(0, 1.5fr) 44px 44px; }
  }
  /* Inspecteur > 680 px : Détails après le nom. */
  @container inspector (min-width: 681px) {
    .x-xwide { display: block; }
    .row { --cols: 24px 40px 24px minmax(48px, 0.9fr) 48px 58px 34px minmax(0, 1.5fr) minmax(0, 0.9fr) 44px 44px; }
  }
</style>
