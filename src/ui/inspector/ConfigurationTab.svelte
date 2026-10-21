<!--
  ConfigurationTab — onglet « Configuration » de l'inspecteur.
  Mono (lot B3, inchangé) :
  · Type de média : « Auto » + les 5 ProfileKey (PROFILE_LABELS), branché sur `profileOverrides.ts` ;
    écrit via les actions existantes `encoder.setContentKind` + `encoder.setAnimation` (mêmes que le menu
    contextuel : les règles automatiques sont rejouées si le préréglage n'a pas été choisi à la main).
  · Préréglage du fichier : « Par défaut » (= pas de `preset_id`, hérite du global) + les préréglages ;
    écrit via `encoder.setFilePreset`. [Voir le détail] : popover (Menu du DS) en lecture seule.
  · Récapitulatif : `profileRecap(settings)` (même source que TrackPanel) sur le préréglage EFFECTIF.
  · États : non analysé → récap « En attente d'analyse » ; en file / en cours / terminé → selects désactivés
    (règles `canSetContentKind` / `canSetFilePreset` du store).
  Multi (≥ 2 cibles, lots C4a-b) : Type + Préréglage + Langues à conserver en « Conserver par fichier » / « Forcer »
  (Langues : chips + assignation UND groupée, en Forcer seulement), valeurs actuelles agrégées (format « distincts »
  de C1), récapitulatif agrégé avec aperçu du brouillon.
  Le brouillon `pending` est local, perdu quand la sélection change (signature des cibles) ou en retour mono.
  C4c-1/2 : le bouton « Appliquer à la sélection » (ConfigApplyBar) est le SEUL point d'écriture ; il applique
  Type, Préréglage, Langues et assignation UND. Une seule entrée d'historique
  (`encoder.recordHistory`) pour tout le lot. Logique : $lib/inspector/configApply.
  Logique pure : $lib/inspector/configModel.
-->
<script lang="ts">
  import { Badge, Button, Menu, Note, Segmented } from "$components/base";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { prefs } from "$lib/stores/prefs/prefs.store.svelte";
  import { inspector } from "$lib/stores/app/inspector.store.svelte";
  import { detectProfileKey, isProfileKey, PROFILE_LABELS } from "$lib/stores/encoding/contentProfiles";
  import { overridesFromProfileKey, profileSelectOptions } from "$lib/inspector/profileOverrides";
  import { resolveFilePreset } from "$lib/stores/encoding/filePreset";
  import { presetLabel } from "$lib/stores/encoding/progressView";
  import { profileRecap } from "$lib/stores/encoding/profileRecap";
  import type { AppFile } from "$lib/stores/types";
  import {
    aggregateAudioLangs, aggregatePresets, aggregateSubLangs, aggregateTypes, applyLangsPending, applyPendingToRecap,
    availableAudioLangs, availableSubLangs, countUndAudio, countUndSubs, formatDistinct, hasPending, isAnalysed,
    lockedSummary, lockedText, rowDisplay, targetsSignature, withoutLangs,
    type LangsContext, type PendingConfig, type PreviewDeps, type TypeChoice,
  } from "$lib/inspector/configModel";
  import ConfigMultiHeader from "./ConfigMultiHeader.svelte";
  import ConfigLangsBlock from "./ConfigLangsBlock.svelte";
  import ConfigApplyBar from "./ConfigApplyBar.svelte";
  import ConfigApplyDetails from "./ConfigApplyDetails.svelte";
  import { tick, onDestroy } from "svelte";
  import { slide } from "svelte/transition";
  import { motionMs } from "$lib/motion";
  import { appliedFields, applyConfig, canApply as checkCanApply, signatureOf, type ApplyResult } from "$lib/inspector/configApply";
  import { filesLabel } from "$lib/stores/files/sessionHistory";
  import { LANG_NAMES } from "$lib/stores/naming";
  import { ASSIGNABLE_LANGS } from "$components/menus/fileContext/contextHelpers";

  const AUTO = "auto";
  const DEFAULT_PRESET = "";
  const TYPE_OPTIONS = profileSelectOptions();
  const MODE_OPTIONS = [
    { id: "keep", label: "Conserver par fichier" },
    { id: "force", label: "Forcer" },
  ] as const;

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

  function onType(e: Event) {
    if (!file || typeLocked) return;
    const v = (e.currentTarget as HTMLSelectElement).value;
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
  const globalLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Custom");
  const presetState = $derived(file ? encoder.filePresetState(file) : ({ kind: "global" } as const));
  const presetValue = $derived(presetState.kind === "preset" ? presetState.preset.id : DEFAULT_PRESET);
  const presetLocked = $derived(file === null || encoder.encoding || !encoder.canSetFilePreset(file));
  const presetTag = $derived(
    presetState.kind !== "preset" ? "Par défaut" : file?.preset_auto ? "Auto" : "Personnalisé",
  );

  function onPreset(e: Event) {
    if (!file || presetLocked) return;
    const v = (e.currentTarget as HTMLSelectElement).value;
    const id = v === DEFAULT_PRESET ? null : v;
    encoder.setFilePreset([file.path], id);
    const label = id ? (presets.find((p) => p.id === id)?.label ?? id) : null;
    encoder.log(label ? `Préréglage « ${label} » appliqué` : "Réglages globaux rétablis", "success");
  }

  // ── Récapitulatif (préréglage effectif) ──
  const analysed = $derived(file !== null && file.status !== "pending" && file.status !== "analysing");
  const recap = $derived(file ? profileRecap(encoder.settingsFor(file.preset_id)) : []);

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
      id ? (presets.find((p) => p.id === id)?.label ?? id) : "Par défaut",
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
  function onMultiType(e: Event) {
    const v = (e.currentTarget as HTMLSelectElement).value;
    const choice: TypeChoice | null = v === AUTO ? AUTO : isProfileKey(v) ? v : null;
    if (choice) setPending({ ...pending, typeOverride: choice });
  }

  function setPresetMode(forced: boolean) {
    if (!forced) {
      const { presetOverride: _p, ...rest } = pending;
      setPending(rest);
      return;
    }
    setPending({ ...pending, presetOverride: presetAgg.values.length === 1 ? presetAgg.values[0] : null });
  }
  function onMultiPreset(e: Event) {
    const v = (e.currentTarget as HTMLSelectElement).value;
    setPending({ ...pending, presetOverride: v === DEFAULT_PRESET ? null : v });
  }

  // Lecture seule : aucune écriture dans les stores (autoPresetFor ne fait que calculer).
  const previewDeps: PreviewDeps = {
    recapFor: (id) => profileRecap(encoder.settingsFor(id)),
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
  });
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
      return id ? (presets.find((p) => p.id === id)?.label ?? id) : `Par défaut (${globalLabel})`;
    }
    return presetState.kind === "preset" ? presetState.preset.label : `Par défaut (${globalLabel})`;
  });
  const detailRows = $derived(multi ? profileRecap(encoder.settingsFor(pending.presetOverride ?? null)) : recap);
