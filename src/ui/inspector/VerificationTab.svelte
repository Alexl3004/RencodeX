<!--
  VerificationTab — onglet « Vérification » de l'inspecteur : le verdict, puis seulement ce qui mérite l'attention.
  Un fichier : les points à vérifier (constaté, attendu), taille / qualité / durée, « Ré-encoder ce fichier » (uniquement si la qualité
  ou la taille est en défaut, sans toucher aux réglages globaux), le fichier d'origine (déplacer, corbeille, avec confirmation),
  les contrôles réussis repliés, puis ouvrir le dossier et copier le rapport.
  Plusieurs fichiers : ceux à vérifier d'abord, les conformes et les sans-rapport repliés ; un clic ouvre le fichier seul.
  Échap : referme d'abord le sous-état ouvert (confirmation, choix du CQ) ; sinon le comportement normal de l'inspecteur.
  Phrases et tri : #lib/inspector/verificationTabModel (testé).
-->
<script lang="ts">
  import { revealPath } from "#lib/revealPath";
  import { Check } from "@lucide/svelte";
  import { Button, Field, Select } from "#components/base";
  import Sides from "#components/fiche/Sides.svelte";
  import { inFiche } from "#components/fiche/ficheContext";
  import ConfigRow from "./ConfigRow.svelte";
  import ConfigSection from "./ConfigSection.svelte";
  import DetailsFold from "./DetailsFold.svelte";
  import FileLines from "./FileLines.svelte";
  import TracksHead from "./TracksHead.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { VERIFY_CHECK_LABEL, filesWithReport, formatVerifyReport, formatVerifyReports, groupVerifyChecks, sortBySeverity } from "#lib/stores/encoding/verify";
  import {
    canApplySourceLater, laterConfirmText, moveDirLabel, sourceLaterBlockedReason, type LaterSourceAction,
  } from "#lib/stores/encoding/sourceAction";
  import { applySourceActionLater } from "#lib/stores/encoding/sourceActionLater";
  import {
    CRF_MAX, CRF_MIN, canMoveCrf, clampCrf, crfShift, reencodeAdvice, reencodeBlockedReason, suggestCrf,
  } from "#lib/stores/encoding/reencode";
  import { presetSummary } from "#lib/stores/encoding/filePreset";
  import { formatSize } from "#lib/utils";
  import { destinationOf } from "#lib/inspector/resultReportModel";
  import { problems, problemText, problemTitle, resultFacts, verdict, verifyBatch } from "#lib/inspector/verificationTabModel";
  import type { AppFile } from "#lib/stores/types";

  // ── Cibles ──────────────────────────────────────────────────────────────────
  const files = $derived.by<AppFile[]>(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.map((p) => byPath.get(p)).filter((f): f is AppFile => !!f);
  });
  const file = $derived(files.length === 1 ? files[0] : null);
  const result = $derived(file?.result ?? null);
  const report = $derived(result?.verify ?? null);
  const batch = $derived(files.length > 1 ? verifyBatch(files) : null);

  const head = $derived(report ? verdict(report) : null);
  const bad = $derived(report ? problems(report) : []);
  const passed = $derived(report ? groupVerifyChecks({ ...report, checks: report.checks.filter((c) => c.status === "ok") }) : []);
  const passedCount = $derived(passed.reduce((n, g) => n + g.checks.length, 0));
  const facts = $derived(result && report ? resultFacts(result, result.duration_secs || file?.duration_secs || 0) : []);

  /** Où en est le fichier d'origine. */
  const sourceText = $derived.by(() => {
    if (!result) return "";
    const a = result.source_action;
    if (a?.outcome === "moved") return a.target ? `Déplacé : ${a.target}` : "Déplacé.";
    if (a?.outcome === "trashed") return "Mis à la corbeille.";
    const here = `Toujours sur le disque, ${formatSize(result.original_mb)}.`;
    return a?.outcome === "failed" && a.message ? `${here} ${a.message}` : here;
  });
  const sourceGone = $derived(result?.source_action?.outcome === "moved" || result?.source_action?.outcome === "trashed");

  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  /** Copie `text()` en texte brut ; « Copié » 1,2 s. Mono : un rapport ; multi : tous les rapports du lot. */
  async function copyText(text: string) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = false), 1200);
    } catch { /* presse-papiers indisponible : ignoré */ }
  }
  const copyReport = () => (file && report ? copyText(formatVerifyReport(file.filename, report)) : undefined);
  const copyAll = () => copyText(formatVerifyReports(sortBySeverity(filesWithReport(files, "all"))));
  let destination = $derived(file ? destinationOf(file, encoder.outputDir) : null);
  async function reveal() {
    // `result.path` est la SOURCE : on vise la sortie réelle (`output_path`), à défaut le dossier de sortie.
    if (!destination) return;
    await revealPath(destination.path); // message au journal et bulle si l'ouverture échoue
  }

  // ── Action différée sur la source ───────────────────────────────────────────
  // « pending » = en attente de confirmation, « busy » = appel en cours.
  let pending = $state<LaterSourceAction | null>(null);
  let busy = $state(false);
  let canLater = $derived(canApplySourceLater(result));
  let laterBlocked = $derived(sourceLaterBlockedReason(result));
  let moveDir = $derived(moveDirLabel(encoder.sourceMoveDir));

  async function confirmLater() {
    if (!pending || !file || busy) return;
    const action = pending;
    busy = true;
    try { await applySourceActionLater(file.path, action, encoder.sourceMoveDir); }
    finally { busy = false; pending = null; }
  }

  // ── Ré-encodage ciblé ───────────────────────────────────────────────────────
  let pickerOpen = $state(false);
  let pickCrf = $state("");
  let pickPresetId = $state("");   // "" = garder le préréglage actuel du fichier
  let reencodePending = $state<{ crf: number | undefined; presetId: string | undefined } | null>(null);

  let advice = $derived(reencodeAdvice(file, result));
  let reencodeBlocked = $derived(reencodeBlockedReason(result, encoder.encoding));
  // CQ en vigueur : celui du ré-encodage précédent, sinon préréglage / réglages globaux.
  let currentCrf = $derived(file ? (file.crf_override ?? encoder.fileSettings(file).crf) : 0);
  let quickCrf = $derived(advice ? suggestCrf(currentCrf, advice.direction) : currentCrf);
  let quickPossible = $derived(!!advice && canMoveCrf(currentCrf, advice.direction));
  // Préréglages proposables : ceux qui réencodent la vidéo (un « copie vidéo » ne change rien au CQ).
  let presetChoices = $derived(encoder.allEncodePresets().filter((p) => p.videoMode !== "copy"));
  let pickedCrf = $derived(clampCrf(Number(String(pickCrf).replace(",", ".")))); // null = saisie invalide
  /** Libellé complet du préréglage choisi (infobulle : la liste native coupe les noms longs). */
  let pickPresetTitle = $derived.by(() => {
    const p = presetChoices.find((c) => c.id === pickPresetId);
    return p ? `${p.label} — ${presetSummary(p)}` : "Actuel du fichier";
  });
  let presetChanged = $derived(pickPresetId !== "" && pickPresetId !== (file?.preset_id ?? ""));
  // Rien à relancer si on ne change ni le CQ ni le préréglage.
  let pickChanges = $derived((pickedCrf !== null && pickedCrf !== currentCrf) || presetChanged);

  let reChoice = $derived<"quick" | "custom">(pickerOpen || !quickPossible ? "custom" : "quick");
  let reOptions = $derived(advice ? [
    ...(quickPossible ? [{ value: "quick", label: `${advice.direction < 0 ? "Meilleure qualité" : "Fichier plus léger"} : CQ ${quickCrf} au lieu de ${currentCrf}` }] : []),
    { value: "custom", label: "Choisir le CQ et le préréglage" },
  ] : []);
  function onChoice(v: string) {
    if (v === "custom") openPicker();
    else pickerOpen = false;
  }
  function runReencode() {
    if (reChoice === "quick") askQuick();
    else askPicked();
  }
  function openPicker() {
    pickCrf = String(quickPossible ? quickCrf : currentCrf);
    pickPresetId = "";
    reencodePending = null;
    pickerOpen = true;
  }
  function askQuick() {
    if (!quickPossible) return;
    pickerOpen = false;
    reencodePending = { crf: quickCrf, presetId: undefined };
  }
  function askPicked() {
    if (!pickChanges) return;
    reencodePending = {
      crf: pickedCrf !== null && pickedCrf !== currentCrf ? pickedCrf : undefined,
      presetId: presetChanged ? pickPresetId : undefined,
    };
  }
  function pendingText(p: NonNullable<typeof reencodePending>): string {
    const parts: string[] = [];
    if (p.crf !== undefined) parts.push(crfShift(currentCrf, p.crf));
    if (p.presetId !== undefined) {
      const pr = presetChoices.find((x) => x.id === p.presetId);
      parts.push(pr ? `préréglage « ${pr.label} » (${presetSummary(pr)})` : "autre préréglage");
    }
    return `Ré-encoder avec ${parts.join(", ")} ? Le fichier final actuel sera remplacé ; l'original n'est pas touché.`;
  }
  function confirmReencode() {
    if (!reencodePending || !file || encoder.encoding) return;
    const { crf, presetId } = reencodePending;
    reencodePending = null;
    pickerOpen = false;
    // Le lot tourne jusqu'à la fin du fichier : on ne l'attend pas. On bascule sur « Fichier source », où la progression
    // s'affiche ; le rapport actuel est caduc (la sortie est en cours de remplacement).
    void encoder.reencodeFile(file.path, { crf, presetId });
    inspector.setActiveTab("infos");
  }

  // Changer de fichier annule toute confirmation en attente : elle ne doit jamais viser le suivant.
  $effect(() => { void file?.path; pending = null; pickerOpen = false; reencodePending = null; });

  // Échap : d'abord on referme le sous-état ouvert, un seul niveau par appui. `preventDefault` empêche la page
  // de rendre le focus à la table (elle ignore les événements déjà traités).
  let innerOpen = $derived(!!reencodePending || pickerOpen || (!!pending && !busy));
  let rootEl = $state<HTMLElement | null>(null);
  function onKeydown(e: KeyboardEvent) {
    if (e.key !== "Escape" || !innerOpen) return;
    if (!rootEl || !(e.target instanceof Node) || !rootEl.contains(e.target)) return;
    if (reencodePending) reencodePending = null;
    else if (pickerOpen) pickerOpen = false;
    else if (pending && !busy) pending = null;
    e.preventDefault();
  }

  const fiche = inFiche();
