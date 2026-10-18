<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import { listAnimate } from "$lib/actions/listAnimate";
  import type { MultipassMode, EncodePreset, AudioCodecRules, AudioPreset } from "$lib/stores/types";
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
  import { PRESET_ICONS, presetIconByKey } from "$lib/stores/encoding/presetIcons";
  import AutoAssignment from "./AutoAssignment.svelte";
  import { audioSummary } from "$lib/stores/encoding/presetCompare";
  import { hasMetadataSettings, metadataSummary } from "$lib/stores/encoding/outputMetadata";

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

  const AUDIO_BITRATES = [128, 192, 256, 320];

  const crfBands = [
    { range: [18, 20], label: "Archivage", color: "var(--color-success)" },
    { range: [21, 23], label: "Home cinéma", color: "color-mix(in srgb, var(--color-success) 60%, var(--color-warning))" },
    { range: [24, 26], label: "Général", color: "var(--color-warning)" },
    { range: [27, 29], label: "Web / Mobile", color: "color-mix(in srgb, var(--color-warning) 55%, var(--color-danger))" },
    { range: [30, 35], label: "Compact", color: "var(--color-danger)" },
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

  let currentBand = $derived(
    crfBands.find(
      (b) => encoder.crf >= b.range[0] && encoder.crf <= b.range[1],
    ) ?? crfBands[2],
  );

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
  let hasDvFiles = $derived(
    encoder.files.some((f) => f.hdr_format?.includes("DV") || f.hdr_format?.includes("Dolby")),
  );

  let builtinsOpen = $state(false);
  let compareA = $state<string | null>(null);
  let compareB = $state<string | null>(null);

  /** Depuis une carte : le 1er clic remplit A, les suivants remplissent B. */
  function pickForCompare(id: string, e?: Event) {
    e?.stopPropagation();
    compareOpen = true;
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

  // ── Helpers d'affichage ──────────────────────────────────────────────────
  /** Résumé court du traitement audio d'un préréglage (copie / réencodage / mixte). */
  function audioTag(rules: AudioCodecRules | undefined, bitrate: number | undefined): string {
    return audioSummary(rules, bitrate);
  }

  function summaryTags(p: {
    crf: number;
    preset: string;
    videoMode: string;
    spatialAq: boolean;
    temporalAq: boolean;
    multipass: string;
    preserveDv?: boolean;
    audioCodecRules?: AudioCodecRules;
    audioBitrate?: number;
  }): string[] {
    // En mode copie, l'audio est le seul flux traité : on l'affiche dans le résumé.
    if (p.videoMode === "copy") return ["Vidéo copy", audioTag(p.audioCodecRules, p.audioBitrate)];
    const tags = [`CRF ${p.crf}`, p.preset.toUpperCase()];
    if (p.spatialAq || p.temporalAq) tags.push("AQ");
    if (p.multipass !== "disabled") tags.push("Multipass");
    if (p.preserveDv) tags.push("DV");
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

  /** Ouvre l'éditeur pour créer un nouveau préréglage à partir des réglages actuels. */
  function startNew() {
    if (activeId !== null) encoder.markCustom();
    editTargetId = null;
    nameInput = "";
    iconInput = null;
    confirmDelete = null;
    includeContainer = false;
    includeMetadata = false;
    includeLangs = false;
    includeNaming = false;
    editorOpen = true;
  }

  /** Charge un préréglage dans l'éditeur pour le modifier (intégré ou créé). */
  function startEdit(p: EncodePreset) {
    encoder.applyPreset(p.id);
    editTargetId = p.id;
    nameInput = p.label;
    iconInput = p.icon ?? null;
    confirmDelete = null;
    includeContainer = p.container !== undefined;
    includeMetadata = hasMetadataSettings(p);
    includeLangs = p.defaultAudioLangs !== undefined || p.defaultSubLangs !== undefined || p.defaultSubLang !== undefined || p.defaultAudioRules !== undefined;
    includeNaming = p.useTemplate !== undefined || p.namingTemplates !== undefined;
    editorOpen = true;
  }

  function cancelEditor() {
    // En modification : on revient aux valeurs enregistrées du préréglage.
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
    const created = encoder.saveEncodePreset(trimmedName, currentExtraOpts());
    if (created && iconInput) encoder.setEncodePresetIcon(created.id, iconInput);
    iconInput = null;
    editorOpen = false;
    editTargetId = null;
    nameInput = "";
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
</script>

<section class="tab">
  <header class="tab-header">
    <h2 class="tab-title">Préréglages</h2>
    <p class="tab-default-line">
      <Star size={11} /> Par défaut : <strong>{defaultLabel}</strong>
      {#if !defaultIsFactory}
        <button type="button" class="link-btn link-btn--reset" onclick={resetDefault}>
          <RotateCcw size={11} /> Réinitialiser
        </button>
      {/if}
    </p>
  </header>

  <!-- ── Réglages actuels ─────────────────────────────────────────────────── -->
  <div class="current">
    <div class="current-info">
      <span class="current-label">Réglages actuels</span>
      <div class="current-line">
        <span class="current-name">{activeLabel}</span>
        {#if activeId === null}
          <span class="badge badge--warn">non enregistré</span>
        {/if}
      </div>
      <div class="chips">
        {#each currentTags as tag}<span class="tag">{tag}</span>{/each}
      </div>
    </div>
    {#if !editorOpen}
      <button type="button" class="btn btn--ghost" onclick={startNew}>
        <SlidersHorizontal size={13} /> Personnaliser
      </button>
    {/if}
  </div>

  <!-- ── Carte de préréglage réutilisable (intégrés et créés partagent les mêmes actions) ── -->
  {#snippet presetCard(p: EncodePreset)}
    {@const active = activeId === p.id}
    {@const editing = editorOpen && editTargetId === p.id}
    {@const isDefault = defaultId === p.id}
    <div
      class="preset-card preset-card--user {active
        ? 'preset-card--active'
        : ''} {editing ? 'preset-card--editing' : ''}"
    >
      <button
        type="button"
        class="card-main"
        aria-pressed={active}
        onclick={() => applyPreset(p.id)}
      >
        <div class="preset-top">
          <span class="preset-name">
            {#if presetIconByKey(p.icon)}
              {@const PIcon = presetIconByKey(p.icon)!.component}
              <PIcon size={12} class="preset-name-icon" aria-hidden="true" />
            {/if}{p.label}
          </span>
          <span class="preset-top-badges">
            {#if p.id === "balanced"}<span class="badge badge--ok">REC</span>{/if}
            {#if isDefault}<span class="badge badge--default"><Star size={9} /> Défaut</span>{/if}
          </span>
        </div>
        <p class="preset-desc">{cardDesc(p)}</p>
        <div class="chips">
          {#each summaryTags(p) as tag}<span class="tag">{tag}</span>{/each}
          {#each extraTags(p) as tag}<span class="tag tag--extra">{tag}</span>{/each}
        </div>
      </button>

      <div class="card-foot">
        {#if confirmDelete === p.id}
          <span class="confirm-text">Supprimer ce préréglage ?</span>
          <button
            type="button"
            class="link-btn link-btn--danger"
            onclick={() => removePreset(p.id)}
          >
            <Check size={12} /> Oui
          </button>
          <button
            type="button"
            class="link-btn"
            onclick={() => (confirmDelete = null)}
          >
            <X size={12} /> Non
          </button>
        {:else}
          <button
            type="button"
            class="link-btn {isDefault ? 'link-btn--star-active' : ''}"
            title={isDefault ? "Retirer le préréglage par défaut" : "Définir comme préréglage par défaut"}
            onclick={(e) => toggleDefault(p.id, e)}
          >
            <Star size={12} />
          </button>
          <button
            type="button"
            class="link-btn"
            title="Dupliquer ce préréglage"
            onclick={(e) => duplicatePreset(p, e)}
          >
            <Copy size={12} /> Dupliquer
          </button>
          <button
            type="button"
            class="link-btn"
            title="Comparer avec un autre préréglage"
            onclick={(e) => pickForCompare(p.id, e)}
          >
            <GitCompareArrows size={12} /> Comparer
          </button>
          <button
            type="button"
            class="link-btn"
            onclick={() => startEdit(p)}
          >
            <Pencil size={12} /> Modifier
          </button>
          <button
            type="button"
            class="link-btn"
            onclick={() => (confirmDelete = p.id)}
            aria-label="Supprimer {p.label}"
          >
            <Trash2 size={12} />
          </button>
        {/if}
      </div>
    </div>
  {/snippet}

  <!-- ── Attribution automatique : profils par type de contenu + règles selon la source ── -->
  <AutoAssignment />

  <!-- ── Préréglages intégrés ─────────────────────────────────────────────── -->
  <div class="section-head">
    <button type="button" class="section-toggle" aria-expanded={builtinsOpen}
      onclick={() => (builtinsOpen = !builtinsOpen)}>
      <ChevronDown size={14} class={builtinsOpen ? "" : "chev--closed"} />
      <h3 class="section-title">Préréglages intégrés <span class="count">{builtinPresets.length}</span></h3>
    </button>
    {#if builtinsCustomized}
      <button type="button" class="link-btn" onclick={restoreBuiltins}>
        <RotateCcw size={12} /> Restaurer
      </button>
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
      <div class="preset-grid">
        {#each builtinPresets as p (p.id)}
          {@render presetCard(p)}
        {/each}
      </div>
    {/if}
  {/if}

  <!-- ── Mes préréglages ──────────────────────────────────────────────────── -->
  <div class="section-head">
    <h3 class="section-title">
      Mes préréglages
      {#if customPresets.length > 0}<span class="count"
          >{customPresets.length}</span
        >{/if}
    </h3>
    <div class="section-actions">
      <button type="button" class="btn btn--ghost btn--sm" aria-pressed={compareOpen}
        onclick={() => (compareOpen = !compareOpen)}>
        <GitCompareArrows size={13} /> Comparer
      </button>
      <button type="button" class="btn btn--ghost btn--sm" onclick={startNew}>
        <Plus size={13} /> Nouveau
      </button>
    </div>
  </div>

  {#if customPresets.length === 0}
    <button type="button" class="empty" onclick={startNew}>
      <Plus size={16} />
      <span class="empty-title">Créer votre premier préréglage</span>
      <span class="empty-hint"
        >Réglez CRF, vitesse, AQ et multipass, puis enregistrez-les sous un nom.</span
      >
    </button>
  {:else}
    <div class="preset-grid" use:listAnimate>
      {#each customPresets as p (p.id)}
        {@render presetCard(p)}
      {/each}
    </div>
  {/if}

  {#if compareOpen}
    <PresetCompare
      presets={allPresetsFlat}
      bind:aId={compareA}
      bind:bId={compareB}
      onClose={() => (compareOpen = false)}
    />
  {/if}

  <!-- ── Éditeur ──────────────────────────────────────────────────────────── -->
  {#if editorOpen}
    <div class="editor">
      <div class="editor-head">
        <div>
          <h3 class="editor-title">
            {editTarget
              ? `Modifier « ${editTarget.label} »`
              : "Nouveau préréglage"}
          </h3>
          <p class="editor-sub">
            Les changements s'appliquent tout de suite à l'encodage.
            Enregistrez-les pour les retrouver plus tard.
          </p>
        </div>
        <button
          type="button"
          class="icon-btn"
          title="Fermer"
          aria-label="Fermer l'éditeur"
          onclick={cancelEditor}
        >
          <X size={14} />
        </button>
      </div>

      <!-- 1. Nom -->
      <div class="group">
        <label class="group-title" for="preset-name">Nom</label>
        <input
          id="preset-name"
          class="text-input {nameTaken ? 'text-input--error' : ''}"
          bind:value={nameInput}
          maxlength="40"
          placeholder="Ex : Anime 1080p, Séries légères…"
          onkeydown={(e) => {
            if (e.key !== "Enter") return;
            if (editTarget) saveChanges();
            else saveAsNew();
          }}
        />
        {#if nameTaken}
          <span class="field-error">Un préréglage porte déjà ce nom.</span>
        {/if}
      </div>

      <!-- 1 bis. Icône (colonne « Préréglage » du tableau) -->
      <div class="group">
        <span class="group-title" id="preset-icon-label">Icône</span>
        <div class="icon-grid" role="radiogroup" aria-labelledby="preset-icon-label">
          <button
            type="button"
            class="icon-choice icon-choice--none"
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
      </div>

      <!-- 2. Mode vidéo -->
      <div class="group">
        <span class="group-title">Mode vidéo</span>
        <div class="row-2">
          <button
            type="button"
            class="toggle-card {encoder.videoMode === 'encode' ? 'toggle-card--active' : ''}"
            aria-pressed={encoder.videoMode === "encode"}
            onclick={() => encoder.setVideoMode("encode")}
          >
            <span class="toggle-card-name">Encoder</span>
            <span class="toggle-card-hint">Ré-encode en H.265 (CRF, vitesse, AQ)</span>
          </button>
          <button
            type="button"
            class="toggle-card {encoder.videoMode === 'copy' ? 'toggle-card--active' : ''}"
            aria-pressed={encoder.videoMode === "copy"}
            onclick={() => encoder.setVideoMode("copy")}
          >
            <span class="toggle-card-name">Copier (Remux)</span>
            <span class="toggle-card-hint">Vidéo copiée telle quelle, sans ré-encodage</span>
          </button>
        </div>
        {#if encoder.videoMode === "copy"}
          <p class="editor-sub">
            Mode copie actif : CRF, vitesse, AQ et multipass sont ignorés — la vidéo
            est copiée telle quelle. Choisissez ci-dessous si l'audio est copié ou
            réencodé (ex. vidéo copiée + audio réencodé en AAC).
          </p>
        {/if}

        <!-- Dolby Vision : mémorisé avec le préréglage -->
        <button
          type="button"
          class="toggle-card {encoder.preserveDv ? 'toggle-card--active' : ''}"
          aria-pressed={encoder.preserveDv}
          onclick={() => encoder.setPreserveDv(!encoder.preserveDv)}
        >
          <span class="toggle-card-name">
            Préserver Dolby Vision
            {#if hasDvFiles}<span class="dv-pill">DV détecté</span>{/if}
          </span>
          <span class="toggle-card-hint">
            {#if encoder.videoMode === "copy"}
              Mode copie : les métadonnées Dolby Vision sont conservées nativement.
            {:else}
              Réencodage NVENC : ajoute <code>-dolbyvision_profile 8 -strict experimental</code>.
              Certains pilotes ou versions de FFmpeg ne le supportent pas — en cas d'erreur, désactivez-le.
            {/if}
          </span>
        </button>
      </div>

      <!-- 2b. Audio : copie ou réencodage (indépendant du mode vidéo) -->
      <div class="group">
        <span class="group-title">Audio</span>
        <div class="row-3">
          {#each audioPresets as ap (ap.id)}
            <button
              type="button"
              class="toggle-card {activeAudioPresetId === ap.id ? 'toggle-card--active' : ''}"
              aria-pressed={activeAudioPresetId === ap.id}
              onclick={() => encoder.applyAudioPreset(ap.id)}
            >
              <span class="toggle-card-name">{ap.label}</span>
              <span class="toggle-card-hint">
                {ap.id === "audio_copy_all"
                  ? "aucune perte"
                  : ap.id === "audio_reencode_all"
                    ? "toutes les pistes en AAC"
                    : ap.id === "audio_smart"
                      ? "copie AAC/AC3, réencode le reste"
                      : "règles personnalisées"}
              </span>
            </button>
          {/each}
        </div>
        {#if audioReencodes}
          <div class="field">
            <span class="field-label">Bitrate audio (réencodage)</span>
            <div class="row-4">
              {#each AUDIO_BITRATES as br}
                <button
                  type="button"
                  class="toggle-card {encoder.audioBitrate === br ? 'toggle-card--active' : ''}"
                  aria-pressed={encoder.audioBitrate === br}
                  onclick={() => encoder.setAudioBitrate(br)}
                >
                  <span class="toggle-card-name">{br}k</span>
                </button>
              {/each}
            </div>
          </div>
        {/if}
        <p class="editor-sub">
          Les règles fines par codec source restent réglables dans l'onglet Audio.
        </p>
      </div>

      {#if encoder.videoMode !== "copy"}
        <!-- 3. Qualité vidéo -->
        <div class="group">
          <span class="group-title">Qualité vidéo</span>

          <div class="field">
            <div class="field-header">
              <span class="field-label">Qualité (CRF)</span>
              <span class="field-badge" style="--c: {currentBand.color}">
                {encoder.crf} · {currentBand.label}
              </span>
            </div>
            <input
              type="range"
              value={encoder.crf}
              oninput={(e: Event) =>
                encoder.setCrf(parseInt((e.target as HTMLInputElement).value))}
              min="18"
              max="35"
              step="1"
              class="slider"
              aria-label="Valeur CRF"
            />
            <div class="slider-hints">
              <span>18 · Meilleure qualité</span>
              <span>35 · Fichier plus petit</span>
            </div>
          </div>

          <div class="field">
            <span class="field-label">Vitesse d'encodage</span>
            <div class="speed-row">
              {#each ["p1", "p2", "p3", "p4", "p5", "p6", "p7"] as p}
                {@const m = speedMeta[p]}
                {@const on = encoder.preset === p}
                <button
                  type="button"
                  class="speed-btn {on ? 'speed-btn--active' : ''}"
                  aria-pressed={on}
                  onclick={() => encoder.setPreset(p)}
                  title={m.label}
                >
                  <span class="speed-id">{p.toUpperCase()}</span>
                  <span class="speed-name">{m.label}</span>
                  <div class="speed-dots">
                    {#each Array(7) as _, i}
                      <div
                        class="speed-dot {i < m.speed ? 'speed-dot--on' : ''}"
                      ></div>
                    {/each}
                  </div>
                </button>
              {/each}
            </div>
          </div>
        </div>

        <!-- 4. Qualité adaptative -->
        <div class="group">
          <span class="group-title">Quantification adaptative (AQ)</span>
          <div class="row-2">
            <button
              type="button"
              class="toggle-card {encoder.spatialAq ? 'toggle-card--active' : ''}"
              aria-pressed={encoder.spatialAq}
              onclick={() => encoder.setSpatialAq(!encoder.spatialAq)}
            >
              <span class="toggle-card-name">AQ spatiale</span>
              <span class="toggle-card-hint">zones complexes</span>
            </button>
            <button
              type="button"
              class="toggle-card {encoder.temporalAq
                ? 'toggle-card--active'
                : ''}"
              aria-pressed={encoder.temporalAq}
              onclick={() => encoder.setTemporalAq(!encoder.temporalAq)}
            >
              <span class="toggle-card-name">AQ temporelle</span>
              <span class="toggle-card-hint">cohérence entre frames</span>
            </button>
          </div>
          {#if encoder.spatialAq || encoder.temporalAq}
            <div class="field">
              <div class="field-header">
                <span class="field-label">Force AQ</span>
                <span class="field-value">{encoder.aqStrength}</span>
              </div>
              <input
                type="range"
                value={encoder.aqStrength}
                oninput={(e: Event) =>
                  encoder.setAqStrength(
                    parseInt((e.target as HTMLInputElement).value),
                  )}
                min="1"
                max="15"
                step="1"
                class="slider"
                aria-label="Force AQ"
              />
              <div class="slider-hints">
                <span>Doux</span><span>Agressif</span>
              </div>
            </div>
          {/if}
        </div>

        <!-- 5. Multipass -->
        <div class="group">
          <span class="group-title">Multipass</span>
          <div class="row-3">
            {#each MULTIPASS_OPTIONS as opt}
              <button
                type="button"
                class="toggle-card {encoder.multipass === opt.val
                  ? 'toggle-card--active'
                  : ''}"
                aria-pressed={encoder.multipass === opt.val}
                onclick={() => encoder.setMultipass(opt.val)}
              >
                <span class="toggle-card-name">{opt.label}</span>
                <span class="toggle-card-hint">{opt.hint}</span>
              </button>
            {/each}
          </div>
        </div>
      {/if}

      <!-- 6. Options avancées : ce que le préréglage embarque en plus -->
      <div class="group">
        <span class="group-title">Options avancées</span>
        <button
          type="button"
          class="toggle-card {includeContainer ? 'toggle-card--active' : ''}"
          aria-pressed={includeContainer}
          onclick={() => (includeContainer = !includeContainer)}
        >
          <span class="toggle-card-name">Conteneur de sortie</span>
          <span class="toggle-card-hint"
            >Mémorise {encoder.container.toUpperCase()} avec ce préréglage</span
          >
        </button>
        <button
          type="button"
          class="toggle-card {includeMetadata ? 'toggle-card--active' : ''}"
          aria-pressed={includeMetadata}
          onclick={() => (includeMetadata = !includeMetadata)}
        >
          <span class="toggle-card-name">Métadonnées de sortie</span>
          <span class="toggle-card-hint"
            >{metadataSummary(encoder.titleMode, encoder.encoderTag, encoder.trackTitleMode, encoder.chaptersMode, encoder.metadataMode, encoder.attachmentsMode)}</span
          >
        </button>
        <button
          type="button"
          class="toggle-card {includeLangs ? 'toggle-card--active' : ''}"
          aria-pressed={includeLangs}
          onclick={() => (includeLangs = !includeLangs)}
        >
          <span class="toggle-card-name">Langues à conserver</span>
          <span class="toggle-card-hint"
            >Audio : {encoder.defaultAudioLangs.join(", ") || "—"} · Sous-titres :
            {encoder.defaultSubLangs.join(", ") || "—"} · Sous-titres par défaut :
            {encoder.defaultSubLang === ""
              ? "inchangé"
              : encoder.defaultSubLang === "__none__"
                ? "aucun"
                : encoder.defaultSubLang} · Audio par défaut :
            {encoder.defaultAudioRules.enabled
              ? `${encoder.defaultAudioRules.rules.filter((r) => r.enabled).length} règle(s)`
              : "inchangé"}</span
          >
        </button>
        <button
          type="button"
          class="toggle-card {includeNaming ? 'toggle-card--active' : ''}"
          aria-pressed={includeNaming}
          onclick={() => (includeNaming = !includeNaming)}
        >
          <span class="toggle-card-name">Renommage en masse</span>
          <span class="toggle-card-hint"
            >{encoder.useTemplate
              ? "Modèle de nommage libre actif"
              : "Tags de nommage standards"}</span
          >
        </button>
        <p class="editor-sub">
          Coché : appliquer ce réglage à chaque activation du préréglage
          (utile pour un préréglage « copie » qui doit aussi retirer des
          pistes et renommer en masse). Décoché : le préréglage n'y touche
          pas.
        </p>
      </div>

      <p class="editor-note">
        Le préréglage enregistre le mode vidéo choisi ci-dessus, ainsi que les
        règles audio et le bitrate audio en cours (onglet Audio).
      </p>

      <!-- Actions -->
      <div class="editor-actions">
        <button type="button" class="btn btn--ghost" onclick={cancelEditor}
          >Annuler</button
        >
        <div class="spacer"></div>
        {#if editTarget}
          <button
            type="button"
            class="btn btn--outline"
            disabled={!canSave}
            onclick={saveAsNew}
          >
            Enregistrer comme nouveau
          </button>
          <button
            type="button"
            class="btn btn--primary"
            disabled={!canSave}
            onclick={saveChanges}
          >
            <Check size={13} /> Enregistrer les modifications
          </button>
        {:else}
          <button
            type="button"
            class="btn btn--primary"
            disabled={!canSave}
            onclick={saveAsNew}
          >
            <Plus size={13} /> Créer le préréglage
          </button>
        {/if}
      </div>
    </div>
  {/if}
</section>

<style>
  .section-toggle { display: inline-flex; align-items: center; gap: 6px; background: none; border: none; padding: 0; cursor: pointer; color: inherit; }
  .section-toggle :global(.chev--closed) { transform: rotate(-90deg); }
  /* ── Structure ──────────────────────────────────────────────────────────── */
  .tab {
    padding: 24px 28px;
    max-width: 700px;
  }

  .tab-header {
    margin-bottom: 20px;
    padding-bottom: 16px;
    border-bottom: 1px solid var(--color-border);
  }
  .tab-title {
    font-size: var(--fs-lg);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
    margin: 0 0 4px;
  }

  .tab-default-line {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    margin: 10px 0 0;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
  }
  .tab-default-line strong {
    color: var(--color-text);
    font-weight: 600;
  }

  .link-btn--reset {
    margin-left: auto;
  }

  .section-actions { display: inline-flex; gap: 6px; }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .tag {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    padding: 2px 6px;
    border-radius: 3px;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    color: var(--color-subtext2);
  }
  .tag--extra {
    color: var(--color-accent);
    border-color: color-mix(in srgb, var(--color-accent) 35%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 8%, var(--color-panel));
  }

  .badge {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    letter-spacing: 0.05em;
    padding: 2px 6px;
    border-radius: 3px;
    border: 1px solid;
  }
  .badge--ok {
    color: var(--color-success);
    border-color: color-mix(in srgb, var(--color-success) 30%, transparent);
    background: color-mix(in srgb, var(--color-success) 12%, transparent);
  }
  .badge--warn {
    color: var(--color-warning);
    border-color: color-mix(in srgb, var(--color-warning) 30%, transparent);
    background: color-mix(in srgb, var(--color-warning) 12%, transparent);
  }
  .badge--default {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: var(--color-accent);
    border-color: color-mix(in srgb, var(--color-accent) 35%, transparent);
    background: color-mix(in srgb, var(--color-accent) 12%, transparent);
  }
  .preset-top-badges {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  /* ── Réglages actuels ───────────────────────────────────────────────────── */
  .current {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
    margin-bottom: 24px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-panel2);
  }
  .current-info {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }
  .current-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .current-line {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .current-name {
    font-size: var(--fs-lg);
    font-weight: 600;
    color: var(--color-text);
  }

  /* ── Sections ───────────────────────────────────────────────────────────── */
  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 0 0 10px;
  }
  .section-title {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    color: var(--color-subtext);
  }
  .count {
    font-size: var(--fs-2xs);
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
  }

  /* ── Grille ─────────────────────────────────────────────────────────────── */
  .preset-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 8px;
    margin-bottom: 24px;
  }

  .preset-card {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 14px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    cursor: pointer;
    text-align: left;
    transition:
      border-color calc(0.12s * var(--motion-scale, 1)),
      background calc(0.12s * var(--motion-scale, 1));
  }
  .preset-card:hover {
    border-color: var(--color-subtext2);
  }
  .preset-card--active {
    border-color: var(--color-accent);
    background: color-mix(
      in srgb,
      var(--color-accent) 7%,
      var(--color-surface)
    );
  }
  .preset-card--editing {
    border-style: dashed;
  }

  .preset-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .preset-name {
    font-size: var(--fs-md);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.01em;
  }
  .preset-card--active .preset-name {
    color: var(--color-accent);
  }
  .preset-desc {
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    line-height: 1.5;
    margin: 0;
  }
  .preset-card--active .tag {
    border-color: color-mix(
      in srgb,
      var(--color-accent) 22%,
      var(--color-border)
    );
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 8%, var(--color-panel));
  }

  /* Carte perso : zone principale cliquable + pied d'actions */
  .preset-card--user {
    padding: 0;
    gap: 0;
    cursor: default;
  }
  .card-main {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 14px 14px 10px;
    background: transparent;
    border: none;
    text-align: left;
    cursor: pointer;
    width: 100%;
    flex: 1;
  }
  .card-foot {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    padding: 6px 8px;
    border-top: 1px solid var(--color-border);
  }
  .confirm-text {
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    margin-right: auto;
  }

  .link-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 7px;
    font-size: var(--fs-xs);
    border-radius: 4px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
  }
  .link-btn:hover {
    color: var(--color-text);
    background: var(--color-panel);
    border-color: var(--color-border);
  }
  .link-btn--danger:hover {
    color: var(--color-danger);
  }
  .link-btn--star-active {
    color: var(--color-accent);
  }
  .link-btn--star-active:hover {
    color: var(--color-accent);
  }

  /* État vide */
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    width: 100%;
    padding: 22px 16px;
    margin-bottom: 24px;
    border: 1px dashed var(--color-border2, var(--color-border));
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition:
      border-color calc(0.12s * var(--motion-scale, 1)),
      color calc(0.12s * var(--motion-scale, 1));
  }
  .empty:hover {
    border-color: var(--color-accent);
    color: var(--color-accent);
  }
  .empty-title {
    font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--color-text);
  }
  .empty:hover .empty-title {
    color: var(--color-accent);
  }
  .empty-hint {
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    text-align: center;
  }

  /* ── Boutons ────────────────────────────────────────────────────────────── */
  .btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 8px 14px;
    font-size: var(--fs-sm);
    font-weight: 600;
    border-radius: var(--radius-sm);
    border: 1px solid transparent;
    cursor: pointer;
    white-space: nowrap;
    transition:
      background calc(0.12s * var(--motion-scale, 1)),
      border-color calc(0.12s * var(--motion-scale, 1)),
      color calc(0.12s * var(--motion-scale, 1));
  }
  .btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .btn--sm {
    padding: 4px 9px;
    font-size: var(--fs-xs);
  }
  .btn--ghost {
    background: transparent;
    color: var(--color-subtext);
    border-color: var(--color-border);
  }
  .btn--ghost:hover:not(:disabled) {
    color: var(--color-text);
    border-color: var(--color-subtext2);
  }
  .btn--outline {
    background: transparent;
    color: var(--color-accent);
    border-color: var(--color-accent);
  }
  .btn--outline:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
  }
  .btn--primary {
    background: var(--color-accent);
    color: var(--color-on-accent);
  }
  .btn--primary:hover:not(:disabled) {
    background: var(--color-accent2, var(--color-accent));
  }

  .icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 6px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
  }
  .icon-btn:hover {
    color: var(--color-text);
    border-color: var(--color-border);
    background: var(--color-panel);
  }

  /* ── Éditeur ────────────────────────────────────────────────────────────── */
  .editor {
    display: flex;
    flex-direction: column;
    gap: 0;
    border: 1px solid
      color-mix(in srgb, var(--color-accent) 35%, var(--color-border));
    border-radius: var(--radius-md, 12px);
    background: var(--color-panel2);
    animation: slide-in calc(0.15s * var(--motion-scale, 1)) ease;
  }
  @keyframes slide-in {
    from {
      opacity: 0;
      transform: translateY(-4px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
  .editor-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 16px 18px;
    border-bottom: 1px solid var(--color-border);
  }
  .editor-title {
    margin: 0 0 3px;
    font-size: var(--fs-md);
    font-weight: 600;
    color: var(--color-text);
  }
  .editor-sub {
    margin: 0;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    line-height: 1.5;
  }

  .group {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px 18px;
    border-bottom: 1px solid var(--color-border);
  }
  .icon-grid { display: flex; flex-wrap: wrap; gap: 4px; }
  .icon-choice {
    display: inline-flex; align-items: center; justify-content: center;
    width: 28px; height: 28px; padding: 0; cursor: pointer;
    border: 1px solid var(--color-border); border-radius: var(--radius-sm, 6px);
    background: transparent; color: var(--color-subtext);
    transition: background calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1));
  }
  .icon-choice:hover { background: color-mix(in srgb, var(--color-accent) 8%, transparent); color: var(--color-text); }
  .icon-choice:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
  .icon-choice--on {
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 14%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 40%, transparent);
  }
  .icon-choice--none { opacity: 0.7; }
  .preset-name :global(.preset-name-icon) { display: inline-block; vertical-align: -1px; margin-right: 4px; opacity: 0.85; }

  .group-title {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    color: var(--color-accent);
  }

  .text-input {
    width: 100%;
    font-size: var(--fs-md);
    padding: 9px 12px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-text);
  }
  .text-input:focus {
    outline: none;
    border-color: var(--color-accent);
  }
  .text-input--error {
    border-color: var(--color-danger);
  }
  .field-error {
    font-size: var(--fs-xs);
    color: var(--color-danger);
  }

  .editor-note {
    margin: 0;
    padding: 12px 18px;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    line-height: 1.5;
    border-bottom: 1px solid var(--color-border);
  }
  .editor-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 14px 18px;
  }
  .spacer {
    flex: 1;
  }

  /* Champs */
  .field {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .field-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .field-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .field-badge {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--c, var(--color-subtext2));
    padding: 2px 7px;
    border-radius: 3px;
    border: 1px solid
      color-mix(in srgb, var(--c, var(--color-border)) 35%, var(--color-border));
    background: color-mix(
      in srgb,
      var(--c, transparent) 8%,
      var(--color-surface)
    );
  }
  .field-value {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-accent);
  }

  .slider {
    width: 100%;
    accent-color: var(--color-accent);
    cursor: pointer;
  }
  .slider-hints {
    display: flex;
    justify-content: space-between;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
  }

  /* Vitesse */
  .speed-row {
    display: grid;
    grid-template-columns: repeat(7, 1fr);
    gap: 4px;
  }
  .speed-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    padding: 8px 2px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    cursor: pointer;
    transition:
      border-color calc(0.12s * var(--motion-scale, 1)),
      background calc(0.12s * var(--motion-scale, 1));
  }
  .speed-btn:hover {
    border-color: var(--color-subtext2);
  }
  .speed-btn--active {
    border-color: var(--color-accent);
    background: color-mix(
      in srgb,
      var(--color-accent) 10%,
      var(--color-surface)
    );
  }
  .speed-id {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-subtext);
  }
  .speed-btn--active .speed-id {
    color: var(--color-accent);
  }
  .speed-name {
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
    text-align: center;
    line-height: 1.2;
  }
  .speed-dots {
    display: flex;
    gap: 2px;
  }
  .speed-dot {
    width: 3px;
    height: 3px;
    border-radius: 50%;
    background: var(--color-border);
  }
  .speed-dot--on {
    background: var(--color-accent);
    opacity: 0.7;
  }
  .speed-btn--active .speed-dot--on {
    opacity: 1;
  }

  /* Toggle cards (AQ / Multipass) */
  .row-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .row-3 {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
  }
  .row-4 {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 6px;
  }
  .toggle-card {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 11px 12px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    cursor: pointer;
    text-align: left;
    transition:
      border-color calc(0.12s * var(--motion-scale, 1)),
      background calc(0.12s * var(--motion-scale, 1));
  }
  .toggle-card:hover {
    border-color: var(--color-subtext2);
  }
  .toggle-card--active {
    border-color: var(--color-accent);
    background: color-mix(
      in srgb,
      var(--color-accent) 8%,
      var(--color-surface)
    );
  }
  .toggle-card-name {
    font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--color-subtext);
  }
  .toggle-card--active .toggle-card-name {
    color: var(--color-accent);
  }
  .toggle-card-hint {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
  }

  /* ── Responsive ─────────────────────────────────────────────────────────── */
  .tab {
    box-sizing: border-box;
    width: 100%;
    min-width: 0;
    container-type: inline-size;
  }
  /* minmax(0, …) : les cellules ne forcent plus la grille à déborder. */
  .preset-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .speed-row   { grid-template-columns: repeat(7, minmax(0, 1fr)); }
  .row-2       { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .row-3       { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .row-4       { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .preset-card, .card-main, .toggle-card, .editor { min-width: 0; }
  .preset-name { overflow-wrap: anywhere; }
  .section-head { flex-wrap: wrap; gap: 6px 10px; }
  .card-foot, .editor-actions { flex-wrap: wrap; }

  @media (max-width: 640px) {
    .tab { padding: 16px 14px; }
  }

  @container (max-width: 520px) {
    .speed-row   { grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 3px; }
    .speed-btn   { padding: 8px 0; }
    .row-4       { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .current     { flex-wrap: wrap; align-items: flex-start; }
    .editor-head { padding: 14px; }
    .editor-actions { padding: 12px 14px; }
  }

  @container (max-width: 400px) {
    .preset-grid { grid-template-columns: minmax(0, 1fr); }
    .speed-row { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    .row-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .editor-actions .spacer { flex-basis: 100%; height: 0; }
    .editor-actions .btn { flex: 1 1 auto; justify-content: center; }
  }

  .dv-pill {
    margin-left: 8px;
    padding: 0 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 500;
    color: var(--color-accent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 40%, var(--color-border));
    border-radius: var(--r-ctl);
  }
</style>