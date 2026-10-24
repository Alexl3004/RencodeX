<script lang="ts">
  import { tick, onMount } from "svelte";
  import { Badge, Button, Field, Note, Segmented, SettingGroup, SettingPage, SettingRow, Switch, TabView } from "#components/base";
  import { WINDOW_TABS, PRESET_EDITOR_TABS } from "#lib/ui/windowTabs";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { revealElement } from "#lib/searchHighlight";
  import { presetsEditorRequest } from "#lib/stores/app/presetsEditor.svelte";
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
  import { listAnimate } from "#lib/actions/listAnimate";
  import type { MultipassMode, EncodePreset, AudioCodecRules, AudioPreset } from "#lib/stores/types";
  import {
    Pencil,
    Trash2,
    Check,
    X,
    Plus,
    SlidersHorizontal,
    Star,
    RotateCcw,
    Copy,
    GitCompareArrows, ChevronDown } from "@lucide/svelte";
  import PresetCompare from "./PresetCompare.svelte";
  import { PRESET_ICONS, presetIconByKey } from "#lib/stores/encoding/presetIcons";
  import AutoAssignment from "./AutoAssignment.svelte";
  import { audioSummary } from "#lib/stores/encoding/presetCompare";
  import { crfScale, crfBandIndex, H264_CRF_OFFSET } from "#lib/stores/encoding/crfScale";
  import { hasMetadataSettings } from "#lib/stores/encoding/outputMetadata";

  // ── Métadonnées d'affichage des préréglages intégrés ─────────────────────
  const PRESET_META: Record<string, { desc: string; tags: string[] }> = {
    fast: {
      desc: "Encodage rapide, taille réduite. Idéal pour un visionnage immédiat.",
      tags: ["CRF 30", "P3", "Audio copy"],
    },
    balanced: {
      desc: "Bon équilibre entre vitesse et qualité pour un usage quotidien.",
      tags: ["CRF 28", "P5", "AAC 192k"],
    },
    quality: {
      desc: "Haute fidélité visuelle, temps d'encodage plus long.",
      tags: ["CRF 24", "P7", "AQ activée"],
    },
    archive: {
      desc: "Compression maximale pour le stockage longue durée.",
      tags: ["CRF 20", "P7", "Multipass"],
    },
    remux: {
      desc: "Vidéo et audio copiés sans réencodage — pour changer de conteneur, retirer des pistes ou renommer en masse rapidement.",
      tags: ["Vidéo copy", "Audio copy"],
    },
    remux_audio: {
      desc: "Vidéo copiée sans perte, audio réencodé en AAC — rapide, avec un audio compatible et plus léger.",
      tags: ["Vidéo copy", "Audio AAC 192k"],
    },
  };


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
  let customPresets = $derived(encoder.customPresets);
  // Préréglages intégrés effectifs : masqués retirés, modifications appliquées.
  // Ils partagent désormais les mêmes actions que les préréglages créés
  // (modifier, dupliquer, supprimer, définir par défaut).
  let builtinPresets = $derived(encoder.effectiveBuiltinPresets());
  let builtinsCustomized = $derived(encoder.builtinsCustomized);
  let allPresetsFlat = $derived(encoder.allEncodePresets());

  // Préréglage utilisé comme point de départ (nouvelle session / bouton « Réinitialiser »)
  let defaultId = $derived(encoder.defaultPresetId);
  let defaultLabel = $derived(
    allPresetsFlat.find((p) => p.id === defaultId)?.label ?? "Équilibré",
  );
  let defaultIsFactory = $derived(defaultId === "balanced");

  // Échelle propre au codec : en H.264 les tranches sont décalées de 3 points vers le bas.
  let scale = $derived(crfScale(encoder.videoCodec));
  let currentBand = $derived.by(() => {
    const i = crfBandIndex(encoder.crf, encoder.videoCodec);
    return { label: scale.bands[i].label, color: CRF_BAND_COLORS[i] };
  });

  let activeLabel = $derived.by(() => {
    if (!activeId) return "Personnalisé";
    return allPresetsFlat.find((p) => p.id === activeId)?.label ?? "Personnalisé";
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

  // ── Comparaison de deux préréglages ──────────────────────────────────────
  let compareOpen = $state(false);
  // Dolby Vision : détection dans les fichiers chargés (information, ne bloque rien)
  /** Réencodage en H.264 (NVENC 8 bits) : ni HDR ni Dolby Vision en sortie. */
  let isH264 = $derived(encoder.videoMode !== "copy" && encoder.videoCodec === "h264");

  let hasDvFiles = $derived(
    encoder.files.some((f) => f.hdr_format?.includes("DV") || f.hdr_format?.includes("Dolby")),
  );

  // Les intégrés ont leur propre onglet : dépliés d'office.
  let builtinsOpen = $state(true);
  // Onglets liés : « Mes préréglages » reçoit le comparateur ; « Général » est l'onglet d'ouverture de l'éditeur.
  let listTab = $state("");
  let edTab = $state("");
  let compareA = $state<string | null>(null);
  let compareB = $state<string | null>(null);

  /** Depuis une carte : le 1er clic remplit A, les suivants remplissent B. */
  function pickForCompare(id: string, e?: Event) {
    e?.stopPropagation();
    compareOpen = true;
    listTab = "custom"; // le comparateur s'affiche dans « Mes préréglages »
    if (compareA === null || compareA === id) compareA = id;
    else compareB = id;
  }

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

  // ── Helpers d'affichage ──────────────────────────────────────────────────
  /** Résumé court du traitement audio d'un préréglage (copie / réencodage / mixte). */
  function audioTag(rules: AudioCodecRules | undefined, bitrate: number | undefined): string {
    return audioSummary(rules, bitrate);
  }

  function summaryTags(p: {
    crf: number;
    preset: string;
    videoMode: string;
    videoCodec?: string;
    spatialAq: boolean;
    temporalAq: boolean;
    multipass: string;
    preserveDv?: boolean;
    audioCodecRules?: AudioCodecRules;
    audioBitrate?: number;
  }): string[] {
    // En mode copie, l'audio est le seul flux traité : on l'affiche dans le résumé.
    if (p.videoMode === "copy") return ["Vidéo copy", audioTag(p.audioCodecRules, p.audioBitrate)];
    const h264 = p.videoCodec === "h264";
    const tags = [`CRF ${p.crf}`, p.preset.toUpperCase()];
    tags.unshift(h264 ? "H.264" : "H.265");   // codec toujours affiché (un ancien préréglage sans champ vaut HEVC)
    if (p.spatialAq || p.temporalAq) tags.push("AQ");
    if (p.multipass !== "disabled") tags.push("Multipass");
    if (p.preserveDv && !h264) tags.push("DV");   // sans objet en H.264 (SDR 8 bits)
    return tags;
  }

  /** Badges des options additionnelles embarquées dans le préréglage. */
  function extraTags(p: EncodePreset): string[] {
    const tags: string[] = [];
    if (p.container !== undefined) tags.push(`→ ${p.container.toUpperCase()}`);
    if (hasMetadataSettings(p)) tags.push("Métadonnées");
    if (p.defaultAudioLangs !== undefined || p.defaultSubLangs !== undefined || p.defaultSubLang !== undefined || p.defaultAudioRules !== undefined) tags.push("Langues");
    if (p.useTemplate !== undefined || p.namingTemplates !== undefined) tags.push("Nommage");
    return tags;
  }

  /** Description affichée : celle du préréglage, sinon celle du préréglage intégré d'origine. */
  function cardDesc(p: EncodePreset): string {
    return p.description ?? PRESET_META[p.id]?.desc ?? "";
  }

  let currentTags = $derived(
    summaryTags({
      crf: encoder.crf,
      preset: encoder.preset,
      videoMode: encoder.videoMode,
      videoCodec: encoder.videoCodec,
      spatialAq: encoder.spatialAq,
      temporalAq: encoder.temporalAq,
      multipass: encoder.multipass,
      preserveDv: encoder.preserveDv,
      audioCodecRules: encoder.audioCodecRules,
      audioBitrate: encoder.audioBitrate,
    }),
  );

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

  // ── Actions ──────────────────────────────────────────────────────────────
  function applyPreset(id: string) {
    encoder.applyPreset(id);
    editorOpen = false;
    editTargetId = null;
    confirmDelete = null;
  }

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

  /** Duplique un préréglage (intégré ou créé) puis ouvre l'éditeur sur la copie pour la renommer. */
  function duplicatePreset(p: EncodePreset, e?: Event) {
    e?.stopPropagation();
    confirmDelete = null;
    const dup = encoder.duplicateEncodePreset(p.id);
    if (dup) startEdit(dup);
  }

  /** Définit/retire le préréglage par défaut (point de départ des nouvelles sessions et de la réinitialisation). */
  function toggleDefault(id: string, e?: Event) {
    e?.stopPropagation();
    if (defaultId === id) encoder.resetDefaultPreset();
    else encoder.setDefaultPreset(id);
  }

  function resetDefault() {
    encoder.resetDefaultPreset();
  }

  function restoreBuiltins() {
    confirmDelete = null;
    encoder.restoreBuiltinPresets();
  }

  let audioSegOptions = $derived(audioPresets.map((ap: AudioPreset) => ({ id: ap.id, label: ap.label })));
  let audioHint = $derived(
    audioPresets.find((ap: AudioPreset) => ap.id === activeAudioPresetId)
      ? (AUDIO_PRESET_HINTS[activeAudioPresetId as string] ?? "règles personnalisées")
      : "règles personnalisées",
  );
  // ── Onglets ──────────────────────────────────────────────────────────────
  // Liste : ids/libellés dans WINDOW_TABS["encoding-presets"] ; éditeur : PRESET_EDITOR_TABS (« Qualité » masqué en mode copie).
  const LIST_TABS = WINDOW_TABS["encoding-presets"];
  let listTabs = $derived([
    { ...LIST_TABS[0], content: lsCurrent },
    { ...LIST_TABS[1], content: lsAssign },
    { ...LIST_TABS[2], content: lsBuiltin },
    { ...LIST_TABS[3], content: lsCustom },
  ]);
  // Les snippets sont déclarés dans le gabarit : on ne les lit que dans ce $derived (évalué au rendu), jamais à l'initialisation du script.
  let edTabs = $derived.by(() => {
    const content = {
      general: edGeneral, video: edVideo, quality: edQuality, format: edFormat, metadata: edMetadata,
      tracks: edTracks, audiorules: edAudioRules, audiostart: edAudioStart, subs: edSubs,
    };
    return PRESET_EDITOR_TABS.filter((t) => t.id !== "quality" || encoder.videoMode !== "copy").map((t) => ({ ...t, content: content[t.id] }));
  });
</script>

<!-- ── Carte de préréglage réutilisable (intégrés et créés partagent les mêmes actions) ── -->
{#snippet presetCard(p: EncodePreset)}
  {@const active = activeId === p.id}
  {@const editing = editorOpen && editTargetId === p.id}
  {@const isDefault = defaultId === p.id}
  <div class="preset-card" class:preset-card--active={active} class:preset-card--editing={editing}>
    <button type="button" class="card-main" aria-pressed={active} onclick={() => applyPreset(p.id)}>
      <div class="preset-top">
        <span class="preset-name">
          {#if presetIconByKey(p.icon)}
            {@const PIcon = presetIconByKey(p.icon)!.component}
            <PIcon size={12} class="preset-name-icon" aria-hidden="true" />
          {/if}{p.label}
        </span>
        <span class="preset-top-badges">
          {#if p.id === "balanced"}<Badge tone="success">REC</Badge>{/if}
          {#if isDefault}<Badge tone="on"><Star size={9} /> Défaut</Badge>{/if}
        </span>
      </div>
      <p class="preset-desc">{cardDesc(p)}</p>
      <div class="chips">
        {#each summaryTags(p) as tag}<Badge tone="muted">{tag}</Badge>{/each}
        {#each extraTags(p) as tag}<Badge>{tag}</Badge>{/each}
      </div>
    </button>

    <div class="card-foot">
      {#if confirmDelete === p.id}
        <span class="confirm-text">Supprimer ce préréglage ?</span>
        <Button variant="danger" size="sm" onclick={() => removePreset(p.id)}><Check size={12} /> Oui</Button>
        <Button variant="secondary" size="sm" onclick={() => (confirmDelete = null)}><X size={12} /> Non</Button>
      {:else}
        <Button variant="ghost" size="sm" aria-pressed={isDefault}
          title={isDefault ? "Retirer le préréglage par défaut" : "Définir comme préréglage par défaut"}
          aria-label={isDefault ? "Retirer le préréglage par défaut" : "Définir comme préréglage par défaut"}
          onclick={(e) => toggleDefault(p.id, e)}><Star size={12} class={isDefault ? "star-on" : ""} /></Button>
        <Button variant="ghost" size="sm" title="Dupliquer ce préréglage" onclick={(e) => duplicatePreset(p, e)}>
          <Copy size={12} /> Dupliquer
        </Button>
        <Button variant="ghost" size="sm" title="Comparer avec un autre préréglage" onclick={(e) => pickForCompare(p.id, e)}>
          <GitCompareArrows size={12} /> Comparer
        </Button>
        <Button variant="ghost" size="sm" onclick={() => startEdit(p)}><Pencil size={12} /> Modifier</Button>
        <Button variant="ghost" size="sm" onclick={() => (confirmDelete = p.id)} aria-label="Supprimer {p.label}" title="Supprimer">
          <Trash2 size={12} />
        </Button>
      {/if}
    </div>
  </div>
{/snippet}

<!-- ── Vue liste : un onglet par bloc. Les panneaux restent montés (TabView). ── -->
{#snippet lsCurrent()}
  <SettingGroup title="Réglages actuels">
    <SettingRow title={activeLabel} description="Réglages appliqués au prochain encodage.">
      {#if activeId === null}<Badge tone="warn">non enregistré</Badge>{/if}
      {#if !editorOpen}
        <Button variant="secondary" onclick={startNew}><SlidersHorizontal size={13} /> Personnaliser</Button>
      {/if}
      {#snippet below()}
        <div class="chips">
          {#each currentTags as tag}<Badge tone="muted">{tag}</Badge>{/each}
        </div>
      {/snippet}
    </SettingRow>
    <SettingRow title="Préréglage par défaut" description="Point de départ des nouvelles sessions et du bouton « Réinitialiser ».">
      <Badge tone="on"><Star size={9} /> {defaultLabel}</Badge>
      {#if !defaultIsFactory}
        <Button variant="secondary" onclick={resetDefault}><RotateCcw size={12} /> Réinitialiser</Button>
      {/if}
    </SettingRow>
  </SettingGroup>

{/snippet}
{#snippet lsAssign()}
  <AutoAssignment />
{/snippet}
{#snippet lsBuiltin()}
  <SettingGroup title="Préréglages intégrés" description="{builtinPresets.length} préréglage{builtinPresets.length > 1 ? 's' : ''} fournis avec l'application." padded>
    <div class="bar">
      <Button variant="secondary" size="sm" aria-expanded={builtinsOpen} onclick={() => (builtinsOpen = !builtinsOpen)}>
        <ChevronDown size={13} class={builtinsOpen ? "" : "chev--closed"} /> {builtinsOpen ? "Masquer" : "Afficher"}
      </Button>
      {#if builtinsCustomized}
        <Button variant="secondary" size="sm" onclick={restoreBuiltins}><RotateCcw size={12} /> Restaurer</Button>
      {/if}
    </div>
    {#if builtinsOpen}
      {#if builtinPresets.length === 0}
        <button type="button" class="empty" onclick={restoreBuiltins}>
          <RotateCcw size={16} />
          <span class="empty-title">Tous les préréglages intégrés ont été supprimés</span>
          <span class="empty-hint">Cliquez ici pour les restaurer.</span>
        </button>
      {:else}
        <div class="preset-grid grid-scroll">
          {#each builtinPresets as p (p.id)}
            {@render presetCard(p)}
          {/each}
        </div>
      {/if}
    {/if}
  </SettingGroup>

{/snippet}
{#snippet lsCustom()}
  <SettingGroup
    title="Mes préréglages"
    description={customPresets.length > 0 ? `${customPresets.length} préréglage${customPresets.length > 1 ? "s" : ""} créé${customPresets.length > 1 ? "s" : ""}.` : "Réglez CRF, vitesse, AQ et multipass, puis enregistrez-les sous un nom."}
    padded
  >
    <div class="bar">
      <Button variant="secondary" size="sm" aria-pressed={compareOpen} onclick={() => (compareOpen = !compareOpen)}>
        <GitCompareArrows size={13} /> Comparer
      </Button>
      <Button variant="secondary" size="sm" onclick={startNew}><Plus size={13} /> Nouveau</Button>
    </div>

    {#if customPresets.length === 0}
      <button type="button" class="empty" onclick={startNew}>
        <Plus size={16} />
        <span class="empty-title">Créer votre premier préréglage</span>
        <span class="empty-hint">Réglez CRF, vitesse, AQ et multipass, puis enregistrez-les sous un nom.</span>
      </button>
    {:else}
      <div class="preset-grid grid-scroll" use:listAnimate>
        {#each customPresets as p (p.id)}
          {@render presetCard(p)}
        {/each}
      </div>
    {/if}
  </SettingGroup>


  {#if compareOpen}
    <PresetCompare
      presets={allPresetsFlat}
      bind:aId={compareA}
      bind:bId={compareB}
      onClose={() => (compareOpen = false)}
    />
  {/if}

{/snippet}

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
  {#if editorOpen}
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
    <TabView label="Sections des préréglages" tabs={listTabs} bind:active={listTab} />
  {/if}
</SettingPage>
<style>
  .editor { display: flex; flex-direction: column; gap: var(--win-gap, 24px); }
  /* Listes de cartes bornées : la fenêtre ne grandit plus avec le nombre de préréglages (--win-rows-max : WindowBody dense). */
  .grid-scroll { max-height: var(--win-rows-max, 420px); overflow-y: auto; }
  .chips { display: flex; flex-wrap: wrap; gap: 4px; }
  .bar { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: var(--sp-4); }
  :global(.chev--closed) { transform: rotate(-90deg); }

  /* ── Cartes de préréglage ───────────────────────────────────────────────── */
  .preset-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 8px; }
  .preset-card {
    display: flex; flex-direction: column; min-width: 0;
    border: 1px solid var(--color-border2); border-radius: var(--r-card); background: var(--color-field);
    transition: border-color calc(0.12s * var(--motion-scale, 1)) var(--ease), background calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .preset-card:hover { border-color: var(--color-subtext2); }
  .preset-card--active { border-color: var(--color-accent); background: var(--color-muted); }
  .preset-card--editing { border-style: dashed; }
  .card-main {
    display: flex; flex-direction: column; gap: 6px; flex: 1; padding: 10px 12px 6px; min-width: 0;
    background: transparent; border: none; text-align: left; font-family: inherit; color: inherit;
  }
  .preset-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .preset-name { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .preset-top-badges { display: inline-flex; align-items: center; gap: 4px; }
  .preset-desc { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .card-foot { display: flex; align-items: center; flex-wrap: wrap; gap: 2px; padding: 4px 6px 6px; border-top: 1px solid var(--color-border); }
  .confirm-text { margin-right: auto; padding-left: 6px; font-size: var(--fs-xs); color: var(--color-subtext); }
  :global(.star-on) { color: var(--color-warning); fill: currentColor; }

  .empty {
    display: flex; flex-direction: column; align-items: center; gap: 4px; width: 100%; padding: 18px 12px;
    border: 1px dashed var(--color-border2); border-radius: var(--r-card); background: transparent;
    color: var(--color-subtext); font-family: inherit;
  }
  .empty:hover { border-color: var(--color-subtext2); color: var(--color-text); }
  .empty-title { font-size: var(--fs-sm); font-weight: 600; }
  .empty-hint { font-size: var(--fs-xs); color: var(--color-subtext2); }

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