</script>

<svelte:window onkeydown={onKeydown} />

{#snippet settings()}
  <div class="va"><Button size="md" variant="secondary" onclick={() => void windows.open({ id: "encoding-verify" })}>Paramètres de vérification…</Button></div>
{/snippet}

{#if batch}
  <div bind:this={rootEl}>
    {#if batch.bad.length + batch.good.length === 0}
      <TracksHead title="Pas encore vérifiés" note="Aucun de ces fichiers n'a de rapport. Il arrive à la fin de l'encodage, si la vérification est activée." />
      {@render settings()}
    {:else}
      <TracksHead title={batch.title} note={batch.note}>
        <Button size="sm" variant="ghost" onclick={copyAll} title="Copier les rapports de tous les fichiers vérifiés">
          {#if copied}<span class="swap-in"><Check class="ico" aria-hidden="true" /> Copié</span>{:else}Copier les rapports{/if}
        </Button>
      </TracksHead>
      {#each batch.bad as l (l.path)}
        <Button variant="ghost" class="vp vp--go" title="{l.path}\nCliquez pour ouvrir ce fichier seul." onclick={() => inspector.focusSingle(l.path)}>
          <b>{l.name}</b><small class={l.failed ? "vp-e" : "vp-w"}>{l.text}</small>
        </Button>
      {/each}
      {#if batch.good.length > 0}
        <DetailsFold title="Fichiers conformes" aside={String(batch.good.length)}>
          <FileLines lines={batch.good.map((l) => ({ path: l.path, name: l.name, value: l.text }))} />
        </DetailsFold>
      {/if}
      {#if batch.none.length > 0}
        <DetailsFold title="Sans rapport" aside={String(batch.none.length)}>
          <p class="vn vn--pad">Pas encore encodés, ou vérification désactivée.</p>
          <FileLines lines={batch.none.map((l) => ({ path: l.path, name: l.name, value: "" }))} />
        </DetailsFold>
      {/if}
    {/if}
  </div>
{:else if !file || !report || !result || !head}
  {#if file?.status === "encoding"}
    <TracksHead title="Encodage en cours" note="Le rapport arrive à la fin du fichier, si la vérification est activée." />
  {:else if file?.status === "done"}
    <TracksHead title="Pas vérifié" note="Ce fichier a été encodé sans vérification. Activez-la pour les prochains encodages." />
  {:else}
    <TracksHead title="Pas encore vérifié" note="Le rapport arrive à la fin de l'encodage, si la vérification est activée." />
  {/if}
  {@render settings()}
{:else}
  {#snippet checks()}
        {#each passed as g (g.id)}
          <p class="vg">{g.label}</p>
          {#each g.checks as c (c.id)}<ConfigRow label={VERIFY_CHECK_LABEL[c.id] ?? c.id} value={c.actual || c.message} title={c.message} />{/each}
        {/each}
  {/snippet}
  {#snippet verdict()}
    <TracksHead title={head.title} note={head.note} />
    {#each bad as c (c.id)}
      <div class="vp" title={c.message}><b>{problemTitle(c)}</b><small class={c.status === "failed" ? "vp-e" : "vp-w"}>{problemText(c)}</small></div>
    {/each}

  {/snippet}
  {#snippet outcome()}
    <dl class="vf">
      {#each facts as f (f.label)}<div title={f.title}><dt>{f.label}</dt><dd class={f.warn ? "vf-w" : ""}>{f.value}</dd></div>{/each}
    </dl>

    {#if advice}
      <ConfigSection title="Ré-encoder ce fichier" flush>
        {#if reencodePending}
          <p class="vn">{pendingText(reencodePending)}</p>
          <div class="va">
            <Button size="md" variant="primary" onclick={confirmReencode} disabled={!!reencodeBlocked}>Confirmer</Button>
            <Button size="md" variant="ghost" onclick={() => (reencodePending = null)}>Annuler</Button>
          </div>
        {:else}
          <ConfigRow label="Réglage" control>
            <Select size="md" class="w-full" value={reChoice} options={reOptions} onchange={onChoice} disabled={!!reencodeBlocked} aria-label="Réglage du ré-encodage"
              title={quickPossible
                ? (advice.direction < 0 ? "Un CQ plus bas donne plus de débit, donc une meilleure qualité." : "Un CQ plus haut donne moins de débit, donc un fichier plus léger.")
                : `CQ déjà à la limite (${advice.direction < 0 ? CRF_MIN : CRF_MAX}) : choisissez un autre préréglage.`} />
          </ConfigRow>
          {#if pickerOpen}
            <ConfigRow label="CQ" control>
              <span class="vq"><Field size="md" mono class="w-18" type="number" min={CRF_MIN} max={CRF_MAX} step="1" inputmode="numeric" aria-label="CQ" bind:value={pickCrf} /><small>actuel {currentCrf}</small></span>
            </ConfigRow>
            <ConfigRow label="Préréglage" control>
              <Select size="md" class="w-full" aria-label="Préréglage" title={pickPresetTitle} bind:value={pickPresetId}
                options={[{ value: "", label: "Actuel du fichier" }, ...presetChoices.map((p) => ({ value: p.id, label: p.label }))]} />
            </ConfigRow>
          {/if}
          {#if advice.reasons.length > 1}<p class="vn">La qualité et la taille demandent des CQ opposés : la proposition suit la qualité.</p>{/if}
          {#if reencodeBlocked}<p class="vn">{reencodeBlocked}</p>{/if}
          <div class="va">
            <Button size="md" variant="secondary" onclick={runReencode} disabled={!!reencodeBlocked || (reChoice === "quick" ? !quickPossible : !pickChanges)}
              title={reencodeBlocked ?? (reChoice === "custom" && !pickChanges ? "Aucun changement : modifiez le CQ ou le préréglage" : "Une confirmation est demandée avant de lancer")}>Ré-encoder</Button>
          </div>
        {/if}
      </ConfigSection>
    {/if}

    <ConfigSection title="Fichier d'origine" flush>
      {#if pending}
        <p class="vn">{laterConfirmText(pending, encoder.sourceMoveDir)}</p>
        <div class="va">
          <Button size="md" variant={pending === "trash" ? "danger" : "primary"} onclick={confirmLater} disabled={busy}>{busy ? "En cours…" : "Confirmer"}</Button>
          <Button size="md" variant="ghost" onclick={() => (pending = null)} disabled={busy}>Annuler</Button>
        </div>
      {:else}
        <p class="vn">{sourceText}</p>
        {#if !sourceGone}
          {#if laterBlocked}<p class="vn">{laterBlocked}</p>{/if}
          <div class="va">
            <Button size="md" variant="secondary" onclick={() => (pending = "move")} disabled={!canLater} title={laterBlocked ?? `Vers « ${moveDir} », après confirmation`}>Déplacer…</Button>
            <Button size="md" variant="ghost" onclick={() => (pending = "trash")} disabled={!canLater} title={laterBlocked ?? "Corbeille Windows, après confirmation"}>Mettre à la corbeille…</Button>
          </div>
        {/if}
      {/if}
    </ConfigSection>

  {/snippet}
  {#snippet ending()}
    <div class="va va--end">
      <Button size="md" variant="secondary" onclick={reveal} disabled={!destination} title="Afficher le fichier encodé dans l'Explorateur">Ouvrir le dossier</Button>
      <Button size="md" variant="ghost" onclick={copyReport} title="Copier le rapport en texte brut">
        {#if copied}<span class="swap-in"><Check class="ico" aria-hidden="true" /> Copié</span>{:else}Copier le rapport{/if}
      </Button>
    </div>
  {/snippet}
  {#if fiche}
    <!-- Fiche détaillée : les contrôles à gauche, tous visibles ; la qualité et les actions à droite. -->
    <div class="vfiche" bind:this={rootEl}>
      <Sides>
        {#snippet left()}{@render verdict()}{@render checks()}{/snippet}
        {#snippet right()}{@render outcome()}{@render ending()}{/snippet}
      </Sides>
    </div>
  {:else}
    <div bind:this={rootEl}>
      {@render verdict()}
      {@render outcome()}
      {#if passedCount > 0}<DetailsFold title="Contrôles réussis" aside={String(passedCount)}>{@render checks()}</DetailsFold>{/if}
      {@render ending()}
    </div>
  {/if}
{/if}

<style>
  .vfiche { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
  /* Un point à vérifier, ou un fichier à vérifier : son nom, ce qui ne va pas dessous. */
  .vp, div > :global(.btn.vp) { display: flex; flex-direction: column; align-items: flex-start; gap: 0; padding: var(--sp-4) var(--sp-6); border-bottom: 1px solid var(--color-border); font-size: var(--fs-xs); line-height: 1.42; }
  div > :global(.btn.vp--go) { width: 100%; height: auto; border-radius: 0; font-weight: 400; text-align: left; white-space: normal; }
  .vp b, div > :global(.btn.vp b) { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); overflow-wrap: anywhere; }
  small { font-size: inherit; }
  .vp-w { color: var(--color-warning); }
  .vp-e { color: var(--color-danger); }
  /* Résultat : la valeur en grand, son libellé dessous. */
  .vf { display: flex; flex-wrap: wrap; gap: var(--sp-4) var(--sp-7); margin: 0; padding: var(--sp-5) var(--sp-6); border-bottom: 1px solid var(--color-border); font-variant-numeric: tabular-nums; }
  .vf div { display: flex; flex-direction: column-reverse; min-width: 6rem; }
  .vf dt { font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .vf dd { margin: 0; font-size: var(--fs-subtitle); font-weight: 600; line-height: 22px; color: var(--color-text); }
  .vf .vf-w { color: var(--color-warning); }
  .vn { margin: 0; padding: var(--sp-1) var(--sp-6); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); overflow-wrap: anywhere; }
  .vn--pad { padding-block: var(--sp-2); }
  .vq { display: inline-flex; align-items: center; gap: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
  .va { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); padding: var(--sp-3) var(--sp-6) var(--sp-2); }
  .va--end { padding-block: var(--sp-5) var(--sp-6); }
  .va :global(.btn) { font-weight: 400; }
  .vg { margin: 0; padding: var(--sp-4) var(--sp-6) var(--sp-1); font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
</style>
