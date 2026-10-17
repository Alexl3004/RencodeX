<script lang="ts">
  // Panneau de pistes d'un fichier, affiché SOUS sa ligne du tableau (ligne dépliée).
  // Façon MKVToolNix : toutes les pistes du fichier, une case « inclure » par piste, et le
  // réglage de chacune (ordre, titre, drapeaux « défaut » / « forcé ») au même endroit.
  //
  // Application DIRECTE : chaque clic écrit tout de suite dans le store (aucun brouillon, aucun
  // bouton « Appliquer »). Tant qu'une valeur n'est pas touchée, la règle automatique s'applique ;
  // revenir à la valeur automatique retire la correction (cf. `trackEdits.ts`).
  import { encoder } from "$lib/stores/encoder.svelte";
  import { filesStore } from "$lib/stores/files/files.store.svelte";
  import { secondsToOffsetMs } from "$lib/stores/files/externalSub";
  import { langName } from "$lib/stores/naming";
  import type { AppFile, AudioCodec, FileTrackEdits, StreamInfo } from "$lib/stores/types";
  import {
    EMPTY_TRACK_EDITS,
    autoIncludedIndexes,
    clearAudioSettings,
    clearIncluded,
    effectiveAudio,
    hasAudioSettings,
    secondsToDelayMs,
    technicalDetails,
    includedIndexes,
    moveItem,
    normalizeTrackEdits,
    orderedIndexes,
    patchEdit,
    setDefaultFlag,
    setIncluded,
    shownFlag,
    sourceFlags,
    trackEditCount,
    type TrackKind,
  } from "$lib/stores/encoding/trackEdits";
  import { autoTrackTitle, CHANNELS } from "$lib/stores/encoding/trackTitles";
  import { profileRecap, profileRecapLine } from "$lib/stores/encoding/profileRecap";
  import { filePresetCell } from "$lib/stores/encoding/filePreset";
  import { presetLabel } from "$lib/stores/encoding/progressView";
  import { resolveAudioRules, resolveSubtitleRules } from "$lib/stores/encoding/jobBuilder";
  import { Film, Headphones, MessageSquare, RotateCcw, ArrowUp, ArrowDown, Trash2 } from "@lucide/svelte";

  let { file, readonly = false }: { file: AppFile; readonly?: boolean } = $props();

  // ── État lu depuis le store ────────────────────────────────────────────────
  let edits = $derived<FileTrackEdits>(encoder.trackEdits[file.path] ?? EMPTY_TRACK_EDITS);

  let audioSel = $derived(encoder.fileSelAudio.get(file.path) ?? encoder.selAudio);
  let subSel = $derived(encoder.fileSelSubs.get(file.path) ?? encoder.selSubs);

  // Règle de langue seule (sert à savoir si une case cochée « s'écarte » de l'automatique)…
  let audioAuto = $derived(
    autoIncludedIndexes(file.streams, "audio", audioSel, encoder.audioOverrides[file.path]),
  );
  let subAuto = $derived(
    autoIncludedIndexes(file.streams, "subtitle", subSel, encoder.subOverrides[file.path]),
  );
  // … et ce qui part réellement dans la sortie (cases cochées à la main comprises).
  let audioIncluded = $derived(
    includedIndexes(file.streams, "audio", audioSel, encoder.audioOverrides[file.path], edits),
  );
  let subIncluded = $derived(
    includedIndexes(file.streams, "subtitle", subSel, encoder.subOverrides[file.path], edits),
  );

  // Réglages EFFECTIFS du fichier : préréglage propre au fichier, sinon réglages globaux.
  let settings = $derived(encoder.settingsFor(file.preset_id));
  let recapLine = $derived(profileRecapLine(settings));
  let recapTitle = $derived(profileRecap(settings).map((i) => `${i.label} : ${i.value}`).join("\n"));
  let presetName = $derived(
    filePresetCell(
      encoder.filePresetState(file),
      presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Custom",
    ).text,
  );
  let audioRules = $derived(resolveAudioRules(file.streams, settings.audioCodecRules));
  let subRules = $derived(resolveSubtitleRules(file.streams, encoder.subtitleCodecRules));

  let video = $derived(file.streams.find((s) => s.codec_type === "video"));
  let audioRows = $derived(rowsOf("audio", edits.audio_order));
  let subRows = $derived(rowsOf("subtitle", edits.sub_order));

  function rowsOf(kind: TrackKind, order: number[]): StreamInfo[] {
    return orderedIndexes(file.streams, kind, order)
      .map((i) => file.streams.find((s) => s.index === i))
      .filter((s): s is StreamInfo => !!s);
  }

  /** Aucune langue ne correspond et rien n'a été décidé à la main : le backend inclut tout l'audio. */
  let audioFallback = $derived(
    audioRows.length > 0 &&
      audioAuto.size === 0 &&
      !audioRows.some((s) => edits.edits[String(s.index)]?.included !== undefined),
  );

  let editCount = $derived(trackEditCount(edits));
  let extRows = $derived(file.external_subs ?? []);

  const groups = $derived([
    { kind: "audio" as TrackKind, label: "Audio", rows: audioRows, incl: audioIncluded, auto: audioAuto },
    { kind: "subtitle" as TrackKind, label: "Sous-titres", rows: subRows, incl: subIncluded, auto: subAuto },
  ]);

  // ── Écriture directe dans le store ────────────────────────────────────────
  function commit(next: FileTrackEdits) {
    // `setFileTrackEdits` retire l'entrée du fichier si plus rien n'est corrigé.
    encoder.setFileTrackEdits(file.path, normalizeTrackEdits(next, file.streams));
  }

  function langOf(s: StreamInfo): string {
    const ov = s.codec_type === "audio" ? encoder.audioOverrides : encoder.subOverrides;
    return ov[file.path]?.[s.index] ?? s.language;
  }

  function techLabel(s: StreamInfo): string {
    const parts = [s.codec_name.toUpperCase()];
    if (s.codec_type === "audio" && s.channels) parts.push(CHANNELS[s.channels] ?? `${s.channels} ch`);
    return parts.join(" · ");
  }

  // ── Inclusion ─────────────────────────────────────────────────────────────
  function toggleInclude(s: StreamInfo, incl: Set<number>, auto: Set<number>) {
    commit(setIncluded(edits, s.index, !incl.has(s.index), auto));
  }
  function setAll(kind: TrackKind, rows: StreamInfo[], on: boolean, auto: Set<number>) {
    let next = edits;
    for (const s of rows) next = setIncluded(next, s.index, on, auto);
    commit(next);
  }
  function resetKind(kind: TrackKind) {
    commit(clearIncluded(edits, file.streams, kind));
  }
  function kindHasManualInclude(rows: StreamInfo[]): boolean {
    return rows.some((s) => edits.edits[String(s.index)]?.included !== undefined);
  }

  // ── Ordre (sur toutes les pistes du type, cochées ou non) ─────────────────
  function move(kind: TrackKind, rows: StreamInfo[], from: number, to: number) {
    if (to < 0 || to >= rows.length) return;
    const next = moveItem(rows.map((r) => r.index), from, to);
    commit(kind === "audio" ? { ...edits, audio_order: next } : { ...edits, sub_order: next });
  }

  // ── Titre ─────────────────────────────────────────────────────────────────
  // Titre AUTOMATIQUE : celui que la sortie aura sans correction (mode des titres du profil,
  // codec mis à jour si la piste est ré-encodée : « JP FLAC 2.0 » → « JP AAC 2.0 »).
  function autoTitleOf(s: StreamInfo): string {
    return autoTrackTitle(s, {
      lang: langOf(s),
      mode: settings.trackTitleMode,
      audioRule: audioRules[String(s.index)],
      subtitleRule: subRules[String(s.index)],
    });
  }
  function titleOf(s: StreamInfo): string {
    return edits.edits[String(s.index)]?.title ?? autoTitleOf(s);
  }
  function setTitle(s: StreamInfo, value: string) {
    // Identique au titre automatique → plus de correction (la règle automatique reprend la main).
    commit(patchEdit(edits, s.index, { title: value === autoTitleOf(s) ? undefined : value }));
  }
  // Édition par double-clic : le titre est affiché en texte, un champ n'apparaît que le temps
  // de la modification (Entrée / clic ailleurs = valider, Échap = annuler).
  let editingIndex = $state<number | null>(null);
  let cancelEdit = false;
  function startEdit(s: StreamInfo, canEdit: boolean) {
    if (!canEdit) return;
    cancelEdit = false;
    editingIndex = s.index;
  }
  function finishEdit(s: StreamInfo, value: string) {
    if (editingIndex !== s.index) return;
    editingIndex = null;
    if (!cancelEdit) setTitle(s, value);
    cancelEdit = false;
  }
  function focusSelect(node: HTMLInputElement) {
    node.focus();
    node.select();
  }
  function resetTitle(s: StreamInfo) {
    commit(patchEdit(edits, s.index, { title: undefined }));
  }
  function titleHint(s: StreamInfo): string {
    if (edits.edits[String(s.index)]?.title !== undefined) return "Titre imposé à la main";
    const auto = autoTitleOf(s);
    return auto !== (s.title ?? "") ? `Mis à jour selon le profil (source : « ${s.title ?? ""} »)` : "Titre de la source";
  }

  // ── Drapeaux ──────────────────────────────────────────────────────────────
  function flagOf(s: StreamInfo, field: "default" | "forced"): boolean {
    return shownFlag(edits.edits[String(s.index)], field, sourceFlags(file.stream_extras, s.index));
  }
  function toggleDefault(s: StreamInfo, incl: Set<number>, rows: StreamInfo[]) {
    // La piste « défaut » est la seule de son type : seules les pistes de la sortie sont concernées.
    const siblings = rows.filter((r) => incl.has(r.index)).map((r) => r.index);
    commit(setDefaultFlag(edits, s.index, !flagOf(s, "default"), siblings));
  }
  function toggleForced(s: StreamInfo) {
    const next = !flagOf(s, "forced");
    const src = sourceFlags(file.stream_extras, s.index).forced ?? false;
    commit(patchEdit(edits, s.index, { forced: next === src ? undefined : next }));
  }

  function isEdited(s: StreamInfo): boolean {
    return edits.edits[String(s.index)] !== undefined;
  }

  function resetAll() {
    encoder.clearFileTrackEdits(file.path);
  }

  // ── Sous-titres externes ──────────────────────────────────────────────────
  function setExtOffset(path: string, secs: number) {
    filesStore.updateExternalSubOffset(file.path, path, secondsToOffsetMs(secs));
  }
  function removeExt(path: string) {
    filesStore.removeExternalSub(file.path, path);
  }
  const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;

  // ── Piste sélectionnée (volet de droite) ──────────────────────────────────
  // Un clic sur une ligne affiche, à droite, les détails techniques de la piste et — pour
  // l'audio — ses réglages propres (traitement, codec, décalage, normalisation).
  let selectedIndex = $state<number | null>(null);
  // Par défaut (aucun clic, ou piste disparue), le volet montre la vidéo.
  let selected = $derived(
    (selectedIndex === null ? undefined : file.streams.find((s) => s.index === selectedIndex)) ?? video ?? null,
  );

  /** Un clic sur un contrôle de la ligne (case, bouton, champ) ne change pas la sélection. */
  function onRowClick(e: MouseEvent, s: StreamInfo) {
    if ((e.target as HTMLElement).closest("button, input, label, textarea, select")) return;
    selectedIndex = s.index;
  }
  function onRowKey(e: KeyboardEvent, s: StreamInfo) {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      selectedIndex = s.index;
    }
  }

  let selEdit = $derived(selected ? edits.edits[String(selected.index)] : undefined);
  let selRule = $derived(selected?.codec_type === "audio" ? audioRules[String(selected.index)] : undefined);
  let selAudio = $derived(selRule ? effectiveAudio(selEdit, selRule) : null);
  let selSubRule = $derived(selected?.codec_type === "subtitle" ? subRules[String(selected.index)] : undefined);
  let selIncluded = $derived(
    !selected
      ? false
      : selected.codec_type === "audio"
        ? audioIncluded.has(selected.index)
        : selected.codec_type === "subtitle"
          ? subIncluded.has(selected.index)
          : true,
  );
  let selDetails = $derived.by(() => {
    if (!selected) return [];
    const lines = technicalDetails(selected, file.stream_extras?.find((x) => x.index === selected.index));
    if (selected.codec_type === "video") {
      if (file.fps) lines.push({ label: "Images/s", value: String(Math.round(file.fps * 1000) / 1000).replace(".", ",") });
      if (file.hdr_format) lines.push({ label: "HDR", value: file.hdr_format });
    }
    return lines;
  });

  // ── Réglages audio par piste ──────────────────────────────────────────────
  const CODEC_LABEL: Record<AudioCodec, string> = { aac: "AAC", ac3: "AC-3", opus: "Opus" };

  /** Copier / ré-encoder. Revenir à l'action de la règle du profil retire la correction. */
  function setAudioAction(s: StreamInfo, action: "copy" | "reencode") {
    const rule = audioRules[String(s.index)];
    if (!rule) return;
    commit(
      patchEdit(edits, s.index, {
        audio_action: action === rule.action ? undefined : action,
        // Copier n'a pas de codec cible : un choix de codec antérieur n'a plus de sens.
        ...(action === "copy" ? { audio_codec: undefined } : {}),
      }),
    );
  }
  function setAudioCodec(s: StreamInfo, codec: AudioCodec) {
    const rule = audioRules[String(s.index)];
    if (!rule) return;
    commit(patchEdit(edits, s.index, { audio_codec: codec === rule.targetCodec ? undefined : codec }));
  }
  function setNormalize(s: StreamInfo, on: boolean) {
    commit(patchEdit(edits, s.index, { normalize: on ? true : undefined }));
  }
  function setDelay(s: StreamInfo, secs: number) {
    const ms = secondsToDelayMs(secs);
    commit(patchEdit(edits, s.index, { audio_delay_ms: ms === 0 ? undefined : ms }));
  }
  function delaySecs(s: StreamInfo): number {
    return (edits.edits[String(s.index)]?.audio_delay_ms ?? 0) / 1000;
  }

  function fmtDelay(ms: number): string {
    return `${ms > 0 ? "+" : ""}${(ms / 1000).toString().replace(".", ",")} s`;
  }
  /** Pastilles de la ligne : réglages audio propres à la piste (rien si aucun). */
  function audioBadges(s: StreamInfo): string[] {
    const e = edits.edits[String(s.index)];
    const rule = audioRules[String(s.index)];
    if (!rule || !hasAudioSettings(e)) return [];
    const eff = effectiveAudio(e, rule);
    const out: string[] = [];
    if (e?.audio_action !== undefined || e?.audio_codec !== undefined || e?.normalize) {
      out.push(eff.action === "copy" ? "Copie" : CODEC_LABEL[eff.targetCodec]);
    }
    if (e?.normalize) out.push("Norm.");
    if (e?.audio_delay_ms) out.push(fmtDelay(e.audio_delay_ms));
    return out;
  }
