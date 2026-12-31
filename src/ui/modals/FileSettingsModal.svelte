<!--
  FileSettingsModal — « Paramètres d'encodage » d'un fichier (ou des fichiers modifiables d'une œuvre), sans créer de
  préréglage. Préremplie avec les réglages actuels ; « Appliquer » les enregistre SUR le fichier (« Personnalisé »).
  Ouverte par `fileSettingsUi` (file, en-tête d'œuvre, inspecteur, revue avant encodage) ; montée une fois dans +page.
  N'affiche que ce qui a un effet sur ces fichiers (`settingsScope`) ; les pistes se règlent dans l'onglet Pistes.
-->
<script lang="ts">
  import { Settings2 } from "@lucide/svelte";
  import { Button, Modal, Note, Segmented, Select, SettingRow, Switch, Tabs } from "#components/base";
  import DetailsFold from "#components/inspector/DetailsFold.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { encoderTest } from "#lib/stores/app/encoderTest.svelte";
  import { temporalAqWarning } from "#lib/stores/app/hardwareModel";
  import { fileSettingsUi } from "#lib/stores/encoding/fileSettingsUi.svelte";
  import { applyDraft, encodesAudio, encodesVideo, sameShown, settingsScope } from "#lib/stores/encoding/fileSettingsModel";
  import { applyAction, applyTarget, getRule, rowView, targetOptions, type AudioRule, type RuleAction } from "#lib/stores/encoding/audioCodecTable";
  import { crfBandIndex, crfScale } from "#lib/stores/encoding/crfScale";
  import { MULTIPASS_LABELS, SPEED_LABELS } from "#lib/stores/encoding/presetCompare";
  import { filePresetCell, resolveFilePreset, type EncodeSettings } from "#lib/stores/encoding/filePreset";
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import {
    ATTACHMENTS_OPTIONS, CHAPTERS_OPTIONS, ENCODER_OPTIONS, METADATA_OPTIONS, TITLE_OPTIONS, TRACK_TITLE_OPTIONS,
  } from "#lib/stores/encoding/outputMetadata";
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
  /** Préréglage retrouvé par « Revenir au préréglage » (infobulle). */
  const originLabel = $derived.by(() => {
    const global = presetLabel(encoder.activePresetId, encoder.customPresets) ?? "réglages globaux";
    const names = new Set(customised.map((f) => filePresetCell(resolveFilePreset(f.preset_id, encoder.allEncodePresets()), global).text));
    return names.size === 1 ? `« ${[...names][0]} »` : "celui de chaque fichier";
  });

  const TABS = $derived([
    { id: "video", label: "Vidéo" },
    ...(scope.audio.length > 0 || scope.externalAudio ? [{ id: "audio", label: "Audio" }] : []),
    { id: "output", label: "Sortie" },
  ]);
  const MODES = [{ id: "encode" as VideoMode, label: "Encoder" }, { id: "copy" as VideoMode, label: "Copier" }];
  const CODECS = [{ id: "hevc" as VideoCodec, label: "H.265" }, { id: "h264" as VideoCodec, label: "H.264" }];
  const CONTAINERS = [{ id: "mkv" as ContainerFormat, label: "MKV" }, { id: "mp4" as ContainerFormat, label: "MP4" }];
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

{#if fileSettingsUi.paths && draft && files.length > 0}
  {@const d = draft}
  {@const scale = crfScale(d.videoCodec)}
  {@const aqWarning = temporalAqWarning(encoderTest.temporalAq[d.videoCodec], d.videoCodec)}
  <Modal title="Paramètres d'encodage" subtitle={label} icon={Settings2} size="lg" flush closeOnBackdrop={false} onclose={requestClose}>
    <div class="fs-tabs"><Tabs tabs={TABS} activeId={tab} onChange={(id) => (tab = id)} label="Paramètres d'encodage" idPrefix="file-settings" /></div>
    <div class="fs-panel" role="tabpanel" id={panelDomId("file-settings", tab)} aria-labelledby={tabDomId("file-settings", tab)}>
      {#if mixed}
        <div class="fs-note"><Note tone="warn">Ces fichiers n'ont pas tous les mêmes paramètres : ceux du premier sont affichés et remplaceront ceux des {files.length} fichiers.</Note></div>
      {/if}
      {#if tab === "video"}
        {#if scope.cut}
          <div class="fs-note"><Note>Des passages sont coupés dans le Studio : la vidéo et l'audio sont réencodés, même avec « Copier ».</Note></div>
        {/if}
        <SettingRow title="Vidéo" help={PRESET_HELP.videoMode} description={d.videoMode === "copy" ? "Reprise telle quelle, sans perte." : "Réencodée par la carte graphique (NVENC)."}>
          <Segmented options={MODES} value={d.videoMode} onchange={(v) => patch({ videoMode: v })} label="Vidéo" />
        </SettingRow>
        {#if encodesVideo(d, scope)}
          <SettingRow title="Codec" help={PRESET_HELP.codec} description={d.videoCodec === "h264" ? "Lu partout, plus lourd. Sortie 8 bits, sans HDR." : "Plus léger à qualité égale. 10 bits, HDR possible."}>
            <Segmented options={CODECS} value={d.videoCodec} onchange={(v) => patch({ videoCodec: v })} label="Codec vidéo" />
          </SettingRow>
          <SettingRow title="Qualité (CQ)" help={PRESET_HELP.cq} description="{scale.bands[crfBandIndex(d.crf, d.videoCodec)].label}. Plus bas : meilleure image, fichier plus lourd.">
            <span class="fs-slider">
              <input type="range" min={Math.min(scale.min, d.crf)} max={Math.max(scale.max, d.crf)} step="1" value={d.crf} aria-label="Qualité (CQ)"
                oninput={(e) => patch({ crf: e.currentTarget.valueAsNumber })} />
              <output>{d.crf}</output>
            </span>
          </SettingRow>
          <SettingRow title="Vitesse" help={PRESET_HELP.speed} description="Plus lent : image plus fine à taille égale.">
            <Select class="w-48" options={SPEEDS} value={d.preset} onchange={(v) => patch({ preset: v })} aria-label="Vitesse d'encodage" />
          </SettingRow>
          {#if scope.dolbyVision && d.videoCodec !== "h264"}
            <SettingRow title="Préserver Dolby Vision" help={PRESET_HELP.dolbyVision} description="À désactiver si l'encodage échoue : certains pilotes ne le gèrent pas.">
              <Switch checked={d.preserveDv} onchange={(v) => patch({ preserveDv: v })} label="Préserver Dolby Vision" />
            </SettingRow>
          {/if}
          <DetailsFold title="Options avancées">
            <SettingRow title="AQ spatiale" help={PRESET_HELP.spatialAq} description="Plus de débit pour les zones unies et sombres.">
              <Switch checked={d.spatialAq} onchange={(v) => patch({ spatialAq: v })} label="AQ spatiale" />
            </SettingRow>
            <SettingRow title="AQ temporelle" help={PRESET_HELP.temporalAq} description={aqWarning ?? "Plus de débit pour ce qui reste à l'écran."} descriptionTone={aqWarning ? "warn" : "default"}>
              <Switch checked={d.temporalAq} onchange={(v) => patch({ temporalAq: v })} label="AQ temporelle" />
            </SettingRow>
            {#if d.spatialAq || d.temporalAq}
              <SettingRow title="Force de l'AQ" help={PRESET_HELP.aqStrength} description="De 1 (doux) à 15 (fort).">
                <span class="fs-slider">
                  <input type="range" min="1" max="15" step="1" value={d.aqStrength} aria-label="Force de l'AQ" oninput={(e) => patch({ aqStrength: e.currentTarget.valueAsNumber })} />
                  <output>{d.aqStrength}</output>
                </span>
              </SettingRow>
            {/if}
            <SettingRow title="Multipass" help={PRESET_HELP.multipass} description="Analyse l'image avant de l'encoder : débit mieux réparti, plus lent.">
              <Select class="w-48" options={PASSES} value={d.multipass} onchange={(v) => patch({ multipass: v })} aria-label="Multipass" />
            </SettingRow>
          </DetailsFold>
        {/if}
      {:else if tab === "audio"}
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
        {#if encodesAudio(d, scope)}
          <SettingRow title="Débit audio" help={PRESET_HELP.audioBitrate} description="Pour chaque piste réencodée.">
            <Select class="w-48" options={BITRATES} value={d.audioBitrate} onchange={(v) => patch({ audioBitrate: v })} aria-label="Débit audio" />
          </SettingRow>
        {/if}
      {:else}
        <SettingRow title="Conteneur" help={OUTPUT_HELP.container} description={d.container === "mp4" ? "Le plus compatible. Sous-titres convertis en texte simple." : "Garde tout : pistes, sous-titres ASS, polices."}>
          <Segmented options={CONTAINERS} value={d.container} onchange={(v) => patch({ container: v })} label="Conteneur" />
        </SettingRow>
        {@render choice("Titre du fichier", TITLE_OPTIONS, d.titleMode, (v) => patch({ titleMode: v }))}
        {@render choice("Titres des pistes", TRACK_TITLE_OPTIONS, d.trackTitleMode, (v) => patch({ trackTitleMode: v }))}
        {#if scope.chapters}{@render choice("Chapitres", CHAPTERS_OPTIONS, d.chaptersMode, (v) => patch({ chaptersMode: v }))}{/if}
        {@render choice("Tags globaux", METADATA_OPTIONS, d.metadataMode, (v) => patch({ metadataMode: v }))}
        {@render choice("Mention de l'encodeur", ENCODER_OPTIONS, d.encoderTag, (v) => patch({ encoderTag: v }))}
        {#if scope.attachments && d.container !== "mp4"}{@render choice("Pièces jointes", ATTACHMENTS_OPTIONS, d.attachmentsMode, (v) => patch({ attachmentsMode: v }))}{/if}
      {/if}
    </div>

    {#snippet footer()}
      {#if leaving}
        <span role="alert">Vos choix ne sont pas appliqués.</span>
      {:else if customised.length > 0}
        <Button size="md" variant="ghost" onclick={revert} title="Retire ces paramètres et reprend {originLabel}">Revenir au préréglage</Button>
      {/if}
      <div class="ml-auto flex items-center gap-2">
        <Button size="md" variant="ghost" onclick={() => fileSettingsUi.close()}>{leaving ? "Fermer sans appliquer" : "Annuler"}</Button>
        <Button size="md" variant="primary" disabled={!changed} title={changed ? undefined : "Aucun changement à appliquer"} onclick={apply}>Appliquer</Button>
      </div>
    {/snippet}
  </Modal>
{/if}

<style>
  .fs-tabs { padding: 0 var(--sp-6); border-bottom: 1px solid var(--color-border); }
  /* Hauteur fixe : la fenêtre ne saute pas d'un onglet à l'autre ; le contenu défile dedans. */
  .fs-panel { height: min(26rem, 60vh); overflow-y: auto; }
  .fs-panel > :global(.setting-row), .fs-panel :global(.df-b > .setting-row) { border-bottom: 1px solid var(--color-border); }
  .fs-note { padding: var(--sp-5) var(--sp-6) var(--sp-3); }
  .fs-slider { display: flex; align-items: center; gap: var(--sp-5); width: 17rem; max-width: 100%; }
  .fs-slider input { flex: 1 1 0; min-width: 0; accent-color: var(--color-accent-fill); }
  .fs-slider output { flex: none; min-width: 1.5rem; text-align: right; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; color: var(--color-text); }
</style>
