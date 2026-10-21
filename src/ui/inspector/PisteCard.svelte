<!--
  PisteCard — carte compacte d'UNE piste pour l'inspecteur (lot B2b-2). Tient à 320 px.
  Composant isolé : branché en B2b-3 (PistesTab), utilisé nulle part ici.

  · `track` = la vue À AFFICHER. Le parent passe la vue « avant » en mode `before`, la vue « après »
    en `after` et `diff` ; en `diff` il fournit aussi `delta` (= computeDelta(avant, après)).
  · `expanded` / `onToggle` : état de dépliage CONTRÔLÉ par le parent (aucun état local).
  · Les valeurs émises sont ABSOLUES (jamais « bascule »). Chaque modification appelle son callback
    dédié (`onLangChange` / `onNameChange` / `onFlagChange`) ; `onChange(patch)` reçoit en plus le
    patch équivalent pour le titre et les drapeaux (pas pour la langue, voir pisteCardModel.ts).
    Le parent peut câbler l'un OU l'autre : appliquer les deux serait sans effet (valeurs absolues).
  · Le titre est validé à la frappe (message + champ invalide) mais n'est APPLIQUÉ qu'à la validation
    (Entrée / sortie du champ) pour ne pas écrire dans le store à chaque touche ; Échap annule.
-->
<script lang="ts">
  import { slide } from "svelte/transition";
  import { ChevronDown, TriangleAlert } from "@lucide/svelte";

  import { Badge, Button, Field, Switch } from "$components/base";
  import { motionMs } from "$lib/motion";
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
    expanded: boolean;
    onToggle: () => void;
    onChange: (patch: TrackEditPatch) => void;
    onLangChange: (lang: string) => void;
    onNameChange: (name: string) => void;
    onFlagChange: (flag: TrackFlag, value: boolean) => void;
    /** Messages d'avertissement de CETTE piste (`TrackModel.warnings`, filtrés sur son index). */
    warnings?: readonly string[];
  };

  let { track, mode, delta, editable, expanded, onToggle, onChange, onLangChange, onNameChange, onFlagChange, warnings }: Props =
    $props();

  const diff = $derived(mode === "diff");
  const dLang = $derived(diff ? deltaOf(delta, "lang") : undefined);
  const dTitle = $derived(diff ? deltaOf(delta, "title") : undefined);
  const dCodec = $derived(diff ? deltaOf(delta, "codec") : undefined);
  const dIncluded = $derived(diff ? deltaOf(delta, "included") : undefined);

  const chips = $derived(flagChips(track, mode, delta));
  const excluded = $derived(isExcluded(track));
  const editors = $derived(showEditors(editable, expanded, mode));
  const editableFlags = $derived(applicableFlags(track.kind));
  const bodyId = $derived(`piste-${track.index}-body`);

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
  class={["rounded-card border border-border bg-panel", excluded && "opacity-60"]}
  data-track-key={track.index}
  aria-label={`Piste ${track.index} — ${KIND_LABEL[track.kind]}`}
>
  <!-- Ligne 1 : type · codec · langue · ID · avertissement · chevron -->
  <Button
    variant="ghost"
    size="sm"
    class="w-full"
    aria-expanded={expanded}
    aria-controls={bodyId}
    onclick={onToggle}
  >
    <span class="flex w-full min-w-0 items-center gap-2 text-left">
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
        <ChevronDown
          size={14}
          aria-hidden="true"
          class={["text-subtext transition-transform", expanded && "rotate-180"]}
        />
      </span>
    </span>
  </Button>

  <!-- Ligne 2 : titre (si présent) -->
  {#if dTitle || track.title !== ""}
    <p
      class={["truncate px-2 pb-1 text-meta", dTitle ? "text-accent" : "text-subtext"]}
      title={dTitle ? `${fmtDelta(dTitle.from)} → ${fmtDelta(dTitle.to)}` : track.title}
    >
      {#if dTitle}
        {#if fmtDelta(dTitle.from) !== ""}<span class="text-subtext line-through">{fmtDelta(dTitle.from)}</span> {/if}{fmtDelta(dTitle.to) || "Sans titre"}
      {:else}
        {track.title}
      {/if}
    </p>
  {/if}

  <!-- Ligne 3 : drapeaux actifs uniquement (rien si aucun) -->
  {#if chips.length > 0}
    <ul class="m-0 flex list-none flex-wrap gap-1 px-2 pb-2">
      {#each chips as chip (chip.flag)}
        <li>
          <Badge tone={chip.status === "removed" ? "off" : "on"} class={chipClass(chip.status)} title={chip.hint}>
            {chip.short}
          </Badge>
        </li>
      {/each}
    </ul>
  {/if}

  <!-- Ligne 4+ : déployé -->
  {#if expanded}
    <div
      id={bodyId}
      class="flex flex-col gap-2 border-t border-border px-2 py-2"
      transition:slide={{ duration: motionMs(120) }}
    >
      {#if editors}
        <div class="flex flex-col gap-1">
          <label class="text-meta text-subtext" for={`piste-${track.index}-lang`}>Langue</label>
          <select
            id={`piste-${track.index}-lang`}
            class="ctl-input"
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

        <div class="flex flex-col gap-1">
          <label class="text-meta text-subtext" for={`piste-${track.index}-name`}>Nom</label>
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
          <div class="flex flex-wrap gap-x-3 gap-y-1.5" role="group" aria-label="Drapeaux">
            {#each editableFlags as flag (flag)}
              {@const def = flagDef(flag)}
              <label class="flex cursor-pointer items-center gap-1.5 text-meta" title={def.hint}>
                <Switch label={def.label} checked={flagValue(track, flag)} onchange={(v) => setFlag(flag, v)} />
                <span>{def.short}</span>
              </label>
            {/each}
          </div>
        {/if}
      {:else}
        <!-- Lecture seule (multi, ou mode « avant ») : détail complet de la piste -->
        <dl class="m-0 flex flex-col gap-1 text-meta">
          <div class="flex gap-3"><dt class="w-16 shrink-0 text-subtext">Langue</dt><dd class="m-0">{track.langLabel} ({langCode(track.lang)})</dd></div>
          <div class="flex gap-3"><dt class="w-16 shrink-0 text-subtext">Titre</dt><dd class="m-0 truncate" title={track.title}>{track.title || "Sans titre"}</dd></div>
          <div class="flex gap-3"><dt class="w-16 shrink-0 text-subtext">Codec</dt><dd class="m-0">{displayCodec(track, mode)}</dd></div>
          {#if track.delayMs !== 0}
            <div class="flex gap-3"><dt class="w-16 shrink-0 text-subtext">Décalage</dt><dd class="m-0">{track.delayMs} ms</dd></div>
          {/if}
        </dl>
        {#if track.kind !== "video"}
          <ul class="m-0 flex list-none flex-wrap gap-1 p-0">
            {#each editableFlags as flag (flag)}
              {@const def = flagDef(flag)}
              <li><Badge tone={flagValue(track, flag) ? "on" : "off"} title={def.hint}>{def.short}</Badge></li>
            {/each}
          </ul>
        {/if}
      {/if}
    </div>
  {/if}
</section>
