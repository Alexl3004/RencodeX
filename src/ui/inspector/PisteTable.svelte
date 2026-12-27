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
  · Ordre de sortie (`reorderable`) : poignée ⋮⋮ dans la 1ʳᵉ colonne, glisser-déposer au pointeur avec un trait d'insertion,
    et `Alt+↑` / `Alt+↓` sur la ligne (équivalent clavier). L'ordre ne vaut qu'au sein d'un type (audio, sous-titres) ;
    la vidéo ne bouge pas. Le déplacement est émis par `onMove` / `onStep` ; le parent écrit `audio_order` / `sub_order`.
  · Clic droit : `onContextMenu` (le parent porte le menu et ses actions) ; `renameTrack(index)` ouvre le renommage sur place.
  · Séries : quand plusieurs types sont affichés, un en-tête collant « Vidéo · 1 / Audio · 3 / Sous-titres · 12 » ouvre chaque série
    de pistes de même type (décoratif : chaque ligne annonce déjà son type). L'ordre des pistes n'est pas modifié.
  · Variante « lignes » (`variant="lines"`, fichier seul) : pas d'en-tête de colonnes ; un titre par série (Vidéo, Audio,
    Sous-titres), même s'il n'y a qu'un type ; chaque ligne lit « case · langue en toutes lettres · codec de sortie · nom · Défaut / Forcé ».
    Une piste exclue est atténuée, avec « retirée ». `detail` (snippet) s'affiche sous la ligne sélectionnée : les propriétés
    de la piste s'ouvrent sur place au lieu d'un bloc séparé. Interactions identiques (clic, ↑/↓, F2, poignée, Alt+↑/↓).
  Composant de présentation : aucun accès aux stores.