</script>

<div class="panel" class:panel--ro={readonly} aria-label="Pistes — {file.filename}">
  <div class="panel-head">
    <span class="panel-title">Pistes du fichier</span>
    {#if editCount > 0}
      <span class="edited-badge" title="Corrections par rapport aux règles automatiques">
        {editCount} correction{editCount > 1 ? "s" : ""}
      </span>
    {/if}
    <span class="spacer"></span>
    {#if readonly}
      <span class="ro-note">Lecture seule (fichier non prêt)</span>
    {:else if editCount > 0}
      <button type="button" class="link-btn" onclick={resetAll} title="Tout remettre aux règles automatiques">
        <RotateCcw class="w-3 h-3" /> Tout réinitialiser
      </button>
    {/if}
  </div>

  <div class="split">
  <div class="list-col">
  <ul class="list" aria-label="Pistes">
    <!-- Vidéo : toujours conservée (non modifiable ici) -->
    {#if video}
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
      <li
        class="row row--video"
        class:row--selected={selected?.index === video.index}
        tabindex="0"
        aria-label="Détails de la piste vidéo"
        onclick={(e) => onRowClick(e, video)}
        onkeydown={(e) => onRowKey(e, video)}
      >
        <input type="checkbox" class="chk" checked disabled aria-label="Vidéo (toujours incluse)" />
        <span class="kind-ico" title="Vidéo"><Film class="w-3.5 h-3.5" /></span>
        <div class="meta-col">
          <span class="lang">Vidéo</span>
          <span class="tech">
            {video.codec_name.toUpperCase()}{video.width && video.height ? ` · ${video.width}×${video.height}` : ""} · #{video.index}
          </span>
        </div>
        <div class="recap" title={recapTitle}>
          <span class="recap-name">{presetName}</span>
          <span class="recap-line">{recapLine}</span>
        </div>
      </li>
    {/if}

    {#each groups as group (group.kind)}
      {#if group.rows.length > 0}
        <li class="group-head">
          <span class="group-label">
            {#if group.kind === "audio"}
              <Headphones class="w-3 h-3 opacity-70" />
            {:else}
              <MessageSquare class="w-3 h-3 opacity-70" />
            {/if}
            {group.label}
            <span class="count">{group.incl.size}/{group.rows.length}</span>
          </span>
          {#if !readonly}
            <span class="group-tools">
              <button type="button" class="link-btn" onclick={() => setAll(group.kind, group.rows, true, group.auto)}>Tout</button>
              <button type="button" class="link-btn" onclick={() => setAll(group.kind, group.rows, false, group.auto)}>Aucun</button>
              <button
                type="button"
                class="link-btn"
                disabled={!kindHasManualInclude(group.rows)}
                onclick={() => resetKind(group.kind)}
                title="Rendre les cases à la règle de langue"
              >Auto</button>
            </span>
          {/if}
        </li>

        {#each group.rows as s, i (s.index)}
          {@const on = group.incl.has(s.index)}
          <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex -->
          <li
            class="row {isEdited(s) ? 'row--edited' : ''} {on ? '' : 'row--off'}"
            class:row--selected={selected?.index === s.index}
            tabindex="0"
            aria-label="Détails de la piste #{s.index}"
            onclick={(e) => onRowClick(e, s)}
            onkeydown={(e) => onRowKey(e, s)}
          >
            <input
              type="checkbox"
              class="chk"
              checked={on}
              disabled={readonly}
              onchange={() => toggleInclude(s, group.incl, group.auto)}
              aria-label="Inclure la piste {group.label.toLowerCase()} #{s.index}"
              title={on ? "Incluse dans la sortie" : "Exclue de la sortie"}
            />

            <span class="kind-ico" title={group.label}>
              {#if group.kind === "audio"}<Headphones class="w-3.5 h-3.5" />{:else}<MessageSquare class="w-3.5 h-3.5" />{/if}
            </span>

            <div class="meta-col">
              <span class="lang">{langName(langOf(s))}</span>
              <span class="tech">{techLabel(s)} · #{s.index}</span>
              {#each audioBadges(s) as badge (badge)}
                <span class="chip" title="Réglage propre à cette piste">{badge}</span>
              {/each}
            </div>

            <div class="title-col">
              {#if editingIndex === s.index}
                <input
                  type="text"
                  class="title-input"
                  value={titleOf(s)}
                  placeholder="Sans titre"
                  aria-label="Titre de la piste #{s.index}"
                  use:focusSelect
                  onkeydown={(e) => {
                    const input = e.currentTarget as HTMLInputElement;
                    if (e.key === "Enter") input.blur();
                    else if (e.key === "Escape") { cancelEdit = true; input.blur(); }
                  }}
                  onblur={(e) => finishEdit(s, (e.currentTarget as HTMLInputElement).value)}
                />
              {:else}
                <span
                  class="title-text"
                  class:title-text--auto={edits.edits[String(s.index)]?.title === undefined && autoTitleOf(s) !== (s.title ?? "")}
                  class:title-text--empty={titleOf(s) === ""}
                  class:title-text--off={readonly || !on}
                  role="button"
                  tabindex={readonly || !on ? -1 : 0}
                  title="{titleHint(s)}{readonly || !on ? '' : ' — double-clic pour modifier'}"
                  ondblclick={() => startEdit(s, !readonly && on)}
                  onkeydown={(e) => { if (e.key === "Enter" || e.key === "F2") startEdit(s, !readonly && on); }}
                >{titleOf(s) || "Sans titre"}</span>
              {/if}
              {#if edits.edits[String(s.index)]?.title !== undefined && !readonly}
                <button type="button" class="mini-btn" onclick={() => resetTitle(s)} title="Rétablir le titre de la source" aria-label="Rétablir le titre de la source">
                  <RotateCcw class="w-3 h-3" />
                </button>
              {/if}
            </div>

            <div class="flags-col">
              <button
                type="button"
                class="flag-btn {flagOf(s, 'default') && on ? 'flag-btn--on' : ''}"
                aria-pressed={flagOf(s, "default")}
                disabled={readonly || !on}
                onclick={() => toggleDefault(s, group.incl, group.rows)}
                title="Piste lue par défaut par les lecteurs"
              >Défaut</button>
              <button
                type="button"
                class="flag-btn {flagOf(s, 'forced') && on ? 'flag-btn--on' : ''}"
                aria-pressed={flagOf(s, "forced")}
                disabled={readonly || !on}
                onclick={() => toggleForced(s)}
                title="Piste forcée (affichée même sans sous-titres activés)"
              >Forcé</button>
            </div>

            <div class="order-col">
              <button type="button" class="mini-btn" disabled={readonly || i === 0} onclick={() => move(group.kind, group.rows, i, i - 1)} aria-label="Monter" title="Monter">
                <ArrowUp class="w-3 h-3" />
              </button>
              <button type="button" class="mini-btn" disabled={readonly || i === group.rows.length - 1} onclick={() => move(group.kind, group.rows, i, i + 1)} aria-label="Descendre" title="Descendre">
                <ArrowDown class="w-3 h-3" />
              </button>
            </div>
          </li>
        {/each}

        {#if group.kind === "audio" && audioFallback}
          <li class="note">Aucune langue ne correspond : toutes les pistes audio seront incluses. Cochez-en pour choisir.</li>
        {/if}
      {/if}
    {/each}

    <!-- Sous-titres externes (hors filtre de langue) -->
    {#each extRows as ext (ext.path)}
      <li class="row row--ext">
        <input type="checkbox" class="chk" checked disabled aria-label="Sous-titre externe (toujours inclus)" />
        <span class="kind-ico" title="Sous-titre externe"><MessageSquare class="w-3.5 h-3.5" /></span>
        <div class="meta-col">
          <span class="lang">{langName(ext.language)}</span>
          <span class="tech">{ext.codec === "ass" ? "ASS" : "SRT"} · externe</span>
        </div>
        <div class="title-col">
          <span class="ext-name" title={ext.path}>{baseName(ext.path)}</span>
        </div>
        <div class="flags-col">
          <label class="ext-offset" title="Décalage de synchronisation en secondes (positif = plus tard, négatif = plus tôt)">
            <input
              type="number"
              class="offset-input"
              step="0.1"
              min="-600"
              max="600"
              placeholder="0"
              disabled={readonly}
              aria-label="Décalage de {baseName(ext.path)} en secondes"
              value={(ext.offset_ms ?? 0) / 1000}
              onchange={(e) => {
                const input = e.target as HTMLInputElement;
                setExtOffset(ext.path, input.valueAsNumber);
                // Valeur réellement retenue (bornée / arrondie par le store).
                const stored = file.external_subs?.find((x) => x.path === ext.path)?.offset_ms ?? 0;
                input.value = String(stored / 1000);
              }}
            />
            <span>s</span>
          </label>
        </div>
        <div class="order-col">
          <button type="button" class="mini-btn" disabled={readonly} onclick={() => removeExt(ext.path)} aria-label="Retirer ce sous-titre externe" title="Retirer ce sous-titre externe">
            <Trash2 class="w-3 h-3" />
          </button>
        </div>
      </li>
    {/each}

    {#if audioRows.length === 0 && subRows.length === 0 && extRows.length === 0}
      <li class="note">Ce fichier ne contient ni piste audio ni sous-titres.</li>
    {/if}
  </ul>
  </div>

  <aside class="detail" aria-label="Détails de la piste sélectionnée">
    {#if selected}
      {@const sel = selected}
      <div class="detail-head">
        <span class="kind-ico">
          {#if sel.codec_type === "video"}<Film class="w-3.5 h-3.5" />
          {:else if sel.codec_type === "audio"}<Headphones class="w-3.5 h-3.5" />
          {:else}<MessageSquare class="w-3.5 h-3.5" />{/if}
        </span>
        <span class="detail-title">{sel.codec_type === "video" ? "Vidéo" : langName(langOf(sel))}</span>
        <span class="tech">#{sel.index}</span>
      </div>

      <section class="detail-sec">
        <h4 class="detail-h">Détails techniques</h4>
        <dl class="kv">
          {#each selDetails as d (d.label)}
            <dt>{d.label}</dt>
            <dd>{d.value}</dd>
          {/each}
        </dl>
        {#if !file.stream_extras?.length}
          <p class="note">Informations détaillées indisponibles pour ce fichier.</p>
        {/if}
      </section>

      {#if sel.codec_type === "audio" && selAudio && selRule}
        <section class="detail-sec">
          <div class="detail-h-row">
            <h4 class="detail-h">Réglages de la piste</h4>
            {#if !readonly && hasAudioSettings(selEdit)}
              <button type="button" class="link-btn" onclick={() => commit(clearAudioSettings(edits, sel.index))} title="Remettre cette piste aux règles du profil">
                <RotateCcw class="w-3 h-3" /> Réinitialiser
              </button>
            {/if}
          </div>

          {#if audioFallback}
            <p class="note">Aucune langue ne correspond : ces réglages s'appliqueront dès que des pistes seront cochées.</p>
          {:else if !selIncluded}
            <p class="note">Piste exclue de la sortie : ces réglages n'auront aucun effet.</p>
          {/if}

          <div class="field">
            <span class="field-label">Traitement</span>
            <div class="seg" role="group" aria-label="Traitement de la piste audio">
              <button
                type="button"
                class="seg-btn"
                class:seg-btn--on={selAudio.action === "copy"}
                aria-pressed={selAudio.action === "copy"}
                disabled={readonly || selEdit?.normalize === true}
                onclick={() => setAudioAction(sel, "copy")}
                title="Copier la piste telle quelle (sans perte)"
              >Copier</button>
              <button
                type="button"
                class="seg-btn"
                class:seg-btn--on={selAudio.action === "reencode"}
                aria-pressed={selAudio.action === "reencode"}
                disabled={readonly}
                onclick={() => setAudioAction(sel, "reencode")}
                title="Ré-encoder la piste"
              >Ré-encoder</button>
            </div>
          </div>

          {#if selAudio.action === "reencode"}
            <div class="field">
              <label class="field-label" for="trk-codec">Codec</label>
              <select
                id="trk-codec"
                class="sel"
                disabled={readonly}
                value={selAudio.targetCodec}
                onchange={(e) => setAudioCodec(sel, (e.currentTarget as HTMLSelectElement).value as AudioCodec)}
              >
                {#each Object.entries(CODEC_LABEL) as [code, label] (code)}
                  <option value={code}>{label}</option>
                {/each}
              </select>
              <span class="hint" title="Débit de sortie : réglage du profil">{settings.audioBitrate} kb/s</span>
            </div>
          {/if}

          <div class="field">
            <label class="field-label" for="trk-delay">Décalage</label>
            <span class="ext-offset" title="Décalage de synchronisation : positif = plus tard. Conserve la copie.">
              <input
                id="trk-delay"
                type="number"
                class="offset-input"
                step="0.1"
                min="-600"
                max="600"
                placeholder="0"
                disabled={readonly}
                value={delaySecs(sel)}
                onchange={(e) => {
                  const input = e.currentTarget as HTMLInputElement;
                  setDelay(sel, input.valueAsNumber);
                  // Valeur réellement retenue (bornée / arrondie).
                  input.value = String(delaySecs(sel));
                }}
              />
              <span>s</span>
            </span>
          </div>

          <div class="field">
            <label class="check-line" title="EBU R128, −16 LUFS (une passe) — ré-encode la piste">
              <input
                type="checkbox"
                class="chk"
                checked={selEdit?.normalize === true}
                disabled={readonly}
                onchange={(e) => setNormalize(sel, (e.currentTarget as HTMLInputElement).checked)}
              />
              <span>Normaliser le volume</span>
            </label>
          </div>
          {#if selAudio.forcedByNormalize}
            <p class="note">La copie est impossible avec la normalisation : la piste sera ré-encodée en {CODEC_LABEL[selAudio.targetCodec]}.</p>
          {/if}
        </section>
      {:else if sel.codec_type === "subtitle" && selSubRule}
        <section class="detail-sec">
          <h4 class="detail-h">Traitement</h4>
          <p class="detail-p">
            {selSubRule.action === "copy" ? "Copié tel quel" : `Converti en ${selSubRule.targetCodec.toUpperCase()}`}
            <span class="hint">(règle du profil)</span>
          </p>
        </section>
      {/if}
    {:else}
      <p class="detail-empty">Cliquez sur une piste pour voir ses détails techniques{readonly ? "" : " et régler son traitement"}.</p>
    {/if}
  </aside>
  </div>
</div>

<style>
  .panel {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 4px 8px 6px 4px;
    background: color-mix(in srgb, var(--color-panel2) 70%, transparent);
    border-left: 2px solid var(--color-accent);
    cursor: default;
  }
  .panel--ro .row { opacity: 0.8; }

  /* Vue séparée : liste des pistes à gauche, détail de la piste cliquée à droite. */
  .split {
    display: grid;
    /* Toujours deux colonnes, même en fenêtre réduite : le volet rétrécit (jusqu'à 200 px). */
    grid-template-columns: minmax(0, 1fr) minmax(200px, 320px);
    gap: 8px;
    align-items: start;
  }
  /* Si la fenêtre est vraiment très étroite, la liste défile plutôt que de passer sous le volet. */
  .list-col { min-width: 0; overflow-x: auto; }

  .panel-head { display: flex; align-items: center; gap: 8px; }
  .panel-title {
    font-size: var(--fs-2xs);
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--color-subtext2);
  }
  .spacer { flex: 1; }
  .ro-note { font-size: var(--fs-2xs); font-style: italic; color: var(--color-subtext2); }

  .edited-badge {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    padding: 1px 7px;
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    color: var(--color-accent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 25%, var(--color-border));
  }

  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 1px; }

  .group-head {
    display: flex; align-items: center; justify-content: space-between;
    margin-top: 3px; padding: 0 2px;
  }
  .group-label {
    display: inline-flex; align-items: center; gap: 5px;
    font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext);
  }
  .count { font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .group-tools { display: inline-flex; gap: 10px; }

  .link-btn {
    display: inline-flex; align-items: center; gap: 4px;
    padding: 0; border: none; background: transparent; cursor: pointer;
    font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .link-btn:hover:not(:disabled) { color: var(--color-accent); }
  .link-btn:disabled { opacity: 0.35; cursor: default; }

  .row {
    display: grid;
    grid-template-columns: auto auto minmax(90px, 0.9fr) minmax(70px, 1.6fr) auto auto;
    align-items: center;
    gap: 6px;
    padding: 1px 6px;
    border-radius: var(--radius-sm);
    border: 1px solid transparent;
    background: var(--color-panel2);
  }
  .row--video { grid-template-columns: auto auto auto 1fr; }
  .row--edited { border-color: color-mix(in srgb, var(--color-accent) 35%, var(--color-border)); }
  .row { cursor: pointer; }
  .row--video { cursor: pointer; }
  .row--ext { cursor: default; }
  .row:focus-visible { outline: none; border-color: var(--color-accent); }
  .row--selected {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 8%, var(--color-panel2));
  }
  .row--off { opacity: 0.55; }
  .row--off:hover { opacity: 0.8; }

  .chk { width: 14px; height: 14px; margin: 0; accent-color: var(--color-accent); cursor: pointer; }
  .chk:disabled { cursor: default; }
  .kind-ico { display: inline-flex; color: var(--color-subtext2); }
  .recap { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .recap-name {
    flex: 0 0 auto; font-size: var(--fs-2xs); font-weight: 600; color: var(--color-accent);
    padding: 0 7px; border-radius: var(--radius-full);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 25%, var(--color-border));
  }
  .recap-line {
    min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-subtext2);
  }

  .meta-col { display: flex; flex-direction: row; align-items: baseline; gap: 6px; min-width: 0; overflow: hidden; }
  .chip {
    flex: 0 0 auto;
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs);
    padding: 0 6px; border-radius: var(--radius-full);
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 25%, var(--color-border));
  }
  .lang { font-size: var(--fs-xs); color: var(--color-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tech { font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; }

  .title-col { display: flex; align-items: center; gap: 4px; min-width: 0; }
  .title-text {
    flex: 1; min-width: 0; cursor: default;
    font-size: var(--fs-xs); color: var(--color-text);
    padding: 1px 6px; border-radius: var(--radius-sm); border: 1px solid transparent;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .title-text:hover:not(.title-text--off) { border-color: var(--color-border); background: var(--color-surface); }
  .title-text:focus-visible { outline: none; border-color: var(--color-accent); }
  .title-text--empty { font-style: italic; color: var(--color-subtext2); }
  /* Titre mis à jour automatiquement par le profil (≠ titre de la source). */
  .title-text--auto { color: var(--color-accent); }
  .title-input {
    flex: 1; min-width: 0;
    font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs);
    padding: 1px 6px; border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface); color: var(--color-text); outline: none;
  }
  .title-input:focus { border-color: var(--color-accent); }

  .ext-name {
    flex: 1; min-width: 0;
    font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .ext-offset {
    display: inline-flex; align-items: center; gap: 3px;
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-subtext2);
  }
  .offset-input {
    width: 58px;
    font-family: var(--font-mono), monospace; font-size: var(--fs-xs); text-align: right;
    padding: 1px 6px; border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface); color: var(--color-text); outline: none;
  }
  .offset-input:focus { border-color: var(--color-accent); }

  .flags-col { display: flex; gap: 4px; }
  .flag-btn {
    padding: 0 7px; border-radius: var(--radius-full);
    border: 1px solid var(--color-border);
    background: var(--color-surface); color: var(--color-subtext);
    font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs);
    cursor: pointer; user-select: none;
    transition:
      background calc(0.1s * var(--motion-scale, 1)),
      border-color calc(0.12s * var(--motion-scale, 1)),
      color calc(0.1s * var(--motion-scale, 1));
  }
  .flag-btn:hover:not(:disabled) { border-color: var(--color-subtext2); color: var(--color-text); }
  .flag-btn:disabled { cursor: default; opacity: 0.6; }
  .flag-btn--on {
    background: color-mix(in srgb, var(--color-accent) 15%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 30%, var(--color-border));
    color: var(--color-accent); font-weight: 500;
  }

  .order-col { display: flex; align-items: center; gap: 3px; }
  .mini-btn {
    width: 18px; height: 18px; flex-shrink: 0;
    display: inline-flex; align-items: center; justify-content: center;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border);
    background: var(--color-surface); color: var(--color-subtext); cursor: pointer;
  }
  .mini-btn:hover:not(:disabled) { color: var(--color-text); border-color: var(--color-subtext2); }
  .mini-btn:disabled { opacity: 0.35; cursor: default; }

  /* ── Volet de détail ───────────────────────────────────────────────────── */
  .detail {
    position: sticky; top: 0;
    /* Hauteur FIXE, quel que soit le contenu : l'interface ne saute pas d'une piste à l'autre.
       Elle suit la hauteur de la fenêtre (de 9 à 15 rem) pour rester raisonnable en fenêtre
       réduite ; si le contenu dépasse, le volet défile à l'intérieur. */
    height: var(--track-detail-h, clamp(9rem, 22vh, 15rem));
    overflow-y: auto;
    scrollbar-gutter: stable;
    box-sizing: border-box;
    display: flex; flex-direction: column; gap: 4px;
    padding: 4px 7px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-panel2);
    min-width: 0;
  }
  .detail-head { display: flex; align-items: center; gap: 6px; line-height: 1.2; }
  .detail-title { font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .detail-empty { margin: 0; font-size: var(--fs-xs); font-style: italic; line-height: 1.4; color: var(--color-subtext2); }
  .detail-sec { display: flex; flex-direction: column; gap: 2px; }
  .detail-h {
    margin: 0;
    font-size: var(--fs-2xs); font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase;
    color: var(--color-subtext2);
  }
  .detail-h-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .detail-p { margin: 0; font-size: var(--fs-xs); color: var(--color-text); }

  .kv { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0 8px; margin: 0; line-height: 1.3; }
  .kv dt { font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; }
  .kv dd {
    margin: 0; min-width: 0; text-align: right;
    font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-text);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }

  .field { display: flex; align-items: center; flex-wrap: wrap; gap: 2px 6px; min-height: 20px; }
  .field-label { flex: 0 0 58px; font-size: var(--fs-2xs); color: var(--color-subtext); }
  .hint { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .check-line { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-2xs); color: var(--color-text); cursor: pointer; }

  .seg { display: inline-flex; border-radius: var(--radius-full); border: 1px solid var(--color-border); overflow: hidden; }
  .seg-btn {
    padding: 0 8px;
    border: none; background: var(--color-surface); color: var(--color-subtext);
    font-family: var(--font-ui), sans-serif; font-size: var(--fs-2xs); cursor: pointer;
  }
  .seg-btn + .seg-btn { border-left: 1px solid var(--color-border); }
  .seg-btn:hover:not(:disabled):not(.seg-btn--on) { color: var(--color-text); }
  .seg-btn:disabled { opacity: 0.45; cursor: default; }
  .seg-btn--on {
    background: color-mix(in srgb, var(--color-accent) 15%, transparent);
    color: var(--color-accent); font-weight: 500;
  }

  .sel {
    font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs);
    padding: 1px 6px; border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface); color: var(--color-text); outline: none;
  }
  .sel:focus { border-color: var(--color-accent); }

  .detail .note { font-size: var(--fs-2xs); line-height: 1.3; padding: 0; }
  .note { font-size: var(--fs-xs); font-style: italic; line-height: 1.4; color: var(--color-subtext2); padding: 2px 4px; }
</style>
