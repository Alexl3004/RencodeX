<!--
  DetectionTab — onglet « Détection » de l'inspecteur (déplacé depuis Infos).
  Mono, de haut en bas : verdict (type · source · confiance) sur une ligne, œuvre reconnue (fiche complète + lien TMDB),
  états éventuels, actions (Actualiser / Détecter maintenant / Revenir à la détection), puis « Détails de la détection »
  replié (raisons, requête envoyée / réponse). Grisé si la détection distante est désactivée.
  « Identifier par ID TMDB » : saisie d'un identifiant (ou d'un lien themoviedb.org) + Série / Film, puis « Rechercher » :
  la fiche s'affiche (affiche, titre, année, résumé) et l'œuvre n'est rangée sur les fichiers modifiables qu'après
  « Confirmer » (« Annuler » abandonne ; rien n'est modifié avant). Sans recherche par titre ; fonctionne même détection
  automatique désactivée.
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
  import { ExternalLink, RefreshCw, Undo2 } from "@lucide/svelte";
  import { Button, EmptyState, Field, Segmented } from "#components/base";
  import ConfigSection from "./ConfigSection.svelte";
  import ConfigRow from "./ConfigRow.svelte";
  import TmdbWorkCard from "./TmdbWorkCard.svelte";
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
  let idType = $state<RemoteMediaType>("tv");
  let idBusy = $state(false);
  let idPreview = $state<TmdbPreview | null>(null);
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
    <ConfigSection title="Détection" flush>
      <div class="det" class:det--off={det.disabled}>
        <!-- 1. Verdict : trois valeurs sur une ligne -->
        <dl class="dsum">
          <div><dt>Type</dt><dd>{det.typeLabel}</dd></div>
          <div><dt>Source</dt><dd>{det.sourceLabel}</dd></div>
          {#if det.confidenceLabel}<div><dt>Confiance</dt><dd>{det.ambiguousNote ?? det.confidenceLabel}</dd></div>{/if}
        </dl>

        <!-- 2. Œuvre reconnue : fiche complète, sinon une seule ligne -->
        {#if work && workPreview}
          <TmdbWorkCard preview={workPreview} label="Fiche TMDB de l'œuvre reconnue">
            {#if work.url}
              {@const url = work.url}
              <Button variant="ghost" size="sm" title={url} onclick={() => void openTmdbPage(url)}>
                <ExternalLink class="w-3 h-3" /> Ouvrir sur TMDB
              </Button>
            {/if}
          </TmdbWorkCard>
        {:else if work}
          <ConfigRow label="Œuvre">
            <span class="inline-flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
              <span class="min-w-0 break-words text-text text-body select-text">
                {work.title}{work.year ? ` (${work.year})` : ""} · {work.kindLabel}{work.id ? ` · TMDB #${work.id}` : ""}
              </span>
              {#if work.url}
                {@const url = work.url}
                <Button variant="ghost" size="sm" title={url} onclick={() => void openTmdbPage(url)}>
                  <ExternalLink class="w-3 h-3" /> Ouvrir sur TMDB
                </Button>
              {/if}
            </span>
          </ConfigRow>
        {/if}
      </div>

      <!-- 3. États : seulement s'il y a quelque chose à dire -->
      {#if det.disabled}
        <ConfigRow label="État" value={DETECTION_DISABLED_TEXT} muted />
      {:else if det.unreachable}
        <ConfigRow label="État" value={DETECTION_UNREACHABLE_TEXT} />
      {/if}
      {#if det.overridden}
        <ConfigRow label="État" value={DETECTION_OVERRIDE_TEXT} />
      {/if}

      <!-- 4. Actions -->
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

      <!-- 5. Détails techniques : repliés par défaut -->
      {#if det.reasons.length > 0 || req}
        <details class="ddet">
          <summary>Détails de la détection</summary>
          {#if det.reasons.length > 0}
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
        </details>
      {/if}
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
  .dsum { display: grid; grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr)); gap: var(--sp-3) var(--sp-5); margin: 0; padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid color-mix(in srgb, var(--color-border) 55%, transparent); }
  .dsum > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .dsum dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  .dsum dd { margin: 0; font-size: var(--fs-sm); font-weight: 500; color: var(--color-text); overflow-wrap: anywhere; user-select: text; }
  .ddet { border-top: 1px solid color-mix(in srgb, var(--color-border) 55%, transparent); }
  .ddet > summary { cursor: pointer; padding: var(--sp-3) var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); list-style-position: inside; }
  .ddet > summary:hover { color: var(--color-text); }
  .dreasons { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .dreasons li { overflow-wrap: anywhere; }
  .dact { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); padding: var(--sp-3) var(--sp-5); }
</style>
