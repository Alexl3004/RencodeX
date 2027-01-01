<!--
  DetectionTab — onglet « Détection » de l'inspecteur : quelle œuvre, quel type, et de quoi les corriger.
  Un fichier : l'affiche et l'identité de l'œuvre, « Vérifier ou changer… », le type avec sa raison en une phrase, puis
  « Détails de la recherche » replié (titre lu, demande, réponse, calcul).
  Œuvre absente ou incertaine, détection active : à la place, les fiches les plus proches à valider (WorkSuggestions) ;
  « Ignorer » les masque pour ces fichiers.
  Plusieurs fichiers : une ligne par œuvre, celles à vérifier d'abord ; un clic ouvre la fenêtre de choix.
  Toute recherche passe par la fenêtre « Choisir l'œuvre » (workChooser) : rien n'est associé sans validation. Seule
  exception, « Relancer la détection » pour les fichiers que TMDB n'a jamais pu traiter (réseau coupé).
  Logique : #lib/inspector/detectionTabModel, detectionView, workChoice et workChooser (testées).
-->
<script lang="ts">
  import { AUTO_TYPE, autoMediaTypeOf, isMediaTypeId, isPersonal, isTypeForced, mediaTypeName, mediaTypeOf, mediaTypeOptions } from "#lib/stores/files/personalVideo";
  import { Button, EmptyState, Select } from "#components/base";
  import WorkPoster from "#components/WorkPoster.svelte";
  import { detectProfileKey, isProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { overridesFromProfileKey, profileSelectOptions } from "#lib/inspector/profileOverrides";
  import Sides from "#components/fiche/Sides.svelte";
  import { inFiche } from "#components/fiche/ficheContext";
  import ConfigRow from "./ConfigRow.svelte";
  import DetailsFold from "./DetailsFold.svelte";
  import MoreMenu from "./MoreMenu.svelte";
  import TracksHead from "./TracksHead.svelte";
  import WorkSuggestions from "./WorkSuggestions.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";
  import { DETECTION_DISABLED_KEPT_TEXT, detectionView, refreshableFiles, requestView } from "#lib/inspector/detectionView";
  import { episodeText, kindReason, workOrigin, workRows, worksHead } from "#lib/inspector/detectionTabModel";
  import { openTmdbPage, refreshMetadata, revertDetection } from "#lib/inspector/detectionActions";
  import { chooseLabel, workFacts, worksToChoose } from "#lib/inspector/workChoice";
  import { workChooser } from "#lib/inspector/workChooser.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import type { AppFile } from "#lib/stores/types";

  const files = $derived.by<AppFile[]>(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.map((p) => byPath.get(p)).filter((f): f is AppFile => !!f);
  });
  const single = $derived(files.length === 1 ? files[0] : null);
  const multi = $derived(files.length > 1);
  /** Fichiers analysés seulement : sans pistes, tout passerait pour un film. */
  const analysed = $derived(files.filter((f) => f.status !== "pending" && f.status !== "analysing"));
  const singleFile = $derived<AppFile | null>(single ? (analysed[0] ?? null) : null);
  const det = $derived(singleFile ? detectionView(singleFile, detectionSettings.active) : null);
  const req = $derived(singleFile ? requestView(singleFile, detectionSettings.active, encoder.isKindPending(singleFile.path)) : null);
  const singleEditable = $derived(singleFile !== null && !encoder.encoding && encoder.canSetContentKind(singleFile));

  // ── Choix de l'œuvre ──
  /** Fichiers qui recevront l'œuvre choisie. */
  const editable = $derived<AppFile[]>(encoder.encoding ? [] : refreshableFiles(analysed, encoder.canSetContentKind));
  const works = $derived(worksToChoose(editable));
  const blockedFor = (n: number) =>
    !detectionSettings.hasKey ? "Il faut une clé API TMDB (Paramètres › Détection)"
      : n === 0 ? "Indisponible : fichier en file, en cours d'encodage ou terminé"
      : null;
  const blocked = $derived(blockedFor(editable.length));
  /** Fichiers restés sans réponse, réseau ou TMDB coupés : la détection automatique peut les reprendre. */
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

  /** Pas d'œuvre : pourquoi, en une phrase. */
  const missing = $derived.by(() => {
    if (!req) return "";
    if (req.state === "pending") return "Recherche en cours…";
    if (req.state === "unreachable") return "TMDB n'a pas répondu. Le type est estimé d'après le nom et les pistes.";
    if (req.state === "disabled") return "La détection TMDB est désactivée. Le type est estimé d'après le nom et les pistes.";
    if (!titleRead) return "Aucun titre lisible dans le nom ni dans les dossiers.";
    return req.state === "answered" ? `TMDB n'a rien trouvé de sûr pour « ${titleRead} ». Le fichier peut être encodé quand même.` : "Pas encore cherchée sur TMDB.";
  });
  /** Titre et année tirés du nom : ce que la recherche utilise. */
  const titleRead = $derived.by(() => {
    const w = singleFile ? worksToChoose([singleFile])[0] : null;
    return w?.readable ? `${w.query}${w.year ? ` (${w.year})` : ""}` : null;
  });

  // ── Plusieurs fichiers ──
  const rows = $derived(multi ? workRows(analysed, {
    active: detectionSettings.active,
    isValidated: (f) => workChooser.isValidated(f),
    isPending: (f) => encoder.isKindPending(f.path),
    isEditable: (f) => editable.includes(f),
  }) : []);
  const head = $derived(worksHead(rows, analysed.length));

  const menu = $derived([
    ...(unanswered.length > 0 ? [{
      label: retrying ? "Détection en cours…" : unanswered.length > 1 ? `Relancer la détection (${unanswered.length})` : "Relancer la détection",
      disabled: retrying, title: "TMDB n'avait pas répondu : reprendre la détection automatique",
      onclick: () => void refreshMetadata(unanswered.map((f) => f.path)),
    }] : []),
    { label: "Paramètres de détection…", onclick: () => void windows.open({ id: "settings-detection" }) },
  ]);

  // ── Type d'œuvre (même écriture que le Résumé : setContentKind + setAnimation) ──
  const AUTO = AUTO_TYPE;
  const kindValue = $derived(
    singleFile && isTypeForced(singleFile) ? mediaTypeOf(singleFile) : AUTO,
  );
  const autoLabel = $derived(singleFile ? mediaTypeName(autoMediaTypeOf(singleFile)) : "");
  function onKind(v: string | null) {
    if (!singleFile || !singleEditable || v === null) return;
    const paths = [singleFile.path];
    if (v === AUTO || isMediaTypeId(v)) encoder.setMediaType(paths, v);
  }
  const fiche = inFiche();
