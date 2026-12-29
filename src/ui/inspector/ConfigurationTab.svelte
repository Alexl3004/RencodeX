<!--
  ConfigurationTab — onglet « Configuration » de l'inspecteur.
  Mono (lot B3, inchangé) :
  · Type de média : « Auto » + les 5 ProfileKey (PROFILE_LABELS), branché sur `profileOverrides.ts` ;
    écrit via les actions existantes `encoder.setContentKind` + `encoder.setAnimation` (mêmes que le menu
    contextuel : les règles automatiques sont rejouées si le préréglage n'a pas été choisi à la main).
  · Préréglage du fichier : « Global » (= pas de `preset_id`, hérite du global) + les préréglages ; l'étiquette dit d'où il
    vient (Global, Choisi à la main, Règle n, Sinon) ;
    écrit via `encoder.setFilePreset`. [Voir le détail] : popover (Menu du DS) en lecture seule.
  · Récapitulatif : `profileRecap(settings)` (même source que TrackPanel) sur le préréglage EFFECTIF.
  · États : non analysé → récap « En attente d'analyse » ; en file / en cours / terminé → selects désactivés
    (règles `canSetContentKind` / `canSetFilePreset` du store).
  Le dossier de sortie et la bibliothèque sont dans l'onglet Sortie (OutputDestination).
  Multi (≥ 2 cibles, lots C4a-b) : Type + Préréglage + Langues à conserver en « Conserver par fichier » / « Forcer »
  (Langues : chips + assignation UND groupée, en Forcer seulement), valeurs actuelles agrégées (format « distincts »
  de C1), récapitulatif agrégé avec aperçu du brouillon.
  Le brouillon `pending` est local, perdu quand la sélection change (signature des cibles) ou en retour mono.
  C4c-1/2 : le bouton « Appliquer à la sélection » (ConfigApplyBar) est le SEUL point d'écriture ; il applique
  Type, Préréglage, Langues et assignation UND. Une seule entrée d'historique
  (`encoder.recordHistory`) pour tout le lot. Logique : #lib/inspector/configApply.
  Logique pure : #lib/inspector/configModel.
-->
<script lang="ts">
  import { Badge, Button, Menu, Note, Select } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { CUSTOM_LABEL, CUSTOM_PRESET } from "#lib/stores/encoding/filePreset";
  import { fileSettingsUi } from "#lib/stores/encoding/fileSettingsUi.svelte";
  import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { detectProfileKey, isProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { overridesFromProfileKey, profileSelectOptions } from "#lib/inspector/profileOverrides";
  
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import { profileRecap, RECAP_GHOST_LABELS } from "#lib/stores/encoding/profileRecap";
  import type { AppFile } from "#lib/stores/types";
  import { presetOriginLabel } from "#lib/stores/encoding/autoPreview";
  import {
    aggregateAudioLangs, aggregatePresets, aggregateSubLangs, aggregateTypes, applyLangsPending, applyPendingToRecap,
    availableAudioLangs, availableSubLangs, countUndAudio, countUndSubs, formatDistinct, hasPending, isAnalysed,
    lockedSummary, lockedText, rowDisplay, targetsSignature, withoutLangs,
    type LangsContext, type PendingConfig, type PreviewDeps, type TypeChoice,
  } from "#lib/inspector/configModel";
  import ConfigMultiHeader from "./ConfigMultiHeader.svelte";
  import ConfigLangsBlock from "./ConfigLangsBlock.svelte";
  import { trackOriginSummary, type TrackKind } from "#lib/stores/encoding/autoTracks";
  import ColsGrid from "./ColsGrid.svelte";
  import ConfigSection from "./ConfigSection.svelte";
  import ConfigRow from "./ConfigRow.svelte";
  import DetailsFold from "./DetailsFold.svelte";
  import SampleTest from "./SampleTest.svelte";
  import ConfigApplyBar from "./ConfigApplyBar.svelte";
  import ConfigApplyDetails from "./ConfigApplyDetails.svelte";
  import { tick, onDestroy } from "svelte";
  import { appliedFields, applyConfig, canApply as checkCanApply, signatureOf, type ApplyResult } from "#lib/inspector/configApply";
  import { lockedNote } from "#lib/inspector/liveModel";
  import { filesLabel } from "#lib/stores/files/sessionHistory";
  import { LANG_NAMES } from "#lib/stores/naming";
  import { ASSIGNABLE_LANGS } from "#components/menus/fileContext/contextHelpers";

  // `ghost` : aucune cible → même structure que la vue mono (verdict, sections, récapitulatif replié), contrôles désactivés, valeurs « — ».
  // Rien n'est éditable : aucune écriture possible vers des fichiers (le panneau est de plus `inert`).
  let { ghost = false }: { ghost?: boolean } = $props();

  const AUTO = "auto";
  const DEFAULT_PRESET = "";
  const TYPE_OPTIONS = profileSelectOptions();

  const multi = $derived(inspector.targets.length > 1);
  const path = $derived(inspector.targets[0] ?? null);
  const file = $derived(path ? (encoder.files.find((f) => f.path === path) ?? null) : null);

  // ── Type de média ──
  const hasOverride = $derived(
    file !== null && (!!file.content_kind_override || typeof file.animation_override === "boolean"),
  );
  const autoKey = $derived(
    file ? detectProfileKey({ ...file, content_kind_override: null, animation_override: null }) : "movie",
  );
  const typeValue = $derived(file && hasOverride ? detectProfileKey(file) : AUTO);
  const typeLocked = $derived(file === null || encoder.encoding || !encoder.canSetContentKind(file));

  function onType(v: string) {
    if (!file || typeLocked) return;
    const paths = [file.path];
    if (v === AUTO) {
      encoder.setContentKind(paths, null);
      encoder.setAnimation(paths, null);
      encoder.log(`Détection automatique du type rétablie (${PROFILE_LABELS[autoKey]})`, "success");
    } else if (isProfileKey(v)) {
      const o = overridesFromProfileKey(v);
      encoder.setContentKind(paths, o.content_kind_override);
      encoder.setAnimation(paths, o.animation_override);
      encoder.log(`Type de média « ${PROFILE_LABELS[v]} » appliqué`, "success");
    }
  }

  // ── Préréglage du fichier ──
  const presets = $derived(encoder.allEncodePresets());
  const globalLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Réglages modifiés");
  // Options des listes « Préréglage » (fichier et sélection) : « Global » puis chaque préréglage.
  const presetOptions = $derived([
    { value: DEFAULT_PRESET as string, label: `Global (${globalLabel})` },
    ...presets.map((p) => ({ value: p.id, label: p.label })),
  ]);
  const presetState = $derived(file ? encoder.filePresetState(file) : ({ kind: "global" } as const));
  const presetValue = $derived(presetState.kind === "preset" ? presetState.preset.id : presetState.kind === "custom" ? CUSTOM_PRESET : DEFAULT_PRESET);
  const settingsReason = $derived(fileSettingsUi.blockedReason(file ? [file] : []));
  const presetLocked = $derived(file === null || encoder.encoding || !encoder.canSetFilePreset(file));
  const presetTag = $derived(
    !file ? "Global" : presetOriginLabel(file, presetState.kind === "preset", encoder.autoPresetRules, presets, (f) => detectProfileKey(f as AppFile), encoder.autoFallbackPresetId),
  );

  function onPreset(v: string) {
    if (!file || presetLocked) return;
    const id = v === DEFAULT_PRESET ? null : v;
    encoder.setFilePreset([file.path], id);
    const label = id ? (presets.find((p) => p.id === id)?.label ?? id) : null;
    encoder.log(label ? `Préréglage « ${label} » appliqué` : "Réglages globaux rétablis", "success");
  }

  // ── Récapitulatif (préréglage effectif) ──
  const analysed = $derived(file !== null && file.status !== "pending" && file.status !== "analysing");
  const recap = $derived(file ? profileRecap(encoder.fileSettings(file)) : []);

  const lockReason = $derived.by(() => {
    if (!file) return "";
    if (file.status === "done") return "Fichier terminé";
    if (file.status === "encoding") return "Encodage en cours";
    if (file.status === "queued") return "Fichier en file d'attente";
    return encoder.encoding ? "Encodage en cours" : "";
  });

  // ── Multi (C4a) : fichiers ciblés, brouillon local, aperçu ──
  const multiFiles = $derived.by<AppFile[]>(() => {
    if (!multi) return [];
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.flatMap((p) => byPath.get(p) ?? []);
  });

  // Le brouillon porte la signature de la sélection qui l'a créé : s'il ne correspond plus (cibles changées,
  // retour en mono), `pending` redevient vide sans effet de bord.
  const sig = $derived(targetsSignature(inspector.targets));
  let draft = $state<{ sig: string; value: PendingConfig }>({ sig: "", value: {} });
  const pending = $derived<PendingConfig>(multi && draft.sig === sig ? draft.value : {});
  function setPending(next: PendingConfig) {
    draft = { sig, value: next };
  }

  const knownPresetIds = $derived(new Set(presets.map((p) => p.id)));
  const typeAgg = $derived(aggregateTypes(multiFiles));
  const typeCurrent = $derived(formatDistinct(typeAgg.labels));
  const presetAgg = $derived(
    aggregatePresets(multiFiles, knownPresetIds, (id) =>
      id === CUSTOM_PRESET ? CUSTOM_LABEL : id ? (presets.find((p) => p.id === id)?.label ?? id) : "Global",
    ),
  );
  const presetCurrent = $derived(formatDistinct(presetAgg.labels));

  const typeForced = $derived(pending.typeOverride !== undefined);
  const presetForced = $derived(pending.presetOverride !== undefined);

  function setTypeMode(forced: boolean) {
    if (!forced) {
      const { typeOverride: _t, ...rest } = pending;
      setPending(rest);
      return;
    }
    // Départ sur la valeur commune s'il y en a une, sinon « Auto ».
    setPending({ ...pending, typeOverride: typeAgg.values.length === 1 ? typeAgg.values[0] : AUTO });
  }
  function onMultiType(v: string) {
    const choice: TypeChoice | null = v === AUTO ? AUTO : isProfileKey(v) ? v : null;
    if (choice) setPending({ ...pending, typeOverride: choice });
  }

  function setPresetMode(forced: boolean) {
    if (!forced) {
      const { presetOverride: _p, ...rest } = pending;
      setPending(rest);
      return;
    }
    setPending({ ...pending, presetOverride: presetAgg.values.length === 1 && presetAgg.values[0] !== CUSTOM_PRESET ? presetAgg.values[0] : null });
  }
  function onMultiPreset(v: string) {
    setPending({ ...pending, presetOverride: v === DEFAULT_PRESET ? null : v });
  }
  // Maquette L2-17 : chaque liste montre la valeur commune (ou « Valeurs mixtes (N) ») ; en choisir une autre l'impose
  // à la sélection, revenir à la première la rend à chaque fichier. Même brouillon `pending`, mêmes écritures.
  const KEEP = "__keep";
  const keepLabel = (agg: { values: readonly unknown[] }, text: string) =>
    agg.values.length > 1 ? `Valeurs mixtes (${agg.values.length})` : text;
  function onTypePick(v: string) {
    if (v === KEEP) setTypeMode(false);
    else onMultiType(v);
  }
  function onPresetPick(v: string) {
    if (v === KEEP) setPresetMode(false);
    else onMultiPreset(v);
  }
  const changeCount = $derived(Object.values(pending).filter((v) => v !== undefined).length);

  // Lecture seule : aucune écriture dans les stores (autoPresetFor ne fait que calculer).
  const previewDeps: PreviewDeps = {
    recapFor: (id) => profileRecap(encoder.settingsFor(id)),
    recapOf: (f) => profileRecap(encoder.fileSettings(f)),
    autoPresetFor: (streams, key) => prefs.autoPresetFor(streams, key),
    canSetType: (f) => encoder.canSetContentKind(f),
    canSetPreset: (f) => encoder.canSetFilePreset(f),
  };
  const analysedFiles = $derived(multiFiles.filter(isAnalysed));
  const unanalysedCount = $derived(multiFiles.length - analysedFiles.length);
  const previewing = $derived(hasPending(pending));

  // ── Langues (C4b) : lecture seule des sélections par fichier ; les fichiers non analysés n'ont pas de pistes ──
  const langsCtx = $derived<LangsContext>({
    selAudio: encoder.fileSelAudio,
    selSubs: encoder.fileSelSubs,
    audioOverrides: encoder.audioOverrides,
    subOverrides: encoder.subOverrides,
    ruleLangs: (f, kind) => {
      const r = encoder.ruleSelFor(f);
      return kind === "audio" ? r.audio : r.subs;
    },
  });
  /** Origine des sélections (affichée seulement quand des règles de pistes s'appliquent à l'un des fichiers). */
  const originOf = (kind: TrackKind) =>
    analysedFiles.some((f) => encoder.trackRulesFor(f.preset_id).enabled)
      ? trackOriginSummary(analysedFiles.map((f) => ({ origin: encoder.trackSelFor(f, kind).origin, ruleIndex: encoder.ruleSelFor(f).ruleIndex })))
      : "";
  const audioOrigin = $derived(originOf("audio"));
  const subsOrigin = $derived(originOf("subs"));
  const audioCur = $derived(aggregateAudioLangs(analysedFiles, langsCtx));
  const subsCur = $derived(aggregateSubLangs(analysedFiles, langsCtx));
  const availAudio = $derived(availableAudioLangs(analysedFiles, langsCtx));
  const availSubs = $derived(availableSubLangs(analysedFiles, langsCtx));
  const undAudioCount = $derived(countUndAudio(analysedFiles, encoder.audioOverrides));
  const undSubsCount = $derived(countUndSubs(analysedFiles, encoder.subOverrides));
  const langsForced = $derived(pending.langsOverride !== undefined);
  const langName = (code: string): string | undefined => LANG_NAMES[code];
  const langFull = (code: string) => `${LANG_NAMES[code] ?? code.toUpperCase()} (${code.toUpperCase()})`;

  function setLangsMode(mode: "keep" | "force") {
    if (mode === "keep") { setPending(withoutLangs(pending)); return; }
    // Départ : union des langues actuellement conservées par fichier, dédoublonnée.
    setPending({ ...pending, langsOverride: { audio: [...audioCur.codes], subs: [...subsCur.codes] } });
  }
  function setForcedLangs(patch: Partial<{ audio: string[]; subs: string[] }>) {
    const cur = pending.langsOverride ?? { audio: [], subs: [] };
    setPending({ ...pending, langsOverride: { ...cur, ...patch } });
  }

  const multiRecap = $derived(
    applyLangsPending(
      applyPendingToRecap(analysedFiles, pending, previewDeps),
      { audio: audioCur, subs: subsCur },
      pending,
      { audio: undAudioCount, subs: undSubsCount },
      langFull,
    ).map(rowDisplay),
  );

  // ── Appliquer (C4c-1) : Type + Préréglage uniquement ──
  const UNDO_HINT_MS = 8000;
  const apply = $derived(checkCanApply(multiFiles, pending));
  let applying = $state(false);
  let undoId = $state<number | null>(null);
  let undoTimer: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(undoTimer));
  // L'annulation proposée concerne la sélection qui l'a produite.
  $effect(() => { sig; clearTimeout(undoTimer); undoId = null; });

  // Dernier rapport (ignorés / échecs), propre à la sélection qui l'a produit ; vidé si elle change.
  let report = $state<{ sig: string; result: ApplyResult } | null>(null);
  const reportShown = $derived(report && report.sig === signatureOf(multiFiles) ? report.result : null);
  let reportMenu = $state<{ x: number; y: number } | null>(null);
  $effect(() => { sig; report = null; reportMenu = null; });
  function openReport(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    reportMenu = { x: r.left, y: r.bottom + 2 };
  }

  // Le brouillon est lié à la signature (`draft.sig`), pas à un watcher : aucun reset n'a lieu pendant l'écriture
  // (synchrone). On compare seulement la signature avant/après pour ne pas vider le brouillon d'une AUTRE sélection.
  async function onApply() {
    if (applying || !apply.ok) return;
    const startSig = sig;
    const startKey = signatureOf(multiFiles);
    const targets = multiFiles;
    const snapshotPending = pending;
    applying = true;
    reportMenu = null;
    report = null;
    await tick(); // laisse le libellé « Application… » se peindre
    try {
      // UNE entrée d'historique, AVANT toute écriture (null si l'historique est inactif : fichiers non analysés…).
      // Elle porte l'état de TOUS les fichiers d'avant : annuler défait aussi les réussites d'un lot partiel.
      const id = encoder.recordHistory(`Configuration de ${filesLabel(targets.length)}`);
      const r = applyConfig(targets, snapshotPending, encoder);
      const n = r.applied.length;
      const m = r.skipped.length;
      const k = r.failed.length;
      if (k > 0 || m > 0) report = { sig: startKey, result: r };
      if (k > 0) {
        const detail = r.failed.map((x) => `${x.file.filename} : ${x.error}`).join("\n");
        encoder.log(`${n} appliqué${n > 1 ? "s" : ""} · ${k} en échec`, "error", detail);
        undoId = id; // pas de rollback automatique : l'undo défait le lot entier
        clearTimeout(undoTimer);
        if (id !== null) undoTimer = setTimeout(() => (undoId = null), UNDO_HINT_MS);
        return; // brouillon conservé : l'utilisateur peut réessayer
      }
      const fields = appliedFields(snapshotPending).join(", ");
      if (m > 0) encoder.log(`${n} appliqué${n > 1 ? "s" : ""} · ${m} ignoré${m > 1 ? "s" : ""}`, "warn", r.skipped.map((x) => `${x.file.filename} : ${x.reason}`).join("\n"));
      else encoder.log(`${filesLabel(n)} : ${fields} mis à jour`, "success");
      if (sig === startSig) {
        setPending({});
        undoId = id;
        clearTimeout(undoTimer);
        if (id !== null) undoTimer = setTimeout(() => (undoId = null), UNDO_HINT_MS);
      }
    } finally {
      applying = false;
    }
  }
  function onUndoApply() {
    const id = undoId;
    undoId = null;
    clearTimeout(undoTimer);
    encoder.undoEntry(id);
  }

  // ── Popover « Voir le détail » (mono : préréglage du fichier ; multi : préréglage forcé) ──
  let detail = $state<{ x: number; y: number } | null>(null);
  function toggleDetail(e: MouseEvent) {
    if (detail) { detail = null; return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    detail = { x: r.left, y: r.bottom + 2 };
  }
  const detailTitle = $derived.by(() => {
    if (multi) {
      const id = pending.presetOverride ?? null;
      return id ? (presets.find((p) => p.id === id)?.label ?? id) : `Global (${globalLabel})`;
    }
    return presetState.kind === "preset" ? presetState.preset.label : presetState.kind === "custom" ? CUSTOM_LABEL : `Global (${globalLabel})`;
  });
  const detailRows = $derived(multi ? profileRecap(encoder.settingsFor(pending.presetOverride ?? null)) : recap);
  // Verdict mono : type effectif, préréglage effectif, dossier de sortie.
</script>

{#snippet row(label: string, value: string)}
  <ConfigRow {label} {value} />
{/snippet}

{#if multi}
  <div class="flex min-h-full flex-col">
    <ConfigMultiHeader filesCount={multiFiles.length} lockedText={lockedText(lockedSummary(multiFiles))} />

    <div class="cfg cfg--multi">
    <ColsGrid from="lg">
    <ConfigSection title="Type de média">
      <Select
        size="md"
        class="w-full"
        aria-label="Type de média"
        title={typeCurrent.title}
        value={typeForced ? (pending.typeOverride as string) : KEEP}
        onchange={onTypePick}
        options={[
          { value: KEEP, label: keepLabel(typeAgg, `Actuel (${typeCurrent.text})`) },
          { value: AUTO as string, label: "Auto (détection automatique)" },
          ...TYPE_OPTIONS.map((o) => ({ value: o.value as string, label: o.label })),
        ]}
      />
      <span class="cfg-note" title={typeCurrent.title}>{typeForced ? `Imposé aux ${multiFiles.length} fichiers` : `Chaque fichier garde le sien : ${typeCurrent.text}`}</span>
    </ConfigSection>

    <ConfigSection title="Préréglage du fichier">
      <div class="cfg-line">
        <Select
          size="md"
          class="cfg-sel"
          aria-label="Préréglage du fichier"
          title={presetForced ? (presets.find((p) => p.id === pending.presetOverride)?.label ?? `Global (${globalLabel})`) : presetCurrent.title}
          value={presetForced ? (pending.presetOverride ?? DEFAULT_PRESET) : KEEP}
          onchange={onPresetPick}
          options={[{ value: KEEP, label: keepLabel(presetAgg, presetCurrent.text) }, ...presetOptions]}
        />
        <Button size="md" variant="ghost" class="cfg-link" aria-haspopup="menu" aria-expanded={!!detail} onclick={toggleDetail}>
          Voir le détail
        </Button>
      </div>
    </ConfigSection>
    </ColsGrid>

    </div>

    <ConfigLangsBlock
      {audioOrigin}
      {subsOrigin}
      mode={langsForced ? "force" : "keep"}
      onModeChange={setLangsMode}
      audio={audioCur}
      subs={subsCur}
      availableAudio={availAudio}
      availableSubs={availSubs}
      selectedAudio={pending.langsOverride?.audio ?? []}
      selectedSubs={pending.langsOverride?.subs ?? []}
      onAudioChange={(codes) => setForcedLangs({ audio: codes })}
      onSubsChange={(codes) => setForcedLangs({ subs: codes })}
      {undAudioCount}
      {undSubsCount}
      undAudioLang={pending.undAudioLang ?? null}
      undSubsLang={pending.undSubsLang ?? null}
      undLangOptions={ASSIGNABLE_LANGS}
      onUndAudioChange={(code) => setPending({ ...pending, undAudioLang: code })}
      onUndSubsChange={(code) => setPending({ ...pending, undSubsLang: code })}
      {langName}
    />

    <ConfigSection title="Récapitulatif d'encodage (agrégé, lecture seule)" flush>
      {#if previewing || unanalysedCount > 0}
        <div class="flex flex-col gap-2 px-3 py-2">
          {#if previewing}
            <Note>Aperçu avec modifications en attente</Note>
          {/if}
          {#if unanalysedCount > 0}
            <Note>
              {unanalysedCount} fichier{unanalysedCount > 1 ? "s" : ""} non analysé{unanalysedCount > 1 ? "s" : ""} :
              absent{unanalysedCount > 1 ? "s" : ""} du récapitulatif.
            </Note>
          {/if}
        </div>
      {/if}
      {#if analysedFiles.length > 0}
        {#each multiRecap as r (r.label)}
          <ConfigRow label={r.label} value={r.text} title={r.title} />
        {/each}
      {:else}
        <p class="px-3 py-2 text-subtext text-body">En attente d'analyse</p>
      {/if}
    </ConfigSection>

    {#if apply.ok && apply.warning}
      <ConfigSection><p class="text-right text-subtext text-meta">{apply.warning}</p></ConfigSection>
    {/if}
    {#if reportShown}
      <ConfigSection><Note tone="warn">
        <span class="flex items-center justify-between gap-2">
          <span>
            {reportShown.applied.length} appliqué{reportShown.applied.length > 1 ? "s" : ""}
            {#if reportShown.skipped.length}· {reportShown.skipped.length} ignoré{reportShown.skipped.length > 1 ? "s" : ""}{/if}
            {#if reportShown.failed.length}· {reportShown.failed.length} en échec{/if}
          </span>
          <Button size="sm" variant="secondary" aria-haspopup="menu" aria-expanded={!!reportMenu} onclick={openReport}>Voir le détail</Button>
        </span>
      </Note></ConfigSection>
    {/if}
    <ConfigApplyBar
      canApply={apply.ok}
      reason={apply.reason}
      loading={applying}
      onApply={onApply}
      onUndo={undoId !== null ? onUndoApply : null}
      changes={changeCount}
      files={multiFiles.length}
      onDiscard={() => setPending({})}
    />
  </div>
{:else if ghost}
  <!-- Même structure que le mono : verdict · type · préréglage · dossier · récapitulatif replié. Rien d'actif. -->
  <div class="flex flex-col">
    <ConfigSection title="Type de média">
      <Select size="sm" class="w-full" options={[{ value: "", label: "—" }]} value="" disabled aria-label="Type de média" />
      <span class="text-subtext text-meta">Automatique</span>
    </ConfigSection>

    <ConfigSection title="Préréglage du fichier">
      <div class="flex items-center gap-2">
        <Select size="sm" class="min-w-0 flex-1" options={[{ value: "", label: "—" }]} value="" disabled aria-label="Préréglage du fichier" />
        <Badge tone="muted">—</Badge>
        <Button size="sm" variant="secondary" disabled>Voir le détail</Button>
      </div>
    </ConfigSection>

    <DetailsFold title="Récapitulatif d'encodage" />
  </div>
{:else if !file}
  <div class="flex h-full items-center justify-center p-4">
    <p class="text-subtext text-meta">Fichier non chargé</p>
  </div>
{:else}
  <div class="flex flex-col">
    <!-- 1. Contenu (maquette L2-16) : type, préréglage, dossier, bibliothèque, d'un seul bloc ; 2 colonnes au-delà de 680 px -->
    <div class="cfg">
    <ColsGrid from="lg">
    <ConfigSection title="Type de média" labelFor="insp-cfg-type">
      <Select
        id="insp-cfg-type"
        size="md"
        class="w-full"
        value={typeValue as string}
        disabled={typeLocked}
        onchange={onType}
        options={[{ value: AUTO as string, label: `Auto (${PROFILE_LABELS[autoKey]})` }, ...TYPE_OPTIONS.map((o) => ({ value: o.value as string, label: o.label }))]}
      />
      <span class="cfg-note">
        {hasOverride ? `Détecté automatiquement : ${PROFILE_LABELS[autoKey]}` : "Détecté automatiquement"}
      </span>
    </ConfigSection>

    <ConfigSection title="Préréglage du fichier" labelFor="insp-cfg-preset">
      <div class="cfg-line">
        <Select
          id="insp-cfg-preset"
          size="md"
          class="cfg-sel"
          title={presetValue === CUSTOM_PRESET ? "Paramètres propres à ce fichier" : presetValue === DEFAULT_PRESET ? `Par défaut (${globalLabel})` : (presets.find((p) => p.id === presetValue)?.label ?? "")}
          value={presetValue}
          placeholder={CUSTOM_LABEL}
          disabled={presetLocked}
          onchange={onPreset}
          options={presetOptions}
        />
        <span class="cfg-tag">{presetTag}</span>
        <Button size="md" variant="ghost" class="cfg-link" disabled={!!settingsReason} title={settingsReason ?? "Régler l'encodage de ce fichier sans créer de préréglage"}
          onclick={() => { if (file) fileSettingsUi.open([file]); }}>
          Modifier…
        </Button>
        <Button size="md" variant="ghost" class="cfg-link" aria-haspopup="menu" aria-expanded={!!detail} onclick={toggleDetail}>
          Voir le détail
        </Button>
      </div>
      {#if presetState.kind === "missing"}
        <Note tone="warn">Le préréglage choisi pour ce fichier n'existe plus : les réglages globaux s'appliquent.</Note>
      {/if}
    </ConfigSection>
    </ColsGrid>

    </div>

    <!-- Essai d'encodage (venu de l'onglet Sortie) : fichier prêt uniquement -->
    {#if file.status === "ready"}<SampleTest {file} />{/if}

    <!-- 2. États -->
    {#if (typeLocked || presetLocked) && lockReason}
      <ConfigSection><Note>{lockedNote(file.status) ?? `${lockReason} : la configuration n'est plus modifiable.`}</Note></ConfigSection>
    {/if}

    <!-- 3. Détails repliés -->
    <DetailsFold title="Récapitulatif d'encodage">
      {#if analysed}
        {#each recap as r (r.label)}
          {@render row(r.label, r.value)}
        {/each}
      {:else}
        <p class="px-3 py-2 text-subtext text-body">En attente d'analyse</p>
      {/if}
    </DetailsFold>
  </div>
{/if}

{#if reportMenu && reportShown}
  <ConfigApplyDetails x={reportMenu.x} y={reportMenu.y} result={reportShown} onclose={() => (reportMenu = null)} />
{/if}

{#if detail}
  <Menu x={detail.x} y={detail.y} onclose={() => (detail = null)} label="Détail du préréglage" width={300} initialFocus="menu">
    <div class="flex flex-col gap-2 p-3">
      <span class="text-text text-body">{detailTitle}</span>
      {#each detailRows as r (r.label)}
        {@render row(r.label, r.value)}
      {/each}
    </div>
  </Menu>
{/if}

<style>
  /* Bloc de réglages (maquette L2-16) : les quatre groupes se suivent sans filet ; un seul filet sous le bloc. */
  .cfg { border-bottom: 1px solid var(--color-border); padding-bottom: var(--sp-3); }
  .cfg--multi { border-bottom: 0; }
  .cfg :global(.csec) { border-bottom: 0; }
  .cfg :global(.cbody) { padding-bottom: var(--sp-2); }
  .cfg :global(.chead) { padding-top: var(--sp-5); }
  .cfg-note { font-size: var(--fs-xs); color: var(--color-subtext); }
  .cfg-line { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); min-width: 0; }
  .cfg-line :global(.cfg-sel) { flex: 0 1 12.5rem; min-width: 8rem; }
  .cfg-tag { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); }
  .cfg-line :global(.btn.cfg-link) { padding-inline: var(--sp-3); font-size: var(--fs-xs); font-weight: 400; }
</style>
