<!--
  ConfigurationTab — rubrique « Paramètres d'encodage » d'Avancé (« Langues et encodage » avec plusieurs fichiers).
  Un fichier : ce que fait son préréglage, et « Modifier… » pour le régler sans créer de préréglage.
  Plusieurs : les langues à garder (selon chaque fichier, ou les mêmes partout) et l'encodage résumé.
  Le type et le préréglage se choisissent dans le Résumé, le dossier et la bibliothèque dans Sortie.
  Les changements de langues attendent dans `configDraft` (perdus si la sélection change) ; « Appliquer » est le SEUL point
  d'écriture (#lib/inspector/configApply), une entrée d'historique pour tout le lot. Logique pure : #lib/inspector/configModel.
-->
<script lang="ts">
  import { onDestroy, tick } from "svelte";
  import { Button, Note } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { fileSettingsUi } from "#lib/stores/encoding/fileSettingsUi.svelte";
  import { profileRecap } from "#lib/stores/encoding/profileRecap";
  import { trackOriginSummary, type TrackKind } from "#lib/stores/encoding/autoTracks";
  import { filesLabel } from "#lib/stores/files/sessionHistory";
  import type { AppFile } from "#lib/stores/types";
  import { configDraft, presetName } from "#lib/inspector/advancedView.svelte";
  import { appliedFields, applyConfig, canApply as checkCanApply, signatureOf, type ApplyResult } from "#lib/inspector/configApply";
  import {
    aggregateAudioLangs, aggregateEncodingRecap, aggregateSubLangs, availableAudioLangs, availableSubLangs, countUndAudio, countUndSubs,
    hasPending, isAnalysed, lockedSummary, lockedText, rowDisplay, targetsSignature, withoutLangs, type LangsContext, type PendingConfig,
  } from "#lib/inspector/configModel";
  import { lockedNote } from "#lib/inspector/liveModel";
  import ConfigApplyBar from "./ConfigApplyBar.svelte";
  import ConfigApplyDetails from "./ConfigApplyDetails.svelte";
  import ConfigLangsBlock from "./ConfigLangsBlock.svelte";
  import ConfigRow from "./ConfigRow.svelte";
  import { inFiche } from "#components/fiche/ficheContext";
  import ConfigSection from "./ConfigSection.svelte";
  import DetailsFold from "./DetailsFold.svelte";

  /** Lignes toujours visibles : vidéo et vitesse ; le reste est replié. */
  const SHOWN = inFiche() ? Infinity : 2;

  const multiFiles = $derived.by<AppFile[]>(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.flatMap((p) => byPath.get(p) ?? []);
  });
  const multi = $derived(inspector.targets.length > 1);
  const file = $derived(multi ? null : (multiFiles[0] ?? null));
  const analysedFiles = $derived(multiFiles.filter(isAnalysed));
  const waiting = $derived(multiFiles.length - analysedFiles.length);

  // ── Encodage (lecture seule) ──
  const recap = $derived(aggregateEncodingRecap(analysedFiles.map((f) => profileRecap(encoder.fileSettings(f)))).map(rowDisplay));
  const presets = $derived([...new Set(multiFiles.map(presetName))]);
  const settingsReason = $derived(fileSettingsUi.blockedReason(multiFiles));
  const missingPreset = $derived(!!file && encoder.filePresetState(file).kind === "missing");

  // ── Changements en attente ──
  const sig = $derived(targetsSignature(inspector.targets));
  const pending = $derived<PendingConfig>(multi && configDraft.sig === sig ? configDraft.value : {});
  function setPending(next: PendingConfig) {
    configDraft.sig = sig;
    configDraft.value = next;
  }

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

  function setLangsMode(mode: "keep" | "force") {
    if (mode === "keep") { setPending(withoutLangs(pending)); return; }
    // Départ : union des langues actuellement conservées par fichier, dédoublonnée.
    setPending({ ...pending, langsOverride: { audio: [...audioCur.codes], subs: [...subsCur.codes] } });
  }
  function setForcedLangs(patch: Partial<{ audio: string[]; subs: string[] }>) {
    const cur = pending.langsOverride ?? { audio: [], subs: [] };
    setPending({ ...pending, langsOverride: { ...cur, ...patch } });
  }

  // ── Appliquer : une seule entrée d'historique pour tout le lot ──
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

  // Le brouillon est lié à la signature (`configDraft.sig`), pas à un watcher : aucun reset n'a lieu pendant l'écriture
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
      const id = encoder.recordHistory(`Langues de ${filesLabel(targets.length)}`);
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
</script>

