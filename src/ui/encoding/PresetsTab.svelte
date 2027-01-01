<!--
  PresetsTab — fiche d'un préréglage dans Préréglages › Bibliothèque (PresetsLibrary) : onglets « Récap » (tout le préréglage sur une
  page, PresetRecap) puis les sections d'édition. Trois modes, sur le même écran :
    - lecture : le préréglage choisi dans la bibliothèque (`shown`), en-tête fourni par la bibliothèque (`viewHead`) ;
    - modification : ouvrir un onglet d'édition (ou « Modifier ») charge le préréglage dans les réglages en cours, comme avant ;
    - création : assistant par étapes (sections numérotées, cochées une fois vues).
  Enregistrer, Annuler ou Créer ramènent à la lecture. Logique de preset inchangée (mêmes méthodes de l'encodeur).
-->
<script lang="ts">
  import { tick, onDestroy, onMount, type Snippet } from "svelte";
  import { Badge, Button, Field, Note, Segmented, SettingGroup, SettingRow, Switch, Select } from "#components/base";
  import { fromSegments } from "#lib/ui/selectModel";
  import PresetRecap, { type RecapSection } from "./PresetRecap.svelte";
  import type { PresetGroup } from "#lib/stores/prefs/encodePresets";
  import type { WindowId } from "#lib/stores/app/windowsModel";
  import { REVEAL_TAB_EVENT } from "#lib/ui/tabsModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { encoderTest } from "#lib/stores/app/encoderTest.svelte";
  import { temporalAqWarning } from "#lib/stores/app/hardwareModel";
  import { revealElement } from "#lib/searchHighlight";
  import { presetsEditorRequest } from "#lib/stores/app/presetsEditor.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { ask, message } from "@tauri-apps/plugin-dialog";
  import {
    initialWizard, visitSteps, canCreate, canAbandon,
    type WizardContext,
  } from "#lib/stores/app/presetWizardModel";
  import {
    AUDIO_OPTIONS, DEFAULT_INTENT, PRIORITY_OPTIONS, USAGE_OPTIONS, intentSettings, intentSummary,
    type IntentAudio, type IntentPriority, type IntentUsage, type PresetIntent,
  } from "#lib/stores/app/presetIntent";
  import { PRESET_HELP } from "#lib/ui/presetHelp";
  import PresetContainer from "./PresetContainer.svelte";
  import PresetTracks from "./PresetTracks.svelte";
  import PresetSubtitles from "./PresetSubtitles.svelte";
  import PresetDefaultAudioTable from "./PresetDefaultAudioTable.svelte";
  import PresetDefaultSubTable from "./PresetDefaultSubTable.svelte";
  import type { MultipassMode, EncodePreset, AudioCodecRules, AudioPreset } from "#lib/stores/types";
  import { Check, ChevronRight, Plus, X } from "@lucide/svelte";
  import { PRESET_ICONS } from "#lib/stores/encoding/presetIcons";
  import { crfScale, crfBandIndex, H264_CRF_OFFSET } from "#lib/stores/encoding/crfScale";
  import { hasMetadataSettings } from "#lib/stores/encoding/outputMetadata";

  let { shown = null, viewHead, guardId = "encoding-presets", onfocus }: {
    /** Preset affiché en lecture (choisi dans la bibliothèque). */
    shown?: EncodePreset | null;
    /** En-tête de la lecture (nom, badges, actions), fourni par la bibliothèque. */
    viewHead?: Snippet;
    /** Fenêtre hôte : sa fermeture consulte la garde des modifications non enregistrées. */
    guardId?: WindowId;
    /** Le préréglage édité (id) ou la création (null) commence : la bibliothèque le sélectionne. */
    onfocus?: (id: string | null) => void;
  } = $props();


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
  // Fermé = lecture du préréglage choisi ; ouvert = modification (`editTargetId`) ou création (assistant).
  let editorOpen = $state(false);
  let editTargetId = $state<string | null>(null); // préréglage en cours de modification
  let nameInput = $state("");
  let iconInput = $state<string | null>(null); // icône choisie dans l'éditeur (null = aucune)
  let confirmDelete = $state<string | null>(null);

  let editTarget = $derived(
    allPresetsFlat.find((p) => p.id === editTargetId) ?? null,
  );

  // Dolby Vision : détection dans les fichiers chargés (information, ne bloque rien)
  /** Réencodage en H.264 (NVENC 8 bits) : ni HDR ni Dolby Vision en sortie. */
  // La carte peut refuser l'AQ temporelle pour ce codec : le dire à côté de l'interrupteur.
  $effect(() => { if (encoder.videoMode !== "copy" && !encoder.encoding) void encoderTest.checkTemporalAq(encoder.videoCodec); });
  let aqWarning = $derived(temporalAqWarning(encoderTest.temporalAq[encoder.videoCodec], encoder.videoCodec));
  let isH264 = $derived(encoder.videoMode !== "copy" && encoder.videoCodec === "h264");

  let hasDvFiles = $derived(
    encoder.files.some((f) => f.hdr_format?.includes("DV") || f.hdr_format?.includes("Dolby")),
  );

  // ── Sections de l'éditeur : création ET modification sur le même écran ───
  // Une section à la fois (pas de défilement) ; `steps` = étapes de l'assistant qu'elle couvre (création : « Créer »
  // attend que toutes aient été vues). Les sections sans étape sont facultatives (mémorisées si leur interrupteur
  // « Mémoriser avec ce préréglage » est activé).
  type SectionId = "general" | "video" | "quality" | "container" | "tracks" | "audiodef" | "subs";
  const SECTIONS: readonly { id: SectionId; label: string; steps: readonly number[] }[] = [
    { id: "general", label: "Général", steps: [0, 5] },
    { id: "video", label: "Vidéo & audio", steps: [1, 2] },
    { id: "quality", label: "Qualité", steps: [3, 4] },
    { id: "container", label: "Conteneur", steps: [] },
    { id: "tracks", label: "Pistes", steps: [] },
    { id: "audiodef", label: "Pistes par défaut", steps: [] },
    { id: "subs", label: "Sous-titres", steps: [] },
  ];
  /** Onglet affiché : « Récap » ou une section d'édition. */
  type TabId = SectionId | "recap";
  let section = $state<TabId>("recap");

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

  const sectionOf = (id: SectionId) => SECTIONS.find((x) => x.id === id) ?? SECTIONS[0];
  /** Étapes de l'assistant couvertes par un onglet (« Récap » : aucune). */
  const stepsOf = (id: TabId): readonly number[] => (id === "recap" ? [] : sectionOf(id).steps);
  const sectionSeen = (id: SectionId) => sectionOf(id).steps.every((i) => wiz.visited[i]);
  let sectionIndex = $derived(SECTIONS.findIndex((x) => x.id === section));
  /** Ouvre un onglet ; en création, la section qu'on quitte et celle qu'on ouvre sont « vues ». */
  function openSection(id: TabId) {
    if (wizardActive) {
      // « Avancé » (étape 5) est dans « Général » : vu quand on quitte « Général » (sinon un écran tout juste ouvert
      // demanderait confirmation à la fermeture). Les autres étapes sont vues dès l'ouverture de leur section.
      const leaving = section === "general" && id !== "general" ? [5] : [];
      wiz = visitSteps(wiz, [...leaving, ...stepsOf(id).filter((i) => i !== 5)]);
    }
    section = id;
  }
  /** Onglet choisi : en lecture, un onglet d'édition commence la modification du préréglage affiché. */
  function pickTab(id: TabId) {
    if (editorOpen || id === "recap") openSection(id);
    else if (shown) void startEdit(shown, id);
  }
  function nextSection() {
    const next = SECTIONS[sectionIndex + 1];
    if (next) openSection(next.id);
  }
  let canCreateNow = $derived(wizardActive && canSave && canCreate(visitSteps(wiz, stepsOf(section)), wizCtx));
  let createReason = $derived.by(() => {
    if (!trimmedName) return "Donnez un nom au préréglage (en haut).";
    if (nameTaken) return "Un préréglage porte déjà ce nom.";
    return null;
  });

  // ── Création par intention : trois questions remplissent les réglages (presetIntent.ts) ──
  // Rien n'est choisi à l'ouverture (les réglages en cours ne bougent pas) ; le premier choix complète les deux autres
  // avec les valeurs par défaut, visibles, puis applique l'ensemble à l'éditeur.
  let intent = $state<PresetIntent | null>(null);
  function pickIntent<K extends keyof PresetIntent>(key: K, v: PresetIntent[K]) {
    const next: PresetIntent = { ...(intent ?? DEFAULT_INTENT), [key]: v };
    intent = next;
    const st = intentSettings(next);
    if (encoder.videoMode === "copy") encoder.setVideoMode("encode");
    // Échelle H.264 décalée (crfScale.ts) : même qualité visuelle avec un CQ plus bas.
    encoder.setCrf(isH264 ? Math.max(scale.min, st.crf - H264_CRF_OFFSET) : st.crf);
    encoder.setPreset(st.preset);
    encoder.setSpatialAq(st.spatialAq);
    encoder.setTemporalAq(st.temporalAq);
    encoder.setMultipass(st.multipass);
    encoder.applyAudioPreset(st.audioPresetId);
    encoder.setAudioBitrate(st.audioBitrate);
  }

  /** « Abandonner la création ? » — seule confirmation, partagée par la fermeture de la fenêtre et une nouvelle demande de création. */
  const confirmAbandon = (): Promise<boolean> =>
    ask("Le préréglage ne sera pas créé et vos réglages actuels ne changent pas.", {
      title: "Abandonner la création ?",
      kind: "warning",
      okLabel: "Abandonner",
      cancelLabel: "Continuer",
    });
  const mayAbandon = (): Promise<boolean> => canAbandon(wizardActive, wiz, wizCtx, confirmAbandon);

  // ── Modifications non enregistrées (modification d'un préréglage) ────────
  // Empreinte des réglages de chaque section, prise à l'ouverture du préréglage ; une section dont l'empreinte a changé
  // est « modifiée » (point dans la navigation). Les sous-titres sont des réglages globaux, hors préréglage : non suivis.
  type SectionPrint = Record<SectionId, string>;
  /** JSON à clés triées : l'ordre des clés d'un objet modifié ne compte pas comme une modification. */
  function stable(v: unknown): string {
    return JSON.stringify(v, (_k, x) =>
      x && typeof x === "object" && !Array.isArray(x)
        ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, (x as Record<string, unknown>)[k]]))
        : x,
    );
  }
  function sectionPrint(): SectionPrint {
    const c = encoder.settingsFor(null);
    return {
      general:   stable([nameInput.trim(), iconInput, includeNaming]),
      video:     stable([c.videoMode, c.videoCodec, c.preserveDv, c.audioCodecRules, c.audioBitrate]),
      quality:   stable([c.crf, c.preset, c.spatialAq, c.temporalAq, c.aqStrength, c.multipass]),
      container: stable([includeContainer, includeMetadata, c.container, c.titleMode, c.encoderTag, c.trackTitleMode, c.chaptersMode, c.metadataMode, c.attachmentsMode]),
      tracks:    stable([includeLangs, encoder.defaultAudioLangs, encoder.defaultSubLangs, encoder.autoTracksEnabled, encoder.autoTrackRules]),
      audiodef:  stable([c.defaultAudioRules, c.defaultSubLang, c.defaultSubRules]),
      subs:      "",
    };
  }
  let baseline = $state<SectionPrint | null>(null);
  let dirtySections = $derived.by(() => {
    if (wizardActive || !baseline) return new Set<SectionId>();
    const now = sectionPrint();
    const b = baseline;
    return new Set(SECTIONS.filter((x) => now[x.id] !== b[x.id]).map((x) => x.id));
  });
  let isDirty = $derived(dirtySections.size > 0);

  /** Quitter une modification entamée : Enregistrer / Ignorer / Rester. */
  async function mayLeaveEdit(): Promise<boolean> {
    if (!isDirty || !editTargetId) return true;
    const SAVE = "Enregistrer", DISCARD = "Ignorer", STAY = "Rester";
    const r = await message(
      canSave
        ? `Les modifications de « ${editTarget?.label ?? trimmedName} » ne sont pas enregistrées.`
        : "Les modifications ne sont pas enregistrées, et le nom actuel ne permet pas de les enregistrer.",
      { title: "Modifications non enregistrées", kind: "warning", buttons: canSave ? { yes: SAVE, no: DISCARD, cancel: STAY } : { ok: DISCARD, cancel: STAY } },
    );
    if (canSave && (r === "Yes" || r === SAVE)) { persistChanges(); return true; }
    if (r === "No" || r === DISCARD || (!canSave && (r === "Ok"))) { discardChanges(); return true; }
    return false;
  }
  const mayLeave = (): Promise<boolean> => (wizardActive ? mayAbandon() : mayLeaveEdit());

  // Fermer la fenêtre (×, Échap, menus) : la garde est consultée AVANT la fermeture ; refus → on reste.
  onMount(() => {
    const id = guardId;
    windows.registerGuard(id, mayLeave);
    return () => windows.unregisterGuard(id, mayLeave);
  });

  /** Brouillon : les réglages en cours vus comme un préréglage (onglet « Récap » pendant la modification ou la création). */
  let draft = $derived.by((): EncodePreset => {
    const c = encoder.settingsFor(null);
    return {
      id: editTargetId ?? "draft",
      label: trimmedName || "Nouveau préréglage",
      crf: c.crf, preset: c.preset, videoMode: c.videoMode, videoCodec: c.videoCodec,
      audioCodecRules: c.audioCodecRules, audioBitrate: c.audioBitrate,
      spatialAq: c.spatialAq, temporalAq: c.temporalAq, aqStrength: c.aqStrength, multipass: c.multipass,
      preserveDv: c.preserveDv,
      container: includeContainer ? c.container : undefined,
      titleMode: includeMetadata ? c.titleMode : undefined,
      encoderTag: includeMetadata ? c.encoderTag : undefined,
      trackTitleMode: includeMetadata ? c.trackTitleMode : undefined,
      chaptersMode: includeMetadata ? c.chaptersMode : undefined,
      metadataMode: includeMetadata ? c.metadataMode : undefined,
      attachmentsMode: includeMetadata ? c.attachmentsMode : undefined,
      defaultAudioLangs: includeLangs ? [...encoder.defaultAudioLangs] : undefined,
      defaultSubLangs: includeLangs ? [...encoder.defaultSubLangs] : undefined,
      defaultSubLang: includeLangs ? c.defaultSubLang : undefined,
      defaultAudioRules: includeLangs ? c.defaultAudioRules : undefined,
      trackRules: includeLangs ? { enabled: encoder.autoTracksEnabled, rules: encoder.autoTrackRules } : undefined,
      defaultSubRules: includeLangs ? c.defaultSubRules : undefined,
      namingTemplates: includeNaming ? { ...encoder.namingTemplates } : undefined,
    };
  });
  let recapPreset = $derived(editorOpen ? draft : shown);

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

  let editorEl = $state<HTMLDivElement | null>(null);

  /** Création : 1er groupe de « Général » surligné, focus sur « Nom » sauf saisie en cours ailleurs. */
  async function revealEditor() {
    await tick();
    const first = editorEl?.querySelector<HTMLElement>('[data-tab-panel="general"] section');
    if (!first) return;
    revealElement(first, { block: "start", focus: editorEl?.querySelector<HTMLElement>("#preset-name") });
  }

  /** Ouvre l'éditeur à la demande d'une recherche (groupes Audio / Conteneur) : sans changer le préréglage actif. */
  function openEditorForCurrent() {
    if (editorOpen) return; // modification ou création déjà en cours
    const current = activeId ? allPresetsFlat.find((p) => p.id === activeId) : undefined;
    if (current) beginEdit(current);
    else beginNew();
  }

  $effect(() => {
    if (!presetsEditorRequest.pending) return;
    const { create, editId } = presetsEditorRequest;
    presetsEditorRequest.pending = false;
    presetsEditorRequest.create = false;
    presetsEditorRequest.editId = null;
    // Création demandée (menu Presets) : nouvel éditeur vide, indépendamment de activePresetId.
    if (create) startNew();
    // Modification demandée (« Modifier » de la liste) : l'éditeur classique sur ce préréglage.
    else if (editId) {
      const target = allPresetsFlat.find((p) => p.id === editId);
      if (target) startEdit(target); else startNew();
    }
    else openEditorForCurrent();
  });

  /** Ouvre l'assistant de création à partir des réglages actuels (confirmation si un assistant entamé serait écrasé). */
  async function startNew() {
    if (!(await mayLeave())) return;
    beginNew();
    void revealEditor();
  }

  /**
   * Réglages globaux d'avant la modification ou la création : l'éditeur travaille dessus en direct, puis les remet en
   * sortant. Modifier ou créer un préréglage ne change donc ni l'encodage en cours ni les fichiers des autres préréglages.
   * Seule exception, voulue : un groupe dont « Mémoriser avec ce préréglage » a été coupé à la main est commun à tous.
   */
  let before: ReturnType<typeof encoder.snapshotGlobals> | null = null;
  let common = new Set<PresetGroup>();
  let saved = false;
  function rememberGlobal() {
    restoreGlobal();
    before = encoder.snapshotGlobals();
    seen = null;
  }
  function restoreGlobal() {
    before?.restore(saved ? common : undefined);
    before = null;
    common = new Set();
    saved = false;
  }

  /** « Mémoriser » actionné à la main. Coupé : la valeur commune revient, et ce qu'on choisit ensuite vaut pour tous. */
  function setIncluded(g: PresetGroup, on: boolean) {
    if (g === "container") includeContainer = on; else if (g === "metadata") includeMetadata = on; else includeLangs = on;
    if (on) { common.delete(g); return; }
    common.add(g);
    before?.restoreGroup(g);
    seen = null;
  }

  // Un réglage facultatif modifié dans l'éditeur est mémorisé d'office avec le préréglage.
  let seen: Record<PresetGroup, string> | null = null;
  $effect(() => {
    if (!editorOpen) { seen = null; return; }
    const c = encoder.settingsFor(null);
    const now: Record<PresetGroup, string> = {
      container: stable(c.container),
      metadata: stable([c.titleMode, c.encoderTag, c.trackTitleMode, c.chaptersMode, c.metadataMode, c.attachmentsMode]),
      tracks: stable([encoder.defaultAudioLangs, encoder.defaultSubLangs, encoder.autoTracksEnabled, encoder.autoTrackRules, c.defaultAudioRules, c.defaultSubLang, c.defaultSubRules]),
    };
    const last = seen;
    seen = now;
    if (!last) return;
    if (now.container !== last.container && !common.has("container")) includeContainer = true;
    if (now.metadata !== last.metadata && !common.has("metadata")) includeMetadata = true;
    if (now.tracks !== last.tracks && !common.has("tracks")) includeLangs = true;
  });

  // Fenêtre fermée en pleine modification (après la garde) : les réglages globaux d'avant sont rétablis aussi.
  onDestroy(() => { if (editorOpen) restoreGlobal(); });

  function beginNew() {
    rememberGlobal();
    if (activeId !== null) encoder.markCustom();
    editTargetId = null;
    nameInput = "";
    iconInput = null;
    confirmDelete = null;
    includeContainer = false;
    includeMetadata = false;
    includeLangs = false;
    includeNaming = false;
    section = "general";
    wiz = initialWizard();
    intent = null;
    baseline = null;
    editorOpen = true;
    onfocus?.(null);
  }

  /** Charge un préréglage dans l'éditeur pour le modifier (intégré ou créé). */
  async function startEdit(p: EncodePreset, tab: TabId = "general") {
    if (editTargetId === p.id && editorOpen) { openSection(tab); return; }
    if (!(await mayLeave())) return;
    beginEdit(p, tab);
  }

  function beginEdit(p: EncodePreset, tab: TabId = "general") {
    rememberGlobal();
    encoder.applyPreset(p.id);
    editTargetId = p.id;
    nameInput = p.label;
    iconInput = p.icon ?? null;
    confirmDelete = null;
    includeContainer = p.container !== undefined;
    includeMetadata = hasMetadataSettings(p);
    includeLangs = p.defaultAudioLangs !== undefined || p.defaultSubLangs !== undefined || p.defaultSubLang !== undefined || p.defaultAudioRules !== undefined || p.trackRules !== undefined || p.defaultSubRules !== undefined;
    includeNaming = p.useTemplate !== undefined || p.namingTemplates !== undefined;
    section = tab;
    editorOpen = true;
    baseline = sectionPrint();
    onfocus?.(p.id);
  }

  /** Retour à la lecture (après Enregistrer, Annuler ou Créer, ou quand la bibliothèque change de preset). */
  function toView() {
    if (editorOpen) restoreGlobal();
    editorOpen = false;
    editTargetId = null;
    nameInput = "";
    iconInput = null;
    wiz = initialWizard();
    baseline = null;
    section = "recap";
  }

  // ── Commandes de la bibliothèque (via bind:this) ──────────────────────────
  /** Quitte la modification ou la création (garde : Enregistrer / Ignorer / Rester, ou Abandonner) ; `false` = on reste. */
  export async function leave(): Promise<boolean> {
    if (!editorOpen) return true;
    if (!(await mayLeave())) return false;
    toView();
    return true;
  }
  /** « Modifier » : modification du préréglage `p`, onglet Général. */
  export function edit(p: EncodePreset): void { void startEdit(p); }
  /** « + Nouveau » : assistant de création. */
  export function create(): void { void startNew(); }

  /** Bouton « Annuler » de la MODIFICATION (la création n'en a pas : fermer la fenêtre l'abandonne). */
  /** Ignorer les modifications : retour aux valeurs enregistrées du préréglage. */
  function discardChanges() {
    if (editTargetId && editTarget) encoder.applyPreset(editTargetId);
    baseline = null;
  }

  function cancelEditor() {
    discardChanges();
    toView();
  }

  function currentExtraOpts() {
    return { includeContainer, includeMetadata, includeLangs, includeNaming };
  }

  function saveAsNew() {
    if (!canSave) return;
    // Création : toutes les étapes de l'assistant doivent avoir été visitées (« Enregistrer comme nouveau » en modification : non concerné).
    if (wizardActive && !canCreateNow) return;
    const created = encoder.saveEncodePreset(trimmedName, currentExtraOpts());
    if (created && iconInput) encoder.setEncodePresetIcon(created.id, iconInput);
    saved = !!created;
    toView();
    if (created) onfocus?.(created.id);
  }

  /** Enregistre la modification (sans fermer : la garde de fermeture s'en sert aussi). */
  function persistChanges() {
    if (!canSave || !editTargetId) return;
    encoder.renameEncodePreset(editTargetId, trimmedName);
    encoder.setEncodePresetIcon(editTargetId, iconInput);
    encoder.overwriteEncodePreset(editTargetId, currentExtraOpts());
    saved = true;
    baseline = null;
  }

  function saveChanges() {
    if (!canSave || !editTargetId) return;
    const id = editTargetId;
    persistChanges();
    toView();
    onfocus?.(id);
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
  // Changement de section : le focus passe au panneau (lecteurs d'écran), jamais au premier rendu.
  let shownSection: TabId | null = null;
  $effect(() => {
    const id = section;
    const first = shownSection === null;
    if (id === shownSection) return;
    shownSection = id;
    if (first) return;
    void tick().then(() => editorEl?.querySelector<HTMLElement>(`[data-tab-panel="${id}"]`)?.focus({ preventScroll: true }));
  });
  // Recherche / palette : une ancre dans une section cachée ouvre cette section (même contrat que TabView).
  $effect(() => {
    const root = editorEl;
    if (!root) return;
    const panels = [...root.querySelectorAll<HTMLElement>("[data-tab-panel]")];
    const offs = panels.map((el) => {
      const on = () => {
        const id = el.dataset.tabPanel as TabId;
        if (editorOpen || id === "recap") openSection(id);
        else { openEditorForCurrent(); openSection(id); }
      };
      el.addEventListener(REVEAL_TAB_EVENT, on);
      return () => el.removeEventListener(REVEAL_TAB_EVENT, on);
    });
    return () => offs.forEach((off) => off());
  });
</script>

<!-- ── Vue éditeur : une section par thème, toutes sur la même page (sommaire à gauche). ── -->
{#snippet grpIdentity()}
    <SettingGroup
      title={editTarget ? `Modifier « ${editTarget.label} »` : "Nouveau préréglage"}
      description="Rien ne change pour vos fichiers tant que ce préréglage n'est pas utilisé."
    >
      <!-- Icône (colonne « Préréglage » du tableau) -->
      <SettingRow title="Icône" description="Affichée dans la colonne « Préréglage » du tableau." stacked>
        <div class="icon-grid" role="radiogroup" aria-label="Icône du préréglage">
          <Button
            variant="bare"
            class="icon-choice {iconInput === null ? 'icon-choice--on' : ''}"
            role="radio"
            aria-checked={iconInput === null}
            title="Aucune icône"
            onclick={() => (iconInput = null)}
          ><X class="ico-sm" aria-hidden="true" /></Button>
          {#each PRESET_ICONS as ic (ic.key)}
            {@const Ico = ic.component}
            <Button
              variant="bare"
              class="icon-choice {iconInput === ic.key ? 'icon-choice--on' : ''}"
              role="radio"
              aria-checked={iconInput === ic.key}
              aria-label={ic.label}
              title={ic.label}
              onclick={() => (iconInput = ic.key)}
            ><Ico class="ico-sm" aria-hidden="true" /></Button>
          {/each}
        </div>
      </SettingRow>
    </SettingGroup>
{/snippet}
{#snippet grpIntent()}
    <SettingGroup title="Pour quel usage ?" description="Trois choix remplissent tous les réglages. Le détail reste modifiable dans les sections suivantes, sans obligation de les parcourir.">
      <SettingRow title="Usage" description="Archive : qualité maximale, audio copié. Lecture TV : très bonne qualité. Partage : fichiers légers.">
        <Segmented label="Usage" options={USAGE_OPTIONS} value={intent?.usage ?? ""} onchange={(v) => pickIntent("usage", v as IntentUsage)} />
      </SettingRow>
      <SettingRow title="Priorité" description="Taille : fichier plus petit. Qualité : image plus fine, fichier plus lourd.">
        <Segmented label="Priorité" options={PRIORITY_OPTIONS} value={intent?.priority ?? ""} onchange={(v) => pickIntent("priority", v as IntentPriority)} />
      </SettingRow>
      <SettingRow title="Audio" description="Garder : pistes copiées, réencodées seulement si besoin. Alléger : toutes les pistes en AAC.">
        <Segmented label="Audio" options={AUDIO_OPTIONS} value={intent?.audio ?? ""} onchange={(v) => pickIntent("audio", v as IntentAudio)} />
      </SettingRow>
      {#if intent}<Note>Réglages appliqués : {intentSummary(intent)}.</Note>{/if}
    </SettingGroup>
{/snippet}
{#snippet grpAdvanced()}
    <SettingGroup
      title="Options avancées"
      description="Coché : appliquer ce réglage à chaque activation du préréglage (utile pour un préréglage « copie » qui doit aussi renommer en masse). Décoché : le préréglage n'y touche pas. Conteneur, métadonnées et pistes se mémorisent dans leurs groupes ci-dessus."
    >
      <SettingRow
        title="Renommage en masse"
        description="Modèles du nom de sortie (film, série, animé)."
      >
        <Switch checked={includeNaming} label="Mémoriser le renommage en masse" onchange={(v) => (includeNaming = v)} />
      </SettingRow>
    </SettingGroup>
{/snippet}
{#snippet grpVideoMode()}
    <SettingGroup title="Mode vidéo">
      <SettingRow
        title="Mode vidéo"
        help={PRESET_HELP.videoMode}
        description={encoder.videoMode === "copy"
          ? "Mode copie : CQ, vitesse, AQ et multipass sont ignorés — la vidéo est copiée telle quelle. Choisissez ci-dessous si l'audio est copié ou réencodé."
          : "Recompresse la vidéo pour réduire sa taille. Le codec se choisit ci-dessous."}
      >
        <Segmented options={VIDEO_MODES} value={encoder.videoMode} onchange={(m) => encoder.setVideoMode(m)} label="Mode vidéo" />
      </SettingRow>

      <!-- Codec : sans objet en copie (la vidéo n'est pas réencodée) -->
      {#if encoder.videoMode !== "copy"}
        <SettingRow
          title="Codec"
          help={PRESET_HELP.codec}
          description={isH264
            ? "H.264 / AVC : compatibilité maximale, fichiers plus lourds qu'en H.265 à qualité égale."
            : "H.265 / HEVC : meilleure compression, 10 bits, HDR et Dolby Vision possibles."}
        >
          <Segmented options={VIDEO_CODECS} value={encoder.videoCodec} onchange={(c) => encoder.setVideoCodec(c)} label="Codec vidéo" />
        </SettingRow>
        {#if isH264}
          <Note tone="warn">
            H.264 : sortie en 8 bits uniquement, sans HDR ni Dolby Vision. Aucun tone-mapping n'est appliqué :
            réservez ce codec aux sources SDR. Une carte NVIDIA compatible h264_nvenc est requise
            (test dans Paramètres › FFmpeg).
          </Note>
        {/if}
      {/if}

      <!-- Dolby Vision : mémorisé avec le préréglage -->
      <SettingRow
        title="Dolby Vision"
        help={PRESET_HELP.dolbyVision}
        description={encoder.videoMode === "copy"
          ? "Préserver Dolby Vision : en mode copie, les métadonnées sont conservées nativement."
          : isH264
          ? "Sans objet en H.264 : la sortie est en 8 bits, sans HDR ni Dolby Vision."
          : "Garde le Dolby Vision des vidéos qui en ont. Si un encodage échoue, désactivez ce réglage."}
      >
        {#if hasDvFiles}<Badge tone="on">DV détecté</Badge>{/if}
        <Switch checked={encoder.preserveDv && !isH264} disabled={isH264} label="Préserver Dolby Vision" onchange={(v) => encoder.setPreserveDv(v)} />
      </SettingRow>
    </SettingGroup>
{/snippet}
{#snippet grpAudio()}
    <SettingGroup title="Audio" description="Les règles fines par codec source restent réglables dans la section Règles audio.">
      <SettingRow title="Traitement de l'audio" help={PRESET_HELP.audioProcessing} description={audioHint}>
        <Select size="sm" class="w-48" placeholder="Personnalisé" options={fromSegments(audioSegOptions)} value={activeAudioPresetId ?? ""} onchange={(id) => encoder.applyAudioPreset(id)} aria-label="Traitement de l'audio" />
      </SettingRow>
      {#if audioReencodes}
        <SettingRow title="Bitrate audio (réencodage)" help={PRESET_HELP.audioBitrate}>
          <Select size="sm" class="w-48" options={fromSegments(BITRATE_OPTIONS)} value={encoder.audioBitrate} onchange={(b) => encoder.setAudioBitrate(b)} aria-label="Bitrate audio" />
        </SettingRow>
            {/if}
    </SettingGroup>
{/snippet}
{#snippet grpQuality()}
      <SettingGroup title="Qualité vidéo">
        <SettingRow title="Qualité constante (CQ)" help={PRESET_HELP.cq} description="{scale.min} · meilleure qualité — {scale.max} · fichier plus petit.">
          <div class="slider-row">
            <input
              type="range"
              value={encoder.crf}
              oninput={(e: Event) => encoder.setCrf(parseInt((e.target as HTMLInputElement).value))}
              min={Math.min(scale.min, encoder.crf)}
              max={Math.max(scale.max, encoder.crf)}
              step="1"
              aria-label="Valeur CQ"
            />
            <span class="slider-val band" style="--c: {currentBand.color}">{encoder.crf} · {currentBand.label}</span>
          </div>
        </SettingRow>
        {#if isH264}
          <Note>
            Échelle H.264 : à qualité égale, il faut un CQ environ {H264_CRF_OFFSET} points plus bas qu'en H.265
            (les tranches ci-dessus sont déjà décalées). Le fichier restera plus lourd.
          </Note>
        {/if}

        <SettingRow title="Vitesse d'encodage" help={PRESET_HELP.speed} description="{speedMeta[encoder.preset]?.label ?? encoder.preset} — P1 le plus rapide, P7 le plus lent et le plus fin.">
          <Select size="sm" class="w-48" options={fromSegments(SPEEDS)} value={encoder.preset} onchange={(p) => encoder.setPreset(p)} aria-label="Vitesse d'encodage" />
        </SettingRow>
      </SettingGroup>
{/snippet}
{#snippet grpAq()}
      <!-- Quantification adaptative -->
      <SettingGroup title="Quantification adaptative (AQ)">
        <SettingRow title="AQ spatiale" help={PRESET_HELP.spatialAq} description="Zones unies et sombres.">
          <Switch checked={encoder.spatialAq} label="AQ spatiale" onchange={(v) => encoder.setSpatialAq(v)} />
        </SettingRow>
        <SettingRow title="AQ temporelle" help={PRESET_HELP.temporalAq}
          description={aqWarning ?? "Cohérence entre frames."} descriptionTone={aqWarning ? "warn" : "default"}>
          <Switch checked={encoder.temporalAq} label="AQ temporelle" onchange={(v) => encoder.setTemporalAq(v)} />
        </SettingRow>
        {#if encoder.spatialAq || encoder.temporalAq}
          <SettingRow title="Force AQ" help={PRESET_HELP.aqStrength} description="Doux (1) — agressif (15)">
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
        <SettingRow title="Multipass" help={PRESET_HELP.multipass} description={MULTIPASS_OPTIONS.find((o) => o.val === encoder.multipass)?.hint}>
          <Select size="sm" class="w-48" options={fromSegments(MULTIPASS_SEG)} value={encoder.multipass} onchange={(m) => encoder.setMultipass(m)} aria-label="Multipass" />
        </SettingRow>
      </SettingGroup>
{/snippet}
<!-- ── Contenu de chaque section (deux colonnes quand deux groupes vont ensemble). ── -->
{#snippet sectionBody(id: SectionId)}
  {#if id === "general"}
    {#if wizardActive}{@render grpIntent()}{/if}
    <div class="ped-cols">
      <div class="ped-col">{@render grpIdentity()}</div>
      <div class="ped-col">
        {@render grpAdvanced()}
        <Note>
          Conteneur, métadonnées et pistes : ce que vous modifiez est mémorisé avec ce préréglage. Coupez « Mémoriser avec ce
          préréglage » pour régler plutôt la valeur commune aux préréglages qui n'ont pas la leur. L'extraction des
          sous-titres est toujours commune à tous.
        </Note>
      </div>
    </div>
  {:else if id === "video"}
    <div class="ped-cols">
      <div class="ped-col">{@render grpVideoMode()}</div>
      <div class="ped-col">{@render grpAudio()}</div>
    </div>
  {:else if id === "quality"}
    {#if encoder.videoMode === "copy"}
      <Note>Mode copie : la vidéo est copiée telle quelle ; qualité (CQ), vitesse, AQ et multipass ne s'appliquent pas.</Note>
    {:else}
      <div class="ped-cols">
        <div class="ped-col">{@render grpQuality()}</div>
        <div class="ped-col">{@render grpAq()}{@render grpMultipass()}</div>
      </div>
    {/if}
  {:else if id === "container"}
    <div class="ped-cols">
      <div class="ped-col"><PresetContainer {includeContainer} {includeMetadata} oninclude={setIncluded} part="format" /></div>
      <div class="ped-col"><PresetContainer {includeContainer} {includeMetadata} oninclude={setIncluded} part="metadata" /></div>
    </div>
  {:else if id === "tracks"}
    <PresetTracks {includeLangs} oninclude={(on) => setIncluded("tracks", on)} />
  {:else if id === "audiodef"}
    <!-- Pistes par défaut : piste audio, puis piste de sous-titres (deux tableaux de même grammaire, pleine largeur). -->
    <PresetDefaultAudioTable />
    <PresetDefaultSubTable memorized={includeLangs} />
  {:else}
    <PresetSubtitles />
  {/if}
{/snippet}

<!-- Lecture, modification et création : le même écran. En tête, le nom et les actions ; dessous, les onglets (« Récap »
     puis les sections ; en création : numérotées, cochées une fois vues, les facultatives signalées) ; un onglet à la fois. -->
<div class="ped" bind:this={editorEl}>
  {#if !editorOpen}
    {@render viewHead?.()}
  {:else}
    <header class="ped-head">
      <span class="ped-kind">{wizardActive ? "Nouveau préréglage" : "Modifier"}</span>
      <Field
        id="preset-name"
        class="ped-name"
        invalid={nameTaken}
        bind:value={nameInput}
        maxlength={40}
        placeholder="Nom du préréglage (ex : Anime 1080p)"
        aria-label="Nom du préréglage"
        onkeydown={(e) => {
          if (e.key !== "Enter") return;
          if (!wizardActive) saveChanges();
          else if (canCreateNow) saveAsNew();
          else nextSection(); // création : Entrée = section suivante tant que « Créer » n'est pas possible
        }}
      />
      {#if nameTaken}<span class="ped-warn" role="alert">Un préréglage porte déjà ce nom.</span>
      {:else if isDirty}<span class="ped-dirty" aria-live="polite"><span class="ped-dot" aria-hidden="true"></span>Modifications non enregistrées</span>{/if}
      <span class="ped-gap"></span>
      {#if wizardActive}
        <Button size="sm" variant="ghost" onclick={() => void leave()}>Annuler</Button>
        {#if sectionIndex < SECTIONS.length - 1}
          <Button size="sm" variant="secondary" onclick={nextSection}>Suivant<ChevronRight class="ico" aria-hidden="true" /></Button>
        {/if}
        <Button size="sm" variant="primary" disabled={!canCreateNow} title={createReason ?? "Créer le préréglage"} onclick={saveAsNew}>
          <Plus class="ico" aria-hidden="true" />Créer le préréglage
        </Button>
      {:else}
        <Button size="sm" variant="ghost" onclick={cancelEditor}>Annuler</Button>
        <Button size="sm" variant="secondary" disabled={!canSave} onclick={saveAsNew}>Enregistrer comme nouveau</Button>
        <Button size="sm" variant="primary" disabled={!canSave} onclick={saveChanges}><Check class="ico" aria-hidden="true" />Enregistrer</Button>
      {/if}
    </header>
  {/if}

  <nav class="ped-tabs" aria-label="Onglets du préréglage">
    <Button
      variant="ghost"
      size="sm"
      class="ped-tab {section === 'recap' ? 'ped-tab--on' : ''}"
      aria-current={section === "recap" ? "page" : undefined}
      onclick={() => pickTab("recap")}
    ><span class="ped-lbl">Récap</span></Button>
    {#each SECTIONS as x, i (x.id)}
      {@const seen = wizardActive && x.steps.length > 0 && (sectionSeen(x.id) || x.id === section)}
      <Button
        variant="ghost"
        size="sm"
        class="ped-tab {section === x.id ? 'ped-tab--on' : ''}"
        aria-current={section === x.id ? "page" : undefined}
        onclick={() => pickTab(x.id)}
      >
        {#if wizardActive}
          <span class="ped-mark" class:ped-mark--done={seen} aria-hidden="true">{#if seen}<Check class="ico-sm" />{:else if x.steps.length > 0}{i + 1}{/if}</span>
        {/if}
        <span class="ped-lbl">{x.label}</span>
        {#if wizardActive && x.steps.length === 0}<span class="ped-opt">facultatif</span>{/if}
        {#if dirtySections.has(x.id)}<span class="ped-dot" title="Modifiée, non enregistrée"></span><span class="sr-only">(modifiée)</span>{/if}
      </Button>
    {/each}
  </nav>
  {#if wizardActive}
    <p class="ped-help" aria-live="polite">{createReason ?? "Prêt : « Créer le préréglage » l'enregistre avec ces réglages."}</p>
  {/if}

  <div class="ped-panels">
    <div class="ped-panel" data-tab-panel="recap" hidden={section !== "recap"} role="group" aria-label="Récap" tabindex="-1">
      {#if recapPreset}
        <PresetRecap
          preset={recapPreset}
          presets={allPresetsFlat}
          onsection={(id: RecapSection) => pickTab(id)}
          onswap={editorOpen ? undefined : (id) => onfocus?.(id)}
        />
      {/if}
    </div>
    {#each SECTIONS as x (x.id)}
      <div class="ped-panel" data-tab-panel={x.id} hidden={section !== x.id} role="group" aria-label={x.label} tabindex="-1">
        {@render sectionBody(x.id)}
      </div>
    {/each}
  </div>
</div>
<style>
  /* ── Éditeur ────────────────────────────────────────────────────────────── */
  .icon-grid { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
  /* Pastilles rendues par <Button variant="bare"> : ciblées en :global sous .icon-grid. */
  .icon-grid :global(.btn-bare.icon-choice) {
    display: inline-flex; align-items: center; justify-content: center; width: var(--ctl-h-md); height: var(--ctl-h-md);
    border: 1px solid var(--color-border2); border-radius: var(--r-ctl); background: var(--color-field);
    color: var(--color-subtext);
  }
  .icon-grid :global(.btn-bare.icon-choice:hover) { color: var(--color-text); border-color: var(--color-subtext2); }
  .icon-grid :global(.btn-bare.icon-choice--on) { color: var(--color-text); border-color: var(--color-accent); background: var(--color-muted); }

  .slider-row { display: flex; align-items: center; gap: var(--sp-5); width: 280px; max-width: 100%; }
  .slider-row input[type="range"] { flex: 1 1 0; min-width: 0; accent-color: var(--color-accent); }
  .slider-val {
    min-width: 52px; padding: var(--sp-1) var(--sp-4); text-align: center; white-space: nowrap;
    font-size: var(--fs-xs); color: var(--color-text);
    background: var(--color-field); border: 1px solid var(--color-border2); border-radius: var(--r-ctl);
  }
  .band { border-left: 3px solid var(--c); }

  /* ── Fiche : tête (nom + actions), onglets, un onglet à la fois ── */
  .ped { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; container: preset-editor / inline-size; }
  .ped-head { flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-3) var(--sp-4); min-height: var(--ctl-h-lg); }
  .ped-kind { flex: none; font-family: var(--font-display); font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .ped-head :global(input.ped-name) { flex: 0 1 22rem; min-width: 12rem; }
  .ped-warn { font-size: var(--fs-xs); color: var(--color-warning); }
  .ped-gap { flex: 1 1 0; }
  .ped-head :global(.btn) { gap: var(--sp-2); }

  .ped-tabs { flex: none; display: flex; flex-wrap: wrap; gap: 0 var(--sp-5); margin-top: var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .ped-tabs :global(.btn.ped-tab) {
    position: relative; gap: var(--sp-3); height: var(--ctl-h-md); padding: 0 var(--sp-1); border: 0; border-radius: 0;
    background-color: transparent; font-weight: 400; color: var(--color-subtext);
  }
  .ped-tabs :global(.btn.ped-tab:hover) { color: var(--color-text); }
  .ped-tabs :global(.btn.ped-tab--on) { color: var(--color-text); }
  .ped-tabs :global(.btn.ped-tab--on::after) {
    content: ""; position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; border-radius: 1px; background: var(--color-accent);
  }
  .ped-mark {
    flex: none; display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 50%;
    border: 1px solid var(--color-border2); font-size: var(--fs-2xs); font-variant-numeric: tabular-nums; color: var(--color-subtext);
  }
  .ped-mark--done { border-color: var(--color-accent-fill); background: var(--color-accent-fill); color: var(--color-on-accent); }
  .ped-lbl { white-space: nowrap; }
  .ped-opt { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  /* Modifié, non enregistré : point d'accent (onglets, en-tête). */
  .ped-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--color-accent); }
  .ped-dirty { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); }
  .ped-help { flex: none; margin: var(--sp-3) 0 0; font-size: var(--fs-xs); color: var(--color-subtext); }

  .ped-panels { flex: 1 1 0; min-width: 0; min-height: calc(var(--ctl-h-lg) * 8); display: flex; flex-direction: column; padding-top: var(--sp-6); }
  /* Un onglet tient à l'écran ; si la fenêtre est trop basse, lui seul défile (jamais la page). */
  .ped-panel { flex: 1 1 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--win-gap, var(--sp-6)); }
  .ped-panel[hidden] { display: none; }
  .ped-panel:focus-visible { outline: none; }
  .ped-cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--sp-7); align-items: start; }
  .ped-col { min-width: 0; display: flex; flex-direction: column; gap: var(--win-gap, var(--sp-6)); }
  @container preset-editor (max-width: 900px) {
    .ped-cols { grid-template-columns: minmax(0, 1fr); }
  }
</style>
