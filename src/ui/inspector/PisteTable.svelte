<!--
  PisteTable — liste des pistes d'UN fichier, en tableau compact façon « Pistes, chapitres et balises »
  de MKVToolNix GUI : une ligne par piste, dans l'ordre de la source, colonnes
  Copier · Type · Codec · Langue · Nom · ID · Défaut · Forcé.

  · Copier : case à cocher (audio / sous-titres) = piste dans la sortie, via `onIncludedChange` ;
    la vidéo est toujours incluse (case cochée, grisée).
  · Nom : double-clic (ou F2 sur la ligne) pour renommer sur place ; Entrée valide, Échap annule.
  · Défaut / Forcé : cellules cliquables quand `editable` (audio et sous-titres), valeurs ABSOLUES émises
    via `onFlagChange`. La vidéo n'a pas de drapeau éditable : cellule vide.
  · Ligne sélectionnée (`selected`) : ses propriétés détaillées s'affichent dans PisteProps, sous le tableau.
    Clic ou ↑ / ↓ pour changer de ligne.
  · Mode « diff » : langue / codec modifiés en accent avec l'ancienne barrée ; un changement de nom ajoute
    une sous-ligne « − ancien » (rouge, barré) / « + nouveau » (vert) ; une autre liste les indicateurs ajoutés / retirés. Mode « avant » : état source.
  · Largeur : conteneur (`container-type: inline-size`) — icônes seules à toute largeur, pas de défilement
    horizontal ; seules les colonnes Codec et Nom s'adaptent, et l'ID disparaît sous 400 px.
  Composant de présentation : aucun accès aux stores.
