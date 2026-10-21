<!--
  PisteCard — UNE piste, à plat, façon MKVToolNix : l'en-tête (type · codec · langue · #id · avertissement)
  et les propriétés (Langue, Nom, drapeaux) sont TOUJOURS visibles, sans repli. Tient à 360 px.

  · `track` = la vue À AFFICHER. Le parent passe la vue « avant » en mode `before`, la vue « après »
    en `after` et `diff` ; en `diff` il fournit aussi `delta` (= computeDelta(avant, après)).
  · Les valeurs émises sont ABSOLUES (jamais « bascule »). Chaque modification appelle son callback
    dédié (`onLangChange` / `onNameChange` / `onFlagChange`) ; `onChange(patch)` reçoit en plus le
    patch équivalent pour le titre et les drapeaux (pas pour la langue, voir pisteCardModel.ts).
    Le parent peut câbler l'un OU l'autre : appliquer les deux serait sans effet (valeurs absolues).
  · Le titre est validé à la frappe (message + champ invalide) mais n'est APPLIQUÉ qu'à la validation
    (Entrée / sortie du champ) pour ne pas écrire dans le store à chaque touche ; Échap annule.
-->
<script lang="ts">
  import { TriangleAlert } from "@lucide/svelte";

  import { Badge, Field, Switch } from "$components/base";
  import { LANG_ORDER, langName } from "$lib/stores/naming";
  import type { TrackFlag } from "$lib/inspector/pisteCardModel";
  import {
    KIND_LABEL,
    KIND_LETTER,
    applicableFlags,
    deltaOf,
    displayCodec,
    flagChips,
    flagDef,
    flagValue,
    fmtDelta,
    isExcluded,
    langCode,
    langOptions,
    showEditors,
    warningTip,
    type PisteCardMode,
    type TrackEditPatch,
  } from "$lib/inspector/pisteCardModel";
  import type { TrackDelta } from "$lib/inspector/trackDelta";
  import type { TrackView } from "$lib/inspector/tracksModel";
  import { normalizeLangInput, validateLang, validateName } from "$lib/inspector/tracksValidate";

  type Props = {
    track: TrackView;
    mode: PisteCardMode;
    delta?: TrackDelta[];
    editable: boolean;
    onChange: (patch: TrackEditPatch) => void;
    onLangChange: (lang: string) => void;
    onNameChange: (name: string) => void;
    onFlagChange: (flag: TrackFlag, value: boolean) => void;
    /** Messages d'avertissement de CETTE piste (`TrackModel.warnings`, filtrés sur son index). */
    warnings?: readonly string[];
  };

  let { track, mode, delta, editable, onChange, onLangChange, onNameChange, onFlagChange, warnings }: Props =
    $props();

  const diff = $derived(mode === "diff");
  const dLang = $derived(diff ? deltaOf(delta, "lang") : undefined);
  const dTitle = $derived(diff ? deltaOf(delta, "title") : undefined);
  const dCodec = $derived(diff ? deltaOf(delta, "codec") : undefined);
  const dIncluded = $derived(diff ? deltaOf(delta, "included") : undefined);

  const chips = $derived(flagChips(track, mode, delta));
  const excluded = $derived(isExcluded(track));
  const editors = $derived(showEditors(editable, true, mode));
  const editableFlags = $derived(applicableFlags(track.kind));

  // ── Langue ──
  const langs = $derived(langOptions(LANG_ORDER, track.lang));
  let langError = $state("");

  function commitLang(e: Event & { currentTarget: HTMLSelectElement }) {
    const v = validateLang(e.currentTarget.value);
    langError = v.valid ? "" : (v.message ?? "");
    if (v.valid) onLangChange(normalizeLangInput(e.currentTarget.value));
  }

  // ── Titre : `null` = pas de saisie en cours (on affiche le titre de la piste) ──
  let draft = $state<string | null>(null);
  const nameValue = $derived(draft ?? track.title);
  const nameCheck = $derived(validateName(nameValue));

  function commitName() {
    if (draft === null) return;
    const v = draft;
    draft = null;
    if (!validateName(v).valid || v === track.title) return;
    onNameChange(v);
    onChange({ title: v });
  }

  function onNameKey(e: KeyboardEvent) {
    if (e.key === "Enter") commitName();
    else if (e.key === "Escape") draft = null;
  }

  // ── Drapeaux ──
  function setFlag(flag: TrackFlag, value: boolean) {
    onFlagChange(flag, value);
    onChange({ flags: { [flag]: value } });
  }

  const chipClass = (status: "on" | "added" | "removed") =>
    status === "added" ? "text-accent" : status === "removed" ? "text-subtext line-through" : "";
</script>

<section
  class={["piste", excluded && "piste--excluded"]}
  data-track-key={track.index}
  aria-label={`Piste ${track.index} — ${KIND_LABEL[track.kind]}`}
