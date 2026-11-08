<!--
  InfosTab — onglet « Infos » de l'inspecteur (lecture seule).
  Mono : grille d'aperçu 3 colonnes (Durée, Taille, Conteneur, Vidéo, Audio, Débit), puis — sous un filet — les pistes
  sur 2 colonnes (Vidéo + Audio à gauche, Sous-titres à droite), une ligne compacte par piste (langue · codec / détail) ;
  au-delà de 4 pistes par groupe, « + N autres pistes » déplie. Avertissement cliquable (→ onglet Pistes filtré sur la
  piste vidéo), « Copier les infos », détails repliés (chemin, vidéo complète, type, préréglage effectif).
  Sous 480 px d'inspecteur (container query « inspector », posé par InspectorPanel) : 1 colonne partout.
  Le nom du fichier, son type, sa taille et sa durée sont dans l'en-tête fixe de l'inspecteur (InspectorHeader).
  Multi (C1, lecture seule) : barre « Résumé de la sélection » + Copier (les totaux sont dans l'en-tête), lignes « distincts »
  (codec, type, préréglage + tag ; tronquées + infobulle au-delà de 3), ligne d'avertissements cliquable
  (→ onglet Pistes, mode multi conservé), puis une ligne par fichier (nom, taille, codec, type, statut).
  Clic sur une ligne → `inspector.focusSingle` (la cible devient ce fichier, l'onglet Infos reste actif).
  Mono + fichier terminé / en erreur : le rapport de fin (ResultReport) passe EN TÊTE, la fiche du fichier
  source suit. Le lot reste dans BatchSummaryModal ; ici, vue fichier uniquement.
  Mono + fichier en cours d'encodage : bloc « Progression » (EncodingProgress, lecture seule) en tête.
  La détection du type de contenu (TMDB) a son propre onglet : voir DetectionTab.
  Aucune cible : fantôme (prop `ghost`), même structure que le mono (grille, pistes, action, détails), valeurs « — ».
  Toute la logique est dans #lib/inspector/infosModel (pure, testée).
-->
<script lang="ts">
  import { Check, Copy, TriangleAlert } from "@lucide/svelte";
  import { Badge, Button } from "#components/base";
  import ResultReport from "./ResultReport.svelte";
  import VerdictStrip from "./VerdictStrip.svelte";
  import DetailsFold from "./DetailsFold.svelte";
  import EncodingProgress from "./EncodingProgress.svelte";
  import { resultSummaryKind } from "#lib/stores/encoding/resultSummary";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { computeCopyAlert, NO_COPY_HINT } from "#lib/stores/files/copyHint";
  import { detectProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import { codecShortLabel, mediaKindBadge } from "#lib/fileTable/rowSignals";
  import { getStatusLabel, getStatusTone } from "#lib/fileTable/statusView";
  import type { AppFile } from "#lib/stores/types";
  import {
    INFO_KIND_LABEL, INFO_PRESET_LABEL,
    aggregateDistinctRows, aggregateInfos, buildOverview, buildTracks, copyWarningMessage, detailRows, ghostOverview,
    ghostTracks, hiddenTrackCount, moreTracksLabel, visibleTrackLines, warningsText, formatFileInfo, infosToPlainText,
    type FileInfoView, type InfoContext, type TrackGroup,
  } from "#lib/inspector/infosModel";

  // `ghost` : aucune cible → même structure (barre + 8 lignes), valeurs « — », rien d'actif ni d'éditable.
  let { ghost = false }: { ghost?: boolean } = $props();

  // Structure du fantôme : mêmes cases / groupes que la vue réelle, valeurs « — ».
  const ghostItems = ghostOverview();
  const ghostLayout = ghostTracks();

  let globalPresetLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Personnalisé");

  function contextFor(file: AppFile): InfoContext {
    const settings = encoder.settingsFor(file.preset_id);
    const key = detectProfileKey(file);
    // Même avertissement que la bannière de FileInfoModal (« copie recommandée »), mêmes réglages.
    const alert = appearance.codecAlert.infoBanner
      ? computeCopyAlert(file, appearance.codecAlert, settings.videoCodec)
      : NO_COPY_HINT;
    const warn = alert.codec && alert.suggest && settings.videoMode !== "copy";
    const presetState = encoder.filePresetState(file);
    const tone = getStatusTone(file.status, encoder.paused, false);
    return {
      kindBadge: mediaKindBadge(key).label,
      kindLabel: PROFILE_LABELS[key],
      presetLabel: filePresetCell(presetState, globalPresetLabel, null).text,
      presetTag: presetState.kind !== "preset" ? "Par défaut" : file.preset_auto ? "Auto" : "Personnalisé",
      warning: warn ? copyWarningMessage(alert.codec as string, settings.videoCodec) : null,
      statusLabel: getStatusLabel(file.status, encoder.paused, false),
      statusTone: tone === "accent" ? "on" : tone,
      codecShort: codecShortLabel(file),
    };
  }

  let views = $derived.by<FileInfoView[]>(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    const out: FileInfoView[] = [];
    for (const p of inspector.targets) {
      const f = byPath.get(p);
      if (f) out.push(formatFileInfo(f, contextFor(f)));
    }
    return out;
  });

  let single = $derived(views.length === 1 ? views[0] : null);
  let singleFile = $derived<AppFile | null>(single ? (encoder.files.find((x) => x.path === single.path) ?? null) : null);
  // Fichier terminé / en erreur (mono) : le rapport de fin s'affiche au-dessus de la grille.
  let reportFile = $derived<AppFile | null>(singleFile && resultSummaryKind(singleFile) ? singleFile : null);
  // Fichier en cours d'encodage (mono) : le bloc « Progression » passe en tête (remplacé par le rapport à la fin).
  let encodingFile = $derived<AppFile | null>(singleFile?.status === "encoding" ? singleFile : null);
  // Pistes du fichier source (mono) : regroupées par buildTracks (pur, testé).
  let tracks = $derived(singleFile ? buildTracks(singleFile) : null);
  // « + N autres pistes » : état déplié par fichier ET par groupe (changer de fichier ne déplie rien).
  let expanded = $state<Record<string, boolean>>({});
  let agg = $derived(views.length > 1 ? aggregateInfos(views) : null);

  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  async function copyAll() {
    try {
      await navigator.clipboard.writeText(infosToPlainText(views));
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = false), 1200);
    } catch {
      // presse-papiers indisponible — ignoré silencieusement (comme ailleurs dans l'app)
    }
  }
