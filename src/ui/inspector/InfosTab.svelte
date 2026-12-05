<!--
  InfosTab — onglet « Infos » de l'inspecteur (lecture seule).
  Mono : section « Source » (chemin, ligne vidéo détaillée : ce que le Résumé n'a pas), puis les pistes source
  sur 2 colonnes (Vidéo + Audio à gauche, Sous-titres à droite), une ligne compacte par piste (langue · codec / détail) ;
  au-delà de 4 pistes par groupe, « + N autres pistes » déplie. Avertissement cliquable (→ onglet Pistes filtré sur la
  piste vidéo), « Copier les infos » (texte complet). Durée, taille, codecs, type et préréglage sont dans le Résumé.
  Sous 480 px d'inspecteur (container query « inspector », posé par InspectorPanel) : 1 colonne partout.
  Le nom du fichier, son type, sa taille et sa durée sont dans l'en-tête fixe de l'inspecteur (InspectorHeader).
  Multi (C1, lecture seule) : barre « Résumé de la sélection » + Copier (les totaux sont dans l'en-tête), lignes « distincts »
  (codec, type, préréglage + tag ; tronquées + infobulle au-delà de 3), ligne d'avertissements cliquable
  (→ onglet Pistes, mode multi conservé), puis une ligne par fichier (nom, taille, codec, type, statut).
  Clic sur une ligne → `inspector.focusSingle` (la cible devient ce fichier, l'onglet Infos reste actif).
  Mono + fichier terminé / en erreur : le rapport de fin (ResultReport) passe EN TÊTE, la fiche du fichier
  source suit. Le lot reste dans la revue de fin de lot (EndReview) ; ici, vue fichier uniquement.
  Mono + fichier en cours d'encodage : la progression est affichée par InspectorPanel, au-dessus des sections.
  La détection du type de contenu (TMDB) a son propre onglet : voir DetectionTab.
  Aucune cible : fantôme (prop `ghost`), même structure que le mono (source, pistes), valeurs « — ».
  Toute la logique est dans #lib/inspector/infosModel (pure, testée).
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { Check, Copy, TriangleAlert } from "@lucide/svelte";
  import { Badge, Button } from "#components/base";
  import ResultReport from "./ResultReport.svelte";
  import ConfigSection from "./ConfigSection.svelte";
  import ConfigRow from "./ConfigRow.svelte";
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
  import { presetOriginLabel } from "#lib/stores/encoding/autoPreview";
  import {
    INFO_ROW_LABELS,
    aggregateDistinctRows, aggregateInfos, buildTracks, copyWarningMessage, detailRows,
    ghostTracks, hiddenTrackCount, moreTracksLabel, visibleTrackLines, warningsText, formatFileInfo, infosToPlainText,
    type FileInfoView, type InfoContext, type TrackGroup,
  } from "#lib/inspector/infosModel";
  import { sourceLines, trackSections } from "#lib/inspector/infosCards";

  // `ghost` : aucune cible → même structure (barre + 8 lignes), valeurs « — », rien d'actif ni d'éditable.
  let { ghost = false }: { ghost?: boolean } = $props();

  // Structure du fantôme : mêmes cases / groupes que la vue réelle, valeurs « — ».
  const ghostRows = [
    { key: "path", label: INFO_ROW_LABELS.path },
    { key: "video", label: INFO_ROW_LABELS.video },
  ];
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
      presetTag: presetOriginLabel(file, presetState.kind === "preset", encoder.autoPresetRules, encoder.allEncodePresets(), (f) => detectProfileKey(f as AppFile), encoder.autoFallbackPresetId),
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
  // Pistes du fichier source (mono) : regroupées par buildTracks (pur, testé).
  let tracks = $derived(singleFile ? buildTracks(singleFile) : null);
  // Maquette L2-12 : source en trois lignes, puis une carte par piste (titre, mention, lignes de détail).
  let srcLines = $derived(singleFile ? sourceLines(singleFile).map((l) => ({ key: l.label, ...l })) : []);
  let sections = $derived(singleFile ? trackSections(singleFile) : []);
  const MAX_CARDS = 4;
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

{#snippet trackGroup(g: TrackGroup, path: string, isGhost: boolean)}
  {@const key = `${path}|${g.kind}`}
  {@const open = !!expanded[key]}
  {@const hidden = hiddenTrackCount(g)}
  <div class="tg">
    <h3 class="tg-h section-title">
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

{#snippet copyAction(disabled: boolean)}
  <Button size="sm" variant="ghost" {disabled} onclick={copyAll} title="Copier toutes les informations (texte brut)">
    {#if copied}<span class="swap-in"><Check class="ico" /> Copié</span>{:else}Copier{/if}
  </Button>
{/snippet}
{#snippet copyOn()}{@render copyAction(false)}{/snippet}
{#snippet copyOff()}{@render copyAction(true)}{/snippet}

<!-- Source : seulement ce que le Résumé ne montre pas (chemin complet, ligne vidéo détaillée). Durée, taille, conteneur,
     codecs et débit sont dans le Résumé ; type et préréglage s'y règlent. « Copier » garde tout le texte. -->
{#snippet source(rows: { key: string; label: string; value?: string }[], actions: Snippet, isGhost: boolean)}
  <ConfigSection title="Source" {actions} flush>
    {#each rows as r (r.key)}
      <ConfigRow label={r.label} value={r.value || "—"} muted={isGhost || !r.value} />
    {/each}
  </ConfigSection>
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
      <TriangleAlert class="ico" /> {v.warning}
    </Button>
  {/if}
{/snippet}

{#if views.length > 0}
  <div class="flex flex-col">
    {#if single && tracks}
      <!-- Encodage en cours : bloc « Encodage en cours » posé par InspectorPanel, hors de l'accordéon. -->
      {#if reportFile}
        <ResultReport file={reportFile} />
      {/if}
      <!-- 1. Source : chemin, conteneur, durée ; Copier à droite du titre -->
      {@render source(srcLines, copyOn, false)}
      <!-- 2. Une section par type de piste, une carte par piste ; au-delà de 4, « + N autres pistes » déplie -->
      <div class="tsecs">
      {#each sections as sec (sec.kind)}
        {@const key = `${single.path}|${sec.kind}`}
        {@const open = !!expanded[key]}
        <ConfigSection title={sec.label} aside={String(sec.cards.length)} flush>
          {#each open ? sec.cards : sec.cards.slice(0, MAX_CARDS) as c (c.key)}
            <div class="tcard">
              <div class="tcard-h">
                <span class="tcard-t" title={c.title}>{c.title}</span>
                {#if c.aside}<span class="tcard-a">{c.aside}</span>{/if}
              </div>
              {#each c.rows as r (r.label)}<ConfigRow label={r.label} value={r.value} />{/each}
            </div>
          {/each}
          {#if sec.cards.length > MAX_CARDS}
            <div class="tmore">
              <Button size="sm" variant="ghost" aria-expanded={open} onclick={() => (expanded[key] = !open)}
                title={open ? "Replier la liste" : "Afficher toutes les pistes de ce groupe"}>
                {open ? "Réduire" : moreTracksLabel(sec.cards.length - MAX_CARDS)}
              </Button>
            </div>
          {/if}
          {#if sec.kind === "video" && single.warning}<div class="iwarn">{@render warningLine(single)}</div>{/if}
        </ConfigSection>
      {/each}
      </div>

    {:else if agg}
      <ConfigSection title="Sélection" aside={`${views.length} fichiers`} actions={copyOn} flush>
        {#each aggregateDistinctRows(agg) as r (r.key)}
          <ConfigRow label={r.label} value={r.value} title={r.title} />
        {/each}
        {#if agg.warningCount > 0}
          <div class="irow"><Button
            variant="warn"
            size="sm"
            class="self-start"
            title="Afficher l'onglet Pistes"
            onclick={() => inspector.showTracks(null)}
          >
            <TriangleAlert class="ico" /> {warningsText(agg)}
          </Button></div>
        {/if}
      </ConfigSection>

      <ConfigSection title="Fichiers" flush>
      <div class="flex flex-col gap-1 px-2">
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
                <Badge tone="warn" title={v.warning}><TriangleAlert class="ico" /></Badge>
              {/if}
              {#if v.statusLabel}<Badge pill tone={v.statusTone}>{v.statusLabel}</Badge>{/if}
            </span>
          </Button>
        {/each}
      </div>
      </ConfigSection>
    {/if}
  </div>
{:else if ghost}
  <!-- Même structure que le mono : source · pistes. Rien d'actif. -->
  <div class="flex flex-col">
    {@render source(ghostRows, copyOff, true)}
    <ConfigSection title="Pistes" flush>
      <div class="itracks">
        <div class="itracks-col">
          {#each ghostLayout.main as g (g.kind)}{@render trackGroup(g, "", true)}{/each}
        </div>
        <div class="itracks-col">
          {#each ghostLayout.side as g (g.kind)}{@render trackGroup(g, "", true)}{/each}
        </div>
      </div>
    </ConfigSection>
  </div>
{/if}

<style>
  /* Mêmes gabarits que les autres onglets : sections (ConfigSection), lignes à filet fin (ConfigRow). */
  .irow {
    display: flex; align-items: baseline; gap: var(--sp-5); min-width: 0;
    padding: var(--sp-3) var(--sp-5);
    border-bottom: 1px solid var(--row-line);
  }
  .irow:last-child { border-bottom-color: transparent; }
  /* Pistes : deux colonnes (Vidéo + Audio | Sous-titres) sous le filet de l'aperçu ; une seule sous 480 px d'inspecteur. */
  .itracks {
    display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: var(--sp-5) var(--sp-6);
    padding: var(--sp-2) var(--sp-5) var(--sp-2); min-width: 0;
  }
  .itracks-col { display: flex; flex-direction: column; gap: var(--sp-5); min-width: 0; }
  @container inspector (max-width: 479px) {
    .itracks { grid-template-columns: minmax(0, 1fr); }
  }
  .tg { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; }
  .tg-h {
    display: flex; align-items: baseline; gap: var(--sp-3); margin: 0;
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
  .iwarn { padding: var(--sp-4) var(--sp-6) 0; }
  /* Carte de piste (maquette L2-12) : titre 14/600, mention à droite, puis les lignes libellé / valeur. */
  .tcard { display: flex; flex-direction: column; min-width: 0; }
  .tcard + .tcard { margin-top: var(--sp-5); }
  .tcard-h { display: flex; align-items: baseline; gap: var(--sp-4); padding: 0 var(--sp-6) var(--sp-2); min-width: 0; }
  .tcard-t { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); user-select: text; }
  .tcard-a { flex-shrink: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .tmore { padding: var(--sp-3) var(--sp-5) 0; }
  /* Sections de pistes : un seul filet sous le groupe ; le compteur se cale à droite (maquette). */
  .tsecs :global(.csec:not(:last-child)) { border-bottom: 0; }
  .tsecs :global(.caside) { margin-left: auto; }
  /* « Copier » : lien discret, comme dans la maquette. */
  :global(.chead .cact .btn) { font-weight: 400; color: var(--color-subtext); }
</style>
