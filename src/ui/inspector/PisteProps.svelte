<!--
  PisteProps — propriétés de la piste SÉLECTIONNÉE dans PisteTable, sous le tableau (comme le panneau
  « Propriétés » de MKVToolNix GUI) : Langue, Nom et drapeaux. Logique reprise de l'ancienne PisteCard.

  · `track` = la vue à afficher (source en mode « avant », sinon la vue après).
  · Valeurs émises ABSOLUES. Callbacks dédiés : `onLangChange` / `onRegionChange` / `onNameChange` / `onFlagChange`.
  · Région (audio, sous-titres) : « Auto » = région détectée par le backend (`detectedRegion`), sinon FR / CA…
    imposée, ou « Aucune ». Distingue deux pistes de même langue (VFF / VFQ, sous-titres fr / fr-CA).
  · Le nom est validé à la frappe (message + champ invalide) mais n'est APPLIQUÉ qu'à la validation
    (Entrée / sortie du champ) pour ne pas écrire dans le store à chaque touche ; Échap annule.
  · Défaut et Forcé sont aussi éditables dans le tableau : ils sont repris ici pour ne rien cacher.
  · Lecture seule (`editable` faux ou mode « avant ») : mêmes lignes, sans contrôle.
  · Inspecteur > 520 px (container query « inspector ») : Langue et Nom côte à côte ; Indicateurs pleine largeur dessous.
-->
<script lang="ts">
  import { Badge, Button, Field, Select, Switch } from "#components/base";
  import { Captions, Film, Volume2 } from "@lucide/svelte";
  import { LANG_ORDER, langName } from "#lib/stores/naming";
  import {
    KIND_LABEL,
    applicableFlags,
    flagDef,
    flagValue,
    REGION_CHOICES,
    langCode,
    langLabelWithRegion,
    langOptions,
    langTag,
    regionName,
    showEditors,
    type PisteCardMode,
    type TrackFlag,
  } from "#lib/inspector/pisteCardModel";
  import type { TrackView } from "#lib/inspector/tracksModel";
  import { normalizeLangInput, validateLang, validateName } from "#lib/inspector/tracksValidate";

  type Props = {
    track: TrackView;
    mode: PisteCardMode;
    editable: boolean;
    onLangChange: (lang: string) => void;
    /** Région (audio, sous-titres) : `null` = revenir à la région détectée, "" = aucune, sinon "FR", "CA"… (absent = pas de champ). */
    onRegionChange?: (region: string | null) => void;
    /** Région lue dans la source (affichée dans l'option « Auto »). */
    detectedRegion?: string;
    onNameChange: (name: string) => void;
    onFlagChange: (flag: TrackFlag, value: boolean) => void;
    /** Ouvre l'éditeur de calage audio (pistes audio uniquement ; absent = pas de bouton). */
    onSyncAudio?: () => void;
    /** Ouvre l'éditeur de calage d'un sous-titre interne (pistes de sous-titres uniquement ; absent = pas de bouton). */
    onSyncSub?: () => void;
  };

  let { track, mode, editable, onLangChange, onRegionChange, detectedRegion = "", onNameChange, onFlagChange, onSyncAudio, onSyncSub }: Props = $props();

  const editors = $derived(showEditors(editable, true, mode));
  const flags = $derived(applicableFlags(track.kind));

  // ── Langue ──
  const langs = $derived(langOptions(LANG_ORDER, track.lang));
  let langError = $state("");

  function commitLang(value: string) {
    const v = validateLang(value);
    langError = v.valid ? "" : (v.message ?? "");
    if (v.valid) onLangChange(normalizeLangInput(value));
  }

  // ── Région (audio, sous-titres) : "auto" = détectée, "none" = aucune imposée, sinon le code imposé ──
  const AUTO = "auto";
  const NONE = "none";
  const showRegion = $derived(track.kind !== "video" && onRegionChange !== undefined);
  const regionValue = $derived(!track.regionOverridden ? AUTO : track.region === "" ? NONE : track.region);
  const regionOptions = $derived.by(() => {
    const codes: string[] = [...REGION_CHOICES];
    if (track.region && !codes.includes(track.region)) codes.push(track.region);
    return [
      { value: AUTO, label: detectedRegion ? `Auto (${detectedRegion})` : "Auto (aucune)" },
      { value: NONE, label: "Aucune" },
      ...codes.map((c) => ({ value: c, label: `${regionName(c)} (${c})` })),
    ];
  });

  function commitRegion(value: string) {
    if (value === regionValue) return;
    onRegionChange?.(value === AUTO ? null : value === NONE ? "" : value);
  }

  // ── Nom : `null` = pas de saisie en cours (on affiche le titre de la piste) ──
  let draft = $state<string | null>(null);
  const nameValue = $derived(draft ?? track.title);
  const nameCheck = $derived(validateName(nameValue));

  function commitName() {
    if (draft === null) return;
    const v = draft;
    draft = null;
    if (!validateName(v).valid || v === track.title) return;
    onNameChange(v);
  }

  function onNameKey(e: KeyboardEvent) {
    if (e.key === "Enter") commitName();
    else if (e.key === "Escape") draft = null;
  }

  // Changer de piste abandonne la saisie et l'erreur en cours.
  let lastIndex = -1;
  $effect(() => {
    const i = track.index;
    if (i === lastIndex) return;
    lastIndex = i;
    draft = null;
    langError = "";
  });
