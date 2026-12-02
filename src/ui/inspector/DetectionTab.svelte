<!--
  DetectionTab — onglet « Détection » de l'inspecteur (déplacé depuis Infos).
  Mono (maquette L2-02), de haut en bas : « Œuvre » (affiche 64 × 96, titre, « Série · 2024 · VO japonaise · 1 saison »,
  « S01E22 · épisode 22 sur 24 », « Ouvrir la fiche TMDB »), puis Type d'œuvre (sélecteur), État, Sources, ID TMDB ;
  « Raisons » (coches) ; « Identifier par ID TMDB » ; « Détails de la détection » replié (requête envoyée / réponse).
  Gardés en plus de la maquette, en petits boutons sous l'état : Actualiser / Détecter ce fichier, Ouvrir les paramètres,
  Chercher sur TMDB, Revenir à la détection.
  Fiche incertaine (maquette L2-03 : confiance « proche » ou « ambiguë ») : bandeau « Fiche TMDB à confirmer », œuvre
  candidate retenue par la détection, puis « Confirmer « titre » » (associe cette fiche, comme l'identification par ID),
  « Identifier par ID TMDB… » et « Ignorer » (masque le bandeau pour ce fichier). La liste de plusieurs candidates de la
  maquette n'est pas reproduite : la détection ne transmet que la meilleure fiche.
  « Identifier par ID TMDB » : saisie d'un identifiant (ou d'un lien themoviedb.org) + Série / Film, puis « Rechercher » :
  la fiche s'affiche (affiche, titre, année, résumé) et l'œuvre n'est rangée sur les fichiers modifiables qu'après
  « Confirmer » (« Annuler » abandonne ; rien n'est modifié avant). Sans recherche par titre ; fonctionne même détection
  automatique désactivée.
  Aucune œuvre reconnue (mono) : « Chercher sur TMDB » ouvre la recherche themoviedb.org pré-remplie (titre extrait + année).
  Œuvre reconnue (mono) : la même fiche (affiche, titre, infos, résumé) s'affiche en lecture seule sous le bloc,
  chargée via l'ID TMDB (silencieux si indisponible ; aucune action).
  Multi : résumé des sources + Actualiser (N) / Détecter (N) + identification par ID pour toute la sélection.
  Fichier pas encore analysé (mono) : message d'attente. Aucune cible : fantôme (prop `ghost`).
  Toute la logique est dans #lib/inspector/detectionView / detectionActions (pures, testées).
-->
<script lang="ts" module>
  import type { TmdbPreview } from "#lib/stores/files/remoteKind";
  /** Fiches déjà lues (clé « type:id ») : évite de réinterroger TMDB à chaque changement de sélection. */
  const workPreviewCache = new Map<string, TmdbPreview>();
</script>

<script lang="ts">
  import { detectConfirm } from "#lib/stores/app/detectConfirm.svelte";
  import { Check, Hash, RefreshCw, Search, Settings, TriangleAlert, Undo2 } from "@lucide/svelte";
  import { Button, EmptyState, Field, Segmented, Select } from "#components/base";
  import WorkPoster from "#components/WorkPoster.svelte";
  import { voAdjective } from "#lib/inspector/inspectorSummary";
  import { isProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { overridesFromProfileKey, profileSelectOptions } from "#lib/inspector/profileOverrides";
  import ConfigSection from "./ConfigSection.svelte";
  import ColsGrid from "./ColsGrid.svelte";
  import ConfigRow from "./ConfigRow.svelte";
  import TmdbWorkCard from "./TmdbWorkCard.svelte";
  import DetailsFold from "./DetailsFold.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";
  import {
    DETECTION_DISABLED_KEPT_TEXT, DETECTION_DISABLED_TEXT, DETECTION_OVERRIDE_TEXT, DETECTION_UNREACHABLE_TEXT,
    detectionMixSummary, detectionView, detectLabel, refreshLabel, refreshableFiles, requestView, tmdbSearchQuery, tmdbSearchUrl,
  } from "#lib/inspector/detectionView";
  import { confirmIdentification, detectNow, openTmdbPage, previewById, refreshMetadata, revertDetection } from "#lib/inspector/detectionActions";
  import { TMDB_ID_INVALID_TEXT, TMDB_ID_PLACEHOLDER, parseTmdbIdInput } from "#lib/inspector/tmdbIdInput";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { detectProfileKey } from "#lib/stores/encoding/contentProfiles";
  import { tick } from "svelte";

  // Confirmation avant d'interroger TMDB depuis l'inspecteur (« Ne plus demander » : Paramètres › Détection).
  async function confirmDetect(paths: string[]) {
    if (await detectConfirm.ask("detect", paths.length)) void detectNow(paths);
  }
  async function confirmRefresh(paths: string[]) {
    if (await detectConfirm.ask("refresh", paths.length)) void refreshMetadata(paths);
  }
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import type { AppFile, RemoteMediaType } from "#lib/stores/types";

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
  let singleRefreshing = $derived(singleFile ? encoder.isKindRefreshing(singleFile.path) : false);
  let singleEditable = $derived(singleFile !== null && !encoder.encoding && encoder.canSetContentKind(singleFile));

  // Sélection multiple : fichiers analysés visés, et ceux dont la recherche peut être relancée.
  let multiFiles = $derived<AppFile[]>(
    multi ? files.filter((f) => f.status !== "pending" && f.status !== "analysing") : [],
  );
  let multiMix = $derived(detectionMixSummary(multiFiles, detectionSettings.active));
  let multiRefreshable = $derived(encoder.encoding ? [] : refreshableFiles(multiFiles, encoder.canSetContentKind));
  let multiRefreshing = $derived(multiRefreshable.some((f) => encoder.isKindRefreshing(f.path)));


  // Verdict (type · source · confiance) : résumé discret à droite du titre de la section.
  let verdict = $derived(det
    ? [det.typeLabel, det.sourceLabel, det.confidenceLabel ? (det.ambiguousNote ?? det.confidenceLabel) : null].filter(Boolean).join(" · ")
    : "");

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

  // ── Identifier par ID TMDB (recherche → aperçu → confirmation) ──
  const ID_TYPES = [{ id: "tv", label: "Série" }, { id: "movie", label: "Film" }] as const;
  let idInput = $state("");
  // Type proposé : celui de la fiche déjà associée, sinon celui détecté (film / série) ; un choix explicite l'emporte
  // jusqu'au changement de sélection.
  let idTypeChoice = $state<RemoteMediaType | null>(null);
  let idSuggestedType = $derived.by<RemoteMediaType>(() => {
    const f = files[0];
    if (!f) return "tv";
    if (f.remote_kind?.media_type === "movie" || f.remote_kind?.media_type === "tv") return f.remote_kind.media_type;
    const k = detectProfileKey(f);
    return k === "movie" || k === "animation_movie" ? "movie" : "tv";
  });
  let idType = $derived<RemoteMediaType>(idTypeChoice ?? idSuggestedType);
  $effect(() => { void inspector.targets.join("|"); idTypeChoice = null; });
  let idBusy = $state(false);
  let idPreview = $state<TmdbPreview | null>(null);
  let idResult = $state<{ ok: boolean; message: string } | null>(null);
  let idParsed = $derived(parseTmdbIdInput(idInput));
  // Un lien themoviedb.org impose le type (/tv/ ou /movie/) ; un nombre seul laisse le choix (type du fichier par défaut).
  let idEffectiveType = $derived<RemoteMediaType>(idParsed?.mediaType ?? idType);

  /** Toute modification de la saisie ou du type invalide l'aperçu affiché (on ne confirme jamais une autre fiche). */
  function resetId() {
    idPreview = null;
    idResult = null;
  }

  /** Étape 1 : va chercher la fiche et l'affiche ; aucun fichier n'est modifié. */
  async function lookup() {
    const p = idParsed;
    if (!p || idBusy) return;
    idBusy = true;
    resetId();
    try {
      const r = await previewById(p.id, idEffectiveType);
      if (r.ok) idPreview = r.preview;
      else idResult = { ok: false, message: r.message };
    } finally {
      idBusy = false;
    }
  }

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
  /** Fiche incertaine (proche ou ambiguë) : bandeau « à confirmer » (maquette L2-03), sauf si l'utilisateur l'ignore. */
  let ignoredFor = $state<string | null>(null);
  const toConfirm = $derived(
    !!singleFile && !!det?.work && !det.disabled && !det.overridden
      && (singleFile.remote_kind?.confidence === "close" || singleFile.remote_kind?.confidence === "ambiguous")
      && ignoredFor !== singleFile.path,
  );
  let idFieldOpen = $state(false);
  async function showIdForm() {
    idFieldOpen = true;
    await tick();
    document.querySelector<HTMLInputElement>('[aria-label="Identifiant TMDB ou lien de la fiche"]')?.focus();
  }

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

  /** Étape 2 : l'utilisateur a confirmé la fiche affichée → rangée sur les fichiers ciblés. */
  function confirmId(paths: string[]) {
    const pv = idPreview;
    if (!pv) return;
    const r = confirmIdentification(paths, pv);
    idResult = r;
    if (r.ok) {
      idPreview = null;
      idInput = "";
    }
  }
</script>

{#snippet idForm(paths: string[], editable: boolean)}
  {@const pv = idPreview}
  <ConfigSection title="Identifier par ID TMDB" flush>
    <!-- Maquette L2-02 : champ et « Appliquer » (affiche la fiche, à confirmer avant toute modification). Le choix
         Série / Film n'apparaît que pour un identifiant seul (un lien porte déjà le type). -->
    <div class="dact dact--id">
      <Field
        class="min-w-0 flex-1 basis-36"
        placeholder={TMDB_ID_PLACEHOLDER}
        aria-label="Identifiant TMDB ou lien de la fiche"
        autocomplete="off"
        spellcheck={false}
        bind:value={idInput}
        invalid={idInput.trim() !== "" && !idParsed}
        disabled={!editable}
        oninput={resetId}
        onkeydown={(e: KeyboardEvent) => { if (e.key === "Enter") void lookup(); }}
      />
      <Button
        variant="secondary"
        disabled={!editable || !idParsed || idBusy || !detectionSettings.hasKey}
        title={!detectionSettings.hasKey
          ? "Il faut une clé API TMDB (Paramètres › Détection)"
          : !editable
            ? "Indisponible : fichier en file, en cours d'encodage ou terminé"
            : "Afficher la fiche TMDB avant de l'associer (rien n'est modifié)"}
        onclick={() => void lookup()}
      >
        {idBusy ? "Recherche…" : "Appliquer"}
      </Button>
    </div>
    {#if idParsed && idParsed.mediaType == null}
      <div class="dact">
        <span class="dlabel">Type</span>
        <Segmented
          compact
          label="Type d'œuvre"
          options={ID_TYPES}
          value={idEffectiveType}
          onchange={(t) => { idTypeChoice = t; resetId(); }}
          disabled={!editable}
        />
      </div>
    {/if}
    {#if idInput.trim() !== "" && !idParsed}
      <ConfigRow label="Saisie" value={TMDB_ID_INVALID_TEXT} muted />
    {/if}
    {#if pv}
      <TmdbWorkCard preview={pv} label="Fiche TMDB à confirmer" />
      <div class="dact">
        <Button size="sm" variant="primary" onclick={() => confirmId(paths)}>
          Confirmer · {paths.length} fichier{paths.length > 1 ? "s" : ""}
        </Button>
        <Button size="sm" variant="ghost" onclick={resetId}>Annuler</Button>
      </div>
    {/if}
    {#if idResult}
      <ConfigRow label={idResult.ok ? "Identifié" : "Erreur"} value={idResult.message} />
    {/if}
  </ConfigSection>
{/snippet}

{#if single}
  {#if singleFile && det}
    {@const sf = singleFile}
    {@const work = det.work}
    {#snippet workCard(selected: boolean)}
      <div class="dwork" class:dwork--sel={selected}>
        <WorkPoster title={work?.title ?? sf.output_name} files={[sf]} size="lg" />
        <div class="dwork-text">
          <span class="dwork-title select-text">{work?.title}</span>
          {#if idMeta}<span class="dwork-meta">{idMeta}</span>{/if}
          {#if toConfirm && det.confidenceLabel}<span class="dwork-ep dwork-ep--strong">Correspondance {det.confidenceLabel.toLowerCase()}</span>
          {:else if epLine}<span class="dwork-ep">{epLine}</span>{/if}
          {#if work?.url}
            {@const url = work.url}
            <Button variant="ghost" size="sm" class="dlink" title={url} onclick={() => void openTmdbPage(url)}>{toConfirm ? "Fiche TMDB" : "Ouvrir la fiche TMDB"}</Button>
          {/if}
        </div>
      </div>
    {/snippet}
    {#snippet details()}
      {#if (toConfirm && det.reasons.length > 0) || req}
        <DetailsFold title="Détails de la détection" aside="Requête · Réponse">
          {#if toConfirm && det.reasons.length > 0}
            <ConfigRow label="Raisons">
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
    {/snippet}

    {#if toConfirm}
      <!-- Maquette L2-03 : fiche incertaine, à confirmer avant l'encodage. -->
      <div class="dbanner" role="status">
        <TriangleAlert class="ico dbanner-ico" aria-hidden="true" />
        <div class="dbanner-text">
          <span class="dbanner-title">Fiche TMDB à confirmer</span>
          <span class="dbanner-sub">{det.ambiguousNote ?? "La fiche trouvée n'est pas certaine."} Vérifiez-la avant d'encoder.</span>
        </div>
      </div>
      <ConfigSection title="Œuvre candidate" flush>
        {#snippet actions()}{det.confidenceLabel ?? ""}{/snippet}
        <div class="dcands">{@render workCard(true)}</div>
      </ConfigSection>
      <div class="dconfirm">
        <Button variant="primary" disabled={!singleEditable || !workPreview}
          title={!workPreview ? "Fiche TMDB indisponible (clé API ou réseau)" : !singleEditable ? "Indisponible : fichier en file, en cours d'encodage ou terminé" : "Associer cette fiche au fichier"}
          onclick={() => { if (workPreview) idResult = confirmIdentification([sf.path], workPreview); }}>
          Confirmer « {work?.title} »
        </Button>
        <div class="dact dact--flat">
          <Button variant="ghost" disabled={!singleEditable} onclick={() => void showIdForm()}><Hash class="ico" aria-hidden="true" />Identifier par ID TMDB…</Button>
          <Button variant="ghost" onclick={() => (ignoredFor = sf.path)}>Ignorer</Button>
        </div>
        {#if idResult}<p class="dnote">{idResult.message}</p>{/if}
      </div>
      {#if idFieldOpen}{@render idForm([sf.path], singleEditable)}{/if}
      {@render details()}
    {:else}
      <ConfigSection title="Œuvre" flush>
        {#snippet actions()}{work ? "Fiche TMDB de l'œuvre reconnue" : ""}{/snippet}
        {#if work}
          {@render workCard(false)}
        {:else}
          <ConfigRow label="Œuvre" value="Aucune œuvre reconnue" muted />
        {/if}
      </ConfigSection>

      <ConfigSection flush>
        <ConfigRow label="Type d'œuvre">
          <Select class="dselect" aria-label="Type d'œuvre" value={kindValue} disabled={!singleEditable} onchange={onKind}
            title={singleEditable ? undefined : "Indisponible : fichier en file, en cours d'encodage ou terminé"}
            options={[{ value: AUTO, label: `Auto (${autoLabel})` }, ...profileSelectOptions()]} />
        </ConfigRow>
        <ConfigRow label="État" value={[work ? "Reconnue" : "Non reconnue", det.confidenceLabel ? `confiance ${det.confidenceLabel.toLowerCase()}` : ""].filter(Boolean).join(" · ")} />
        {#if det.disabled}
          <ConfigRow label="" value={work ? DETECTION_DISABLED_KEPT_TEXT : DETECTION_DISABLED_TEXT} muted />
        {:else if det.unreachable}
          <ConfigRow label="" value={DETECTION_UNREACHABLE_TEXT} />
        {/if}
        {#if det.overridden}<ConfigRow label="" value={DETECTION_OVERRIDE_TEXT} />{/if}
        <ConfigRow label="Sources" value={det.sourceLabel} />
        {#if work?.id}<ConfigRow label="ID TMDB" value={String(work.id)} />{/if}
        <!-- Gardés (absents de la maquette) : actions de détection, en boutons discrets. -->
        <div class="dact dact--tools">
          {#if det.disabled}
            <Button size="sm" variant="ghost" disabled={!singleEditable || singleRefreshing || !detectionSettings.hasKey}
              title={!detectionSettings.hasKey ? "Il faut une clé API TMDB (Paramètres › Détection)" : singleEditable ? "Interroger TMDB pour ce fichier seulement, même si la détection automatique est désactivée" : "Indisponible : fichier en file, en cours d'encodage ou terminé"}
              onclick={() => void confirmDetect([sf.path])}>
              <RefreshCw class="ico-sm" aria-hidden="true" />{singleRefreshing ? "Détection…" : detectLabel(1)}
            </Button>
            <Button size="sm" variant="ghost" onclick={() => void windows.open({ id: "settings-detection" })}><Settings class="ico-sm" aria-hidden="true" />Ouvrir les paramètres</Button>
          {:else}
            <Button size="sm" variant="ghost" disabled={!singleEditable || singleRefreshing}
              title={singleEditable ? "Relancer la recherche sur TMDB (ignore le cache)" : "Indisponible : fichier en file, en cours d'encodage ou terminé"}
              onclick={() => void confirmRefresh([sf.path])}>
              <RefreshCw class="ico-sm" aria-hidden="true" />{singleRefreshing ? "Actualisation…" : refreshLabel(1)}
            </Button>
          {/if}
          {#if !work}
            {@const searchUrl = tmdbSearchUrl(sf, idSuggestedType)}
            <Button size="sm" variant="ghost" title="Rechercher « {tmdbSearchQuery(sf)} » sur themoviedb.org" onclick={() => void openTmdbPage(searchUrl)}>
              <Search class="ico-sm" aria-hidden="true" />Chercher sur TMDB
            </Button>
          {/if}
          {#if det.overridden}
            <Button size="sm" variant="ghost" disabled={!singleEditable} title="Retirer la correction manuelle du type" onclick={() => revertDetection([sf.path])}>
              <Undo2 class="ico-sm" aria-hidden="true" />Revenir à la détection
            </Button>
          {/if}
        </div>
      </ConfigSection>

      {#if det.reasons.length > 0}
        <ConfigSection title="Raisons" flush>
          <ul class="dticks select-text">
            {#each det.reasons as reason, i (i)}<li><Check class="ico-sm" aria-hidden="true" /><span>{reason}</span></li>{/each}
          </ul>
        </ConfigSection>
      {/if}
      {@render idForm([sf.path], singleEditable)}
      {@render details()}
    {/if}
  {:else}
    <EmptyState title="Analyse en cours…" busy delay={200} />
  {/if}
{:else if multi}
  {#if multiMix}
    <ColsGrid from="lg">
    <ConfigSection title="Œuvres" flush>
      <ConfigRow label="Sources" value={multiMix} />
      <div class="dact">
        {#if detectionSettings.active}
          <Button
            size="sm"
            variant="secondary"
            disabled={multiRefreshable.length === 0 || multiRefreshing}
            title={multiRefreshable.length === 0 ? "Aucun fichier actualisable (en file, en cours d'encodage ou terminé)" : "Relancer la recherche sur TMDB (ignore le cache)"}
            onclick={() => void confirmRefresh(multiRefreshable.map((f) => f.path))}
          >
            <RefreshCw class="ico" /> {multiRefreshing ? "Actualisation…" : refreshLabel(multiRefreshable.length)}
          </Button>
        {:else}
          <Button
            size="sm"
            variant="secondary"
            disabled={multiRefreshable.length === 0 || multiRefreshing || !detectionSettings.hasKey}
            title={!detectionSettings.hasKey
              ? "Il faut une clé API TMDB (Paramètres › Détection)"
              : multiRefreshable.length === 0
                ? "Aucun fichier détectable (en file, en cours d'encodage ou terminé)"
                : "Interroger TMDB pour la sélection seulement, même si la détection automatique est désactivée"}
            onclick={() => void confirmDetect(multiRefreshable.map((f) => f.path))}
          >
            <RefreshCw class="ico" /> {multiRefreshing ? "Détection…" : detectLabel(multiRefreshable.length)}
          </Button>
          <Button size="sm" variant="secondary" onclick={() => void windows.open({ id: "settings-detection" })}>
            Ouvrir les paramètres
          </Button>
        {/if}
      </div>
    </ConfigSection>
    {@render idForm(multiRefreshable.map((f) => f.path), multiRefreshable.length > 0)}
    </ColsGrid>
  {:else}
    <EmptyState title="Aucune détection disponible" description="Les fichiers sélectionnés ne sont pas encore analysés." />
  {/if}
{:else if ghost}
  <!-- Même structure que le mono : verdict · actions, puis « Identifier par ID TMDB » (tout désactivé). -->
  <ColsGrid from="lg">
  <ConfigSection title="Œuvre" aside="—" flush>
    <div class="dact">
      <Button size="sm" variant="secondary" disabled><RefreshCw class="ico" /> {refreshLabel(1)}</Button>
    </div>
  </ConfigSection>
  {@render idForm([], false)}
  </ColsGrid>
{/if}

<style>
  /* Œuvre (maquette L2-02) : affiche 64 × 96 à gauche, identité à droite (titre 14 px sur deux lignes). */
  .dwork { display: flex; gap: var(--sp-6); padding: var(--sp-3) var(--sp-6) 0; min-width: 0; }
  .dwork-text { display: flex; flex-direction: column; min-width: 0; font-size: var(--fs-xs); line-height: 1.42; }
  .dwork-title {
    margin-bottom: var(--sp-2); font-size: var(--fs-body-lg); font-weight: 600; line-height: 1.43; color: var(--color-text); overflow-wrap: anywhere;
    display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  }
  .dwork-meta { color: var(--color-subtext); }
  .dwork-ep { color: var(--color-text); }
  .dwork-ep--strong { font-weight: 600; }
  .dwork-text :global(.btn.dlink) { align-self: flex-start; height: auto; min-height: 0; padding: 0; font-size: inherit; font-weight: 400; color: var(--color-accent); }
  .dwork-text :global(.btn.dlink:hover) { background: transparent; text-decoration: underline; }
  /* Candidate retenue (maquette L2-03) : carte sur la couche des groupes, liseré gauche d'accent. */
  .dcands { padding: var(--sp-3) var(--sp-4) 0; }
  .dcands .dwork { padding: var(--sp-4) var(--sp-4); border-radius: var(--r-ctl); }
  .dwork--sel { background: var(--color-layer-2); box-shadow: var(--sh-row-bar-strong); }
  .dbanner {
    display: flex; gap: var(--sp-5); margin: var(--sp-6) var(--sp-6) 0; padding: var(--sp-5) var(--sp-5);
    border-radius: var(--r-ctl); background: var(--tint-warning);
  }
  .dbanner :global(.dbanner-ico) { flex: none; margin-top: var(--sp-1); color: var(--color-warning); }
  .dbanner-text { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .dbanner-title { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .dbanner-sub { font-size: var(--fs-xs); color: var(--color-subtext); }
  .dconfirm { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-3); padding: var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .dact--flat { padding: 0; gap: var(--sp-6); }
  .dact--flat :global(.btn) { color: var(--color-subtext); }
  .dnote { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .dact--tools { padding: var(--sp-3) var(--sp-5) 0; gap: var(--sp-1); }
  .dact--tools :global(.btn) { color: var(--color-subtext); }
  .dact--id { padding: var(--sp-2) var(--sp-6) 0; gap: var(--sp-4); }
  .dlabel { flex: 0 0 auto; font-size: var(--fs-xs); color: var(--color-subtext); }
  :global(.dselect) { width: 100%; min-width: 0; }
  /* La ligne du sélecteur se centre sur lui. */
  :global(.irow:has(.dselect)) { align-items: center; padding-block: var(--sp-2); }
  /* Raisons (maquette) : une coche par raison, 22 px par ligne. */
  .dticks { margin: 0; padding: 0 var(--sp-6); list-style: none; display: flex; flex-direction: column; gap: var(--sp-3); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-text); }
  .dticks li { display: flex; gap: var(--sp-4); align-items: flex-start; overflow-wrap: anywhere; }
  .dticks :global(svg) { flex: none; margin-top: var(--sp-1); color: var(--color-subtext); }
  .dreasons { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .dreasons li { overflow-wrap: anywhere; }
  .dact { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); padding: var(--sp-3) var(--sp-6); }
</style>
