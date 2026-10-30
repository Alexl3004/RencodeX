<!--
  PisteProps — propriétés de la piste SÉLECTIONNÉE dans PisteTable, sous le tableau (comme le panneau
  « Propriétés » de MKVToolNix GUI) : Langue, Nom et drapeaux. Logique reprise de l'ancienne PisteCard.

  · `track` = la vue à afficher (source en mode « avant », sinon la vue après).
  · Valeurs émises ABSOLUES. Callbacks dédiés : `onLangChange` / `onNameChange` / `onFlagChange`.
  · Le nom est validé à la frappe (message + champ invalide) mais n'est APPLIQUÉ qu'à la validation
    (Entrée / sortie du champ) pour ne pas écrire dans le store à chaque touche ; Échap annule.
  · Défaut et Forcé sont aussi éditables dans le tableau : ils sont repris ici pour ne rien cacher.
  · Lecture seule (`editable` faux ou mode « avant ») : mêmes lignes, sans contrôle.
  · Inspecteur > 520 px (container query « inspector ») : Langue et Nom côte à côte ; Indicateurs pleine largeur dessous.
-->
<script lang="ts">
  import { Badge, Field, Switch } from "#components/base";
  import { LANG_ORDER, langName } from "#lib/stores/naming";
  import {
    KIND_LABEL,
    applicableFlags,
    flagDef,
    flagValue,
    langCode,
    langOptions,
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
    onNameChange: (name: string) => void;
    onFlagChange: (flag: TrackFlag, value: boolean) => void;
  };

  let { track, mode, editable, onLangChange, onNameChange, onFlagChange }: Props = $props();

  const editors = $derived(showEditors(editable, true, mode));
  const flags = $derived(applicableFlags(track.kind));

  // ── Langue ──
  const langs = $derived(langOptions(LANG_ORDER, track.lang));
  let langError = $state("");

  function commitLang(e: Event & { currentTarget: HTMLSelectElement }) {
    const v = validateLang(e.currentTarget.value);
    langError = v.valid ? "" : (v.message ?? "");
    if (v.valid) onLangChange(normalizeLangInput(e.currentTarget.value));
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
  <h3 class="title">Propriétés · piste {track.index}</h3>

  {#if editors}
    <div class="fields">
      <label class="field-label" for={`piste-${track.index}-lang`}>Langue</label>
      <div class="field-ctl">
        <select
          id={`piste-${track.index}-lang`}
          class="ctl-input w-full"
          title={`${langName(track.lang)} (${langCode(track.lang)})`}
          aria-invalid={langError !== "" || undefined}
          value={langCode(track.lang)}
          onchange={commitLang}
        >
          {#each langs as code (code)}
            <option value={code}>{langName(code)} ({code})</option>
          {/each}
        </select>
        {#if langError}<p class="m-0 text-2xs text-danger" role="alert">{langError}</p>{/if}
      </div>

      <label class="field-label" for={`piste-${track.index}-name`}>Nom</label>
      <div class="field-ctl">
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

      {#if flags.length > 0}
        <span class="field-label field-label--full" id={`piste-${track.index}-flags`}>Indicateurs</span>
        <div class="field-ctl field-ctl--full flags" role="group" aria-labelledby={`piste-${track.index}-flags`}>
          {#each flags as flag (flag)}
            {@const def = flagDef(flag)}
            <label class="flex items-center gap-1.5 text-meta" title={def.hint}>
              <Switch label={def.label} checked={flagValue(track, flag)} onchange={(v) => onFlagChange(flag, v)} />
              <span>{def.short}</span>
            </label>
          {/each}
        </div>
      {/if}
    </div>
  {:else}
    <dl class="fields m-0">
      <dt class="field-label">Langue</dt><dd class="field-ctl m-0 text-meta">{track.langLabel} ({langCode(track.lang)})</dd>
      <dt class="field-label">Nom</dt><dd class="field-ctl m-0 truncate text-meta" title={track.title}>{track.title || "Sans titre"}</dd>
      {#if track.delayMs !== 0}
        <dt class="field-label">Décalage</dt><dd class="field-ctl m-0 text-meta">{track.delayMs} ms</dd>
      {/if}
      {#if flags.length > 0}
        <dt class="field-label field-label--full">Indicateurs</dt>
        <dd class="field-ctl field-ctl--full m-0">
          <ul class="m-0 flex list-none flex-wrap gap-1 p-0">
            {#each flags as flag (flag)}
              {@const def = flagDef(flag)}
              <li><Badge tone={flagValue(track, flag) ? "on" : "off"} title={def.hint}>{def.short}</Badge></li>
            {/each}
          </ul>
        </dd>
      {/if}
    </dl>
  {/if}
</section>

<style>
  .props {
    display: flex; flex-direction: column; gap: var(--sp-4);
    padding: var(--sp-4) var(--sp-5) var(--sp-5);
    border-top: 1px solid var(--color-border2, var(--color-border));
  }
  .title { margin: 0; font-size: var(--fs-xs); font-weight: 500; color: var(--color-subtext); }
  /* Libellé à gauche, contrôle à droite (grille de formulaire MKVToolNix). */
  .fields {
    display: grid;
    grid-template-columns: 5rem minmax(0, 1fr);
    align-items: center;
    gap: var(--sp-3) var(--sp-4);
  }
  .field-label { font-size: var(--fs-xs); color: var(--color-subtext); }
  .field-ctl { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .flags { flex-direction: row; flex-wrap: wrap; gap: var(--sp-3) var(--sp-5); }
  /* Inspecteur large : deux paires libellé / contrôle par ligne (Langue | Nom) ; les indicateurs restent sur toute la largeur. */
  @container inspector (min-width: 521px) {
    .fields { grid-template-columns: 5rem minmax(0, 1fr) 3rem minmax(0, 1fr); }
    .field-label--full { grid-column: 1; }
    .field-ctl--full { grid-column: 2 / -1; }
  }
</style>