>
  <!-- En-tête : type · codec · langue · ID · état -->
  <div class="piste-head">
    <Badge tone="muted" title={KIND_LABEL[track.kind]}>{KIND_LETTER[track.kind]}</Badge>

    <span class={["truncate text-body", dCodec ? "text-accent" : diff ? "text-subtext" : ""]}>
      {#if dCodec}
        <span class="text-subtext line-through">{fmtDelta(dCodec.from)}</span> {fmtDelta(dCodec.to)}
      {:else}
        {displayCodec(track, mode)}
      {/if}
    </span>

    <span class={["shrink-0 text-meta", dLang ? "text-accent" : "text-subtext"]}>
      {#if dLang}
        <span class="line-through">{langCode(fmtDelta(dLang.from))}</span> {langCode(fmtDelta(dLang.to))}
      {:else}
        {langCode(track.lang)}
      {/if}
    </span>

    <span class="shrink-0 text-meta text-subtext">#{track.index}</span>

    <span class="ml-auto flex shrink-0 items-center gap-1.5">
      {#if excluded || dIncluded}
        <Badge tone={dIncluded ? "on" : "off"} pill>{excluded ? "Exclue" : "Incluse"}</Badge>
      {/if}
      {#if track.warned}
        <span class="text-warning" role="img" aria-label="Avertissement" title={warningTip(warnings)}>
          <TriangleAlert size={14} aria-hidden="true" />
        </span>
      {/if}
    </span>
  </div>

  <!-- Diff : titre modifié, avec l'ancien barré -->
  {#if dTitle}
    <p class="piste-diff truncate text-meta text-accent" title={`${fmtDelta(dTitle.from)} → ${fmtDelta(dTitle.to)}`}>
      {#if fmtDelta(dTitle.from) !== ""}<span class="text-subtext line-through">{fmtDelta(dTitle.from)}</span> {/if}{fmtDelta(dTitle.to) || "Sans titre"}
    </p>
  {/if}

  <!-- Diff : drapeaux ajoutés / retirés -->
  {#if diff && chips.length > 0}
    <ul class="piste-diff m-0 flex list-none flex-wrap gap-1 p-0">
      {#each chips as chip (chip.flag)}
        <li>
          <Badge tone={chip.status === "removed" ? "off" : "on"} class={chipClass(chip.status)} title={chip.hint}>
            {chip.short}
          </Badge>
        </li>
      {/each}
    </ul>
  {/if}

  <!-- Propriétés : toujours visibles -->
  {#if editors}
    <div class="fields">
      <label class="field-label" for={`piste-${track.index}-lang`}>Langue</label>
      <div class="field-ctl">
        <select
          id={`piste-${track.index}-lang`}
          class="ctl-input w-full"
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

      {#if editableFlags.length > 0}
        <span class="field-label" id={`piste-${track.index}-flags`}>Drapeaux</span>
        <div class="field-ctl flags" role="group" aria-labelledby={`piste-${track.index}-flags`}>
          {#each editableFlags as flag (flag)}
            {@const def = flagDef(flag)}
            <label class="flex cursor-pointer items-center gap-1.5 text-meta" title={def.hint}>
              <Switch label={def.label} checked={flagValue(track, flag)} onchange={(v) => setFlag(flag, v)} />
              <span>{def.short}</span>
            </label>
          {/each}
        </div>
      {/if}
    </div>
  {:else}
    <!-- Lecture seule (multi, ou mode « avant ») : mêmes lignes, sans contrôle -->
    <dl class="fields m-0">
      <dt class="field-label">Langue</dt><dd class="field-ctl m-0 text-meta">{track.langLabel} ({langCode(track.lang)})</dd>
      <dt class="field-label">Nom</dt><dd class="field-ctl m-0 truncate text-meta" title={track.title}>{track.title || "Sans titre"}</dd>
      {#if track.delayMs !== 0}
        <dt class="field-label">Décalage</dt><dd class="field-ctl m-0 text-meta">{track.delayMs} ms</dd>
      {/if}
      {#if track.kind !== "video" && editableFlags.length > 0}
        <dt class="field-label">Drapeaux</dt>
        <dd class="field-ctl m-0">
          <ul class="m-0 flex list-none flex-wrap gap-1 p-0">
            {#each editableFlags as flag (flag)}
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
  /* Ligne de liste, comme une ligne du tableau : fond de panneau, filet fin dessous, pas de carte. */
  .piste {
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
    padding: var(--sp-4) var(--sp-5);
    border-bottom: 1px solid color-mix(in srgb, var(--color-border) 55%, transparent);
  }
  .piste--excluded { opacity: 0.6; }
  .piste-head { display: flex; align-items: center; gap: var(--sp-4); min-width: 0; min-height: 20px; }
  .piste-diff { margin: 0; }
  /* Propriétés : libellé à gauche, contrôle à droite (grille de formulaire MKVToolNix). */
  .fields {
    display: grid;
    grid-template-columns: 4.5rem minmax(0, 1fr);
    align-items: center;
    gap: var(--sp-3) var(--sp-4);
  }
  .field-label { font-size: var(--fs-xs); color: var(--color-subtext); }
  .field-ctl { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .flags { flex-direction: row; flex-wrap: wrap; gap: var(--sp-3) var(--sp-5); }
</style>
