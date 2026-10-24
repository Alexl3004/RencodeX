<script lang="ts">
  import { tick, onMount } from "svelte";
  import { Badge, Button, Field, Note, Segmented, SettingGroup, SettingPage, SettingRow, Switch, TabView } from "#components/base";
  import { PRESET_EDITOR_TABS } from "#lib/ui/windowTabs";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { revealElement } from "#lib/searchHighlight";
  import { presetsAutoRequest, presetsEditorRequest } from "#lib/stores/app/presetsEditor.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { ask } from "@tauri-apps/plugin-dialog";
  import PresetWizard from "./PresetWizard.svelte";
  import {
    initialWizard, goNext, goPrev, goTo, canCreate, canAbandon,
    type WizardContext,
  } from "#lib/stores/app/presetWizardModel";
  import PresetContainer from "./PresetContainer.svelte";
  import PresetTracks from "./PresetTracks.svelte";
  import PresetSubtitles from "./PresetSubtitles.svelte";
  import PresetDefaultAudio from "./PresetDefaultAudio.svelte";
  import type { MultipassMode, EncodePreset, AudioCodecRules, AudioPreset } from "#lib/stores/types";
  import { ArrowLeft, Check, X } from "@lucide/svelte";
  import { PRESET_ICONS } from "#lib/stores/encoding/presetIcons";
  import PresetsList from "./PresetsList.svelte";
  import AutoAssignment from "./AutoAssignment.svelte";
  import { crfScale, crfBandIndex, H264_CRF_OFFSET } from "#lib/stores/encoding/crfScale";
  import { hasMetadataSettings } from "#lib/stores/encoding/outputMetadata";


  /** Couleurs des tranches de qualité (mêmes 5 teintes pour tous les codecs, du meilleur au plus compact). */
  const CRF_BAND_COLORS = [
    "var(--color-success)",
    "color-mix(in srgb, var(--color-success) 60%, var(--color-warning))",
    "var(--color-warning)",
    "color-mix(in srgb, var(--color-warning) 55%, var(--color-danger))",
    "var(--color-danger)",
  ];

  const speedMeta: Record<string, { label: string; speed: number }> = {
    p1: { label: "Ultra rapide", speed: 7 },
    p2: { label: "Très rapide", speed: 6 },
    p3: { label: "Rapide", speed: 5 },
    p4: { label: "Normal+", speed: 4 },
    p5: { label: "Normal", speed: 3 },
    p6: { label: "Lent", speed: 2 },
    p7: { label: "Très lent", speed: 1 },
  };

  const MULTIPASS_OPTIONS: {
    val: MultipassMode;
    label: string;
    hint: string;
  }[] = [
    { val: "disabled", label: "Désactivé", hint: "passe unique" },
    { val: "qres", label: "¼ résolution", hint: "analyse rapide" },
    { val: "fullres", label: "Pleine rés.", hint: "qualité maximum" },
  ];

  const VIDEO_MODES = [
    { id: "encode", label: "Encoder" },
    { id: "copy", label: "Copier (Remux)" },
  ] as const;
  const VIDEO_CODECS = [
    { id: "hevc", label: "H.265", hint: "HEVC" },
    { id: "h264", label: "H.264", hint: "AVC" },
  ] as const;
  const SPEEDS = ["p1", "p2", "p3", "p4", "p5", "p6", "p7"].map((p) => ({ id: p, label: p.toUpperCase() }));
  const AUDIO_BITRATES = [128, 192, 256, 320];
  const BITRATE_OPTIONS = AUDIO_BITRATES.map((b) => ({ id: b, label: `${b}k` }));
  const MULTIPASS_SEG = MULTIPASS_OPTIONS.map((o) => ({ id: o.val, label: o.label }));

  const AUDIO_PRESET_HINTS: Record<string, string> = {
    audio_copy_all: "aucune perte",
    audio_reencode_all: "toutes les pistes en AAC",
    audio_smart: "copie AAC/AC3, réencode le reste",
  };

  // ── État dérivé du store ─────────────────────────────────────────────────
  // null = réglages personnalisés, sinon id du préréglage actif
  let activeId = $derived(encoder.activePresetId);
  let allPresetsFlat = $derived(encoder.allEncodePresets());

  // Échelle propre au codec : en H.264 les tranches sont décalées de 3 points vers le bas.
  let scale = $derived(crfScale(encoder.videoCodec));
  let currentBand = $derived.by(() => {
    const i = crfBandIndex(encoder.crf, encoder.videoCodec);
    return { label: scale.bands[i].label, color: CRF_BAND_COLORS[i] };
  });

  // ── État local de l'éditeur ──────────────────────────────────────────────
  // L'éditeur est ouvert d'office si les réglages sont déjà personnalisés.
  let editorOpen = $state(encoder.activePresetId === null);
  let editTargetId = $state<string | null>(null); // préréglage en cours de modification
  let nameInput = $state("");
  let iconInput = $state<string | null>(null); // icône choisie dans l'éditeur (null = aucune)
  let confirmDelete = $state<string | null>(null);

  let editTarget = $derived(
    allPresetsFlat.find((p) => p.id === editTargetId) ?? null,
  );

  // Dolby Vision : détection dans les fichiers chargés (information, ne bloque rien)
  /** Réencodage en H.264 (NVENC 8 bits) : ni HDR ni Dolby Vision en sortie. */
  let isH264 = $derived(encoder.videoMode !== "copy" && encoder.videoCodec === "h264");

  let hasDvFiles = $derived(
    encoder.files.some((f) => f.hdr_format?.includes("DV") || f.hdr_format?.includes("Dolby")),
  );

  // Onglet courant de l'éditeur (« Général » à l'ouverture).
  let edTab = $state("");

  // ── Options additionnelles embarquées dans le préréglage ─────────────────
  let includeContainer = $state(false);
  let includeMetadata = $state(false);
  let includeLangs = $state(false);
  let includeNaming = $state(false);

  let trimmedName = $derived(nameInput.trim());
  let nameTaken = $derived(
    trimmedName.length > 0 &&
      allPresetsFlat.some(
        (p) =>
          p.id !== editTargetId &&
          p.label.trim().toLowerCase() === trimmedName.toLowerCase(),
      ),
  );
  let canSave = $derived(trimmedName.length > 0 && !nameTaken);

  // ── Assistant de création ────────────────────────────────────────────────
  // Création (aucun préréglage ciblé) = assistant par étapes ; modification = éditeur classique, inchangé.
  let wiz = $state(initialWizard());
  let wizardActive = $derived(editorOpen && editTargetId === null);
  let wizCtx = $derived<WizardContext>({ name: nameInput, nameTaken, icon: iconInput });

  function wizNext() { wiz = goNext(wiz, wizCtx); }
  function wizPrev() { wiz = goPrev(wiz); }
  function wizGoto(i: number) { wiz = goTo(wiz, i); }

  /** « Abandonner la création ? » — seule confirmation, partagée par la fermeture de la fenêtre et une nouvelle demande de création. */
  const confirmAbandon = (): Promise<boolean> =>
    ask("Le préréglage ne sera pas créé. Les réglages déjà modifiés restent appliqués à l'encodage.", {
      title: "Abandonner la création ?",
      kind: "warning",
      okLabel: "Abandonner",
      cancelLabel: "Continuer",
    });
  const mayAbandon = (): Promise<boolean> => canAbandon(wizardActive, wiz, wizCtx, confirmAbandon);

  // Fermer la fenêtre (×, Échap, menus) = abandonner : la garde est consultée AVANT la fermeture ; refus → on reste.
  onMount(() => {
    windows.registerGuard("encoding-presets", mayAbandon);
    return () => windows.unregisterGuard("encoding-presets", mayAbandon);
  });

  // ── Audio du préréglage (édité directement ici, synchronisé avec l'onglet Audio) ──
  let audioPresets = $derived(encoder.allAudioPresets());
  function rulesMatch(a: AudioCodecRules, b: AudioCodecRules): boolean {
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    return ka.every((k) => b[k] && a[k].action === b[k].action && a[k].targetCodec === b[k].targetCodec);
  }
  let activeAudioPresetId = $derived(
    audioPresets.find((p: AudioPreset) => rulesMatch(p.rules, encoder.audioCodecRules))?.id ?? null,
  );
  let audioReencodes = $derived(
    Object.values(encoder.audioCodecRules).some((r) => r.action === "reencode"),
  );

  // ── Éditeur : scroll + surbrillance ──────────────────────────────────────
  // L'éditeur s'affiche sous les listes de préréglages : sans ce scroll, « Modifier » semble ne rien faire.
  let editorEl = $state<HTMLDivElement | null>(null);

  /** Amène l'éditeur à l'écran (onglet « Général », 1er groupe surligné) ; focus sur « Nom » sauf saisie en cours ailleurs. */
  async function revealEditor() {
    await tick();
    const first = editorEl?.querySelector<HTMLElement>("section");
    if (!first) return;
    revealElement(first, { block: "start", focus: editorEl?.querySelector<HTMLElement>("#preset-name") });
  }

  /** Ouvre l'éditeur à la demande d'une recherche (groupes Audio / Conteneur) : sans changer le préréglage actif. */
  function openEditorForCurrent() {
    if (editorOpen) return;
    const current = activeId ? allPresetsFlat.find((p) => p.id === activeId) : undefined;
    if (current) beginEdit(current);
    else beginNew();
  }

  // Vue « Attribution automatique » (lot 4) : remplace la liste comme le fait l'éditeur (pas un onglet de plus).
  let autoOpen = $state(false);

  $effect(() => {
    if (!presetsAutoRequest.pending) return;
    presetsAutoRequest.pending = false;
    void showAuto();
  });

  /** Affiche la vue d'attribution ; un assistant de création entamé demande confirmation (même garde que la fermeture). */
  async function showAuto() {
    if (!(await mayAbandon())) return;
    editorOpen = false;
    editTargetId = null;
    nameInput = "";
    wiz = initialWizard();
    autoOpen = true;
  }

  $effect(() => {
    if (!presetsEditorRequest.pending) return;
    const create = presetsEditorRequest.create;
    presetsEditorRequest.pending = false;
    presetsEditorRequest.create = false;
    // Création demandée (menu Presets) : nouvel éditeur vide, indépendamment de activePresetId.
    if (create) startNew();
    else openEditorForCurrent();
  });

  /** Ouvre l'assistant de création à partir des réglages actuels (confirmation si un assistant entamé serait écrasé). */
  async function startNew() {
    if (!(await mayAbandon())) return;
    beginNew();
    void revealEditor();
  }

  function beginNew() {
    if (activeId !== null) encoder.markCustom();
    editTargetId = null;
    nameInput = "";
    iconInput = null;
    confirmDelete = null;
    includeContainer = false;
    includeMetadata = false;
    includeLangs = false;
    includeNaming = false;
    edTab = "general";
    wiz = initialWizard();
    autoOpen = false;
    editorOpen = true;
  }

  /** Charge un préréglage dans l'éditeur pour le modifier (intégré ou créé). */
  function startEdit(p: EncodePreset) {
    beginEdit(p);
    void revealEditor();
  }

  function beginEdit(p: EncodePreset) {
    encoder.applyPreset(p.id);
    editTargetId = p.id;
    nameInput = p.label;
    iconInput = p.icon ?? null;
    confirmDelete = null;
    includeContainer = p.container !== undefined;
    includeMetadata = hasMetadataSettings(p);
    includeLangs = p.defaultAudioLangs !== undefined || p.defaultSubLangs !== undefined || p.defaultSubLang !== undefined || p.defaultAudioRules !== undefined;
    includeNaming = p.useTemplate !== undefined || p.namingTemplates !== undefined;
    edTab = "general";
    autoOpen = false;
    editorOpen = true;
  }

  /** Bouton « Annuler » de la MODIFICATION (la création n'en a pas : fermer la fenêtre l'abandonne). */
  function cancelEditor() {
    // On revient aux valeurs enregistrées du préréglage.
    if (editTargetId && editTarget) encoder.applyPreset(editTargetId);
    editorOpen = false;
    editTargetId = null;
    nameInput = "";
  }

  function currentExtraOpts() {
    return { includeContainer, includeMetadata, includeLangs, includeNaming };
  }

  function saveAsNew() {
    if (!canSave) return;
    // Création : toutes les étapes de l'assistant doivent avoir été visitées (« Enregistrer comme nouveau » en modification : non concerné).
    if (wizardActive && !canCreate(wiz, wizCtx)) return;
    const created = encoder.saveEncodePreset(trimmedName, currentExtraOpts());
    if (created && iconInput) encoder.setEncodePresetIcon(created.id, iconInput);
    iconInput = null;
    editorOpen = false;
    editTargetId = null;
    nameInput = "";
    wiz = initialWizard();
  }

  function saveChanges() {
    if (!canSave || !editTargetId) return;
    encoder.renameEncodePreset(editTargetId, trimmedName);
    encoder.setEncodePresetIcon(editTargetId, iconInput);
    encoder.overwriteEncodePreset(editTargetId, currentExtraOpts());
    editorOpen = false;
    editTargetId = null;
    nameInput = "";
  }

  function removePreset(id: string) {
    encoder.deleteEncodePreset(id);
    confirmDelete = null;
    if (editTargetId === id) {
      editTargetId = null;
      nameInput = "";
    }
  }

  let audioSegOptions = $derived(audioPresets.map((ap: AudioPreset) => ({ id: ap.id, label: ap.label })));
  let audioHint = $derived(
    audioPresets.find((ap: AudioPreset) => ap.id === activeAudioPresetId)
      ? (AUDIO_PRESET_HINTS[activeAudioPresetId as string] ?? "règles personnalisées")
      : "règles personnalisées",
  );
  // ── Onglets ──────────────────────────────────────────────────────────────
  // Liste : ids/libellés dans WINDOW_TABS["encoding-presets"] ; éditeur : PRESET_EDITOR_TABS (« Qualité » masqué en mode copie).
  // Les snippets sont déclarés dans le gabarit : on ne les lit que dans ce $derived (évalué au rendu), jamais à l'initialisation du script.
  let edTabs = $derived.by(() => {
    const content = {
      general: edGeneral, video: edVideo, quality: edQuality, format: edFormat, metadata: edMetadata,
      tracks: edTracks, audiorules: edAudioRules, audiostart: edAudioStart, subs: edSubs,
    };
    return PRESET_EDITOR_TABS.filter((t) => t.id !== "quality" || encoder.videoMode !== "copy").map((t) => ({ ...t, content: content[t.id] }));
  });
