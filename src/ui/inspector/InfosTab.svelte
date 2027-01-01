<!--
  InfosTab — rubrique « Fichier source » d'Avancé, lecture seule : ce que contient le fichier et ce que l'app a lu dans son nom.
  Un fichier : le rapport de fin s'il est encodé (ResultReport), le fichier (chemin, conteneur, durée, vidéo), les morceaux du nom,
  puis, repliés, les détails techniques des pistes et les étiquettes du conteneur.
  Plusieurs fichiers : le total, les avertissements, une ligne par fichier (un clic l'ouvre seul).
  « Copier les infos » : tout le texte. Logique : #lib/inspector/infosModel, infosCards et analysisModel (purs, testés).
-->
<script lang="ts">
  import { isPersonal, mediaTypeLabel } from "#lib/stores/files/personalVideo";
  import { Check, TriangleAlert } from "@lucide/svelte";
  import { Button } from "#components/base";
  import ResultReport from "./ResultReport.svelte";
  import ConfigSection from "./ConfigSection.svelte";
  import Sides from "#components/fiche/Sides.svelte";
  import ConfigRow from "./ConfigRow.svelte";
  import DetailsFold from "./DetailsFold.svelte";
  import FileLines from "./FileLines.svelte";
  import { resultSummaryKind } from "#lib/stores/encoding/resultSummary";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { computeCopyAlert, NO_COPY_HINT } from "#lib/stores/files/copyHint";
  import { detectProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { codecShortLabel, mediaKindBadge } from "#lib/fileTable/rowSignals";
  import { getStatusLabel, getStatusTone } from "#lib/fileTable/statusView";
  import type { AppFile } from "#lib/stores/types";
  import { presetOriginLabel } from "#lib/stores/encoding/autoPreview";
  import { aggregateInfos, copyWarningMessage, formatFileInfo, infosToPlainText, warningsText, type InfoContext } from "#lib/inspector/infosModel";
  import { sourceLines, trackSections, tracksText } from "#lib/inspector/infosCards";
  import { containerTags, nameBreakdown, NAME_FIELD_LABELS } from "#lib/inspector/analysisModel";
  import { presetName } from "#lib/inspector/advancedView.svelte";

  function contextFor(file: AppFile): InfoContext {
    const settings = encoder.fileSettings(file);
    const key = detectProfileKey(file);
    const alert = appearance.codecAlert.infoBanner
      ? computeCopyAlert(file, appearance.codecAlert, settings.videoCodec)
      : NO_COPY_HINT;
    const warn = alert.codec && alert.suggest && settings.videoMode !== "copy";
    const tone = getStatusTone(file.status, encoder.paused, false);
    return {
      kindBadge: isPersonal(file) ? "Perso" : mediaKindBadge(key).label,
      kindLabel: mediaTypeLabel(file),
      presetLabel: presetName(file),
      presetTag: presetOriginLabel(file, encoder.filePresetState(file).kind === "preset", encoder.autoPresetRules, encoder.allEncodePresets(), (f) => detectProfileKey(f as AppFile), encoder.autoFallbackPresetId),
      warning: warn ? copyWarningMessage(alert.codec as string, settings.videoCodec) : null,
      statusLabel: getStatusLabel(file.status, encoder.paused, false),
      statusTone: tone === "accent" ? "on" : tone,
      codecShort: codecShortLabel(file),
    };
  }

  const files = $derived.by<AppFile[]>(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.flatMap((p) => byPath.get(p) ?? []);
  });
  const views = $derived(files.map((f) => formatFileInfo(f, contextFor(f))));
  const file = $derived(files.length === 1 ? files[0] : null);
  const view = $derived(views.length === 1 ? views[0] : null);
  const agg = $derived(views.length > 1 ? aggregateInfos(views) : null);

  const analysed = $derived(!!file && file.status !== "pending" && file.status !== "analysing");
  const name = $derived(file && analysed ? nameBreakdown(file.filename, file.cleaned) : null);
  const missing = $derived(name ? name.rows.filter((r) => !r.value).map((r) => (r.label === r.label.toUpperCase() ? r.label : r.label.toLowerCase())) : []);
  const cards = $derived(file ? trackSections(file).flatMap((s) => s.cards) : []);
  /** Pièces jointes (polices des sous-titres ASS…) et flux de données : seulement comptés. */
  const others = $derived(file ? file.streams.length - cards.length : 0);
  const tags = $derived(containerTags(file?.format_tags));

  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  async function copyAll() {
    try {
      await navigator.clipboard.writeText(infosToPlainText(views) + (file ? tracksText(file) : ""));
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = false), 1200);
    } catch {
      // presse-papiers indisponible — ignoré silencieusement (comme ailleurs dans l'app)
    }
  }
</script>