</script>

{#snippet more()}<MoreMenu label="Autres actions sur la détection" items={menu} />{/snippet}

{#snippet suggestions(a: NonNullable<typeof asked>)}
  <WorkSuggestions work={a.work} title={a.title} reason={a.reason} onmore={() => workChooser.open(editable)} onignore={() => (ignored = a.work.paths[0]!)} />
{/snippet}

{#if single}
  {#if singleFile && det}
    {@const sf = singleFile}
    {@const work = det.work}
    <Sides>
    {#snippet left()}
    <div class="dt">
      {#if asked}
        {@render suggestions(asked)}
      {:else}
        <header class="dw">
          {#if work}<WorkPoster title={work.title} files={[sf]} size="xl" />{/if}
          <div class="dw-t">
            <p class="dw-title select-text">{work ? work.title : req?.state === "pending" ? "Recherche de l'œuvre" : "Œuvre non reconnue"}</p>
            {#if work && sf.remote_kind}
              {@const ep = episodeText(sf.cleaned?.season_episode)}
              <p>{workFacts({ remote: sf.remote_kind })}</p>
              {#if ep}<p>{ep}</p>{/if}
              <p>{workOrigin(sf, workChooser.isValidated(sf))}</p>
              {#if det.disabled}<p>{DETECTION_DISABLED_KEPT_TEXT}</p>{/if}
            {:else}<p>{missing}</p>{/if}
          </div>
          {@render more()}
        </header>
        <div class="dact">
          <Button size="md" variant="secondary" disabled={!!blocked} title={blocked ?? "Chercher sur TMDB ; rien ne change avant votre validation"} onclick={() => workChooser.open(editable)}>{work ? "Vérifier ou changer…" : chooseLabel(1)}</Button>
          {#if work?.url}{@const url = work.url}<Button size="md" variant="ghost" title={url} onclick={() => void openTmdbPage(url)}>Voir sur TMDB</Button>{/if}
        </div>
      {/if}
    </div>
    {/snippet}
    {#snippet right()}
    <div class="dt dt--kind">
      {#if fiche}<header class="chead"><h3>Type de média</h3></header>{/if}
      <div class="dkind">
        <ConfigRow label="Type" control>
          <Select size="md" class="w-full" aria-label="Type d'œuvre" value={kindValue} disabled={!singleEditable} onchange={onKind}
            title={singleEditable ? undefined : "Indisponible : fichier en file, en cours d'encodage ou terminé"}
            options={[{ value: AUTO, label: `Automatique (${autoLabel})` }, ...mediaTypeOptions()]} />
        </ConfigRow>
        <ConfigRow label="">
          <span class="dwhy">{isPersonal(sf) ? "Garde son nom d'origine, sans recherche sur TMDB ni rangement avec les films." : kindReason(det)}{#if det.overridden}
            <Button size="sm" variant="ghost" disabled={!singleEditable} title="Retirer le choix manuel du type" onclick={() => revertDetection([sf.path])}>Revenir à la détection</Button>{/if}</span>
        </ConfigRow>
      </div>
    </div>

    <DetailsFold title="Détails de la recherche">
      <ConfigRow label="Titre lu" value={titleRead ?? "Aucun"} muted={!titleRead} />
      {#if work?.id}<ConfigRow label="Identifiant TMDB" value={String(work.id)} />{/if}
      {#if req}
        {#if req.sent}<ConfigRow label="Demande" value={req.sent} />{/if}
        <ConfigRow label="Réponse" value={req.answer ?? req.statusLabel} />
      {/if}
      {#if det.reasons.length > 0}
        <ConfigRow label="Calcul du type">
          <ul class="dreasons select-text">{#each det.reasons as reason, i (i)}<li>{reason}</li>{/each}</ul>
        </ConfigRow>
      {/if}
    </DetailsFold>
    {/snippet}
    </Sides>
  {:else}
    <EmptyState title="Analyse en cours…" busy delay={200} />
  {/if}
{:else if multi}
  {#if rows.length > 0}
    <TracksHead title={head.title} note={head.note} alerts={head.alert ? [head.alert] : []}>{@render more()}</TracksHead>
    {#if asked}
      {@render suggestions(asked)}
    {:else}
      <ul class="dl">
        {#each rows as r (r.key)}
          {@const targets = r.files.filter((f) => editable.includes(f))}
          {@const why = blockedFor(targets.length)}
          <li>
            <Button variant="ghost" class="dl-b" disabled={!!why} title={why ?? "Chercher sur TMDB ; rien ne change avant votre validation"} onclick={() => workChooser.open(targets)}>
              <WorkPoster title={r.title} files={r.files} size="row" />
              <span class="dl-t"><b>{r.title}</b><small>{r.count}</small><small class={r.check ? "dl-w" : ""}>{r.state}</small></span>
              <span class="dl-a">{r.check ? "Vérifier…" : "Changer…"}</span>
            </Button>
          </li>
        {/each}
      </ul>
    {/if}
  {:else}
    <EmptyState title="Aucune détection disponible" description="Les fichiers sélectionnés ne sont pas encore analysés." />
  {/if}
{/if}

<style>
  .dt { border-bottom: 1px solid var(--color-border); }
  .dt:has(+ .dt--kind) { border-bottom: 0; }
  .dw { display: flex; align-items: flex-start; gap: var(--sp-6); padding: var(--sp-6) var(--sp-4) 0 var(--sp-6); min-width: 0; }
  .dw-t { flex: 1 1 0; min-width: 0; font-size: var(--fs-xs); line-height: 18px; color: var(--color-subtext); }
  .dw-t p { margin: 0; overflow-wrap: anywhere; }
  .dw-t .dw-title {
    margin-bottom: var(--sp-1); font-size: var(--fs-subtitle); font-weight: 600; line-height: 22px; color: var(--color-text);
    display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
  }
  .dact { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); padding: var(--sp-5) var(--sp-6) 0; }
  .dact :global(.btn) { font-weight: 400; }
  .chead h3 { margin: 0; font: inherit; }
  .dkind { padding: var(--sp-4) 0 var(--sp-5); }
  .dwhy { font-size: var(--fs-xs); color: var(--color-subtext); }
  .dreasons { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .dreasons li { overflow-wrap: anywhere; }
  .dl { margin: 0; padding: 0; list-style: none; }
  .dl li { border-bottom: 1px solid var(--color-border); }
  .dl :global(.btn.dl-b) {
    display: flex; justify-content: flex-start; gap: var(--sp-5); width: 100%; height: auto; padding: var(--sp-4) var(--sp-6);
    border-radius: 0; font-weight: 400; text-align: left; white-space: normal;
  }
  .dl-t { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .dl-t b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .dl-t small { font-size: inherit; }
  .dl-t .dl-w { color: var(--color-warning); }
  .dl-a { flex: none; font-size: var(--fs-xs); color: var(--color-text); }
</style>