-->
<script lang="ts">
  import { AudioLines, Captions, CircleCheck, CircleSlash, Film, TriangleAlert } from "@lucide/svelte";
  import { Badge } from "$components/base";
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
  } from "$lib/inspector/pisteCardModel";
  import { computeDelta } from "$lib/inspector/trackDelta";
  import { validateName } from "$lib/inspector/tracksValidate";
  import type { TrackView } from "$lib/inspector/tracksModel";

  type Props = {
    tracks: readonly TrackView[];
    mode: PisteCardMode;
    /** Vues « source » par index de flux (modes Avant / Diff). */
    before?: ReadonlyMap<number, TrackView>;
    editable?: boolean;
    /** Index de flux de la ligne sélectionnée (`null` = aucune, ou tableau sans sélection). */
    selected?: number | null;
    onSelect?: (index: number) => void;
    onFlagChange?: (track: TrackView, flag: TrackFlag, value: boolean) => void;
    /** Active / désactive une piste audio ou sous-titre (colonne Copier). */
    onIncludedChange?: (track: TrackView, included: boolean) => void;
    /** Renommage inline (double-clic ou F2 sur le nom). */
    onNameChange?: (track: TrackView, name: string) => void;
    warningsOf?: (track: TrackView) => readonly string[];
    /** Libellé accessible du tableau. */
    label?: string;
  };

  let {
    tracks,
    mode,
    before,
    editable = false,
    selected = null,
    onSelect,
    onFlagChange,
    onIncludedChange,
    onNameChange,
    warningsOf,
    label = "Pistes",
  }: Props = $props();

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
    <span class="c-copy" role="columnheader" title="Piste incluse dans le fichier de sortie">Copier</span>
    <span class="c-type" role="columnheader" title="Type de piste" aria-label="Type">·</span>
    <span class="c-codec" role="columnheader">Codec</span>
    <span class="c-lang" role="columnheader">Langue</span>
    <span class="c-name" role="columnheader">Nom</span>
    <span class="c-id" role="columnheader">ID</span>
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
      <span class={["c-codec", "txt", dCodec && "text-accent"]} role="gridcell" title={displayCodec(v, mode)}>
        {#if dCodec}
          <span class="text-subtext line-through">{fmtDelta(dCodec.from)}</span> {fmtDelta(dCodec.to)}
        {:else}
          {displayCodec(v, mode)}
        {/if}
      </span>

      <!-- Langue -->
      <span class={["c-lang", "txt", dLang && "text-accent"]} role="gridcell" title={v.langLabel}>
        {#if dLang}
          <span class="text-subtext line-through">{langCode(fmtDelta(dLang.from))}</span> {langCode(fmtDelta(dLang.to))}
        {:else}
          {langCode(v.lang)}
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
            class={["txt", dTitle && "text-accent", !v.title && !dTitle && "text-subtext", canRename(t) && "renamable"]}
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

      <!-- ID -->
      <span class="c-id" role="gridcell">{t.index}</span>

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
              {#if on}<CircleCheck size={14} class="text-success" aria-hidden="true" />{:else}<CircleSlash size={14} class="text-danger" aria-hidden="true" />{/if}
            </button>
          {:else}
            <span class={["flag flag--ro", dFlag && "flag--changed"]}>
              {#if on}<CircleCheck size={14} class="text-success" aria-label="Oui" />{:else}<CircleSlash size={14} class="text-danger" aria-label="Non" />{/if}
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
            class={chip.status === "added" ? "text-accent" : chip.status === "removed" ? "text-subtext line-through" : ""}
            title={chip.hint}
          >
            {chip.short}
          </Badge>
        {/each}
      </div>
    {/if}
  {:else}
    <p class="m-0 py-4 text-center text-meta text-subtext">Aucune piste ne correspond au filtre.</p>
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
    --cols: 40px 24px minmax(48px, 0.9fr) 34px minmax(0, 1.5fr) 22px 44px 44px;
  }
  /* Grille commune à l'en-tête et aux lignes ; adaptée à la largeur du conteneur en bas de fichier. */
  .row {
    display: grid;
    grid-template-columns: var(--cols);
    align-items: center;
    column-gap: var(--sp-3);
    padding: 0 var(--sp-5);
    min-width: 0;
  }
  .head {
    height: 24px;
    color: var(--color-subtext);
    font-weight: 500;
    background: var(--color-panel);
    box-shadow: inset 0 -1px 0 var(--color-border2, var(--color-border));
    position: sticky;
    top: 0;
    z-index: 1;
  }
  .head > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .body {
    min-height: 26px;
    border-bottom: 1px solid color-mix(in srgb, var(--color-border) 45%, transparent);
    outline: none;
  }
  .row--pick { cursor: default; }
  .row--pick:hover { background: color-mix(in srgb, var(--color-text) 5%, transparent); }
  .row--selected,
  .row--selected:hover { background: color-mix(in srgb, var(--color-accent) 14%, transparent); }
  .row--pick:focus-visible { box-shadow: inset 0 0 0 1px var(--color-accent); }
  .row--excluded .txt,
  .row--excluded .c-id { opacity: 0.55; }

  .c-copy, .c-type, .c-flag { display: flex; align-items: center; gap: 4px; min-width: 0; }
  .c-flag { justify-content: flex-start; }
  .c-id { color: var(--color-subtext); font-variant-numeric: tabular-nums; text-align: right; }
  .c-lang { color: var(--color-subtext); }
  .c-name { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }

  .kind--video { color: #6f93d1; }
  .kind--audio { color: var(--color-success); }
  .kind--subtitle { color: #c4a45a; }
  .renamable { cursor: text; }
  .rename { width: 100%; min-width: 0; height: 20px; min-height: 20px; padding: 0 var(--sp-3); font-size: var(--fs-xs); }

  .flag {
    display: inline-flex; align-items: center; gap: 4px;
    padding: 2px; margin: -2px; border: 0; border-radius: 3px;
    background: transparent; color: inherit; font: inherit; cursor: pointer;
  }
  .flag:hover { background: color-mix(in srgb, var(--color-text) 10%, transparent); }
  .flag:focus-visible { outline: 1px solid var(--color-accent); }
  .flag--ro { cursor: default; }
  .flag--ro:hover { background: transparent; }
  .flag--changed { outline: 1px solid color-mix(in srgb, var(--color-accent) 60%, transparent); }

  .chk { margin: 0; width: 14px; height: 14px; accent-color: var(--color-accent); cursor: pointer; }
  .chk:disabled { cursor: default; opacity: 0.6; }
  .chk--changed { outline: 1px solid var(--color-accent); outline-offset: 1px; }

  /* Diff du nom : deux lignes, ancien (rouge, barré) puis nouveau (vert), façon diff de code. */
  .sub--title { flex-direction: column; gap: 2px; }
  .sub--title .old, .sub--title .new {
    display: flex; align-items: center; gap: var(--sp-3); min-width: 0;
    padding: 1px var(--sp-3); border-radius: 3px; border-left: 2px solid transparent;
  }
  .sub--title .sign { width: 8px; text-align: center; font-weight: 600; flex: none; }
  .sub--title .old {
    color: var(--color-danger); text-decoration: line-through;
    background: color-mix(in srgb, var(--color-danger) 14%, transparent); border-left-color: var(--color-danger);
  }
  .sub--title .new {
    color: var(--color-success);
    background: color-mix(in srgb, var(--color-success) 14%, transparent); border-left-color: var(--color-success);
  }
  .sub--title .old .sign { text-decoration: none; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

  .sub { display: flex; flex-wrap: wrap; gap: 4px; padding: 2px var(--sp-5) 4px calc(var(--sp-5) + 70px); }

  @container (max-width: 399px) {
    .tbl { --cols: 40px 24px minmax(44px, 0.9fr) 34px minmax(0, 1.5fr) 44px 44px; }
    .c-id { display: none; }
  }
</style>