{#snippet copy()}
  <Button size="sm" variant="ghost" onclick={copyAll}>
    {#if copied}<span class="swap-in"><Check class="ico" aria-hidden="true" /> Copié</span>{:else}Copier les infos{/if}
  </Button>
{/snippet}

{#if file && view}
  <Sides>
  {#snippet left()}
  {#if resultSummaryKind(file)}<ResultReport {file} />{/if}
  <ConfigSection title="Fichier" actions={copy} flush>
    {#each sourceLines(file) as l (l.label)}<ConfigRow label={l.label} value={l.value} />{/each}
    {#if view.warning}
      <div class="src-warn">
        <Button variant="warn" size="sm" title="Afficher la piste vidéo dans l'onglet Pistes" onclick={() => inspector.showTracks(view.videoStreamIndex)}>
          <TriangleAlert class="ico" aria-hidden="true" /> {view.warning}
        </Button>
      </div>
    {/if}
  </ConfigSection>
  {/snippet}
  {#snippet right()}
  {#if name}
    <ConfigSection title="Lu dans le nom" flush>
      <ol class="nm" aria-label="Morceaux du nom">
        {#each name.segments as s, i (i)}
          {#if s.kind !== "sep"}
            <li class={["nm-b", s.kind === "ignored" && "nm-b--off"]}><span>{s.text}</span><small>{s.kind === "field" ? NAME_FIELD_LABELS[s.field] : "Ignoré"}</small></li>
          {/if}
        {/each}
        <!-- Valeur réécrite par l'analyse : absente telle quelle du nom, elle suit les morceaux. -->
        {#each name.rows.filter((r) => r.value && !r.located) as r (r.field)}
          <li class="nm-b" title="Valeur déduite du nom : elle n'y est pas écrite ainsi"><span>{r.value}</span><small>{r.label}, déduit</small></li>
        {/each}
      </ol>
      {#if missing.length > 0}<p class="nm-miss">Non trouvés : {missing.join(", ")}.</p>{/if}
    </ConfigSection>
  {/if}
  {#if cards.length > 0}
    <DetailsFold title="Détails techniques des pistes" aside={String(cards.length)}>
      <ul class="tk">
        {#each cards as c (c.key)}
          <li>
            <span class="tk-t">{c.title}{#if c.aside}<small>{c.aside}</small>{/if}</span>
            {#each c.rows as r (r.label)}<span class="tk-d">{r.label === "Titre" ? `Titre : ${r.value}` : r.value}</span>{/each}
          </li>
        {/each}
      </ul>
      {#if others > 0}<p class="nm-miss">{others > 1 ? `Et ${others} pièces jointes ou flux de données` : "Et 1 pièce jointe ou flux de données"} (polices des sous-titres, par exemple).</p>{/if}
    </DetailsFold>
  {/if}
  {#if analysed}
    <DetailsFold title="Étiquettes du fichier" aside={tags.length > 0 ? String(tags.length) : "aucune"}>
      {#each tags as t (t.key)}<ConfigRow label={t.key} value={t.value} />
      {:else}<p class="nm-miss">Ce fichier ne contient aucune étiquette.</p>{/each}
    </DetailsFold>
  {/if}
  {/snippet}
  </Sides>
{:else if agg}
  <ConfigSection title={`${agg.totalSize} au total`} actions={copy} flush>
    {#if agg.warningCount > 0}
      <div class="src-warn">
        <Button variant="warn" size="sm" title="Afficher l'onglet Pistes" onclick={() => inspector.showTracks(null)}>
          <TriangleAlert class="ico" aria-hidden="true" /> {warningsText(agg)}
        </Button>
      </div>
    {/if}
    <FileLines lines={views.map((v) => ({ path: v.path, name: v.filename, value: [v.codecShort, v.size].filter(Boolean).join(", "), warning: v.warning }))} />
  </ConfigSection>
{/if}

<style>
  .src-warn { padding: var(--sp-3) var(--sp-6); }
  .nm { display: flex; flex-wrap: wrap; gap: var(--sp-4) var(--sp-5); margin: 0; padding: var(--sp-2) var(--sp-6) var(--sp-3); list-style: none; }
  .nm-b { min-width: 0; max-width: 100%; font-size: var(--fs-sm); line-height: 1.42; color: var(--color-text); overflow-wrap: anywhere; user-select: text; }
  .nm-b small { display: block; font-size: var(--fs-xs); color: var(--color-subtext); }
  .nm-b--off { color: var(--color-subtext); }
  .nm-miss { margin: 0; padding: var(--sp-2) var(--sp-6); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .tk { margin: 0; padding: 0 var(--sp-6); list-style: none; }
  .tk li { display: flex; flex-direction: column; padding: var(--sp-3) 0; border-top: 1px solid var(--row-line); user-select: text; }
  .tk li:first-child { border-top: 0; }
  .tk-t { font-size: var(--fs-sm); line-height: 1.42; color: var(--color-text); }
  .tk-t small { margin-left: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
  .tk-d { font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); overflow-wrap: anywhere; }
</style>
