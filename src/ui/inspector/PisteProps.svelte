<!--
  PisteProps — réglages d'UNE piste, ouverts depuis sa ligne (TrackLines) : langue, titre, par défaut, forcée, décalage ; les
  plus rares (région, langue originale, commentaire, accessibilité) sont sous « Plus de réglages », avec le détail de la source.

  · `track` = la vue à afficher (source en mode « avant », sinon la vue après).
  · Valeurs émises ABSOLUES. Callbacks dédiés : `onLangChange` / `onRegionChange` / `onNameChange` / `onFlagChange`.
  · Région (audio, sous-titres) : « Auto » = région détectée par le backend (`detectedRegion`), sinon FR / CA…
    imposée, ou « Aucune ». Distingue deux pistes de même langue (VFF / VFQ, sous-titres fr / fr-CA).
  · Le nom est validé à la frappe (message + champ invalide) mais n'est APPLIQUÉ qu'à la validation
    (Entrée / sortie du champ) pour ne pas écrire dans le store à chaque touche ; Échap annule.
  · Plusieurs fichiers (`shared`) : langue et titre seulement, appliqués à tous ; les drapeaux sont sur la ligne.
  · Lecture seule (`editable` faux ou mode « avant ») : mêmes lignes, sans contrôle.
-->
<script module lang="ts">
  /** « Plus de réglages » : reste comme on l'a laissé d'une piste à l'autre. */
  let more = $state(false);
</script>

<script lang="ts">
  import { Button, Field, Select } from "#components/base";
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
  import { NO_VALUE, type PisteExtraCells } from "#lib/inspector/pisteColumns";
  import { shortDelay } from "#lib/inspector/syncEntries";
  import { codecName, roleLabel } from "#lib/inspector/trackLinesModel";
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
    /** Ouvre le calage de la piste sur la vidéo (absent = pas de bouton). */
    onSync?: () => void;
    /** Nombre de fichiers réglés ensemble (absent = un seul). */
    shared?: number;
    /** Réglés ensemble, mais pas pareils pour l'instant : ne pas montrer une valeur comme commune. */
    langDiffers?: boolean;
    titleDiffers?: boolean;
    /** Débit et détails de la source. */
    extra?: PisteExtraCells;
  };

  let { track, mode, editable, onLangChange, onRegionChange, detectedRegion = "", onNameChange, onFlagChange, onSync, shared, langDiffers = false, titleDiffers = false, extra }: Props = $props();

  const editors = $derived(showEditors(editable, true, mode));
  const flags = $derived(applicableFlags(track.kind));
  const mainFlags = $derived(flags.filter((f) => f === "default" || (f === "forced" && track.kind === "subtitle")));
  const rareFlags = $derived(flags.filter((f) => !mainFlags.includes(f)));
  /** « Piste 3 : FLAC, 48 kHz, 912 kb/s ». */
  const sourceText = $derived(`Piste ${track.index} : ${[codecName(track.kind, track.codec), ...[extra?.detail, extra?.bitrate].filter((x) => x && x !== NO_VALUE)].join(", ")}`);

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

{#snippet flagRow(flag: TrackFlag)}
  {@const label = roleLabel(track.kind, flag)}
  {#if editors}
    <label class="pflag" title={flagDef(flag).hint}>
      <input type="checkbox" class="pchk" checked={flagValue(track, flag)} onchange={(e) => onFlagChange(flag, e.currentTarget.checked)} />{label}
    </label>
  {:else}
    <div class="prow"><span class="fl">{label}</span><span class="ptext">{flagValue(track, flag) ? "Oui" : "Non"}</span></div>
  {/if}
{/snippet}

<section class="props" aria-label={`Réglages de la piste ${track.index} (${KIND_LABEL[track.kind]})`}>
  {#if editors}
    <div class="prow">
      <label class="fl" for={`piste-${track.index}-lang`}>Langue</label>
      <div class="pval">
        <Select
          id={`piste-${track.index}-lang`}
          class="w-full"
          title={langDiffers ? undefined : `${langName(track.lang)} (${langCode(track.lang)})`}
          invalid={langError !== ""}
          value={langDiffers ? "" : langCode(track.lang)}
          placeholder="Différente selon les fichiers"
          onchange={commitLang}
          options={langs.map((code) => ({ value: code, label: `${langName(code)} (${code})` }))}
        />
        {#if langError}<p class="m-0 text-2xs text-danger" role="alert">{langError}</p>{/if}
      </div>
    </div>
    <div class="prow">
      <label class="fl" for={`piste-${track.index}-name`}>Titre</label>
      <div class="pval">
        <Field
          id={`piste-${track.index}-name`}
          placeholder={titleDiffers ? "Différent selon les fichiers" : "Sans titre"}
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

  {#if shared}
    <p class="psource">Appliqué aux {shared} fichiers. Le décalage et l'ordre des pistes se règlent fichier par fichier.</p>
  {:else}
  {#each mainFlags as flag (flag)}{@render flagRow(flag)}{/each}

  {#if track.kind !== "video"}
    <div class="prow">
      <span class="fl">Décalage</span>
      <span class="ptext pdelay">{track.delayMs ? shortDelay(track.delayMs) : "Aucun"}</span>
      {#if onSync}<Button size="sm" variant="secondary" title="Régler le décalage sur la vidéo, dans le Studio" onclick={onSync}>Caler…</Button>{/if}
    </div>
  {/if}

  {#if more}
    {#if showRegion && editors}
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
    {#each rareFlags as flag (flag)}{@render flagRow(flag)}{/each}
    <p class="psource">{sourceText}</p>
  {/if}
  <Button size="sm" variant="ghost" class="pmore" aria-expanded={more} onclick={() => (more = !more)}>{more ? "Moins de réglages" : "Plus de réglages"}</Button>
  {/if}
</section>

<style>
  .props { display: flex; flex-direction: column; gap: var(--sp-4); padding: var(--sp-5) var(--sp-6) var(--sp-6); }
  .prow { display: flex; align-items: center; min-width: 0; }
  .fl { flex: 0 0 6rem; padding-right: var(--sp-4); font-size: var(--fs-xs); color: var(--color-text); }
  .pval { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
  .ptext { font-size: var(--fs-xs); color: var(--color-text); }
  .props :global(.pfield) { font-size: var(--fs-xs); }
  .pflag { display: flex; align-items: center; align-self: flex-start; gap: var(--sp-4); min-height: 20px; font-size: var(--fs-xs); color: var(--color-text); }
  .pchk { width: 16px; height: 16px; margin: 0; accent-color: var(--color-accent-fill); }
  .pdelay { padding-right: var(--sp-5); font-variant-numeric: tabular-nums; }
  .psource { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .props :global(.btn.pmore) { font-weight: 400; align-self: flex-start; margin-left: calc(-1 * var(--sp-4)); }
</style>