</script>

<!-- ── Vue éditeur : un onglet par thème ; la barre d'actions reste visible sous les onglets. ── -->
{#snippet grpIdentity()}
    <SettingGroup
      title={editTarget ? `Modifier « ${editTarget.label} »` : "Nouveau préréglage"}
      description="Les changements s'appliquent tout de suite à l'encodage. Enregistrez-les pour les retrouver plus tard."
    >
      <SettingRow title="Nom" for="preset-name" stacked>
        <Field size="lg" invalid={nameTaken} class="w-full"
          id="preset-name"
          bind:value={nameInput}
          maxlength={40}
          placeholder="Ex : Anime 1080p, Séries légères…"
          onkeydown={(e) => {
            if (e.key !== "Enter") return;
            if (editTarget) saveChanges();
            else wizNext(); // création : Entrée = « Suivant » (jamais de création directe sans avoir visité les étapes)
          }}
        />
        {#snippet below()}
          {#if nameTaken}<Note tone="warn">Un préréglage porte déjà ce nom.</Note>{/if}
        {/snippet}
      </SettingRow>

      <!-- Icône (colonne « Préréglage » du tableau) -->
      <SettingRow title="Icône" description="Affichée dans la colonne « Préréglage » du tableau." stacked>
        <div class="icon-grid" role="radiogroup" aria-label="Icône du préréglage">
          <button
            type="button"
            class="icon-choice"
            class:icon-choice--on={iconInput === null}
            role="radio"
            aria-checked={iconInput === null}
            title="Aucune icône"
            onclick={() => (iconInput = null)}
          ><X size={13} aria-hidden="true" /></button>
          {#each PRESET_ICONS as ic (ic.key)}
            {@const Ico = ic.component}
            <button
              type="button"
              class="icon-choice"
              class:icon-choice--on={iconInput === ic.key}
              role="radio"
              aria-checked={iconInput === ic.key}
              aria-label={ic.label}
              title={ic.label}
              onclick={() => (iconInput = ic.key)}
            ><Ico size={14} aria-hidden="true" /></button>
          {/each}
        </div>
      </SettingRow>
    </SettingGroup>
{/snippet}
{#snippet grpAdvanced()}
    <SettingGroup
      title="Options avancées"
      description="Coché : appliquer ce réglage à chaque activation du préréglage (utile pour un préréglage « copie » qui doit aussi renommer en masse). Décoché : le préréglage n'y touche pas. Conteneur, métadonnées et pistes se mémorisent dans leurs groupes ci-dessus."
    >
      <SettingRow
        title="Renommage en masse"
        description={encoder.useTemplate ? "Modèle de nommage libre actif." : "Tags de nommage standards."}
      >
        <Switch checked={includeNaming} label="Mémoriser le renommage en masse" onchange={(v) => (includeNaming = v)} />
      </SettingRow>
    </SettingGroup>
{/snippet}
{#snippet edGeneral()}
    {@render grpIdentity()}
    {@render grpAdvanced()}
    <Note>
      Le préréglage enregistre le mode vidéo choisi ci-dessus, ainsi que les règles audio et le bitrate audio en cours (onglet Audio).
      Les réglages « globaux » (règles par codec et extraction des sous-titres) et ceux d'un groupe dont « Mémoriser avec ce préréglage » est coupé
      s'appliquent immédiatement et ne sont pas annulés par « Annuler ».
    </Note>

{/snippet}
{#snippet grpVideoMode()}
    <SettingGroup title="Mode vidéo">
      <SettingRow
        title="Mode vidéo"
        description={encoder.videoMode === "copy"
          ? "Mode copie : CRF, vitesse, AQ et multipass sont ignorés — la vidéo est copiée telle quelle. Choisissez ci-dessous si l'audio est copié ou réencodé."
          : "Ré-encode la vidéo avec NVENC (CRF, vitesse, AQ). Le codec se choisit ci-dessous."}
      >
        <Segmented options={VIDEO_MODES} value={encoder.videoMode} onchange={(m) => encoder.setVideoMode(m)} label="Mode vidéo" />
      </SettingRow>

      <!-- Codec : sans objet en copie (la vidéo n'est pas réencodée) -->
      {#if encoder.videoMode !== "copy"}
        <SettingRow
          title="Codec"
          description={isH264
            ? "H.264 / AVC (h264_nvenc) : compatibilité maximale, fichiers plus lourds qu'en H.265 à qualité égale."
            : "H.265 / HEVC (hevc_nvenc) : meilleure compression, 10 bits, HDR et Dolby Vision possibles."}
        >
          <Segmented options={VIDEO_CODECS} value={encoder.videoCodec} onchange={(c) => encoder.setVideoCodec(c)} label="Codec vidéo" />
        </SettingRow>
        {#if isH264}
          <Note tone="warn">
            H.264 : sortie en 8 bits uniquement, sans HDR ni Dolby Vision. Aucun tone-mapping n'est appliqué :
            réservez ce codec aux sources SDR. Une carte NVIDIA compatible h264_nvenc est requise
            (test dans Réglages › FFmpeg).
          </Note>
        {/if}
      {/if}

      <!-- Dolby Vision : mémorisé avec le préréglage -->
      <SettingRow
        title="Dolby Vision"
        description={encoder.videoMode === "copy"
          ? "Préserver Dolby Vision : en mode copie, les métadonnées sont conservées nativement."
          : isH264
          ? "Sans objet en H.264 : la sortie est en 8 bits, sans HDR ni Dolby Vision."
          : "Préserver Dolby Vision (réencodage NVENC : ajoute -dolbyvision_profile 8 -strict experimental). Certains pilotes ou versions de FFmpeg ne le supportent pas — en cas d'erreur, désactivez-le."}
      >
        {#if hasDvFiles}<Badge tone="on">DV détecté</Badge>{/if}
        <Switch checked={encoder.preserveDv && !isH264} disabled={isH264} label="Préserver Dolby Vision" onchange={(v) => encoder.setPreserveDv(v)} />
      </SettingRow>
    </SettingGroup>
{/snippet}
{#snippet grpAudio()}
    <SettingGroup title="Audio" description="Les règles fines par codec source restent réglables dans l'onglet Audio.">
      <SettingRow title="Traitement de l'audio" description={audioHint}>
        <Segmented options={audioSegOptions} value={activeAudioPresetId ?? ""} onchange={(id) => encoder.applyAudioPreset(id)} label="Traitement de l'audio" />
      </SettingRow>
      {#if audioReencodes}
        <SettingRow title="Bitrate audio (réencodage)">
          <Segmented options={BITRATE_OPTIONS} value={encoder.audioBitrate} onchange={(b) => encoder.setAudioBitrate(b)} label="Bitrate audio" />
        </SettingRow>
            {/if}
    </SettingGroup>
{/snippet}
{#snippet edVideo()}
    {@render grpVideoMode()}
    {@render grpAudio()}
{/snippet}
{#snippet grpQuality()}
      <SettingGroup title="Qualité vidéo">
        <SettingRow title="Qualité (CRF)" description="{scale.min} · meilleure qualité — {scale.max} · fichier plus petit">
          <div class="slider-row">
            <input
              type="range"
              value={encoder.crf}
              oninput={(e: Event) => encoder.setCrf(parseInt((e.target as HTMLInputElement).value))}
              min={Math.min(scale.min, encoder.crf)}
              max={Math.max(scale.max, encoder.crf)}
              step="1"
              aria-label="Valeur CRF"
            />
            <span class="slider-val band" style="--c: {currentBand.color}">{encoder.crf} · {currentBand.label}</span>
          </div>
        </SettingRow>
        {#if isH264}
          <Note>
            Échelle H.264 : à qualité égale, il faut un CRF environ {H264_CRF_OFFSET} points plus bas qu'en H.265
            (les tranches ci-dessus sont déjà décalées). Le fichier restera plus lourd.
          </Note>
        {/if}

        <SettingRow title="Vitesse d'encodage" description="{speedMeta[encoder.preset]?.label ?? encoder.preset} — P1 le plus rapide, P7 le plus lent et le plus fin.">
          <Segmented options={SPEEDS} value={encoder.preset} onchange={(p) => encoder.setPreset(p)} label="Vitesse d'encodage" />
        </SettingRow>
      </SettingGroup>
{/snippet}
{#snippet grpAq()}
      <!-- Quantification adaptative -->
      <SettingGroup title="Quantification adaptative (AQ)">
        <SettingRow title="AQ spatiale" description="Zones complexes.">
          <Switch checked={encoder.spatialAq} label="AQ spatiale" onchange={(v) => encoder.setSpatialAq(v)} />
        </SettingRow>
        <SettingRow title="AQ temporelle" description="Cohérence entre frames.">
          <Switch checked={encoder.temporalAq} label="AQ temporelle" onchange={(v) => encoder.setTemporalAq(v)} />
        </SettingRow>
        {#if encoder.spatialAq || encoder.temporalAq}
          <SettingRow title="Force AQ" description="Doux (1) — agressif (15)">
            <div class="slider-row">
              <input
                type="range"
                value={encoder.aqStrength}
                oninput={(e: Event) => encoder.setAqStrength(parseInt((e.target as HTMLInputElement).value))}
                min="1"
                max="15"
                step="1"
                aria-label="Force AQ"
              />
              <span class="slider-val">{encoder.aqStrength}</span>
            </div>
          </SettingRow>
        {/if}
      </SettingGroup>
{/snippet}
{#snippet grpMultipass()}
      <!-- Multipass -->
      <SettingGroup title="Multipass">
        <SettingRow title="Multipass" description={MULTIPASS_OPTIONS.find((o) => o.val === encoder.multipass)?.hint}>
          <Segmented options={MULTIPASS_SEG} value={encoder.multipass} onchange={(m) => encoder.setMultipass(m)} label="Multipass" />
        </SettingRow>
      </SettingGroup>
{/snippet}
{#snippet edQuality()}
      {@render grpQuality()}
      {@render grpAq()}
      {@render grpMultipass()}
{/snippet}
{#snippet edFormat()}
    <PresetContainer bind:includeContainer bind:includeMetadata part="format" />
{/snippet}
{#snippet edMetadata()}
    <PresetContainer bind:includeContainer bind:includeMetadata part="metadata" />
{/snippet}
{#snippet edTracks()}
    <PresetTracks bind:includeLangs />
{/snippet}
{#snippet edAudioRules()}
    <PresetDefaultAudio part="rules" />
{/snippet}
{#snippet edAudioStart()}
    <PresetDefaultAudio part="start" />
{/snippet}
{#snippet edSubs()}
    <PresetSubtitles />
{/snippet}

<!-- ── Assistant de création : une étape = un groupe de l'éditeur (mêmes snippets, même structure). ── -->
{#snippet wizBody(i: number)}
  {#if i === 0}
    {@render grpIdentity()}
  {:else if i === 1}
    {@render grpVideoMode()}
  {:else if i === 2}
    {@render grpAudio()}
  {:else if i === 3}
    <!-- Mode copie : CRF, vitesse, AQ et multipass sont ignorés (l'éditeur classique masque l'onglet « Qualité »). L'étape reste à visiter. -->
    {#if encoder.videoMode === "copy"}
      <Note>Mode copie : la vidéo est copiée telle quelle, la qualité (CRF) et la vitesse ne s'appliquent pas. Passez à l'étape suivante.</Note>
    {:else}
      {@render grpQuality()}
    {/if}
  {:else if i === 4}
    {#if encoder.videoMode === "copy"}
      <Note>Mode copie : l'AQ et le multipass ne s'appliquent pas. Passez à l'étape suivante.</Note>
    {:else}
      {@render grpAq()}
      {@render grpMultipass()}
    {/if}
  {:else}
    {@render grpAdvanced()}
    <Note>
      Conteneur, métadonnées, langues et pistes se mémorisent depuis l'édition du préréglage une fois créé.
      Les réglages choisis s'appliquent tout de suite à l'encodage, même si la création est abandonnée.
    </Note>
  {/if}
{/snippet}

<SettingPage title="Préréglages" description="Réglages d'encodage prêts à l'emploi : choisissez-en un, ou créez les vôtres.">
  {#if autoOpen && !editorOpen}
    <div class="auto-view">
      <div><Button variant="ghost" size="sm" onclick={() => (autoOpen = false)}><ArrowLeft size={13} /> Liste des presets</Button></div>
      <AutoAssignment />
    </div>
  {:else if editorOpen}
    <div class="editor" bind:this={editorEl}>
      {#if wizardActive}
        <!-- Création : assistant par étapes, sans « Annuler » (fermer la fenêtre abandonne, avec confirmation). -->
        <PresetWizard
          wizard={wiz}
          ctx={wizCtx}
          onprev={wizPrev}
          onnext={wizNext}
          ongoto={wizGoto}
          oncreate={saveAsNew}
          body={wizBody}
        />
      {:else}
        <!-- Modification d'un préréglage existant : éditeur classique, inchangé. -->
        <TabView label="Sections de l'éditeur de préréglage" tabs={edTabs} bind:active={edTab} />
        <div class="editor-actions">
          <Button variant="secondary" onclick={cancelEditor}>Annuler</Button>
          <div class="spacer"></div>
          <Button disabled={!canSave} onclick={saveAsNew}>Enregistrer comme nouveau</Button>
          <Button variant="primary" disabled={!canSave} onclick={saveChanges}>
            <Check size={13} /> Enregistrer les modifications
          </Button>
        </div>
      {/if}
    </div>
  {:else}
    <PresetsList onedit={startEdit} oncreate={startNew} />
  {/if}
</SettingPage>
<style>
  .auto-view { display: flex; flex-direction: column; gap: var(--sp-4); min-width: 0; }
  .editor { display: flex; flex-direction: column; gap: var(--win-gap, 24px); }
  /* ── Éditeur ────────────────────────────────────────────────────────────── */
  .icon-grid { display: flex; flex-wrap: wrap; gap: 4px; }
  .icon-choice {
    display: inline-flex; align-items: center; justify-content: center; width: var(--ctl-h-md); height: var(--ctl-h-md);
    border: 1px solid var(--color-border2); border-radius: var(--r-ctl); background: var(--color-field);
    color: var(--color-subtext);
  }
  .icon-choice:hover { color: var(--color-text); border-color: var(--color-subtext2); }
  .icon-choice--on { color: var(--color-text); border-color: var(--color-accent); background: var(--color-muted); }

  .slider-row { display: flex; align-items: center; gap: var(--sp-5); width: 280px; max-width: 100%; }
  .slider-row input[type="range"] { flex: 1 1 0; min-width: 0; accent-color: var(--color-accent); }
  .slider-val {
    min-width: 52px; padding: 2px var(--sp-4); text-align: center; white-space: nowrap;
    font-size: var(--fs-xs); color: var(--color-text);
    background: var(--color-field); border: 1px solid var(--color-border2); border-radius: var(--r-ctl);
  }
  .band { border-left: 3px solid var(--c); }

  /* Toujours visible en bas de la zone qui défile, sous les onglets. */
  .editor-actions {
    position: sticky; bottom: 0; z-index: 2; display: flex; align-items: center; flex-wrap: wrap; gap: 8px;
    padding: 8px 0; background: var(--color-surface); border-top: 1px solid var(--color-border);
  }
  .editor-actions .spacer { flex: 1; }
</style>