-->
<script lang="ts">
  import { AudioLines, Captions, Film, Flag, GripVertical, Shapes, Star, TriangleAlert } from "@lucide/svelte";
  import { tick, type Snippet } from "svelte";
  import { Badge, Button } from "#components/base";
  import {
    KIND_LABEL,
    deltaOf,
    displayCodec,
    flagChips,
    flagValue,
    fmtDelta,
    isExcluded,
    kindHeads,
    langCode,
    langLabelWithRegion,
    warningTip,
    type PisteCardMode,
    type TrackFlag,
  } from "#lib/inspector/pisteCardModel";
  import { computeDelta } from "#lib/inspector/trackDelta";
  import { NO_VALUE, type PisteExtraCells } from "#lib/inspector/pisteColumns";
  import { validateName } from "#lib/inspector/tracksValidate";
  import type { TrackView } from "#lib/inspector/tracksModel";
  import { videoCodecName } from "#lib/inspector/summaryText";

  type Props = {
    tracks: readonly TrackView[];
    mode: PisteCardMode;
    /** Vues « source » par index de flux (modes Source / Différences). */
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
    /** Ordre de sortie modifiable (poignée, glisser-déposer, Alt+↑/↓). Faux : filtre actif, mode « avant », lecture seule. */
    reorderable?: boolean;
    /** Glisser-déposer : `from` passe juste avant / après `to` (même type). */
    onMove?: (from: number, to: number, side: "before" | "after") => void;
    /** Alt+↑ (`-1`) / Alt+↓ (`1`) : un cran dans le type de la piste. */
    onStep?: (track: TrackView, delta: -1 | 1) => void;
    /** Clic droit (ou touche Menu) sur une ligne : la ligne est sélectionnée, le parent ouvre son menu. */
    onContextMenu?: (e: MouseEvent, track: TrackView) => void;
    /** Libellé accessible du tableau. */
    label?: string;
    /** Message quand il n'y a aucune ligne (défaut : filtre sans résultat). */
    emptyText?: string;
    /** « table » (colonnes, multi-fichiers) ou « lines » (lignes groupées par type, fichier seul). */
    variant?: "table" | "lines";
    /** Contenu affiché sous la ligne sélectionnée (variante « lignes ») : propriétés de la piste. */
    detail?: Snippet<[TrackView]>;
    /** Complément à droite d'un titre de série (variante « lignes ») : alerte ou action propre à ce type de piste. */
    headAside?: Snippet<[TrackView["kind"]]>;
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
    reorderable = false,
    onMove,
    onStep,
    onContextMenu,
    label = "Pistes",
    emptyText = "Aucune piste ne correspond au filtre.",
    variant = "table",
    detail,
    headAside,
  }: Props = $props();
  const lines = $derived(variant === "lines");

  /** « und » (langue indéterminée) : tiret estompé plutôt qu'un code technique. */
  const isUnd = (lang: string) => langCode(lang) === "und";
  const langText = (lang: string) => (isUnd(lang) ? "—" : langCode(lang));

  /** Vidéo en variante « lignes » : « H.265 · 1080p · depuis H.264 » (résolution : colonne Canaux du modèle). */
  const videoLine = (v: TrackView, res: string | undefined) => {
    const changed = mode !== "before" && v.output.changed;
    return [videoCodecName(changed ? v.output.text : v.codec), res && res !== NO_VALUE ? res : "", changed ? `depuis ${videoCodecName(v.codec)}` : ""].filter(Boolean).join(" · ");
  };

  /** En-têtes de série (Vidéo / Audio / Sous-titres), seulement quand plusieurs types sont affichés. */
  const heads = $derived(lines ? seriesHeads(tracks) : kindHeads(tracks));
  /** Variante « lignes » : chaque série a son titre, même quand un seul type est affiché. */
  function seriesHeads(list: readonly TrackView[]) {
    const out = new Map<number, { kind: TrackView["kind"]; count: number }>();
    let start = -1;
    list.forEach((t, i) => {
      if (i === 0 || list[i - 1].kind !== t.kind) { start = i; out.set(i, { kind: t.kind, count: 1 }); }
      else out.get(start)!.count++;
    });
    return out;
  }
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
  /** Renommage demandé de l'extérieur (menu contextuel du parent). */
  export function renameTrack(index: number) {
    const t = tracks.find((x) => x.index === index);
    if (t) startRename(t);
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

  // ── Ordre de sortie ──
  const canMove = (t: TrackView) => reorderable && t.kind !== "video" && (onMove !== undefined || onStep !== undefined);
  let announce = $state("");
  let drag = $state<{ from: number; over: number | null; side: "before" | "after" } | null>(null);
  let tblEl = $state<HTMLElement | null>(null);

  /** Après un déplacement : rend le focus à la ligne (le nœud a changé de place) et annonce sa nouvelle position. */
  async function settleMoved(index: number, kind: TrackView["kind"], refocus: boolean) {
    await tick();
    const group = tracks.filter((x) => x.kind === kind);
    const pos = group.findIndex((x) => x.index === index) + 1;
    if (pos > 0) announce = `Piste ${index} : position ${pos} sur ${group.length} (${KIND_LABEL[kind]})`;
    if (refocus) tblEl?.querySelector<HTMLElement>(`[data-row="${index}"]`)?.focus();
  }

  function startDrag(e: PointerEvent, t: TrackView) {
    if (!canMove(t) || !onMove || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    onSelect?.(t.index);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { from: t.index, over: null, side: "after" };
  }
  function moveDrag(e: PointerEvent) {
    if (!drag) return;
    const row = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-row]");
    const idx = row ? Number(row.dataset.row) : NaN;
    const from = tracks.find((x) => x.index === drag!.from);
    const target = tracks.find((x) => x.index === idx);
    if (!row || !from || !target || target.kind !== from.kind || idx === drag.from) {
      drag = { ...drag, over: null };
      return;
    }
    const r = row.getBoundingClientRect();
    drag = { from: drag.from, over: idx, side: e.clientY < r.top + r.height / 2 ? "before" : "after" };
  }
  function endDrag(commit: boolean) {
    const d = drag;
    drag = null;
    if (!commit || !d || d.over === null) return;
    const from = tracks.find((x) => x.index === d.from);
    onMove?.(d.from, d.over, d.side);
    if (from) void settleMoved(d.from, from.kind, false);
  }

  function onKey(e: KeyboardEvent, i: number) {
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && e.target === e.currentTarget) {
      const t = tracks[i];
      if (canMove(t) && onStep) {
        e.preventDefault();
        onStep(t, e.key === "ArrowUp" ? -1 : 1);
        void settleMoved(t.index, t.kind, true);
      }
      return;
    }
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
      tblEl?.querySelector<HTMLElement>(`[data-row="${next.index}"]`)?.focus();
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

<div class={["tbl", lines && "tbl--lines"]} role="grid" aria-label={label} aria-rowcount={tracks.length + 1} bind:this={tblEl}>
  <span class="sr-only" role="status" aria-live="polite">{announce}</span>
  {#if !lines}
  <div class="row head" role="row">
    <span class="c-id" role="columnheader" title={reorderable ? "Numéro de la piste (ID) — Alt+↑ / Alt+↓ ou glisser la poignée pour changer l'ordre de sortie" : "Numéro de la piste (ID)"} aria-label="Numéro">#</span>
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
  {/if}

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
    {@const head = heads.get(i)}

    {#if head}
      <!-- En-tête de série : collant sous les titres de colonnes. Décoratif (aria-hidden) : chaque ligne annonce déjà son type. -->
      <div class="grp-row" role="presentation">
        {#if !lines}<Icon class="ico-sm" aria-hidden="true" />{/if}
        <span class="grp-name" aria-hidden="true">{KIND_LABEL[head.kind]}</span>
        <span class="grp-count" aria-hidden="true">{head.count}</span>
        {#if headAside}<span class="grp-aside">{@render headAside(head.kind)}</span>{/if}
      </div>
    {/if}
    <div
      class={[
        "row", "body", t.kind === "video" && "row--video", excluded && "row--excluded", selected === t.index && "row--selected", selectable && "row--pick",
        drag?.from === t.index && "row--dragging",
        drag?.over === t.index && (drag.side === "before" ? "row--drop-before" : "row--drop-after"),
      ]}
      role="row"
      tabindex={selectable ? 0 : undefined}
      aria-selected={selectable ? selected === t.index : undefined}
      data-row={t.index}
      data-track-key={t.index}
      aria-label={`Piste ${t.index} — ${KIND_LABEL[t.kind]}`}
      onclick={() => onSelect?.(t.index)}
      onkeydown={(e) => onKey(e, i)}
      ondblclick={(e) => { if ((e.target as Element).closest("[data-rename-title]")) startRename(t); }}
      oncontextmenu={onContextMenu ? (e) => { e.preventDefault(); onSelect?.(t.index); onContextMenu(e, t); } : undefined}
    >
      <!-- N° de piste : première colonne (comme MKVToolNix), ancre de lecture de la ligne -->
      <span class="c-id" role="gridcell">
        {#if canMove(t) && onMove}
          <!-- Poignée : glisser au pointeur (pas de drag HTML5, intercepté par le dépôt de fichiers de la fenêtre). Le clavier passe par Alt+↑/↓ sur la ligne. -->
          <span
            class="grip"
            role="presentation"
            title="Glisser pour changer l'ordre de sortie"
            onpointerdown={(e) => startDrag(e, t)}
            onpointermove={moveDrag}
            onpointerup={() => endDrag(true)}
            onpointercancel={() => endDrag(false)}
            onclick={(e) => e.stopPropagation()}
          ><GripVertical class="ico-sm" aria-hidden="true" /></span>
        {/if}
        <span class="id-num">{t.index}</span>
      </span>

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
        <Icon class="ico-sm" aria-hidden="true" />
      </span>

      <!-- Codec -->
      <span class={["c-codec", "txt", dCodec && "text-accent-ink"]} role="gridcell" title={lines && t.kind === "video" ? videoLine(v, ex?.channels) : displayCodec(v, mode)}>
        {#if lines && t.kind === "video"}
          {videoLine(v, ex?.channels)}
        {:else if dCodec}
          <span class="text-subtext line-through">{fmtDelta(dCodec.from)}</span> {fmtDelta(dCodec.to)}
        {:else}
          {displayCodec(v, mode)}
        {/if}
      </span>

      <!-- Canaux · Débit : colonnes élargies (inspecteur > 520 px), valeurs de la source -->
      <span class="c-chan x-wide txt" role="gridcell" title={ex?.channels ?? NO_VALUE}>{ex?.channels ?? NO_VALUE}</span>
      <span class="c-rate x-wide txt" role="gridcell" title={ex?.bitrate ?? NO_VALUE}>{ex?.bitrate ?? NO_VALUE}</span>

      <!-- Langue -->
      <!-- Région (VFF / VFQ…) accolée au code façon BCP 47 : « fre-CA ». Seule la région distingue deux pistes de même langue. -->
      <span class={["c-lang", "txt", dLang && "text-accent-ink", !dLang && isUnd(v.lang) && !v.region && "text-subtext2"]} role="gridcell" title={isUnd(v.lang) && !v.region ? "Langue non définie (und)" : langLabelWithRegion(v.langLabel, v.region)}>
        {#if dLang}
          <span class="text-subtext line-through">{langText(fmtDelta(dLang.from))}</span> {langText(fmtDelta(dLang.to))}
        {:else if lines}
          {isUnd(v.lang) ? "Inconnue" : v.langLabel}
        {:else}
          {langText(v.lang)}
        {/if}{#if v.region}{lines && !dLang ? " " : "-"}{v.region}{/if}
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
          <!-- Double-clic pour renommer : géré par la ligne (qui porte aussi F2, l'équivalent clavier). -->
          <span
            class={["txt", dTitle && "text-accent-ink", !v.title && !dTitle && "text-subtext", canRename(t) && "renamable"]}
            title={canRename(t) ? `${v.title || "Sans titre"} — double-clic pour renommer` : v.title}
            data-rename-title
          >
            {#if dTitle}
              {fmtDelta(dTitle.to) || "Sans titre"}
            {:else}
              {v.title || (lines && (excluded || t.kind === "video") ? "" : "—")}
            {/if}
          </span>
          {#if lines && excluded}<span class="off-note">retirée</span>{/if}
          {#if t.warned && mode !== "before"}
            <span class="text-warning shrink-0" role="img" aria-label="Avertissement" title={warningTip(warningsOf?.(t))}>
              <TriangleAlert class="ico-sm" aria-hidden="true" />
            </span>
          {/if}
        {/if}
      </span>

      <!-- Détails : colonne élargie (inspecteur > 680 px) -->
      <span class="c-det x-xwide txt" role="gridcell" title={ex?.detail ?? NO_VALUE}>{ex?.detail ?? NO_VALUE}</span>

      <!-- Défaut / Forcé -->
      {#each ["default", "forced"] as const as flag (flag)}
        {@const on = flagValue(v, flag)}
        {@const inert = on && excluded}
        {@const flagLabel = flag === "default" ? "Piste par défaut" : "Affichage forcé"}
        {@const flagTip = inert ? (flag === "default" ? "Piste exclue : ne sera pas la piste par défaut" : "Piste exclue : ne sera pas forcée") : flagLabel}
        {@const dFlag = diff ? deltaOf(d, flag) : undefined}
        <span class="c-flag" role="gridcell">
          {#if t.kind === "video"}
            <span class="text-subtext" aria-hidden="true"></span>
          {:else if flagsEditable}
            <Button
              variant="bare"
              class="flag {dFlag ? 'flag--changed' : ''}"
              role="switch"
              aria-checked={on}
              aria-label={flagTip}
              title={flagTip}
              onclick={(e) => toggle(e, t, flag)}
              onkeydown={(e) => e.stopPropagation()}
            >
              <span class={["flag-glyph", on && !inert && "flag-glyph--on", inert && "flag-glyph--inert"]} aria-hidden="true">
                {#if flag === "default"}<Star class="ico-sm" />{:else}<Flag class="ico-sm" />{/if}
              </span>
            </Button>
          {:else}
            <span class={["flag flag--ro", dFlag && "flag--changed"]}>
              {#if inert}
                <span class="flag-glyph flag-glyph--inert" title={flagTip} aria-hidden="true">{#if flag === "default"}<Star class="ico-sm" />{:else}<Flag class="ico-sm" />{/if}</span>
                <span class="sr-only">{flagTip}</span>
              {:else if on}
                <span class="flag-glyph flag-glyph--on" aria-hidden="true">{#if flag === "default"}<Star class="ico-sm" />{:else}<Flag class="ico-sm" />{/if}</span>
                <span class="sr-only">Oui</span>
              {:else}<span class="sr-only">Non</span>{/if}
            </span>
          {/if}
        </span>
      {/each}
    </div>

    {#if dTitle}
      <div class="sub sub--title" aria-label="Changement de nom">
        <span class="old" title={fmtDelta(dTitle.from)}><span class="sign" aria-hidden="true">−</span><span class="sr-only">Source : </span><span class="txt">{fmtDelta(dTitle.from) || "Sans titre"}</span></span>
        <span class="new" title={fmtDelta(dTitle.to)}><span class="sign" aria-hidden="true">+</span><span class="sr-only">Sortie : </span><span class="txt">{fmtDelta(dTitle.to) || "Sans titre"}</span></span>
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

    {#if detail && selected === t.index}
      <div class="detail-row">{@render detail(t)}</div>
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
    --cols: 40px 40px 24px minmax(48px, 0.9fr) 48px minmax(0, 1.5fr) 44px 44px;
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
    background: var(--inspector-bg);  /* sous-niveau : le bandeau plein est réservé aux onglets, pour ne pas empiler deux aplats */
    box-shadow: var(--sh-head);
    position: sticky;
    top: 0;
    z-index: 1;
  }
  .head > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* En-tête de série : collé sous les titres de colonnes (26 px) ; la série suivante recouvre la précédente en défilant. */
  .grp-row {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    min-height: 22px;
    padding: 0 var(--sp-5);
    color: var(--color-subtext);
    font-weight: 500;
    background: var(--sub-head-bg);
    border-bottom: 1px solid var(--row-line);
    position: sticky;
    top: 26px;
    z-index: 1;
  }
  .grp-count { font-variant-numeric: tabular-nums; color: var(--color-subtext2); }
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
  .c-id { display: flex; align-items: center; justify-content: flex-end; gap: 2px; color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .grip { display: inline-flex; margin-right: auto; color: var(--color-control-stroke); cursor: grab; touch-action: none; border-radius: 3px; }
  .grip:hover { color: var(--color-subtext); }
  .row--dragging { background: var(--row-hover); }
  .row--dragging .grip { cursor: grabbing; }
  /* Trait d'insertion pendant le glisser (anneau de la ligne cible : bord haut ou bas, couleur d'accent). */
  .row--drop-before { box-shadow: var(--sh-drop-before); }
  .row--drop-after { box-shadow: var(--sh-drop-after); }
  .c-lang, .c-chan, .c-rate, .c-det { color: var(--color-subtext); }
  .c-rate { text-align: right; }
  .c-name { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }

  /* Le type de piste n'est pas une anomalie : icônes neutres (la couleur est réservée aux vrais signaux). */
  .kind--video, .kind--audio, .kind--subtitle { color: var(--color-subtext); }
  .renamable { cursor: text; }
  .rename { width: 100%; min-width: 0; height: 20px; min-height: 20px; padding: 0 var(--sp-3); font-size: var(--fs-xs); }

  /* .flag : bouton (<Button variant="bare">) ou span en lecture seule ; ciblé en :global sous la cellule .c-flag. */
  .c-flag :global(.flag) {
    display: inline-flex; align-items: center; gap: 4px;
    padding: 2px; margin: -2px; border: 0; border-radius: 3px;
    background: transparent; color: inherit; font: inherit;
  }
  .c-flag :global(.flag:hover) { background: color-mix(in srgb, var(--color-text) 10%, transparent); }
  /* Drapeau absent : cellule vide (seuls les ✓ se voient), mais la zone de clic de 14 px reste. */
  /* Bascule icône : étoile = défaut, drapeau = forcé. Éteint : contour pâle (affordance) ; allumé : plein, couleur du texte. */
  .flag-glyph { display: inline-flex; color: var(--color-control-stroke); } /* éteint : contour ≥ 3:1 (jeton des contrôles), sans opacité */
  .flag-glyph--on { color: var(--color-text); }
  .flag-glyph--on :global(svg) { fill: currentColor; }
  :global(.flag:hover) .flag-glyph:not(.flag-glyph--on) { color: var(--color-subtext); }
  /* Appui : l'icône se tasse sous le clic puis revient (120 ms × vitesse) ; « Survol » instantané ou « Aucun » : sans retour animé. */
  .flag-glyph { transition: transform var(--dur-fast) var(--ease); }
  :global(.btn-bare.flag:active) .flag-glyph { transform: scale(0.85); transition-duration: 0s; }
  :global(html:is([data-m-hover="instant"], [data-motion="none"])) .flag-glyph { transition: none; }
  /* Drapeau posé sur une piste exclue : contour éteint barré d'un trait — l'état est gardé mais n'aura pas d'effet. */
  .flag-glyph--inert { position: relative; color: var(--color-subtext); }
  .flag-glyph--inert::after {
    content: ""; position: absolute; left: -1px; right: -1px; top: 50%;
    height: 1px; background: currentColor; transform: rotate(-45deg);
  }
  .c-flag :global(.flag--ro) { cursor: default; }
  .c-flag :global(.flag--ro:hover) { background: transparent; }
  .c-flag :global(.flag--changed) { box-shadow: var(--shadow-mark); }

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

  /* ── Variante « lignes » (fichier seul) ──
     Ordre visuel : poignée · case · langue · codec · nom · Défaut · Forcé (propriété CSS `order`, le DOM ne change pas).
     Sélecteurs à deux classes : ils l'emportent sur les container queries de la variante tableau ci-dessous. */
  /* Fiche média (maquette 5) : rangées de 36 px à filet (poignée · case · langue · codec · nom atténué · étoile ·
     drapeau) ; bandes de série de 32 px sur le plan des barres. */
  .tbl--lines { font-size: var(--fs-sm); }
  .tbl--lines .row { --cols: 12px 14px 78px 88px minmax(0, 1fr) 16px 16px; column-gap: 10px; padding: 0 var(--sp-6) 0 10px; }
  .tbl--lines .body { min-height: 36px; border-bottom: 1px solid var(--row-line); }
  .tbl--lines .chk { width: 14px; height: 14px; accent-color: var(--color-accent-fill); }
  .tbl--lines .c-flag { justify-content: center; }
  .tbl--lines .row--selected, .tbl--lines .row--selected:hover { background-color: var(--row-selected); box-shadow: none; }
  .tbl--lines .row--selected:focus-visible { box-shadow: var(--sh-row-ring); }
  .tbl--lines .c-type, .tbl--lines .x-wide, .tbl--lines .x-xwide, .tbl--lines .id-num { display: none; }
  .tbl--lines .c-id { display: flex; }
  .tbl--lines .c-lang { order: 1; color: var(--color-text); }
  .tbl--lines .c-codec { order: 2; }
  .tbl--lines .c-name { order: 3; color: var(--color-subtext); }
  .tbl--lines .c-name .txt:not(.text-accent-ink) { color: var(--color-subtext); }
  .tbl--lines .c-flag { order: 4; }
  .tbl--lines .row--excluded .c-lang, .tbl--lines .row--excluded .c-codec { color: var(--color-subtext); }
  /* Vidéo : une phrase, sans colonnes ; la langue n'est montrée que si elle est déclarée. */
  .tbl--lines .row--video { display: flex; }
  .tbl--lines .row--video > .c-id { flex: 0 0 12px; }
  .tbl--lines .row--video > .c-copy { flex: 0 0 14px; }
  .tbl--lines .row--video > .c-codec { flex: 0 1 auto; order: 1; }
  .tbl--lines .row--video > .c-lang { flex: none; order: 2; color: var(--color-subtext); }
  .tbl--lines .row--video > .c-lang.text-subtext2, .tbl--lines .row--video > .c-flag { display: none; }
  .tbl--lines .row--video > .c-name { flex: 1 1 0; }
  .c-name .txt:empty { display: none; }
  .off-note { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); }
  .tbl--lines .grp-row {
    position: static; min-height: var(--head-h); padding: 0 var(--sp-6); gap: var(--sp-3);
    background: var(--bar-bg); border-bottom: 1px solid var(--color-border);
    font-size: var(--fs-xs); font-weight: 600; color: var(--color-text);
  }
  .tbl--lines .body + .grp-row { border-top: 1px solid var(--color-border); margin-top: -1px; }
  .tbl--lines .grp-count { font-weight: 400; color: var(--color-subtext); }
  .grp-aside { margin-left: auto; min-width: 0; display: flex; align-items: center; font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Propriétés de la piste ouverte : plan des barres, sous sa ligne teintée (les champs gardent leur contraste). */
  .detail-row { background: var(--bar-bg); border-bottom: 1px solid var(--row-line); }
  .tbl--lines .row--selected:has(+ .detail-row) { border-bottom-color: transparent; }
  .detail-row :global(.props) { border-top: 0; background: transparent; padding: var(--sp-5) var(--sp-6) var(--sp-5) calc(var(--sp-7) + var(--sp-6) + var(--sp-3)); }
  .detail-row :global(.props .fl) { flex-basis: 6.25rem; }

  /* Étroit (< 400 px de tableau) : l'ID disparaît. La grille est posée sur .row (et non .tbl) pour que cette requête,
     sans nom, mesure bien le tableau. */
  @container (max-width: 399px) {
    .row { --cols: 40px 24px minmax(44px, 0.9fr) 48px minmax(0, 1.5fr) 44px 44px; }
    .c-id { display: none; }
  }
  /* Inspecteur > 520 px : Canaux + Débit entre Codec et Langue. */
  @container inspector (min-width: 521px) {
    .x-wide { display: block; }
    .row { --cols: 40px 40px 24px minmax(48px, 0.9fr) 48px 58px 48px minmax(0, 1.5fr) 44px 44px; }
  }
  /* Inspecteur > 680 px : Détails après le nom. */
  @container inspector (min-width: 681px) {
    .x-xwide { display: block; }
    .row { --cols: 40px 40px 24px minmax(48px, 0.9fr) 48px 58px 48px minmax(0, 1.5fr) minmax(0, 0.9fr) 44px 44px; }
  }
</style>
