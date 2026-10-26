<!--
  DetectionTab — onglet « Détection » de l'inspecteur (déplacé depuis Infos).
  Mono : type retenu, source, confiance, œuvre reconnue + lien TMDB, raisons, requête (envoyé / réponse),
  Actualiser / Détecter maintenant / Revenir à la détection ; grisé si la détection distante est désactivée.
  « Identifier par ID TMDB » : saisie d'un identifiant (ou d'un lien themoviedb.org) + Série / Film, puis « Rechercher » :
  la fiche s'affiche (affiche, titre, année, résumé) et l'œuvre n'est rangée sur les fichiers modifiables qu'après
  « Confirmer » (« Annuler » abandonne ; rien n'est modifié avant). Sans recherche par titre ; fonctionne même détection
  automatique désactivée.
  Multi : résumé des sources + Actualiser (N) / Détecter (N) + identification par ID pour toute la sélection.
  Fichier pas encore analysé (mono) : message d'attente. Aucune cible : fantôme (prop `ghost`).
  Toute la logique est dans #lib/inspector/detectionView / detectionActions (pures, testées).
-->
<script lang="ts">
  import { ExternalLink, Film, RefreshCw, Tv, Undo2 } from "@lucide/svelte";
  import { Button, EmptyState, Field, Segmented } from "#components/base";
  import ConfigSection from "./ConfigSection.svelte";
  import ConfigRow from "./ConfigRow.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";
  import {
    DETECTION_DISABLED_TEXT, DETECTION_OVERRIDE_TEXT, DETECTION_UNREACHABLE_TEXT,
    detectionMixSummary, detectionView, detectLabel, refreshLabel, refreshableFiles, requestView,
  } from "#lib/inspector/detectionView";
  import { confirmIdentification, detectNow, openTmdbPage, previewById, refreshMetadata, revertDetection } from "#lib/inspector/detectionActions";
  import { TMDB_ID_INVALID_TEXT, TMDB_ID_PLACEHOLDER, parseTmdbIdInput } from "#lib/inspector/tmdbIdInput";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import type { AppFile, RemoteMediaType } from "#lib/stores/types";
  import type { TmdbPreview } from "#lib/stores/files/remoteKind";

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


  // ── Identifier par ID TMDB (recherche → aperçu → confirmation) ──
  const ID_TYPES = [{ id: "tv", label: "Série" }, { id: "movie", label: "Film" }] as const;
  let idInput = $state("");
  let idType = $state<RemoteMediaType>("tv");
  let idBusy = $state(false);
  let idPreview = $state<TmdbPreview | null>(null);
  let posterFailed = $state(false);
  let idResult = $state<{ ok: boolean; message: string } | null>(null);
  let idParsed = $derived(parseTmdbIdInput(idInput));
  // Un lien themoviedb.org impose le type (/tv/ ou /movie/) ; un nombre seul laisse le choix (Série par défaut).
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
    posterFailed = false;
    try {
      const r = await previewById(p.id, idEffectiveType);
      if (r.ok) idPreview = r.preview;
      else idResult = { ok: false, message: r.message };
    } finally {
      idBusy = false;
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
    <div class="dact">
      <Field
        size="sm"
        mono
        class="min-w-0 flex-1"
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
      <Segmented
        compact
        label="Type d'œuvre"
        options={ID_TYPES}
        value={idEffectiveType}
        onchange={(t) => { idType = t; resetId(); }}
        disabled={!editable || idParsed?.mediaType != null}
      />
      <Button
        size="sm"
        variant="secondary"
        disabled={!editable || !idParsed || idBusy || !detectionSettings.hasKey}
        title={!detectionSettings.hasKey
          ? "Il faut une clé API TMDB (Paramètres › Détection)"
          : !editable
            ? "Indisponible : fichier en file, en cours d'encodage ou terminé"
            : "Afficher la fiche TMDB avant de l'associer (rien n'est modifié)"}
        onclick={() => void lookup()}
      >
        {idBusy ? "Recherche…" : "Rechercher"}
      </Button>
    </div>
    {#if idInput.trim() !== "" && !idParsed}
      <ConfigRow label="Saisie" value={TMDB_ID_INVALID_TEXT} muted />
    {/if}
    {#if pv}
      <div class="idprev" role="group" aria-label="Fiche TMDB à confirmer">
        {#if pv.poster_url && !posterFailed}
          <img
            class="idposter"
            src={pv.poster_url}
            alt={`Affiche : ${pv.remote.title}`}
            width="62"
            height="93"
            referrerpolicy="no-referrer"
            onerror={() => (posterFailed = true)}
          />
        {:else}
          <div class="idposter idposter--none" aria-hidden="true">
            {#if pv.remote.media_type === "movie"}<Film class="w-5 h-5" />{:else}<Tv class="w-5 h-5" />{/if}
          </div>
        {/if}
        <div class="idinfo">
          <div class="idtitle select-text">{pv.remote.title}{pv.remote.year ? ` (${pv.remote.year})` : ""}</div>
          <div class="idmeta">
            {pv.remote.media_type === "movie" ? "Film" : "Série"} · TMDB #{pv.remote.provider_id}{#if pv.seasons}
              · {pv.seasons} saison{pv.seasons > 1 ? "s" : ""}{/if}{#if pv.episodes}
              · {pv.episodes} épisode{pv.episodes > 1 ? "s" : ""}{/if}
          </div>
          {#if pv.original_title && pv.original_title !== pv.remote.title}
            <div class="idmeta select-text">Titre original : {pv.original_title}</div>
          {/if}
          {#if pv.overview}<p class="idover select-text" title={pv.overview}>{pv.overview}</p>{/if}
        </div>
      </div>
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
    <ConfigSection title="Détection" flush>
      <div class="det" class:det--off={det.disabled}>
        <ConfigRow label="Type" value={det.typeLabel} />
        <ConfigRow label="Source" value={det.sourceLabel} />
        {#if det.confidenceLabel}
          <ConfigRow label="Confiance" value={det.ambiguousNote ?? det.confidenceLabel} />
        {/if}
        {#if det.work}
          <ConfigRow label="Œuvre">
            <span class="min-w-0 break-words text-text text-body select-text">
              {det.work.title}{det.work.year ? ` (${det.work.year})` : ""} · {det.work.kindLabel}{det.work.id && !det.work.url ? ` · TMDB #${det.work.id}` : ""}
            </span>
          </ConfigRow>
          {#if det.work.url}
            {@const url = det.work.url}
            <ConfigRow label="Lien">
              <span class="inline-flex items-center gap-2 min-w-0">
                <Button variant="ghost" size="sm" title={url} onclick={() => void openTmdbPage(url)}>
                  <ExternalLink class="w-3 h-3" /> Ouvrir sur TMDB
                </Button>
                {#if det.work.id}
                  <span class="text-subtext text-body font-mono select-text" title="Identifiant TMDB">#{det.work.id}</span>
                {/if}
              </span>
            </ConfigRow>
          {/if}
        {/if}
        {#if det.reasons.length > 0}
          <ConfigRow label="Raisons">
            <ul class="dreasons select-text">
              {#each det.reasons as reason, i (i)}<li>{reason}</li>{/each}
            </ul>
          </ConfigRow>
        {/if}
      </div>
      {#if req}
        <ConfigRow label="Requête" value={req.statusLabel} muted={req.state === "disabled" || req.state === "no-title" || req.state === "idle"} />
        {#if req.sent}<ConfigRow label="Envoyé" value={req.sent} />{/if}
        {#if req.answer}<ConfigRow label="Réponse" value={req.answer} />{/if}
      {/if}
      {#if det.disabled}
        <ConfigRow label="État" value={DETECTION_DISABLED_TEXT} muted />
      {:else if det.unreachable}
        <ConfigRow label="État" value={DETECTION_UNREACHABLE_TEXT} />
      {/if}
      {#if det.overridden}
        <ConfigRow label="État" value={DETECTION_OVERRIDE_TEXT} />
      {/if}
      <div class="dact">
        {#if det.disabled}
          <Button
            size="sm"
            variant="secondary"
            disabled={!singleEditable || singleRefreshing || !detectionSettings.hasKey}
            title={!detectionSettings.hasKey
              ? "Il faut une clé API TMDB (Paramètres › Détection)"
              : singleEditable
                ? "Interroger TMDB pour ce fichier seulement, même si la détection automatique est désactivée"
                : "Indisponible : fichier en file, en cours d'encodage ou terminé"}
            onclick={() => void detectNow([sf.path])}
          >
            <RefreshCw class="w-3 h-3" /> {singleRefreshing ? "Détection…" : detectLabel(1)}
          </Button>
          <Button size="sm" variant="secondary" onclick={() => void windows.open({ id: "settings-detection" })}>
            Ouvrir les paramètres
          </Button>
        {:else}
          <Button
            size="sm"
            variant="secondary"
            disabled={!singleEditable || singleRefreshing}
            title={singleEditable ? "Relancer la recherche sur TMDB (ignore le cache)" : "Indisponible : fichier en file, en cours d'encodage ou terminé"}
            onclick={() => void refreshMetadata([sf.path])}
          >
            <RefreshCw class="w-3 h-3" /> {singleRefreshing ? "Actualisation…" : refreshLabel(1)}
          </Button>
        {/if}
        {#if det.overridden}
          <Button
            size="sm"
            variant="secondary"
            disabled={!singleEditable}
            title="Retirer la correction manuelle du type"
            onclick={() => revertDetection([sf.path])}
          >
            <Undo2 class="w-3 h-3" /> Revenir à la détection
          </Button>
        {/if}
      </div>
    </ConfigSection>
    {@render idForm([sf.path], singleEditable)}
  {:else}
    <EmptyState title="Analyse en cours…" busy delay={200} />
  {/if}
{:else if multi}
  {#if multiMix}
    <ConfigSection title="Détection" flush>
      <ConfigRow label="Sources" value={multiMix} />
      <div class="dact">
        {#if detectionSettings.active}
          <Button
            size="sm"
            variant="secondary"
            disabled={multiRefreshable.length === 0 || multiRefreshing}
            title={multiRefreshable.length === 0 ? "Aucun fichier actualisable (en file, en cours d'encodage ou terminé)" : "Relancer la recherche sur TMDB (ignore le cache)"}
            onclick={() => void refreshMetadata(multiRefreshable.map((f) => f.path))}
          >
            <RefreshCw class="w-3 h-3" /> {multiRefreshing ? "Actualisation…" : refreshLabel(multiRefreshable.length)}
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
            onclick={() => void detectNow(multiRefreshable.map((f) => f.path))}
          >
            <RefreshCw class="w-3 h-3" /> {multiRefreshing ? "Détection…" : detectLabel(multiRefreshable.length)}
          </Button>
          <Button size="sm" variant="secondary" onclick={() => void windows.open({ id: "settings-detection" })}>
            Ouvrir les paramètres
          </Button>
        {/if}
      </div>
    </ConfigSection>
    {@render idForm(multiRefreshable.map((f) => f.path), multiRefreshable.length > 0)}
  {:else}
    <EmptyState title="Aucune détection disponible" description="Les fichiers sélectionnés ne sont pas encore analysés." />
  {/if}
{:else if ghost}
  <div class="flex flex-col">
    <ConfigSection title="Détection" flush>
      <ConfigRow label="Type" value="—" muted />
      <ConfigRow label="Source" value="—" muted />
      <ConfigRow label="Confiance" value="—" muted />
      <ConfigRow label="Œuvre" value="—" muted />
    </ConfigSection>
  </div>
{/if}

<style>
  /* Bloc « Détection » : grisé quand la détection distante est désactivée (seul le lien vers les paramètres agit). */
  .det--off { opacity: 0.55; }
  .dreasons { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .dreasons li { overflow-wrap: anywhere; }
  .idprev { display: flex; gap: var(--sp-4); padding: var(--sp-3) var(--sp-5); border-bottom: 1px solid color-mix(in srgb, var(--color-border) 55%, transparent); }
  .idposter { flex: none; width: 62px; height: 93px; object-fit: cover; border-radius: var(--radius-sm, 4px); border: 1px solid var(--color-border); background: var(--color-panel); }
  .idposter--none { display: grid; place-items: center; color: var(--color-subtext); }
  .idinfo { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .idtitle { font-size: var(--fs-sm); font-weight: 500; color: var(--color-text); overflow-wrap: anywhere; }
  .idmeta { font-size: var(--fs-xs); color: var(--color-subtext); overflow-wrap: anywhere; }
  .idover { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); display: -webkit-box; -webkit-line-clamp: 4; line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
  .dact { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); padding: var(--sp-3) var(--sp-5); }
</style>