{#snippet edit()}
  <Button size="sm" variant="ghost" disabled={!!settingsReason} title={settingsReason ?? "Régler l'encodage sans créer de préréglage"} onclick={() => fileSettingsUi.open(multiFiles)}>Modifier…</Button>
{/snippet}

{#snippet encodeRows()}
  {#each recap.slice(0, SHOWN) as r (r.label)}<ConfigRow label={r.label} value={r.text} title={r.title} />{:else}<p class="cfg-n">En attente d'analyse.</p>{/each}
{/snippet}
{#snippet moreRows()}
  {#if recap.length > SHOWN}
    <DetailsFold title="Tous les paramètres" aside={String(recap.length)}>
      {#each recap.slice(SHOWN) as r (r.label)}<ConfigRow label={r.label} value={r.text} title={r.title} />{/each}
    </DetailsFold>
  {/if}
{/snippet}

{#if multi}
  {#if multiFiles.length > 0}
    {@const locked = lockedText(lockedSummary(multiFiles))}
    {#if locked}<div class="cfg-note"><Note tone="warn">{locked}</Note></div>{/if}
  {/if}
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
    onUndAudioChange={(code) => setPending({ ...pending, undAudioLang: code })}
    onUndSubsChange={(code) => setPending({ ...pending, undSubsLang: code })}
  />
  <ConfigSection title={presets.length > 1 ? `Encodage, ${presets.length} préréglages différents` : `Préréglage ${presets[0] ?? ""}`} actions={edit} flush>
    {@render encodeRows()}
    {#if waiting > 0 && recap.length > 0}<p class="cfg-n">{waiting > 1 ? `${waiting} fichiers pas encore analysés ne sont pas comptés.` : "1 fichier pas encore analysé n'est pas compté."}</p>{/if}
  </ConfigSection>
  {@render moreRows()}

  {#if reportShown}
    <div class="cfg-note"><Note tone="warn">
      <span class="cfg-rep">
        <span>{[`${filesLabel(reportShown.applied.length)} à jour`, reportShown.skipped.length ? `${reportShown.skipped.length} ignoré${reportShown.skipped.length > 1 ? "s" : ""}` : "", reportShown.failed.length ? `${reportShown.failed.length} en échec` : ""].filter(Boolean).join(", ")}</span>
        <Button size="sm" variant="secondary" aria-haspopup="menu" aria-expanded={!!reportMenu} onclick={openReport}>Voir le détail</Button>
      </span>
    </Note></div>
  {/if}
  {#if hasPending(pending) || applying || undoId !== null}
    <ConfigApplyBar
      canApply={apply.ok}
      reason={apply.reason}
      warning={apply.ok ? apply.warning : undefined}
      loading={applying}
      files={multiFiles.length}
      {onApply}
      onUndo={hasPending(pending) || undoId === null ? null : onUndoApply}
      onDiscard={() => setPending({})}
    />
  {/if}
{:else if file}
  <ConfigSection title={`Préréglage ${presetName(file)}`} actions={edit} flush>
    {@render encodeRows()}
    {#if missingPreset}<p class="cfg-n cfg-n--warn">Le préréglage choisi pour ce fichier n'existe plus : le préréglage par défaut s'applique.</p>{/if}
    {#if settingsReason && analysedFiles.length > 0}<p class="cfg-n">{lockedNote(file.status) ?? `${settingsReason}.`}</p>{/if}
  </ConfigSection>
  {@render moreRows()}
{/if}

{#if reportMenu && reportShown}
  <ConfigApplyDetails x={reportMenu.x} y={reportMenu.y} result={reportShown} onclose={() => (reportMenu = null)} />
{/if}

<style>
  .cfg-n { margin: 0; padding: var(--sp-2) var(--sp-6); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .cfg-n--warn { color: var(--color-warning); }
  .cfg-note { padding: var(--sp-3) var(--sp-6); }
  .cfg-rep { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); }
</style>
