<!--
  PresetsTab — fiche d'un préréglage dans Préréglages › Bibliothèque (PresetsLibrary) : cinq onglets, « Récap » (tout le préréglage,
  PresetRecap) puis Vidéo, Audio et pistes, Sous-titres, Fichier. Trois modes, sur le même écran :
    - lecture : le préréglage choisi dans la bibliothèque (`shown`), en-tête fourni par la bibliothèque (`viewHead`) ;
    - modification : ouvrir un onglet d'édition charge le préréglage dans les réglages en cours ;
    - création : trois questions remplissent les réglages, chaque onglet reste facultatif.
  Un tableau ouvert par « Régler… » remplace l'onglet, avec son retour. Enregistrer, Annuler ou Créer ramènent à la lecture.
-->
<script lang="ts">
  import { tick, onDestroy, onMount, type Snippet } from "svelte";
  import { Badge, Button, Field, Note, Segmented, Switch, Select } from "#components/base";
  import { fromSegments } from "#lib/ui/selectModel";
  import PresetRecap from "./PresetRecap.svelte";
  import PresetCols from "./PresetCols.svelte";
  import PresetLangTable from "./PresetLangTable.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import type { PresetGroup } from "#lib/stores/prefs/encodePresets";
  import type { WindowId } from "#lib/stores/app/windowsModel";
  import { REVEAL_TAB_EVENT } from "#lib/ui/tabsModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { encoderTest } from "#lib/stores/app/encoderTest.svelte";
  import { temporalAqWarning } from "#lib/stores/app/hardwareModel";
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
  import type { MultipassMode, EncodePreset } from "#lib/stores/types";
  import { ChevronLeft } from "@lucide/svelte";
  import { crfScale, crfBandIndex, H264_CRF_OFFSET } from "#lib/stores/encoding/crfScale";
  import { SPEED_LABELS } from "#lib/stores/encoding/presetCompare";
  import { hasMetadataSettings } from "#lib/stores/encoding/outputMetadata";

  let { shown = null, viewHead, recapFoot, compareId = $bindable(null), guardId = "encoding-presets", onfocus, onhold }: {
    /** Preset affiché en lecture (choisi dans la bibliothèque). */
    shown?: EncodePreset | null;
    /** En-tête de la lecture (nom, badges, actions), fourni par la bibliothèque. */
    viewHead?: Snippet;
    /** Pied de l'onglet « Récap » en lecture. */
    recapFoot?: Snippet;
    /** Préréglage comparé dans « Récap ». */
    compareId?: string | null;
    /** Fenêtre hôte : sa fermeture consulte la garde des modifications non enregistrées. */
    guardId?: WindowId;
    /** Le préréglage édité (id) ou la création (null) commence : la bibliothèque le sélectionne. */
    onfocus?: (id: string | null) => void;
    /** Modification ou création en cours : préréglage utilisé avant elle, puis `undefined` quand elle se termine. */
    onhold?: (activeId: string | null | undefined) => void;
  } = $props();


  /** Couleurs des tranches de qualité (mêmes 5 teintes pour tous les codecs, du meilleur au plus compact). */
  const CRF_BAND_COLORS = [
    "var(--color-success)",
    "color-mix(in srgb, var(--color-success) 60%, var(--color-warning))",
    "var(--color-warning)",
    "color-mix(in srgb, var(--color-warning) 55%, var(--color-danger))",
    "var(--color-danger)",
  ];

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
  const SPEEDS = ["p1", "p2", "p3", "p4", "p5", "p6", "p7"].map((p) => ({ value: p, label: `${p.toUpperCase()} · ${SPEED_LABELS[p]}` }));
  const MULTIPASS_SEG = MULTIPASS_OPTIONS.map((o) => ({ id: o.val, label: o.label }));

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

  let editTarget = $derived(
    allPresetsFlat.find((p) => p.id === editTargetId) ?? null,
  );

  // Dolby Vision : détection dans les fichiers chargés (information, ne bloque rien)
  /** Réencodage en H.264 (NVENC 8 bits) : ni HDR ni Dolby Vision en sortie. */
  // La carte peut refuser l'AQ temporelle pour ce codec : le dire à côté de l'interrupteur.
  $effect(() => { if (encoder.videoMode !== "copy" && !encoder.encoding) void encoderTest.checkTemporalAq(encoder.videoCodec); });
  let aqWarning = $derived(temporalAqWarning(encoderTest.temporalAq[encoder.videoCodec], encoder.videoCodec));
  let aqOff = $derived(encoder.videoMode === "copy" || !(encoder.spatialAq || encoder.temporalAq));
  let isH264 = $derived(encoder.videoMode !== "copy" && encoder.videoCodec === "h264");

  let hasDvFiles = $derived(
    encoder.files.some((f) => f.hdr_format?.includes("DV") || f.hdr_format?.includes("Dolby")),
  );

  // ── Onglets : création ET modification sur le même écran ─────────────────
  // `steps` = étapes de l'assistant couvertes (sert à savoir s'il y a quelque chose à perdre). `parent` : tableau ouvert par
  // « Régler… » depuis cet onglet.
  type SectionId = "video" | "tracks" | "subs" | "file";
  type DetailId = "langs" | "audiodef" | "subdef" | "subcodecs" | "substyle";
  const SECTIONS: readonly { id: SectionId; label: string; steps: readonly number[] }[] = [
    { id: "video", label: "Vidéo", steps: [1, 3, 4] },
    { id: "tracks", label: "Audio et pistes", steps: [2] },
    { id: "subs", label: "Sous-titres", steps: [] },
    { id: "file", label: "Fichier", steps: [5] },
  ];
  const DETAILS: readonly { id: DetailId; parent: SectionId; label: string }[] = [
    { id: "langs", parent: "tracks", label: "Langues gardées" },
    { id: "audiodef", parent: "tracks", label: "Audio lu d'office" },
    { id: "subdef", parent: "tracks", label: "Sous-titres affichés d'office" },
    { id: "subcodecs", parent: "subs", label: "Règles par codec" },
    { id: "substyle", parent: "subs", label: "Style des SRT" },
  ];
  /** Ce qui est affiché : « Récap », un onglet d'édition ou un de ses tableaux. */
  type TabId = SectionId | DetailId | "recap";
  let section = $state<TabId>("recap");
  let activeTab = $derived(DETAILS.find((d) => d.id === section)?.parent ?? (section as SectionId | "recap"));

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

  /** Ouvre un onglet ou un tableau ; en création, il est « vu ». */
  function openSection(id: TabId) {
    if (wizardActive) wiz = visitSteps(wiz, SECTIONS.find((x) => x.id === id)?.steps ?? []);
    section = id;
  }
  /** Onglet choisi : en lecture, un onglet d'édition commence la modification du préréglage affiché. */
  function pickTab(id: TabId) {
    if (editorOpen || id === "recap") openSection(id);
    else if (shown) void startEdit(shown, id);
  }
  let canCreateNow = $derived(wizardActive && canSave && canCreate(wiz, wizCtx));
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
      video:  stable([c.videoMode, c.videoCodec, c.preserveDv, c.crf, c.preset, c.spatialAq, c.temporalAq, c.aqStrength, c.multipass]),
      tracks: stable([c.audioCodecRules, c.audioBitrate, includeLangs, encoder.defaultAudioLangs, encoder.defaultSubLangs, encoder.autoTracksEnabled, encoder.autoTrackRules,
        c.defaultAudioRules, c.defaultSubLang, c.defaultSubRules]),
      subs:   "",
      file:   stable([nameInput.trim(), iconInput, includeNaming, includeContainer, includeMetadata, c.container, c.titleMode, c.encoderTag, c.trackTitleMode, c.chaptersMode, c.metadataMode, c.attachmentsMode]),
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

  let editorEl = $state<HTMLDivElement | null>(null);

  /** Création : focus sur le nom. */
  async function revealEditor() {
    await tick();
    editorEl?.querySelector<HTMLElement>("#preset-name")?.focus({ preventScroll: true });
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
    onhold?.(encoder.activePresetId);
    seen = null;
  }
  function restoreGlobal() {
    before?.restore(saved ? common : undefined);
    if (before) onhold?.(undefined);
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
    includeContainer = false;
    includeMetadata = false;
    includeLangs = false;
    includeNaming = false;
    section = "recap";
    compareId = null;
    wiz = initialWizard();
    intent = null;
    baseline = null;
    editorOpen = true;
    onfocus?.(null);
  }

  /** Charge un préréglage dans l'éditeur pour le modifier (intégré ou créé). */
  async function startEdit(p: EncodePreset, tab: TabId = "video") {
    if (editTargetId === p.id && editorOpen) { openSection(tab); return; }
    if (!(await mayLeave())) return;
    beginEdit(p, tab);
  }

  function beginEdit(p: EncodePreset, tab: TabId = "video") {
    rememberGlobal();
    encoder.applyPreset(p.id);
    editTargetId = p.id;
    nameInput = p.label;
    iconInput = p.icon ?? null;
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
  /** « Modifier » : modification du préréglage `p`, onglet Vidéo. */
  export function edit(p: EncodePreset): void { void startEdit(p); }
  /** « Comparer… » : la comparaison s'affiche dans « Récap ». */
  export function recap(): void { openSection("recap"); }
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

{#snippet intentPanel()}
  <section class="ped-intent" aria-label="Pour quel usage ?">
    <h3>Pour quel usage ?</h3>
    <ServiceRow label="Usage" detail="Archive : qualité maximale. Lecture TV : très bonne qualité. Partage : fichiers légers">
      <Segmented label="Usage" options={USAGE_OPTIONS} value={intent?.usage ?? ""} onchange={(v) => pickIntent("usage", v as IntentUsage)} />
    </ServiceRow>
    <ServiceRow label="Priorité" detail="Taille : fichier plus petit. Qualité : image plus fine, fichier plus lourd">
      <Segmented label="Priorité" options={PRIORITY_OPTIONS} value={intent?.priority ?? ""} onchange={(v) => pickIntent("priority", v as IntentPriority)} />
    </ServiceRow>
    <ServiceRow label="Audio" detail={intent ? `Réglages appliqués : ${intentSummary(intent)}` : "Garder : pistes copiées si possible. Alléger : tout en AAC"}>
      <Segmented label="Audio" options={AUDIO_OPTIONS} value={intent?.audio ?? ""} onchange={(v) => pickIntent("audio", v as IntentAudio)} />
    </ServiceRow>
  </section>
{/snippet}

{#snippet videoBody()}
  {@const copy = encoder.videoMode === "copy"}
  <PresetCols leftTitle="Image" rightTitle="Réglages fins">
    {#snippet left()}
      <ServiceRow label="Mode vidéo" help={PRESET_HELP.videoMode} detail={copy ? "L'image est gardée telle quelle" : "Copier garde l'image telle quelle"}>
        <Segmented options={VIDEO_MODES} value={encoder.videoMode} onchange={(m) => encoder.setVideoMode(m)} label="Mode vidéo" />
      </ServiceRow>
      <ServiceRow label="Codec" help={PRESET_HELP.codec} disabled={copy} tone={isH264 ? "warn" : undefined} wrap
        detail={isH264 ? "H.264 : 8 bits, sans HDR ni Dolby Vision. À réserver aux vidéos SDR" : "H.265 : plus petit. H.264 : lu partout"}>
        <Segmented options={VIDEO_CODECS} value={encoder.videoCodec} disabled={copy} onchange={(c) => encoder.setVideoCodec(c)} label="Codec vidéo" />
      </ServiceRow>
      <ServiceRow label="Qualité vidéo (CQ)" help={PRESET_HELP.cq} disabled={copy} detail="{scale.min} : meilleure image. {scale.max} : plus petit">
        <div class="slider-row">
          <input type="range" value={encoder.crf} disabled={copy} min={Math.min(scale.min, encoder.crf)} max={Math.max(scale.max, encoder.crf)} step="1" aria-label="Valeur CQ"
            oninput={(e: Event) => encoder.setCrf(parseInt((e.target as HTMLInputElement).value))} />
          <span class="slider-val band" style:--c={currentBand.color}>{encoder.crf} · {currentBand.label}</span>
        </div>
      </ServiceRow>
      <ServiceRow label="Vitesse d'encodage" help={PRESET_HELP.speed} disabled={copy} detail="P1 rapide, P7 plus fin">
        <Select class="w-48" options={SPEEDS} value={encoder.preset} disabled={copy} onchange={(p) => p !== null && encoder.setPreset(p)} aria-label="Vitesse d'encodage" />
      </ServiceRow>
    {/snippet}
    {#snippet right()}
      <ServiceRow label="Dolby Vision" help={PRESET_HELP.dolbyVision} disabled={isH264} detail={isH264 ? "Sans objet en H.264" : "Gardé quand la vidéo en a"}>
        {#if hasDvFiles}<Badge tone="on">DV détecté</Badge>{/if}
        <Switch checked={encoder.preserveDv && !isH264} disabled={isH264} label="Préserver Dolby Vision" onchange={(v) => encoder.setPreserveDv(v)} />
      </ServiceRow>
      <ServiceRow label="AQ spatiale" help={PRESET_HELP.spatialAq} disabled={copy} detail="Zones unies et sombres">
        <Switch checked={encoder.spatialAq} disabled={copy} label="AQ spatiale" onchange={(v) => encoder.setSpatialAq(v)} />
      </ServiceRow>
      <ServiceRow label="AQ temporelle" help={PRESET_HELP.temporalAq} disabled={copy} detail={aqWarning ?? "Cohérence entre les images"} tone={aqWarning && !copy ? "warn" : undefined} wrap>
        <Switch checked={encoder.temporalAq} disabled={copy} label="AQ temporelle" onchange={(v) => encoder.setTemporalAq(v)} />
      </ServiceRow>
      <ServiceRow label="Force de l'AQ" help={PRESET_HELP.aqStrength} disabled={aqOff} detail={aqOff && !copy ? "Sans effet, l'AQ est coupée" : "1 : doux. 15 : marqué"}>
        <div class="slider-row">
          <input type="range" value={encoder.aqStrength} disabled={aqOff} min="1" max="15" step="1" aria-label="Force de l'AQ"
            oninput={(e: Event) => encoder.setAqStrength(parseInt((e.target as HTMLInputElement).value))} />
          <span class="slider-val">{encoder.aqStrength}</span>
        </div>
      </ServiceRow>
      <ServiceRow label="Multipass" help={PRESET_HELP.multipass} disabled={copy} detail="Analyse l'image avant de l'encoder">
        <Select class="w-48" options={fromSegments(MULTIPASS_SEG)} value={encoder.multipass} disabled={copy} onchange={(m) => m !== null && encoder.setMultipass(m)} aria-label="Multipass" />
      </ServiceRow>
    {/snippet}
  </PresetCols>
{/snippet}

{#snippet panel(id: TabId, label: string, body: Snippet)}
  <div class="ped-panel" data-tab-panel={id} hidden={section !== id} role="group" aria-label={label} tabindex="-1">{@render body()}</div>
{/snippet}
{#snippet recapBody()}
  {#if wizardActive}{@render intentPanel()}{/if}
  {#if recapPreset}<PresetRecap preset={recapPreset} presets={allPresetsFlat} bind:compareId onswap={editorOpen ? undefined : (id) => onfocus?.(id)} />{/if}
{/snippet}
{#snippet tracksBody()}<PresetTracks {includeLangs} oninclude={(on) => setIncluded("tracks", on)} ondetail={openSection} />{/snippet}
{#snippet subsBody()}<PresetSubtitles ondetail={openSection} />{/snippet}
{#snippet fileBody()}<PresetContainer {includeContainer} {includeMetadata} bind:includeNaming bind:icon={iconInput} oninclude={setIncluded} />{/snippet}

<!-- Lecture, modification et création : le même écran. En tête, le nom ; dessous, les onglets ; au pied, les actions. -->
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
        }}
      />
      {#if nameTaken}<span class="ped-warn" role="alert">Un préréglage porte déjà ce nom.</span>
      {:else if isDirty}<span class="ped-dirty" aria-live="polite"><span class="ped-dot" aria-hidden="true"></span>Modifications non enregistrées</span>{/if}
    </header>
  {/if}

  <nav class="ped-tabs" aria-label="Onglets du préréglage">
    {#each [{ id: "recap" as const, label: "Récap" }, ...SECTIONS] as x (x.id)}
      <Button variant="ghost" size="sm" class="ped-tab {activeTab === x.id ? 'ped-tab--on' : ''}" aria-current={activeTab === x.id ? "page" : undefined} onclick={() => pickTab(x.id)}>
        <span class="ped-lbl">{x.label}</span>
        {#if x.id !== "recap" && dirtySections.has(x.id)}<span class="ped-dot" title="Modifié, non enregistré"></span><span class="sr-only">(modifié)</span>{/if}
      </Button>
    {/each}
  </nav>

  <div class="ped-panels">
    {@render panel("recap", "Récap", recapBody)}
    {@render panel("video", "Vidéo", videoBody)}
    {@render panel("tracks", "Audio et pistes", tracksBody)}
    {@render panel("subs", "Sous-titres", subsBody)}
    {@render panel("file", "Fichier", fileBody)}
    {#each DETAILS as d (d.id)}
      <div class="ped-panel ped-panel--detail" data-tab-panel={d.id} hidden={section !== d.id} role="group" aria-label={d.label} tabindex="-1">
        <div class="ped-back">
          <Button variant="ghost" onclick={() => openSection(d.parent)}><ChevronLeft class="ico" aria-hidden="true" />{SECTIONS.find((x) => x.id === d.parent)?.label}</Button>
          <h3>{d.label}</h3>
        </div>
        {#if d.id === "langs"}<PresetLangTable memorized={includeLangs} />
        {:else if d.id === "audiodef"}<PresetDefaultAudioTable />
        {:else if d.id === "subdef"}<PresetDefaultSubTable memorized={includeLangs} />
        {:else}<PresetSubtitles part={d.id === "subcodecs" ? "codecs" : "style"} />{/if}
      </div>
    {/each}
  </div>

  <footer class="ped-foot">
    {#if wizardActive}
      <Button variant="primary" disabled={!canCreateNow} title={createReason ?? undefined} onclick={saveAsNew}>Créer le préréglage</Button>
      <Button variant="secondary" onclick={() => void leave()}>Annuler</Button>
      <span class="ped-hint" aria-live="polite">{createReason ?? "Les autres onglets sont facultatifs."}</span>
    {:else if editorOpen}
      <Button variant="primary" disabled={!canSave} onclick={saveChanges}>Enregistrer</Button>
      <Button variant="secondary" onclick={cancelEditor}>Annuler</Button>
      <Button variant="ghost" disabled={!canSave} onclick={saveAsNew}>Enregistrer comme nouveau</Button>
      <span class="ped-hint">Modifier un préréglage ne change pas celui qui est utilisé.</span>
    {:else}{@render recapFoot?.()}{/if}
  </footer>
</div>

<style>
  .slider-row { display: flex; align-items: center; gap: var(--sp-5); flex: 0 1 auto; width: calc(var(--ctl-h-lg) * 7); min-width: 0; }
  .slider-row input[type="range"] { flex: 1 1 0; min-width: 0; accent-color: var(--color-accent); }
  .slider-val {
    min-width: 52px; padding: var(--sp-1) var(--sp-4); text-align: center; white-space: nowrap;
    font-size: var(--fs-xs); color: var(--color-text);
    background: var(--color-field); border: 1px solid var(--color-border2); border-radius: var(--r-ctl);
  }
  .band { border-left: 3px solid var(--c); }

  /* ── Fiche : tête (nom + actions), onglets, un onglet à la fois ── */
  .ped { flex: 1 1 0; min-width: 0; min-height: 0; display: flex; flex-direction: column; container: preset-editor / inline-size; }
  .ped-head { flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-3) var(--sp-4); min-height: calc(var(--ctl-h-lg) + var(--sp-2)); }
  .ped-kind { flex: none; font-family: var(--font-display); font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .ped-head :global(input.ped-name) { flex: 0 1 22rem; min-width: 12rem; }
  .ped-warn { font-size: var(--fs-xs); color: var(--color-warning); }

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
  .ped-lbl { white-space: nowrap; }
  /* Modifié, non enregistré : point d'accent (onglets, en-tête). */
  .ped-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--color-accent); }
  .ped-dirty { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); }
  .ped-intent { display: flex; flex-direction: column; }
  h3 { margin: 0; padding: var(--sp-6) 0 var(--sp-4); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .ped-foot { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4) var(--sp-5); min-height: calc(var(--ctl-h-md) + var(--sp-5)); padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }
  .ped-hint { font-size: var(--fs-xs); color: var(--color-subtext); }
  .ped-back { flex: none; display: flex; align-items: center; gap: var(--sp-4); padding-top: var(--sp-5); }
  .ped-back h3 { padding: 0; }

  .ped-panels { flex: 1 1 0; min-width: 0; min-height: calc(var(--ctl-h-lg) * 8); display: flex; flex-direction: column; }
  /* Un onglet tient à l'écran ; si la fenêtre est trop basse, lui seul défile (jamais la page). */
  .ped-panel { flex: 1 1 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; }
  .ped-panel--detail { gap: var(--sp-5); }
  .ped-panel[hidden] { display: none; }
  .ped-panel:focus-visible { outline: none; }
</style>