</script>

{#snippet row(label: string, value: string)}
  <div class="irow">
    <span class="ilabel">{label}</span>
    <span class="min-w-0 break-all text-body select-text" class:text-text={!ghost} class:text-subtext2={ghost}>{value}</span>
  </div>
{/snippet}

{#snippet trackGroup(g: TrackGroup, path: string, isGhost: boolean)}
  {@const key = `${path}|${g.kind}`}
  {@const open = !!expanded[key]}
  {@const hidden = hiddenTrackCount(g)}
  <div class="tg">
    <h3 class="tg-h">
      {g.label}{#if !isGhost && g.lines.length > 0}<span class="tg-n">{g.lines.length}</span>{/if}
    </h3>
    {#if g.lines.length === 0}
      <p class="tg-empty">{g.emptyLabel}</p>
    {:else}
      <ul class="tg-list">
        {#each visibleTrackLines(g, open) as l (l.key)}
          <li class="tl" class:tl-ghost={isGhost} title={l.title || undefined}>
            <span class="tl-l">{l.left}</span>
            {#if l.detail}<span class="tl-d">{l.detail}</span>{/if}
          </li>
        {/each}
      </ul>
      {#if hidden > 0}
        <Button
          size="sm"
          variant="ghost"
          class="self-start"
          aria-expanded={open}
          title={open ? "Replier la liste" : "Afficher toutes les pistes de ce groupe"}
          onclick={() => (expanded[key] = !open)}
        >
          {open ? "Réduire" : moreTracksLabel(hidden)}
        </Button>
      {/if}
    {/if}
  </div>
{/snippet}

{#snippet warningLine(v: FileInfoView)}
  {#if v.warning}
    <Button
      variant="warn"
      size="sm"
      class="self-start"
      title="Afficher la piste vidéo dans l'onglet Pistes"
      onclick={() => inspector.showTracks(v.videoStreamIndex)}
    >
      <TriangleAlert class="w-3 h-3" /> {v.warning}
    </Button>
  {/if}
{/snippet}

{#if views.length > 0}
  <div class="flex flex-col">
    {#if agg}
      <div class="ibar">
        <span class="min-w-0 truncate text-subtext text-body" title="Résumé de la sélection">Résumé de la sélection</span>
        <Button size="sm" variant="secondary" onclick={copyAll} title="Copier toutes les informations (texte brut)">
          {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier{/if}
        </Button>
      </div>
    {/if}

    {#if single && tracks}
      {#if encodingFile}
        <EncodingProgress file={encodingFile} />
        <h3 class="m-0 px-3 pt-2 pb-1 text-meta font-semibold uppercase tracking-wide text-subtext2">Fichier source</h3>
      {:else if reportFile}
        <ResultReport file={reportFile} />
        <h3 class="m-0 px-3 pt-1 pb-1 text-meta font-semibold uppercase tracking-wide text-subtext2">Fichier source</h3>
      {/if}
      <!-- 1. Aperçu : Durée, Taille, Conteneur / Vidéo, Audio, Débit (3 colonnes ; 1 sous 480 px) -->
      <VerdictStrip columns={3} items={buildOverview(single, tracks)} />
      <!-- 2. Pistes, sous un filet : Vidéo + Audio à gauche, Sous-titres à droite (1 colonne sous 480 px) -->
      <section class="itracks" aria-label="Pistes du fichier source">
        <div class="itracks-col">
          {#each tracks.main as g (g.kind)}{@render trackGroup(g, single.path, false)}{/each}
        </div>
        <div class="itracks-col">
          {#each tracks.side as g (g.kind)}{@render trackGroup(g, single.path, false)}{/each}
        </div>
      </section>
      <!-- 3. État -->
      {#if single.warning}<div class="iwarn">{@render warningLine(single)}</div>{/if}
      <!-- 4. Actions -->
      <div class="iact">
        <Button size="sm" variant="secondary" onclick={copyAll} title="Copier toutes les informations (texte brut)">
          {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier les infos{/if}
        </Button>
      </div>
      <!-- 5. Détails repliés : ce que la grille ne montre pas (chemin, vidéo complète), type et préréglage -->
      <DetailsFold title="Détails du fichier">
        {#each detailRows(single) as r (r.key)}
          {@render row(r.label, r.value)}
        {/each}
        <div class="irow">
          <span class="ilabel">{INFO_KIND_LABEL}</span>
          <span class="flex min-w-0 items-center gap-2 text-text text-body">
            <Badge tone="muted">{single.kindBadge}</Badge>
            {#if single.kindLabel !== single.kindBadge}<span>{single.kindLabel}</span>{/if}
          </span>
        </div>
        {@render row(INFO_PRESET_LABEL, `${single.presetLabel} · ${single.presetTag}`)}
      </DetailsFold>

    {:else if agg}
      <div class="flex flex-col">
        {#each aggregateDistinctRows(agg) as r (r.key)}
          <div class="irow" title={r.title}>
            <span class="ilabel">{r.label}</span>
            <span class="min-w-0 break-words text-text text-body select-text">{r.value}</span>
          </div>
        {/each}
        {#if agg.warningCount > 0}
          <div class="irow"><Button
            variant="warn"
            size="sm"
            class="self-start"
            title="Afficher l'onglet Pistes"
            onclick={() => inspector.showTracks(null)}
          >
            <TriangleAlert class="w-3 h-3" /> {warningsText(agg)}
          </Button></div>
        {/if}
      </div>


      <div class="flex flex-col gap-1 border-t border-border p-2">
        {#each views as v (v.path)}
          <Button
            variant="ghost"
            size="sm"
            class="h-auto w-full flex-col items-stretch gap-0 py-1 text-left"
            title="Inspecter ce fichier seul"
            onclick={() => inspector.focusSingle(v.path)}
          >
            <span class="truncate text-text text-body" title={v.path}>{v.filename}</span>
            <span class="flex items-center gap-2 text-meta text-subtext">
              <span class="shrink-0">{v.size}</span>
              <span class="shrink-0">{v.codecShort}</span>
              <Badge tone="muted" title={v.kindLabel}>{v.kindBadge}</Badge>
              <span class="flex-1"></span>
              {#if v.warning}
                <Badge tone="warn" title={v.warning}><TriangleAlert class="w-3 h-3" /></Badge>
              {/if}
              {#if v.statusLabel}<Badge pill tone={v.statusTone}>{v.statusLabel}</Badge>{/if}
            </span>
          </Button>
        {/each}
      </div>
    {/if}
  </div>
{:else if ghost}
  <!-- Même structure que le mono : grille · pistes · action · détails repliés. Rien d'actif. -->
  <div class="flex flex-col">
    <VerdictStrip columns={3} items={ghostItems} />
    <section class="itracks">
      <div class="itracks-col">
        {#each ghostLayout.main as g (g.kind)}{@render trackGroup(g, "", true)}{/each}
      </div>
      <div class="itracks-col">
        {#each ghostLayout.side as g (g.kind)}{@render trackGroup(g, "", true)}{/each}
      </div>
    </section>
    <div class="iact">
      <Button size="sm" variant="secondary" disabled><Copy class="w-3 h-3" /> Copier les infos</Button>
    </div>
    <DetailsFold title="Détails du fichier" />
  </div>
{/if}

<style>
  /* Mêmes gabarits que le tableau et les autres onglets : barre d'actions, puis lignes à filet fin. */
  .ibar {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4);
    padding: var(--sp-3) var(--sp-5); border-bottom: 1px solid var(--color-border);
  }
  .irow {
    display: flex; align-items: baseline; gap: var(--sp-5); min-width: 0;
    padding: var(--sp-2) var(--sp-5);
    border-bottom: 1px solid var(--row-line);
  }
  /* Pistes : deux colonnes (Vidéo + Audio | Sous-titres) sous le filet de l'aperçu ; une seule sous 480 px d'inspecteur. */
  .itracks {
    display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: var(--sp-5) var(--sp-6);
    padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--row-line); min-width: 0;
  }
  .itracks-col { display: flex; flex-direction: column; gap: var(--sp-5); min-width: 0; }
  @container inspector (max-width: 479px) {
    .itracks { grid-template-columns: minmax(0, 1fr); }
  }
  .tg { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; }
  .tg-h {
    display: flex; align-items: baseline; gap: var(--sp-3); margin: 0;
    font-size: var(--fs-xs); font-weight: 600; letter-spacing: 0.03em; text-transform: uppercase; color: var(--color-subtext);
  }
  .tg-n { font-weight: 400; color: var(--color-subtext2); }
  .tg-empty { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .tg-list { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
  /* Une piste = une ligne : langue · codec à gauche, détail à droite. Faute de place le détail passe dessous
     (jamais de débordement) ; la partie gauche, seule, s'abrège en « … » ; l'infobulle (title) donne tout. */
  .tl {
    display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; column-gap: var(--sp-4);
    padding: var(--sp-2) 0; border-bottom: 1px solid var(--row-line); min-width: 0; user-select: text;
  }
  .tl:last-child { border-bottom: 0; }
  .tl-l {
    min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-sm); color: var(--color-text);
  }
  .tl-d { min-width: 0; max-width: 100%; margin-left: auto; text-align: right; overflow-wrap: anywhere; font-size: var(--fs-xs); color: var(--color-subtext); }
  .tl-ghost .tl-l { color: var(--color-subtext2); }
  .iwarn { padding: var(--sp-4) var(--sp-5) 0; }
  .iact { display: flex; flex-wrap: wrap; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); }
  .ilabel { flex: 0 0 6rem; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