</script>

{#snippet row(label: string, value: string)}
  <div class="flex gap-3">
    <span class="w-24 shrink-0 text-subtext text-meta">{label}</span>
    <span class="min-w-0 break-words text-text text-body select-text">{value}</span>
  </div>
{/snippet}

{#if multi}
  <div class="flex flex-col gap-4 p-3">
    <ConfigMultiHeader filesCount={multiFiles.length} lockedText={lockedText(lockedSummary(multiFiles))} />

    <section class="flex flex-col gap-2">
      <h3 class="text-subtext text-meta">Type de média</h3>
      <Segmented
        label="Type de média"
        options={MODE_OPTIONS}
        value={typeForced ? "force" : "keep"}
        onchange={(id) => setTypeMode(id === "force")}
      />
      {#if typeForced}
        <select
          class="ctl-input ctl-input--sm w-full"
          transition:slide={{ duration: motionMs(120) }}
          aria-label="Type de média imposé à la sélection"
          value={pending.typeOverride}
          onchange={onMultiType}
        >
          <option value={AUTO}>Auto (détection automatique)</option>
          {#each TYPE_OPTIONS as o (o.value)}
            <option value={o.value}>{o.label}</option>
          {/each}
        </select>
      {/if}
      <span class="min-w-0 truncate text-subtext text-meta" title={typeCurrent.title}>Actuels : {typeCurrent.text}</span>
    </section>

    <section class="flex flex-col gap-2">
      <h3 class="text-subtext text-meta">Préréglage du fichier</h3>
      <Segmented
        label="Préréglage du fichier"
        options={MODE_OPTIONS}
        value={presetForced ? "force" : "keep"}
        onchange={(id) => setPresetMode(id === "force")}
      />
      {#if presetForced}
        <div class="flex items-center gap-2" transition:slide={{ duration: motionMs(120) }}>
          <select
            class="ctl-input ctl-input--sm min-w-0 flex-1"
            aria-label="Préréglage imposé à la sélection"
            value={pending.presetOverride ?? DEFAULT_PRESET}
            onchange={onMultiPreset}
          >
            <option value={DEFAULT_PRESET}>Par défaut ({globalLabel})</option>
            {#each presets as p (p.id)}
              <option value={p.id}>{p.label}</option>
            {/each}
          </select>
          <Button size="sm" variant="secondary" aria-haspopup="menu" aria-expanded={!!detail} onclick={toggleDetail}>
            Voir le détail
          </Button>
        </div>
      {/if}
      <span class="min-w-0 truncate text-subtext text-meta" title={presetCurrent.title}>Actuels : {presetCurrent.text}</span>
    </section>

    <ConfigLangsBlock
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

    <section class="flex flex-col gap-2 border-t border-border pt-3">
      <h3 class="text-subtext text-meta">Récapitulatif d'encodage (agrégé, lecture seule)</h3>
      {#if previewing}
        <Note>Aperçu avec modifications en attente</Note>
      {/if}
      {#if unanalysedCount > 0}
        <Note>
          {unanalysedCount} fichier{unanalysedCount > 1 ? "s" : ""} non analysé{unanalysedCount > 1 ? "s" : ""} :
          absent{unanalysedCount > 1 ? "s" : ""} du récapitulatif.
        </Note>
      {/if}
      {#if analysedFiles.length > 0}
        {#each multiRecap as r (r.label)}
          <div class="flex gap-3" title={r.title}>
            <span class="w-24 shrink-0 text-subtext text-meta">{r.label}</span>
            <span class="min-w-0 break-words text-text text-body select-text">{r.text}</span>
          </div>
        {/each}
      {:else}
        <p class="text-subtext text-body">En attente d'analyse</p>
      {/if}
    </section>

    {#if apply.ok && apply.warning}
      <p class="text-right text-subtext text-meta">{apply.warning}</p>
    {/if}
    {#if reportShown}
      <Note tone="warn">
        <span class="flex items-center justify-between gap-2">
          <span>
            {reportShown.applied.length} appliqué{reportShown.applied.length > 1 ? "s" : ""}
            {#if reportShown.skipped.length}· {reportShown.skipped.length} ignoré{reportShown.skipped.length > 1 ? "s" : ""}{/if}
            {#if reportShown.failed.length}· {reportShown.failed.length} en échec{/if}
          </span>
          <Button size="sm" variant="secondary" aria-haspopup="menu" aria-expanded={!!reportMenu} onclick={openReport}>Voir le détail</Button>
        </span>
      </Note>
    {/if}
    <ConfigApplyBar
      canApply={apply.ok}
      reason={apply.reason}
      loading={applying}
      onApply={onApply}
      onUndo={undoId !== null ? onUndoApply : null}
    />
  </div>
{:else if !file}
  <div class="flex h-full items-center justify-center p-4">
    <p class="text-subtext text-meta">Fichier non chargé</p>
  </div>
{:else}
  <div class="flex flex-col gap-4 p-3">
    {#if (typeLocked || presetLocked) && lockReason}
      <Note>{lockReason} : la configuration n'est plus modifiable.</Note>
    {/if}

    <section class="flex flex-col gap-1">
      <label for="insp-cfg-type" class="text-subtext text-meta">Type de média</label>
      <select id="insp-cfg-type" class="ctl-input ctl-input--sm w-full" value={typeValue} disabled={typeLocked} onchange={onType}>
        <option value={AUTO}>Auto ({PROFILE_LABELS[autoKey]})</option>
        {#each TYPE_OPTIONS as o (o.value)}
          <option value={o.value}>{o.label}</option>
        {/each}
      </select>
      <span class="text-subtext text-meta">
        {hasOverride ? `Détecté automatiquement : ${PROFILE_LABELS[autoKey]}` : "Automatique"}
      </span>
    </section>

    <section class="flex flex-col gap-1">
      <label for="insp-cfg-preset" class="text-subtext text-meta">Préréglage du fichier</label>
      <div class="flex items-center gap-2">
        <select id="insp-cfg-preset" class="ctl-input ctl-input--sm min-w-0 flex-1" value={presetValue} disabled={presetLocked} onchange={onPreset}>
          <option value={DEFAULT_PRESET}>Par défaut ({globalLabel})</option>
          {#each presets as p (p.id)}
            <option value={p.id}>{p.label}</option>
          {/each}
        </select>
        <Badge tone="muted">{presetTag}</Badge>
        <Button size="sm" variant="secondary" aria-haspopup="menu" aria-expanded={!!detail} onclick={toggleDetail}>
          Voir le détail
        </Button>
      </div>
      {#if presetState.kind === "missing"}
        <Note tone="warn">Le préréglage choisi pour ce fichier n'existe plus : les réglages globaux s'appliquent.</Note>
      {/if}
    </section>

    <section class="flex flex-col gap-2">
      <h3 class="text-subtext text-meta">Récapitulatif d'encodage</h3>
      {#if analysed}
        {#each recap as r (r.label)}
          {@render row(r.label, r.value)}
        {/each}
      {:else}
        <p class="text-subtext text-body">En attente d'analyse</p>
      {/if}
    </section>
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
