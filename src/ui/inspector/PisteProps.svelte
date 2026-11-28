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
  import { Button, Field, Select, Switch } from "#components/base";
  import { Clock } from "@lucide/svelte";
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

<!-- Maquette L2-05 : « Piste 3 · Sous-titres · ASS », puis des rangées libellé / contrôle (colonne de 96 px) : Langue,
     Région (gardée), Titre, indicateurs deux par ligne, Décalage, et « Caler dans le Studio ». -->
<section class="props" aria-label={`Propriétés de la piste ${track.index} — ${KIND_LABEL[track.kind]}`}>
  <p class="sub">
    Piste {track.index} · {KIND_LABEL[track.kind]} · {track.codec}
    {#if track.edited}<span class="pill" title="Cette piste a des corrections manuelles"> · modifiée</span>{/if}
    {#if !track.included}<span class="pill" title="Cette piste ne sera pas dans le fichier de sortie"> · exclue</span>{/if}
  </p>

  {#if editors}
    <div class="prow">
      <label class="fl" for={`piste-${track.index}-lang`}>Langue</label>
      <div class="pval">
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
    </div>
    {#if showRegion}
      <div class="prow">
        <label class="fl" for={`piste-${track.index}-region`}>Région</label>
        <div class="pval">
          <Select
            id={`piste-${track.index}-region`}
            class="w-full"
            title={track.kind === "subtitle" ? "Variante régionale des sous-titres (ex. français de France ou du Canada). « Auto » garde la région détectée dans la source." : "Variante régionale de la langue (ex. VFF = France, VFQ = Canada). « Auto » garde la région détectée dans la source."}
            value={regionValue}
            onchange={commitRegion}
            options={regionOptions}
          />
        </div>
      </div>
    {/if}
    <div class="prow">
      <label class="fl" for={`piste-${track.index}-name`}>Titre</label>
      <div class="pval">
        <Field
          id={`piste-${track.index}-name`}
          placeholder="Sans titre"
          class="pfield"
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
    <div class="prow"><span class="fl">Langue</span><span class="pval ptext">{langLabelWithRegion(track.langLabel, track.region)} ({langTag(track.lang, track.region)})</span></div>
    <div class="prow"><span class="fl">Titre</span><span class="pval ptext truncate" title={track.title}>{track.title || "Sans titre"}</span></div>
  {/if}

  {#if flags.length > 0}
    <div class="pflags" role="group" aria-label="Indicateurs">
      {#each flags as flag (flag)}
        {@const def = flagDef(flag)}
        {@const on = flagValue(track, flag)}
        <div class="pflag" title={def.hint}>
          <span class="fl">{def.label}</span>
          {#if editors}
            <Switch label={def.label} checked={on} onchange={(v) => onFlagChange(flag, v)} />
          {:else}
            <span class="ptext">{on ? "Oui" : "Non"}</span>
          {/if}
        </div>
      {/each}
    </div>
  {/if}

  {#if (track.kind === "audio" && (onSyncAudio || track.delayMs !== 0)) || (track.kind === "subtitle" && (onSyncSub || track.delayMs !== 0))}
    {@const isSub = track.kind === "subtitle"}
    {@const open = isSub ? onSyncSub : onSyncAudio}
    <div class="prow">
      <span class="fl">Décalage</span>
      <span class="pval pdelay">
        <span class="pdelay-box" class:zero={track.delayMs === 0} title="Réglé en calant la piste dans le Studio">
          {track.delayMs > 0 ? "+ " : track.delayMs < 0 ? "− " : "+ "}{Math.abs(track.delayMs)} ms
        </span>
      </span>
    </div>
    {#if open}
      <div class="pactions">
        <Button
          variant="secondary"
          title={isSub ? "Voir le sous-titre avec la vidéo et régler son décalage" : "Écouter la piste avec la vidéo et régler son décalage"}
          onclick={open}
        ><Clock class="ico" aria-hidden="true" />Caler dans le Studio</Button>
      </div>
    {/if}
  {/if}
</section>

<style>
  .props { display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-5) var(--sp-6) var(--sp-6); }
  .sub { margin: 0 0 var(--sp-2); font-size: var(--fs-xs); color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .prow { display: flex; align-items: center; min-width: 0; }
  .fl { flex: 0 0 6rem; padding-right: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
  .pval { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
  .ptext { font-size: var(--fs-xs); color: var(--color-text); }
  .props :global(.pfield) { font-size: var(--fs-xs); }
  /* Indicateurs deux par ligne : « Par défaut [—] » puis « Forcée [—] » (maquette). */
  .pflags { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-4) 0; }
  .pflag { display: flex; align-items: center; min-width: 0; }
  .pflag:nth-child(2n) .fl { flex-basis: auto; padding-right: var(--sp-5); }
  .pdelay { flex-direction: row; align-items: center; }
  .pdelay-box {
    display: inline-flex; align-items: center; min-width: 96px; height: var(--ctl-h-md); padding: 0 var(--sp-4);
    border-radius: var(--radius-md); background: var(--hover-veil);
    font-size: var(--fs-xs); color: var(--color-text); font-variant-numeric: tabular-nums;
  }
  .pdelay-box.zero { color: var(--color-subtext); }
  .pactions { display: flex; gap: var(--sp-4); margin-top: var(--sp-3); }
</style>
