<!--
  FileSettingsModal — « Paramètres d'encodage » d'un fichier (ou des fichiers modifiables d'une œuvre), sans créer de
  préréglage. Préremplie avec les réglages actuels ; « Appliquer » les enregistre SUR le fichier (« Personnalisé »).
  Ouverte par `fileSettingsUi` (file, en-tête d'œuvre, inspecteur, revue avant encodage) ; montée une fois dans +page.
  Réglages à gauche, source et résultat à droite. N'affiche que ce qui a un effet sur ces fichiers (`settingsScope`) ; les pistes se règlent dans l'onglet Pistes.
-->
<script lang="ts">
  import { Button, ChoiceCards, HelpTip, Modal, Note, Segmented, Select, SettingRow, Switch, Tabs } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { encoderTest } from "#lib/stores/app/encoderTest.svelte";
  import { temporalAqWarning } from "#lib/stores/app/hardwareModel";
  import { fileSettingsUi } from "#lib/stores/encoding/fileSettingsUi.svelte";
  import { applyDraft, changeCount, encodesAudio, encodesVideo, resultRows, sameShown, settingsScope } from "#lib/stores/encoding/fileSettingsModel";
  import { applyAction, applyTarget, getRule, KNOWN_CODECS, rowView, targetOptions, type AudioRule, type RuleAction } from "#lib/stores/encoding/audioCodecTable";
  import { crfBandIndex, crfScale } from "#lib/stores/encoding/crfScale";
  import { MULTIPASS_LABELS, SPEED_LABELS } from "#lib/stores/encoding/presetCompare";
  import { filePresetCell, resolveFilePreset, type EncodeSettings } from "#lib/stores/encoding/filePreset";
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import {
    ATTACHMENTS_OPTIONS, CHAPTERS_OPTIONS, ENCODER_OPTIONS, METADATA_OPTIONS, TITLE_OPTIONS, TRACK_TITLE_OPTIONS,
  } from "#lib/stores/encoding/outputMetadata";
  import { resolutionCell } from "#lib/fileTable/rowModel";
  import { videoText } from "#lib/inspector/summaryText";
  import { langName } from "#lib/stores/naming";
  import { formatSize } from "#lib/utils";
  import { rowFlash } from "#lib/stores/app/rowFlash.svelte";
  import { PRESET_HELP } from "#lib/ui/presetHelp";
  import { OUTPUT_HELP } from "#lib/ui/settingsHelp";
  import { panelDomId, tabDomId } from "#lib/ui/tabsModel";
  import type { AppFile, AudioCodec, ContainerFormat, MultipassMode, VideoCodec, VideoMode } from "#lib/stores/types";

  const files = $derived.by(() => {
    const wanted = new Set(fileSettingsUi.paths ?? []);
    return wanted.size ? fileSettingsUi.editable(encoder.files.filter((f) => wanted.has(f.path))) : [];
  });
  const scope = $derived(settingsScope(files));
  /** Réglages actuels d'un fichier ; le CQ d'un ré-encodage prime, comme à l'encodage. */
  function currentOf(f: AppFile): EncodeSettings {
    const s = $state.snapshot(encoder.fileSettings(f)) as EncodeSettings;
    return { ...s, crf: f.crf_override ?? s.crf };
  }

  // ── Brouillon : posé à l'ouverture, écrit sur les fichiers par « Appliquer » seulement ──
  let draft = $state<EncodeSettings | null>(null);
  let tab = $state("video");
  $effect(() => { if (draft && draft.videoMode !== "copy" && !encoder.encoding) void encoderTest.checkTemporalAq(draft.videoCodec); });
  let seeded: string[] | null = null;
  $effect.pre(() => {
    const p = fileSettingsUi.paths;
    if (p === seeded) return;
    seeded = p;
    tab = "video";
    draft = p && files[0] ? currentOf(files[0]) : null;
  });
  // Plus rien à modifier (fichiers retirés de la liste, lot lancé) : la fenêtre se ferme.
  $effect(() => { if (fileSettingsUi.paths && files.length === 0) fileSettingsUi.close(); });

  const mixed = $derived(files.length > 1 && files.some((f) => !sameShown(currentOf(f), currentOf(files[0]), scope)));
  const changed = $derived(!!draft && files.some((f) => !sameShown(currentOf(f), draft!, scope)));
  const customised = $derived(files.filter((f) => !!f.encode_settings));

  function patch(p: Partial<EncodeSettings>) { if (draft) draft = { ...draft, ...p }; }
  function setRule(id: string, next: (r: AudioRule) => AudioRule) {
    if (draft) patch({ audioCodecRules: { ...draft.audioCodecRules, [id]: next(getRule(draft.audioCodecRules, id)) } });
  }

  /** Échap ou la croix avec des choix non appliqués : la fenêtre le dit et reste ouverte (une seconde fois : retour aux réglages). */
  let leaving = $state(false);
  function requestClose() {
    if (changed) leaving = !leaving;
    else fileSettingsUi.close();
  }
  $effect(() => { if (!changed || !fileSettingsUi.paths) leaving = false; });

  const label = $derived(files.length === 1 ? files[0].filename : `${files.length} fichiers`);
  function apply() {
    if (!draft || !changed) return;
    const d = $state.snapshot(draft) as EncodeSettings;
    const paths = files.map((f) => f.path);
    const what = label, sc = $state.snapshot(scope);
    const n = encoder.setFileSettings(paths, (f) => applyDraft(currentOf(f), d, sc));
    if (paths.length > 1) rowFlash.mark(paths);
    encoder.log(`Paramètres d'encodage personnalisés : ${n > 1 ? `${n} fichiers` : what}`, "success");
    fileSettingsUi.close();
  }
  function revert() {
    const what = label;
    const n = encoder.clearFileSettings(customised.map((f) => f.path));
    encoder.log(`Retour au préréglage : ${n > 1 ? `${n} fichiers` : what}`, "success");
    fileSettingsUi.close();
  }
  /** Étiquette de l'en-tête : préréglage suivi, ou « Personnalisé ». */
  const presetName = $derived.by(() => {
    const global = presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Réglages globaux";
    const names = new Set(files.map((f) => (f.encode_settings ? "Personnalisé" : "Préréglage : " + filePresetCell(resolveFilePreset(f.preset_id, encoder.allEncodePresets()), global).text)));
    return names.size === 1 ? [...names][0] : "Préréglages différents";
  });
  /** Préréglage retrouvé par « Revenir au préréglage » (infobulle). */
  const originLabel = $derived.by(() => {
    const global = presetLabel(encoder.activePresetId, encoder.customPresets) ?? "réglages globaux";
    const names = new Set(customised.map((f) => filePresetCell(resolveFilePreset(f.preset_id, encoder.allEncodePresets()), global).text));
    return names.size === 1 ? `« ${[...names][0]} »` : "celui de chaque fichier";
  });

  const hasAudio = $derived(scope.audio.length > 0 || scope.externalAudio);
  /** Vidéo copiée : rien d'autre à régler pour elle, l'audio remonte sur la première page. */
  const copied = $derived(!!draft && !encodesVideo(draft, scope));
  const TABS = $derived([
    { id: "video", label: copied && hasAudio ? "Vidéo et audio" : "Vidéo" },
    ...(copied ? [] : [{ id: "advanced", label: "Avancé" }]),
    ...(hasAudio && !copied ? [{ id: "audio", label: "Audio" }] : []),
    { id: "output", label: "Sortie" },
  ]);
  const active = $derived(TABS.some((t) => t.id === tab) ? tab : "video");

  // ── Source et résultat (colonne de droite) ──
  /** Une valeur si tous les fichiers ont la même, sinon « Variable ». */
  const common = (values: string[]) => (new Set(values).size === 1 ? values[0] : "Variable");
  const source = $derived([
    { label: "Vidéo", value: common(files.map((f) => videoText(null, f.streams.find((s) => s.codec_type === "video")?.codec_name ?? "", resolutionCell(f)).text || "Inconnue")) },
    { label: "Audio", value: common(files.map((f) => f.streams.filter((s) => s.codec_type === "audio")
      .map((s) => `${langName(s.language || "und")} ${KNOWN_CODECS.find((c) => c.id === s.codec_name.toLowerCase())?.label ?? s.codec_name.toUpperCase()}`).join(", ") || "Aucun")) },
    { label: "Taille", value: formatSize(files.reduce((n, f) => n + f.size_mb, 0)) },
  ]);
  const before = $derived(files[0] ? currentOf(files[0]) : null);
  const result = $derived(draft && before ? resultRows(before, draft, scope) : []);
  const edits = $derived(draft && before ? changeCount(before, draft, scope) : 0);

  const MODES = [
    { id: "encode" as VideoMode, label: "Encoder", description: "Réencodée par la carte graphique (NVENC)." },
    { id: "copy" as VideoMode, label: "Copier", description: "Reprise telle quelle, sans perte." },
  ];
  const CODECS = [
    { id: "hevc" as VideoCodec, label: "H.265", description: "Plus léger à qualité égale. 10 bits, HDR possible." },
    { id: "h264" as VideoCodec, label: "H.264", description: "Lu partout, plus lourd. Sortie 8 bits, sans HDR." },
  ];
  const CONTAINERS = [
    { id: "mkv" as ContainerFormat, label: "MKV", description: "Garde tout : pistes, sous-titres ASS, polices." },
    { id: "mp4" as ContainerFormat, label: "MP4", description: "Le plus compatible. Sous-titres convertis en texte simple." },
  ];
  const ACTIONS = [{ id: "copy" as RuleAction, label: "Copier" }, { id: "reencode" as RuleAction, label: "Réencoder" }];
  const SPEEDS = Object.entries(SPEED_LABELS).map(([value, l]) => ({ value, label: `${value.toUpperCase()} · ${l}` }));
  const PASSES = Object.entries(MULTIPASS_LABELS).map(([value, l]) => ({ value: value as MultipassMode, label: l }));
  const BITRATES = $derived([...new Set([128, 192, 256, 320, draft?.audioBitrate ?? 192])].sort((a, b) => a - b).map((b) => ({ value: b, label: `${b} kbps` })));
</script>

{#snippet choice<T extends string>(title: string, options: readonly { id: T; label: string; desc: string }[], value: T, set: (v: T) => void)}
  <SettingRow {title} description={options.find((o) => o.id === value)?.desc}>
    <Select class="w-48" options={options.map((o) => ({ value: o.id, label: o.label }))} {value} onchange={set} aria-label={title} />
  </SettingRow>
{/snippet}

{#snippet cards<T extends string>(title: string, help: string, options: readonly { id: T; label: string; description: string }[], value: T, set: (v: T) => void)}
  <section class="fs-sec">
    <h3>{title}<HelpTip {title} text={help} /></h3>
    <ChoiceCards label={title} columns={2} cards={options.map((o) => ({ ...o, checked: o.id === value }))} onpick={(id) => set(id as T)} />
  </section>
{/snippet}

{#snippet audioRows(d: EncodeSettings)}
  <div class="fs-rows">
    {#each scope.audio as c (c.id)}
      {@const rule = getRule(d.audioCodecRules, c.id)}
      {@const view = rowView(rule, d.container, d.audioBitrate)}
      <SettingRow title={c.label} description={view.targetBlocked ? "OPUS n'est pas disponible en MP4 : choisissez une autre cible." : `${c.tracks} piste${c.tracks > 1 ? "s" : ""}`}
        descriptionTone={view.targetBlocked ? "warn" : "default"}>
        <Segmented options={ACTIONS} value={rule.action} onchange={(a) => setRule(c.id, (r) => applyAction(r, a))} label="Pistes {c.label}" />
        <Select class="w-24" disabled={view.targetDisabled} value={rule.targetCodec} aria-label="Cible des pistes {c.label}"
          options={targetOptions(d.container).map((t) => ({ value: t.id, label: t.label, disabled: t.disabled }))}
          onchange={(v) => setRule(c.id, (r) => applyTarget(r, v as AudioCodec))} />
      </SettingRow>
    {/each}
    <SettingRow title="Débit audio" help={PRESET_HELP.audioBitrate} description="Pour chaque piste réencodée.">
      <Select class="w-48" disabled={!encodesAudio(d, scope)} options={BITRATES} value={d.audioBitrate} onchange={(v) => patch({ audioBitrate: v })} aria-label="Débit audio" />
    </SettingRow>
  </div>
{/snippet}

{#if fileSettingsUi.paths && draft && files.length > 0}
  {@const d = draft}
  {@const scale = crfScale(d.videoCodec)}
  {@const aqWarning = temporalAqWarning(encoderTest.temporalAq[d.videoCodec], d.videoCodec)}
  <Modal title="Paramètres d'encodage" subtitle={label} width={1000} height={620} lead dim flush closeOnBackdrop={false} onclose={requestClose}>
    {#snippet headerActions()}<span class="fs-preset">{presetName}</span>{/snippet}
    <div class="fs-tabs"><Tabs tabs={TABS} activeId={active} onChange={(id) => (tab = id)} label="Paramètres d'encodage" idPrefix="file-settings" /></div>
    <div class="fs-cols">
    <div class="fs-main" role="tabpanel" id={panelDomId("file-settings", active)} aria-labelledby={tabDomId("file-settings", active)}>
      {#if mixed}
        <Note tone="warn">Ces {files.length} fichiers n'ont pas tous les mêmes paramètres : ceux du premier sont affichés et remplaceront les autres.</Note>
      {/if}
      {#if active === "video"}
        {#if scope.cut}
          <Note>Des passages sont coupés dans le Studio : la vidéo et l'audio sont réencodés, même avec « Copier ».</Note>
        {/if}
        {@render cards("Traitement de la vidéo", PRESET_HELP.videoMode, MODES, d.videoMode, (v) => patch({ videoMode: v }))}
        {#if copied}
          {#if hasAudio}<section class="fs-sec"><h3>Audio</h3>{@render audioRows(d)}</section>{/if}
          <p class="fs-sub">Codec, qualité et vitesse reviennent dès que vous choisissez « Encoder ».</p>
        {:else}
          {@render cards("Codec", PRESET_HELP.codec, CODECS, d.videoCodec, (v) => patch({ videoCodec: v }))}
          <section class="fs-sec">
            <h3>Qualité (CQ)<HelpTip title="Qualité (CQ)" text={PRESET_HELP.cq} /></h3>
            <div class="fs-cq">
              <input type="range" min={Math.min(scale.min, d.crf)} max={Math.max(scale.max, d.crf)} step="1" value={d.crf} aria-label="Qualité (CQ)"
                oninput={(e) => patch({ crf: e.currentTarget.valueAsNumber })} />
              <output>{d.crf}</output>
              <div class="fs-scale"><span>Meilleure image</span><span>{scale.bands[crfBandIndex(d.crf, d.videoCodec)].label}</span><span>Plus léger</span></div>
            </div>
          </section>
          <div class="fs-rows">
            <SettingRow title="Vitesse" help={PRESET_HELP.speed} description="Plus lent : image plus fine à taille égale.">
              <Select class="w-48" options={SPEEDS} value={d.preset} onchange={(v) => patch({ preset: v })} aria-label="Vitesse d'encodage" />
            </SettingRow>
          </div>
        {/if}
      {:else if active === "advanced"}
        <div class="fs-rows">
          <SettingRow title="AQ spatiale" help={PRESET_HELP.spatialAq} description="Plus de débit pour les zones unies et sombres.">
            <Switch checked={d.spatialAq} onchange={(v) => patch({ spatialAq: v })} label="AQ spatiale" />
          </SettingRow>
          <SettingRow title="AQ temporelle" help={PRESET_HELP.temporalAq} description={aqWarning ?? "Plus de débit pour ce qui reste à l'écran."} descriptionTone={aqWarning ? "warn" : "default"}>
            <Switch checked={d.temporalAq} onchange={(v) => patch({ temporalAq: v })} label="AQ temporelle" />
          </SettingRow>
          <SettingRow title="Force de l'AQ" help={PRESET_HELP.aqStrength} description="De 1 (doux) à 15 (fort)." disabled={!d.spatialAq && !d.temporalAq}>
            <span class="fs-slider">
              <input type="range" min="1" max="15" step="1" disabled={!d.spatialAq && !d.temporalAq} value={d.aqStrength} aria-label="Force de l'AQ" oninput={(e) => patch({ aqStrength: e.currentTarget.valueAsNumber })} />
              <output>{d.aqStrength}</output>
            </span>
          </SettingRow>
          <SettingRow title="Multipass" help={PRESET_HELP.multipass} description="Analyse l'image avant de l'encoder : débit mieux réparti, plus lent.">
            <Select class="w-48" options={PASSES} value={d.multipass} onchange={(v) => patch({ multipass: v })} aria-label="Multipass" />
          </SettingRow>
          {#if scope.dolbyVision && d.videoCodec !== "h264"}
            <SettingRow title="Préserver Dolby Vision" help={PRESET_HELP.dolbyVision} description="À désactiver si l'encodage échoue : certains pilotes ne le gèrent pas.">
              <Switch checked={d.preserveDv} onchange={(v) => patch({ preserveDv: v })} label="Préserver Dolby Vision" />
            </SettingRow>
          {/if}
        </div>
      {:else if active === "audio"}
        {@render audioRows(d)}
      {:else}
        {@render cards("Conteneur", OUTPUT_HELP.container, CONTAINERS, d.container, (v) => patch({ container: v }))}
        <div class="fs-rows">
          {@render choice("Titre du fichier", TITLE_OPTIONS, d.titleMode, (v) => patch({ titleMode: v }))}
          {@render choice("Titres des pistes", TRACK_TITLE_OPTIONS, d.trackTitleMode, (v) => patch({ trackTitleMode: v }))}
          {#if scope.chapters}{@render choice("Chapitres", CHAPTERS_OPTIONS, d.chaptersMode, (v) => patch({ chaptersMode: v }))}{/if}
          {@render choice("Tags globaux", METADATA_OPTIONS, d.metadataMode, (v) => patch({ metadataMode: v }))}
          {@render choice("Mention de l'encodeur", ENCODER_OPTIONS, d.encoderTag, (v) => patch({ encoderTag: v }))}
          {#if scope.attachments && d.container !== "mp4"}{@render choice("Pièces jointes", ATTACHMENTS_OPTIONS, d.attachmentsMode, (v) => patch({ attachmentsMode: v }))}{/if}
        </div>
      {/if}
    </div>

    <aside class="fs-side" aria-label="Source et résultat">
      <h3>Source</h3>
      <dl>{#each source as r (r.label)}<dt>{r.label}</dt><dd>{r.value}</dd>{/each}</dl>
      <h3 class="fs-side-sep">Résultat de ces paramètres</h3>
      <dl>{#each result as r (r.label)}<dt>{r.label}</dt><dd>{#if r.was}<s>{r.was}</s> <b>{r.value}</b>{:else}{r.value}{/if}</dd>{/each}</dl>
      <p class="fs-sub fs-side-end">
        {#if edits > 0}{edits} réglage{edits > 1 ? "s" : ""} modifié{edits > 1 ? "s" : ""}. Le préréglage n'est pas touché.
        {:else if changed}Les paramètres du premier fichier seront donnés aux autres.
        {:else}Aucun changement pour l'instant.{/if}
      </p>
    </aside>
    </div>

    {#snippet footer()}
      {#if leaving}
        <span role="alert">Vos choix ne sont pas appliqués.</span>
      {:else}
        <Button size="md" variant="ghost" disabled={customised.length === 0} onclick={revert}
          title={customised.length > 0 ? `Retire ces paramètres et reprend ${originLabel}` : "Ces fichiers suivent déjà leur préréglage"}>Revenir au préréglage</Button>
      {/if}
      <div class="ml-auto flex items-center gap-2">
        <Button size="md" variant="ghost" onclick={() => fileSettingsUi.close()}>{leaving ? "Fermer sans appliquer" : "Annuler"}</Button>
        <Button size="md" variant="primary" disabled={!changed} title={changed ? undefined : "Aucun changement à appliquer"} onclick={apply}>{files.length > 1 ? `Appliquer aux ${files.length} fichiers` : "Appliquer"}</Button>
      </div>
    {/snippet}
  </Modal>
{/if}

<style>
  .fs-preset { flex: none; padding: var(--sp-1) var(--sp-4); border: 1px solid var(--color-border2); border-radius: var(--r-ctl); font-size: var(--fs-xs); color: var(--color-subtext); }
  .fs-tabs { flex: none; padding: 0 var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .fs-tabs :global(.tabs) { border-bottom: 0; }
  /* La fenêtre garde sa taille d'un onglet à l'autre ; chaque colonne défile si la place manque. */
  .fs-cols { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 20rem; }
  .fs-main { --sr-pad-x: 0px; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-6); padding: var(--sp-6) var(--sp-7); overflow-y: auto; }
  .fs-main > :global(*) { flex: none; }
  .fs-sec { min-width: 0; }
  .fs-sec h3, .fs-side h3 { display: flex; align-items: center; gap: var(--sp-2); margin: 0 0 var(--sp-3); font-size: var(--fs-body); font-weight: 600; color: var(--color-text); }
  .fs-sec :global(.cc-cards) { gap: var(--sp-4); }
  .fs-sec :global(.btn-bare.cc-card) { padding: var(--sp-4) var(--sp-5); }
  .fs-rows > :global(.setting-row + .setting-row) { border-top: 1px solid var(--color-border); }
  .fs-sub { margin: 0; font-size: var(--fs-xs); line-height: 1.4; color: var(--color-subtext); }
  .fs-cq { display: grid; grid-template-columns: minmax(0, 1fr) 3rem; align-items: center; gap: var(--sp-2) var(--sp-5); }
  .fs-cq input, .fs-slider input { min-width: 0; margin: 0; accent-color: var(--color-accent-fill); }
  .fs-cq output { text-align: right; font-size: var(--fs-display); font-weight: 600; font-variant-numeric: tabular-nums; color: var(--color-text); }
  .fs-scale { display: flex; justify-content: space-between; font-size: var(--fs-xs); color: var(--color-subtext); }
  .fs-slider { display: flex; align-items: center; gap: var(--sp-5); width: 12rem; max-width: 100%; }
  .fs-slider input { flex: 1 1 0; }
  .fs-slider output { flex: none; min-width: 1.5rem; text-align: right; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; color: var(--color-text); }

  .fs-side { min-width: 0; display: flex; flex-direction: column; padding: var(--sp-6); overflow-y: auto; background: var(--color-layer-2); border-left: 1px solid var(--color-border); }
  .fs-side h3.fs-side-sep { margin-top: var(--sp-6); padding-top: var(--sp-6); border-top: 1px solid var(--color-border); }
  .fs-side dl { display: grid; grid-template-columns: 5.5rem minmax(0, 1fr); gap: var(--sp-3) var(--sp-4); margin: 0; font-size: var(--fs-body); line-height: 1.4; }
  .fs-side dt { color: var(--color-subtext); }
  .fs-side dd { margin: 0; color: var(--color-text); overflow-wrap: anywhere; }
  .fs-side s { margin-right: var(--sp-2); color: var(--color-subtext); }
  .fs-side b { font-weight: 600; }
  .fs-side-end { margin-top: auto; padding-top: var(--sp-6); }
</style>