</script>

<section class="props" aria-label={`Propriétés de la piste ${track.index} — ${KIND_LABEL[track.kind]}`}>
  <header class="head">
    <span class="ico" data-kind={track.kind} aria-hidden="true">
      {#if track.kind === "audio"}<Volume2 class="ico-sm" />{:else if track.kind === "subtitle"}<Captions class="ico-sm" />{:else}<Film class="ico-sm" />{/if}
    </span>
    <div class="head-txt">
      <h3 class="title">Piste {track.index} · {KIND_LABEL[track.kind]}</h3>
      <p class="sub">{langLabelWithRegion(track.langLabel, track.region)} ({langTag(track.lang, track.region)}) · {track.codec}{track.title ? ` · ${track.title}` : ""}</p>
    </div>
    <ul class="pills">
      {#if track.edited}<li><Badge tone="on" title="Cette piste a des corrections manuelles">Modifiée</Badge></li>{/if}
      {#if !track.included}<li><Badge tone="off" title="Cette piste ne sera pas dans le fichier de sortie">Exclue</Badge></li>{/if}
    </ul>
  </header>

  <div class="block">
    <h4 class="bt section-title">Identité</h4>
    {#if editors}
      <div class="grid2">
        <div class="f">
          <label class="fl" for={`piste-${track.index}-lang`}>Langue</label>
          <Select
            id={`piste-${track.index}-lang`}
            class="w-full"
            title={`${langName(track.lang)} (${langCode(track.lang)})`}
            invalid={langError !== ""}
            value={langCode(track.lang)}
            onchange={commitLang}
            options={langs.map((code) => ({ value: code, label: `${langName(code)} (${code})` }))}
          />
          {#if langError}<p class="m-0 text-2xs text-danger" role="alert">{langError}</p>{/if}
        </div>
        {#if showRegion}
          <div class="f">
            <label class="fl" for={`piste-${track.index}-region`}>Région</label>
            <Select
              id={`piste-${track.index}-region`}
              class="w-full"
              title={track.kind === "subtitle" ? "Variante régionale des sous-titres (ex. français de France ou du Canada). « Auto » garde la région détectée dans la source." : "Variante régionale de la langue (ex. VFF = France, VFQ = Canada). « Auto » garde la région détectée dans la source."}
              value={regionValue}
              onchange={commitRegion}
              options={regionOptions}
            />
          </div>
        {/if}
        <div class={["f", showRegion && "f--full"]}>
          <label class="fl" for={`piste-${track.index}-name`}>Nom</label>
          <Field
            id={`piste-${track.index}-name`}
            placeholder="Sans titre"
            invalid={!nameCheck.valid}
            value={nameValue}
            oninput={(e) => (draft = e.currentTarget.value)}
            onblur={commitName}
            onkeydown={onNameKey}
          />
          {#if !nameCheck.valid}<p class="m-0 text-2xs text-danger" role="alert">{nameCheck.message}</p>{/if}
        </div>
      </div>
    {:else}
      <dl class="ro m-0">
        <div><dt class="fl">Langue</dt><dd class="m-0">{langLabelWithRegion(track.langLabel, track.region)} ({langTag(track.lang, track.region)})</dd></div>
        <div><dt class="fl">Nom</dt><dd class="m-0 truncate" title={track.title}>{track.title || "Sans titre"}</dd></div>
      </dl>
    {/if}
  </div>

  {#if (track.kind === "audio" && (onSyncAudio || track.delayMs !== 0)) || (track.kind === "subtitle" && (onSyncSub || track.delayMs !== 0))}
    {@const isSub = track.kind === "subtitle"}
    {@const open = isSub ? onSyncSub : onSyncAudio}
    <div class="block">
      <h4 class="bt section-title">Synchronisation</h4>
      <div class="sync">
        <div class="sync-val">
          <span class="fl">{isSub ? "Décalage du sous-titre" : "Décalage audio"}</span>
          <span class="big" class:zero={track.delayMs === 0}>
            {track.delayMs === 0 ? "Aucun" : `${track.delayMs > 0 ? "+" : "−"}${Math.abs(track.delayMs)} ms`}
          </span>
        </div>
        {#if open}
          <Button
            size="sm"
            variant="secondary"
            title={isSub ? "Voir le sous-titre avec la vidéo et régler son décalage" : "Écouter la piste avec la vidéo et régler son décalage"}
            onclick={open}
          >{isSub ? "Caler le sous-titre…" : "Caler l'audio…"}</Button>
        {/if}
      </div>
    </div>
  {/if}

  {#if flags.length > 0}
    <div class="block">
      <h4 class="bt section-title" id={`piste-${track.index}-flags`}>Indicateurs</h4>
      <div class="tiles" role="group" aria-labelledby={`piste-${track.index}-flags`}>
        {#each flags as flag (flag)}
          {@const def = flagDef(flag)}
          {@const on = flagValue(track, flag)}
          {#if editors}
            <label class="tile" class:on title={def.hint}>
              <span class="tile-txt"><span class="tile-name">{def.label}</span></span>
              <Switch label={def.label} checked={on} onchange={(v) => onFlagChange(flag, v)} />
            </label>
          {:else}
            <div class="tile" class:on title={def.hint}>
              <span class="tile-txt"><span class="tile-name">{def.label}</span></span>
              <Badge tone={on ? "on" : "off"}>{on ? "Oui" : "Non"}</Badge>
            </div>
          {/if}
        {/each}
      </div>
    </div>
  {/if}
</section>

<style>
  .props {
    display: flex; flex-direction: column; gap: var(--sp-3);
    padding: var(--sp-3) var(--sp-5) var(--sp-3);
    border-top: 1px solid var(--color-border2, var(--color-border));
  }
  .head { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .ico {
    flex: none; display: grid; place-items: center; width: 1.5rem; height: 1.5rem;
    border-radius: var(--r-ctl); background: var(--color-layer-2); color: var(--color-subtext);
    border: 1px solid var(--color-border);
  }
  .ico[data-kind="audio"] { color: var(--color-accent); }
  .head-txt { min-width: 0; flex: 1; }
  .title { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .sub { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pills { display: flex; gap: var(--sp-1); margin: 0; padding: 0; list-style: none; }

  .block { display: flex; flex-direction: column; gap: var(--sp-2); }
  .bt {
    padding-bottom: 2px; border-bottom: 1px solid var(--row-line, var(--color-border));
  }
  .fl { font-size: var(--fs-xs); color: var(--color-subtext); }
  .grid2 { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-2) var(--sp-4); }
  .f { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .ro { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-3); font-size: var(--fs-sm); color: var(--color-text); }

  .sync {
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-2);
    padding: var(--sp-2) var(--sp-3); border: 1px solid var(--color-border); border-radius: var(--r-ctl); background: var(--color-layer-2);
  }
  .sync-val { display: flex; align-items: baseline; gap: var(--sp-2); }
  .big { font-size: var(--fs-md, 1rem); font-weight: 600; font-variant-numeric: tabular-nums; color: var(--color-accent); }
  .big.zero { color: var(--color-subtext2); font-weight: 500; }

  .tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-1) var(--sp-2); }
  .tile {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-3);
    padding: var(--sp-1) var(--sp-2); border: 1px solid var(--color-border); border-radius: var(--r-ctl);
    background: transparent;
  }
  label.tile:hover { background: var(--color-layer-2); }
  .tile.on { border-color: var(--color-accent); background: var(--color-layer-2); }
  .tile-txt { display: flex; flex-direction: column; min-width: 0; }
  .tile-name { font-size: var(--fs-sm); color: var(--color-text); }

  /* Inspecteur large : Langue | Nom côte à côte (les indicateurs sont déjà 2 par ligne). */
  @container inspector (min-width: 521px) {
    .grid2, .ro { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
    /* Audio : Langue | Région sur la 1ʳᵉ ligne, Nom pleine largeur dessous. */
    .f--full { grid-column: 1 / -1; }
  }
</style>
