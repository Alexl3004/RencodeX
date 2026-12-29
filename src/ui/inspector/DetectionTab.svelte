<!--
  DetectionTab — onglet « Détection » de l'inspecteur.
  Un fichier, ou plusieurs de la même œuvre :
    « Œuvre » : affiche, titre, infos, épisode, d'où vient la fiche, puis « Vérifier ou changer… ».
    Œuvre absente ou incertaine, détection active : à la place, les fiches les plus proches à valider (WorkSuggestions) ;
    « Ignorer » les masque pour ces fichiers.
  Un fichier : « Résultat » (type d'œuvre modifiable, titre lu, origine), « Pourquoi ce type », « Détails » replié.
  Plusieurs œuvres : résumé des sources ; la fenêtre les propose l'une après l'autre.
  Toute recherche passe par la fenêtre « Choisir l'œuvre » (workChooser) : rien n'est associé sans validation. Seule
  exception, « Relancer la détection » pour les fichiers que la base n'a jamais pu traiter (réseau coupé).
  Fichier pas encore analysé : message d'attente. Aucune cible : fantôme (prop `ghost`).
  Toute la logique est dans #lib/inspector/detectionView / workChoice / workChooser (testées).
-->
<script lang="ts" module>
  import type { TmdbPreview } from "#lib/stores/files/remoteKind";
  /** Fiches déjà lues (clé « type:id ») : évite de réinterroger TMDB à chaque changement de sélection. */
  const workPreviewCache = new Map<string, TmdbPreview>();
</script>

<script lang="ts">
  import { Check, Minus, Undo2 } from "@lucide/svelte";
  import { Button, EmptyState, Select } from "#components/base";
  import WorkPoster from "#components/WorkPoster.svelte";
  import { voAdjective } from "#lib/inspector/inspectorSummary";
  import { detectProfileKey, isProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { overridesFromProfileKey, profileSelectOptions } from "#lib/inspector/profileOverrides";
  import ConfigSection from "./ConfigSection.svelte";
  import ConfigRow from "./ConfigRow.svelte";
  import WorkSuggestions from "./WorkSuggestions.svelte";
  import DetailsFold from "./DetailsFold.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";
  import {
    DETECTION_DISABLED_KEPT_TEXT, DETECTION_DISABLED_TEXT, DETECTION_UNREACHABLE_TEXT,
    detectionMixSummary, detectionView, refreshableFiles, requestView,
  } from "#lib/inspector/detectionView";
  import { openTmdbPage, refreshMetadata, revertDetection } from "#lib/inspector/detectionActions";
  import { explainReasons } from "#lib/inspector/detectionReasons";
  import { chooseLabel, currentWork, worksToChoose } from "#lib/inspector/workChoice";
  import { workChooser } from "#lib/inspector/workChooser.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import type { AppFile } from "#lib/stores/types";

  // `ghost` : aucune cible → même structure, valeurs « — », rien d'actif.
  let { ghost = false }: { ghost?: boolean } = $props();

  let files = $derived.by<AppFile[]>(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.map((p) => byPath.get(p)).filter((f): f is AppFile => !!f);
  });
  let single = $derived(files.length === 1 ? files[0] : null);
  let multi = $derived(files.length > 1);

  // Fichier (mono) : pas de détection tant qu'il n'est pas analysé (sans pistes, tout passerait pour un film).
  let singleFile = $derived<AppFile | null>(
    single && single.status !== "pending" && single.status !== "analysing" ? single : null,
  );
  let det = $derived(singleFile ? detectionView(singleFile, detectionSettings.active) : null);
  let req = $derived(singleFile ? requestView(singleFile, detectionSettings.active, encoder.isKindPending(singleFile.path)) : null);
  let singleEditable = $derived(singleFile !== null && !encoder.encoding && encoder.canSetContentKind(singleFile));

  // Sélection multiple : fichiers analysés visés, et ceux dont l'œuvre peut encore changer.
  let multiFiles = $derived<AppFile[]>(
    multi ? files.filter((f) => f.status !== "pending" && f.status !== "analysing") : [],
  );
  let multiMix = $derived(detectionMixSummary(multiFiles, detectionSettings.active));
  let multiRefreshable = $derived(encoder.encoding ? [] : refreshableFiles(multiFiles, encoder.canSetContentKind));

  // ── Choix de l'œuvre ──
  /** Fichiers qui recevront l'œuvre choisie. */
  const editable = $derived<AppFile[]>(multi ? multiRefreshable : singleFile && singleEditable ? [singleFile] : []);
  const works = $derived(worksToChoose(editable));
  const blocked = $derived(
    !detectionSettings.hasKey ? "Il faut une clé API TMDB (Paramètres › Détection)"
      : editable.length === 0 ? "Indisponible : fichier en file, en cours d'encodage ou terminé"
      : null,
  );
  /** Fichiers restés sans réponse, réseau ou base coupés : la détection automatique peut les reprendre. */
  const unanswered = $derived(detectionSettings.active ? editable.filter((f) => f.remote_state === "unreachable") : []);
  const retrying = $derived(unanswered.some((f) => encoder.isKindRefreshing(f.path)));

  let ignored = $state<string | null>(null);
  /** Une seule œuvre en jeu, que la détection n'a pas su reconnaître avec certitude. */
  const asked = $derived.by(() => {
    const work = works.length === 1 ? works[0]! : null;
    if (!work || !work.readable || !detectionSettings.active || !detectionSettings.hasKey || ignored === work.paths[0]) return null;
    const waiting = (f: AppFile) => !f.remote_kind || encoder.isKindPending(f.path);
    if (editable.some((f) => waiting(f) || detectionView(f, true).overridden)) return null;
    const levels = editable.map((f) => f.remote_kind!.confidence);
    if (levels.every((l) => l === "none")) {
      return { work, title: "Œuvre non reconnue", reason: "Aucun titre n'est assez proche pour être choisi seul. Choisissez la bonne fiche, ou cherchez-en une autre." };
    }
    if (levels.some((l) => l === "ambiguous")) {
      return { work, title: "Plusieurs œuvres possibles", reason: "Le titre correspond à plusieurs fiches. Choisissez la bonne avant d'encoder." };
    }
    if (levels.some((l) => l === "close")) {
      return { work, title: "Œuvre à confirmer", reason: "Le titre de la fiche ressemble à celui du fichier, sans être identique." };
    }
    return null;
  });

  /** D'où vient le type, en clair. */
  const ORIGIN = { heuristic: "Estimée d'après le nom et les pistes", remote: "Fiche TMDB", override: "Choisie à la main" } as const;
  /** Raisons en français courant ; le calcul d'origine reste dans « Détails ». */
  const why = $derived(det ? explainReasons(det.reasons) : null);

  // Œuvre reconnue (mono) : fiche en lecture seule. Échec ou clé absente → pas de carte, sans bruit.
  let workPreview = $state<TmdbPreview | null>(null);
  $effect(() => {
    const id = det?.work?.id ?? null;
    const mt = singleFile?.remote_kind?.media_type ?? null;
    workPreview = null;
    if (!id || !mt || !detectionSettings.hasKey) return;
    const key = `${mt}:${id}`;
    const hit = workPreviewCache.get(key);
    if (hit) { workPreview = hit; return; }
    let cancelled = false;
    encoder.previewTmdbId(id, mt)
      .then((r) => {
        if (!r.preview) return;
        workPreviewCache.set(key, r.preview);
        if (!cancelled) workPreview = r.preview;
      })
      .catch(() => {});
    return () => { cancelled = true; };
  });

  // ── Œuvre (maquette L2-02) : lignes d'identité ──
  const idMeta = $derived.by(() => {
    const r = singleFile?.remote_kind;
    if (!r || !det?.work) return "";
    const media = r.media_type === "movie" ? "Film" : r.media_type === "tv" ? "Série" : "";
    const seasons = workPreview?.seasons ? `${workPreview.seasons} saison${workPreview.seasons > 1 ? "s" : ""}` : "";
    return [media, r.year ? String(r.year) : "", r.original_language ? `VO ${voAdjective(r.original_language)}` : "", seasons].filter(Boolean).join(" · ");
  });
  /** « S01E22 · épisode 22 sur 24 » (le total n'est sûr que pour une série d'une seule saison). */
  const epLine = $derived.by(() => {
    const se = singleFile?.cleaned?.season_episode?.trim() ?? "";
    if (!se) return "";
    const ep = /E(\d+)/i.exec(se)?.[1];
    const total = workPreview?.seasons === 1 ? workPreview.episodes : null;
    return ep && total ? `${se} · épisode ${Number(ep)} sur ${total}` : se;
  });
  /** Titre et année tirés du nom : ce que la recherche utilise. */
  const titleRead = $derived.by(() => {
    const w = singleFile ? worksToChoose([singleFile])[0] : null;
    return w?.readable ? `${w.query}${w.year ? ` (${w.year})` : ""}` : null;
  });
  /** Plusieurs fichiers, tous associés à la même fiche. */
  const sharedTitle = $derived.by(() => {
    const [first, ...rest] = multiFiles;
    const key = first ? currentWork(first) : null;
    return key && rest.every((f) => currentWork(f) === key) ? detectionView(first!, true).work?.title ?? null : null;
  });

  // ── Type d'œuvre (même écriture que le Résumé et l'onglet Configuration : setContentKind + setAnimation) ──
  const AUTO = "auto";
  const kindValue = $derived(
    singleFile && (singleFile.content_kind_override || typeof singleFile.animation_override === "boolean") ? detectProfileKey(singleFile) : AUTO,
  );
  const autoLabel = $derived(singleFile ? PROFILE_LABELS[detectProfileKey({ ...singleFile, content_kind_override: null, animation_override: null })] : "");
  function onKind(v: string | null) {
    if (!singleFile || !singleEditable || v === null) return;
    const paths = [singleFile.path];
    if (v === AUTO) {
      encoder.setContentKind(paths, null);
      encoder.setAnimation(paths, null);
      encoder.log("Détection automatique du type rétablie", "success");
    } else if (isProfileKey(v)) {
      const o = overridesFromProfileKey(v);
      encoder.setContentKind(paths, o.content_kind_override);
      encoder.setAnimation(paths, o.animation_override);
      encoder.log(`Type de média « ${PROFILE_LABELS[v]} » appliqué`, "success");
    }
  }
</script>

{#snippet chooseButton(label: string)}
  <Button disabled={!!blocked} title={blocked ?? "Chercher sur TMDB ; rien ne change avant votre validation"} onclick={() => workChooser.open(editable)}>{label}</Button>
{/snippet}

{#snippet retryButton()}
  {#if unanswered.length > 0}
    <Button variant="ghost" busy={retrying} disabled={retrying} title="La base n'avait pas répondu : reprendre la détection automatique"
      onclick={() => void refreshMetadata(unanswered.map((f) => f.path))}>
      {retrying ? "Détection…" : `Relancer la détection${multi ? ` (${unanswered.length})` : ""}`}
    </Button>
  {/if}
{/snippet}

{#snippet settingsButton()}
  <Button variant="ghost" onclick={() => void windows.open({ id: "settings-detection" })}>Paramètres de détection</Button>
{/snippet}

{#snippet suggestions(a: NonNullable<typeof asked>)}
  <WorkSuggestions work={a.work} title={a.title} reason={a.reason} onmore={() => workChooser.open(editable)} onignore={() => (ignored = a.work.paths[0]!)} />
{/snippet}

{#if single}
  {#if singleFile && det}
    {@const sf = singleFile}
    {@const work = det.work}
    {@const validated = workChooser.isValidated(sf)}
    {#if asked}
      {@render suggestions(asked)}
    {:else}
      <ConfigSection title="Œuvre" flush>
        {#if work}
          <div class="dwork">
            <WorkPoster title={work.title} files={[sf]} size="lg" />
            <div class="dwork-text">
              <span class="dwork-title select-text">{work.title}</span>
              {#if idMeta}<span class="dwork-meta">{idMeta}</span>{/if}
              {#if epLine}<span class="dwork-ep">{epLine}</span>{/if}
              <span class="dwork-ep">{validated ? "Validée par vous" : "Trouvée automatiquement"}</span>
              {#if work.url}
                {@const url = work.url}
                <Button variant="ghost" size="sm" class="dlink" title={url} onclick={() => void openTmdbPage(url)}>Ouvrir la fiche TMDB</Button>
              {/if}
            </div>
          </div>
        {:else}
          <ConfigRow label="Œuvre" value={req?.state === "pending" ? "Recherche en cours…" : "Non reconnue"} muted />
        {/if}
        <div class="dact dact--tools">
          {@render chooseButton(work ? "Vérifier ou changer…" : chooseLabel(1))}
          {@render retryButton()}
          {@render settingsButton()}
        </div>
      </ConfigSection>
    {/if}

    <ConfigSection title="Résultat" flush>
      <ConfigRow label="Type">
        <Select class="dselect" aria-label="Type d'œuvre" value={kindValue} disabled={!singleEditable} onchange={onKind}
          title={singleEditable ? undefined : "Indisponible : fichier en file, en cours d'encodage ou terminé"}
          options={[{ value: AUTO, label: `Auto (${autoLabel})` }, ...profileSelectOptions()]} />
      </ConfigRow>
      {#if titleRead}<ConfigRow label="Titre lu" value={titleRead} />{/if}
      <ConfigRow label="Origine" value={[ORIGIN[det.source], work && !validated && det.confidenceLabel ? `confiance ${det.confidenceLabel.toLowerCase()}` : ""].filter(Boolean).join(", ")} />
      {#if work?.id}<ConfigRow label="ID TMDB" value={String(work.id)} />{/if}
      {#if det.disabled}
        <ConfigRow label="TMDB" value={work ? DETECTION_DISABLED_KEPT_TEXT : DETECTION_DISABLED_TEXT} muted />
      {:else if det.unreachable}
        <ConfigRow label="TMDB" value={DETECTION_UNREACHABLE_TEXT} />
      {/if}
      {#if det.overridden}
        <div class="dact">
          <Button size="sm" variant="ghost" disabled={!singleEditable} title="Retirer la correction manuelle du type" onclick={() => revertDetection([sf.path])}>
            <Undo2 class="ico-sm" aria-hidden="true" />Revenir à la détection
          </Button>
        </div>
      {/if}
    </ConfigSection>

    {#if why && why.lines.length > 0}
      <ConfigSection title="Pourquoi ce type" flush>
        {#snippet actions()}{why?.score}{/snippet}
        <ul class="dticks select-text">
          {#each why.lines as l (l.text)}
            <li class:dticks--against={l.against}>{#if l.against}<Minus class="ico-sm" aria-hidden="true" />{:else}<Check class="ico-sm" aria-hidden="true" />{/if}<span>{l.text}{#if l.against}<span class="sr-only"> (indice contraire)</span>{/if}</span></li>
          {/each}
        </ul>
      </ConfigSection>
    {/if}

    {#if det.reasons.length > 0 || req}
      <DetailsFold title="Détails" aside="Requête et réponse">
        {#if det.reasons.length > 0}
          <ConfigRow label="Calcul">
            <ul class="dreasons select-text">
              {#each det.reasons as reason, i (i)}<li>{reason}</li>{/each}
            </ul>
          </ConfigRow>
        {/if}
        {#if req}
          <ConfigRow label="Requête" value={req.statusLabel} muted={req.state === "disabled" || req.state === "no-title" || req.state === "idle"} />
          {#if req.sent}<ConfigRow label="Envoyé" value={req.sent} />{/if}
          {#if req.answer}<ConfigRow label="Réponse" value={req.answer} />{/if}
        {/if}
      </DetailsFold>
    {/if}
  {:else}
    <EmptyState title="Analyse en cours…" busy delay={200} />
  {/if}
{:else if multi}
  {#if multiMix}
    {#if asked}{@render suggestions(asked)}{/if}
    <ConfigSection title={works.length > 1 ? "Œuvres" : "Œuvre"} flush>
      <ConfigRow label="Sources" value={multiMix} />
      {#if sharedTitle}<ConfigRow label="Fiche" value={sharedTitle} />{:else if works.length > 1}<ConfigRow label="Titres lus" value={String(works.length)} />{/if}
      <div class="dact dact--tools">
        {#if !asked}{@render chooseButton(sharedTitle ? "Vérifier ou changer…" : chooseLabel(editable.length))}{/if}
        {@render retryButton()}
        {@render settingsButton()}
      </div>
    </ConfigSection>
  {:else}
    <EmptyState title="Aucune détection disponible" description="Les fichiers sélectionnés ne sont pas encore analysés." />
  {/if}
{:else if ghost}
  <!-- Même structure que pour un fichier, tout désactivé. -->
  <ConfigSection title="Œuvre" aside="—" flush>
    <div class="dact"><Button disabled>{chooseLabel(1)}</Button></div>
  </ConfigSection>
{/if}

<style>
  /* Œuvre (maquette L2-02) : affiche 64 × 96 à gauche, identité à droite (titre 14 px sur deux lignes). */
  .dwork { display: flex; gap: var(--sp-6); padding: var(--sp-3) var(--sp-6); min-width: 0; }
  .dwork-text { display: flex; flex-direction: column; min-width: 0; font-size: var(--fs-xs); line-height: 1.42; }
  .dwork-title {
    margin-bottom: var(--sp-2); font-size: var(--fs-body-lg); font-weight: 600; line-height: 1.43; color: var(--color-text); overflow-wrap: anywhere;
    display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  .dwork-meta { color: var(--color-subtext); }
  .dwork-ep { color: var(--color-text); }
  .dwork-text :global(.btn.dlink) { align-self: flex-start; height: auto; min-height: 0; padding: 0; font-size: inherit; font-weight: 400; color: var(--color-accent); }
  .dwork-text :global(.btn.dlink:hover) { background: transparent; text-decoration: underline; }
  .dact--tools :global(.btn-ghost) { color: var(--color-subtext); }
  .dticks--against { color: var(--color-subtext); }
  :global(.dselect) { width: 100%; min-width: 0; }
  /* La ligne du sélecteur se centre sur lui. */
  :global(.irow:has(.dselect)) { align-items: center; padding-block: var(--sp-2); }
  /* Raisons (maquette) : une coche par raison, 22 px par ligne. */
  .dticks { margin: 0; padding: 0 var(--sp-6); list-style: none; display: flex; flex-direction: column; gap: var(--sp-3); font-size: var(--fs-sm); line-height: 1.42; color: var(--color-text); }
  .dticks li { display: flex; gap: var(--sp-4); align-items: flex-start; overflow-wrap: anywhere; }
  .dticks :global(svg) { flex: none; margin-top: var(--sp-1); color: var(--color-subtext); }
  .dreasons { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .dreasons li { overflow-wrap: anywhere; }
  .dact { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); padding: var(--sp-3) var(--sp-6); }
</style>
