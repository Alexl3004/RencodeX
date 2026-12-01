<!--
  SubtitlesTab — onglet « Sous-titres » de l'inspecteur : recherche et téléchargement OpenSubtitles.
  Mono : état (désactivé / repos / recherche / résultats / vide / erreur / quota épuisé) décidé par `subtitlesView`
  (modèle pur, testé) ; filtres (langue, malentendants, traductions automatiques) ; une carte par résultat, triée par
  pertinence (`searchModel`). Par résultat : « Appliquer » récupère le sous-titre (cache de l'app) puis ouvre le calage EN
  PLACE dans la zone centrale (`syncView`, voir SyncHost) ; quitté, il se reprend via « Reprendre le calage ».
  « Télécharger » enregistre le fichier où l'utilisateur le choisit (« Enregistrer sous »). La première des deux actions
  consomme 1 unité de quota, l'autre réutilise le cache.
  Multi : « Rechercher (N) » lance une recherche par fichier, en séquence ; les résultats se lisent fichier par fichier.
  Aucune cible : fantôme (prop `ghost`), inerte.
  Gabarit commun des onglets : titre + résumé (intégrés · externes · quota) → sous-titres externes du fichier → actions (rechercher,
  « Ajouter un sous-titre… » = fichier local, même calage avec aperçu vidéo) → état → filtres → résultats → quota replié.
-->
<script lang="ts">
  import { onMount } from "svelte";
  import { Captions, Download, FileText, Search } from "@lucide/svelte";
  import { Button, EmptyState, Note, Segmented, Switch } from "#components/base";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { appLog } from "#lib/stores/app/appLog";
  import Loader from "#components/Loader.svelte";
  import type { VerdictItem } from "./VerdictStrip.svelte";
  import DetailsFold from "./DetailsFold.svelte";
  import ExternalSubRows from "./ExternalSubRows.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { langName } from "#lib/stores/naming";
  import { externalSubRows } from "#lib/inspector/externalSubsModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { openSubtitlesSettings as settings } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { resetIn, languageLabel, quotaLine } from "#lib/stores/prefs/opensubtitlesModel";
  import { subtitleSearch as search } from "#lib/subtitles/searchStore.svelte";
  import {
    DEFAULT_FILTERS, dedupeResults, flagsOf, formatDownloads, formatRating, formatUploadDate,
    prepareResults, resultLanguages, type ResultFilters,
  } from "#lib/subtitles/searchModel";
  import { QUOTA_NOTE, subtitlesView } from "#lib/inspector/subtitlesViewModel";
  import type { AppFile } from "#lib/stores/types";
  import type { SubtitleSearchResult } from "#lib/subtitles/searchModel";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import { hasSession, sessionKey } from "#lib/subtitles/syncSessions.svelte";

  // `file` : fichier imposé (Studio, onglet Ajouter) au lieu des cibles de l'inspecteur.
  let { ghost = false, file: fixed = null }: { ghost?: boolean; file?: AppFile | null } = $props();

  let files = $derived.by<AppFile[]>(() => {
    if (fixed) return [fixed];
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return inspector.targets.map((p) => byPath.get(p)).filter((f): f is AppFile => !!f);
  });
  let single = $derived(files.length === 1 ? files[0] : null);
  let current = $derived(search.forFile(single?.path ?? null));

  let filters = $state<ResultFilters>({ ...DEFAULT_FILTERS });
  let all = $derived(dedupeResults(current.results));
  let shown = $derived(prepareResults(current.results, filters));
  let langs = $derived(resultLanguages(all, settings.languages));
  let langOptions = $derived([{ id: "all", label: "Toutes" }, ...langs.map((l) => ({ id: l, label: l.toUpperCase() }))]);

  let view = $derived(
    subtitlesView({
      enabled: settings.enabled,
      configured: settings.configured,
      status: current.status,
      quotaExhausted: search.quotaExhausted,
      shown: shown.length,
      total: all.length,
      error: current.error,
      resetIn: resetIn(search.quota?.reset_at ?? null, Date.now()),
      targetCount: files.length,
    }),
  );

  // ── Verdict + sous-titres du fichier ──
  const externalRows = $derived(externalSubRows(single?.external_subs, langName));
  const embeddedLangs = $derived(single ? [...new Set(single.sub_langs)] : []);
  const editable = $derived(!!single && single.status === "ready");
  const osUsable = $derived(settings.enabled && settings.configured);
  const quotaValue = $derived(search.quotaExhausted ? "Épuisé" : search.quota?.remaining != null ? String(search.quota.remaining) : "—");
  const quotaItem = $derived<VerdictItem>({
    label: "Quota", value: quotaValue, title: quotaLine(search.quota),
    tone: search.quotaExhausted ? "warn" : quotaValue === "—" ? "muted" : "default",
  });
  const verdict = $derived.by<VerdictItem[]>(() => {
    if (ghost || files.length === 0) {
      return [{ label: "Intégrés", value: "—", tone: "muted" }, { label: "Externes", value: "—", tone: "muted" }, { label: "Quota", value: "—", tone: "muted" }];
    }
    if (single) {
      const items: VerdictItem[] = [
        { label: "Intégrés", value: String(embeddedLangs.length), title: embeddedLangs.map((l) => l.toUpperCase()).join(", ") || undefined, tone: embeddedLangs.length === 0 ? "muted" : "default" },
        { label: "Externes", value: String(externalRows.length), tone: externalRows.length === 0 ? "muted" : "default" },
      ];
      return osUsable ? [...items, quotaItem] : items;
    }
    return osUsable ? [{ label: "Fichiers", value: String(files.length) }, quotaItem] : [{ label: "Fichiers", value: String(files.length) }];
  });

  /** Quota (maquettes L2-06 / L2-07) : « 14 restants · remise à zéro à 02:00 ». Le total du jour n'est pas transmis. */
  const resetClock = $derived.by(() => {
    const t = search.quota?.reset_at ? Date.parse(search.quota.reset_at) : NaN;
    return Number.isFinite(t) ? new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : null;
  });
  const quotaAside = $derived(
    search.quota?.remaining == null ? "" : [`${search.quota.remaining} restant${search.quota.remaining > 1 ? "s" : ""}`, resetClock ? `remise à zéro à ${resetClock}` : ""].filter(Boolean).join(" · "),
  );

  // Résumé discret à droite du titre de la section : « Intégrés 1 · Externes 0 · Quota 20 ».
  const verdictLine = $derived(verdict.map((i) => `${i.label} ${i.value}`).join(" · "));
  const quotaWarn = $derived(search.quotaExhausted);

  onMount(() => {
    if (!ghost && settings.configured) void search.refreshQuota();
  });

  const run = () => void search.startSearches(files);
  /** Calage d'un sous-titre téléchargé ou local : affiché en place dans la zone centrale (un seul à la fois). */
  const openSync = (filePath: string, result: SubtitleSearchResult | null, srtPath: string) =>
    syncView.open({ kind: "download", path: filePath, result, srtPath });

  /** Chemin du sous-titre en cache, en le récupérant d'abord si besoin (1 unité de quota la première fois). */
  async function cachedPath(r: SubtitleSearchResult): Promise<string | null> {
    const cur = search.downloads[r.file_id];
    if (cur?.state === "done") return cur.path;
    if (!(await search.download(r.file_id))) return null;
    const dl = search.downloads[r.file_id];
    return dl?.state === "done" ? dl.path : null;
  }

  /** « Appliquer » : récupère le sous-titre puis ouvre l'aperçu / calage, où il s'ajoute au fichier. */
  async function apply(r: SubtitleSearchResult) {
    if (!single) return;
    const target = single.path;
    const path = await cachedPath(r);
    if (path) openSync(target, r, path);
  }

  /** « Télécharger » : enregistre le sous-titre où l'utilisateur le choisit (texte UTF-8, comme livré par OpenSubtitles). */
  let saving = $state<Record<number, boolean>>({});
  async function saveAs(r: SubtitleSearchResult) {
    if (saving[r.file_id]) return;
    saving = { ...saving, [r.file_id]: true };
    try {
      const src = await cachedPath(r);
      if (!src) return;
      const ext = /\.(srt|ass|ssa|vtt|sub)$/i.exec(src)?.[1]?.toLowerCase() ?? "srt";
      const dl = search.downloads[r.file_id];
      const known = (dl?.state === "done" ? dl.fileName : "") || r.file_name || "";
      const base = (known || `${r.release || "sous-titre"}.${r.language.toLowerCase()}`).replace(/\.(srt|ass|ssa|vtt|sub)$/i, "").replace(/[\\/:*?"<>|]/g, "_");
      const [{ save }, { readFile, writeTextFile }] = await Promise.all([import("@tauri-apps/plugin-dialog"), import("@tauri-apps/plugin-fs")]);
      const dest = await save({ defaultPath: `${base}.${ext}`, filters: [{ name: "Sous-titres", extensions: [ext] }] });
      if (!dest) return;
      await writeTextFile(dest, new TextDecoder("utf-8").decode(await readFile(src)));
      notice.show(`Sous-titre enregistré : ${dest.split(/[\\/]/).pop()}`);
    } catch (e) {
      appLog(`Enregistrement du sous-titre impossible : ${e}`, "warn");
      notice.show("Enregistrement impossible : voir les Logs");
    } finally {
      saving = { ...saving, [r.file_id]: false };
    }
  }

  /** « Ajouter un sous-titre » : choisit un .srt / .ass local puis ouvre le même aperçu vidéo / calage que pour un résultat téléchargé. */
  async function addLocal() {
    if (!single) return;
    const dialog = await import("@tauri-apps/plugin-dialog");
    const selected = await dialog.open({ filters: [{ name: "Sous-titres", extensions: ["srt", "ass"] }], multiple: false });
    if (selected && typeof selected === "string") openSync(single.path, null, selected);
  }

  const removeExternal = (trackPath: string) => { if (single && editable) filesStore.removeExternalSub(single.path, trackPath); };

  const openSettings = () => void windows.open({ id: "settings-opensubtitles" });
</script>

{#snippet addButton()}
  <Button
    variant="secondary" disabled={ghost || !single || !editable}
    title={!single ? "Sélectionnez un seul fichier" : !editable ? "Fichier déjà traité ou en cours : ajout impossible" : "Ajouter un sous-titre externe (.srt / .ass) avec aperçu vidéo"}
    onclick={() => void addLocal()}
  >
    <FileText class="ico" aria-hidden="true" />Ajouter…
  </Button>
{/snippet}

<div class="sub" class:sub--ghost={ghost}>
  <!-- 1. Titre + résumé (intégrés · externes · quota), puis les actions (maquette L2-06) -->
  <header class="asec asec--first">
    <h3 class="asec-t">Sous-titres</h3>
    <span class={["asec-a", quotaWarn && "asec-a--warn"]} title={quotaLine(search.quota)}>{verdictLine}</span>
  </header>

  {#if ghost || files.length === 0}
    <div class="nact">{@render addButton()}</div>
    <EmptyState title={ghost ? (view.title || "Aucun sous-titre recherché.") : "Sélectionnez un fichier pour rechercher ses sous-titres."} />
  {:else}
    <!-- 2. Actions -->
    <div class="nact">
      {#if view.search}
        <Button variant="secondary" disabled={view.search.disabled} onclick={run}><Search class="ico" aria-hidden="true" />{view.search.label}</Button>
      {/if}
      {@render addButton()}
      {#if view.cancel}
        <Button variant="secondary" onclick={() => search.cancelSearch()}>Annuler</Button>
      {/if}
      {#if view.settingsLink}
        <Button variant="ghost" onclick={openSettings}>Paramètres › OpenSubtitles</Button>
      {/if}
    </div>

    <!-- 4. États -->
    {#if view.kind === "disabled"}
      <EmptyState title={view.title} />
    {:else}
      {#if view.loader}
        <p class="status" role="status"><Loader size={12} stroke={2} color="var(--color-accent)" speed={0.8} /> {view.title}</p>
      {:else if view.kind === "idle" && !view.downloadsDisabled}
        <!-- Rien encore recherché : état vide centré (titre + explication), comme les autres zones vides.
             Quota épuisé : la ligne d'état ci-dessous (texte du quota) garde la main. -->
        <div class="sempty">
          <Captions class="sempty-ico" aria-hidden="true" />
          <EmptyState variant="zone" title="Aucun sous-titre recherché" description="« Rechercher » interroge OpenSubtitles avec l'empreinte du fichier, puis par titre et épisode." />
        </div>
      {:else if view.title}
        <p class="status" class:status--warn={view.kind === "quota_exhausted" || view.kind === "error"} role="status">{view.title}</p>
      {/if}

      {#if files.length > 1 && !single}
        <div class="note"><Note>Sélectionnez un seul fichier pour lire ses résultats ; la recherche est lancée pour chacun des {files.length} fichiers, l'un après l'autre.</Note></div>
      {/if}

      <!-- 5. Filtres -->
      {#if view.showFilters}
        <div class="arow arow--first">
          <span class="alabel">Langues</span>
          <Segmented
            label="Langue des résultats"
            compact
            options={langOptions}
            value={filters.language}
            onchange={(id) => (filters = { ...filters, language: id })}
          />
        </div>
        <div class="arow">
          <span class="alabel">Options</span>
          <span class="flts">
            <label class="flt"><Switch checked={filters.hearingImpairedOnly} label="Malentendants uniquement" onchange={(v) => (filters = { ...filters, hearingImpairedOnly: v })} /> Malentendants uniquement</label>
            <label class="flt"><Switch checked={filters.hideMachineTranslated} label="Masquer les traductions automatiques" onchange={(v) => (filters = { ...filters, hideMachineTranslated: v })} /> Masquer les traductions automatiques</label>
          </span>
        </div>
      {/if}

      <!-- 6. Résultats -->
      {#if view.showResults}
        <header class="asec">
          <h3 class="asec-t asec-t--sub">Résultats</h3>
          <span class="asec-a asec-a--end">{shown.length}{shown.length !== all.length ? ` sur ${all.length}` : ""} trouvé{shown.length > 1 ? "s" : ""}</span>
        </header>
        <ul class="results" aria-label="Résultats OpenSubtitles">
          {#each shown as r (r.file_id)}
            {@const dl = search.downloads[r.file_id]}
            {@const cached = dl?.state === "done"}
            {@const resumable = cached && !!single && hasSession(sessionKey(single.path, r.file_id))}
            {@const blocked = !cached && view.downloadsDisabled}
            {@const quotaHint = cached ? "déjà récupéré, sans quota" : "1 unité de quota"}
            <!-- Maquette L2-07 : langue en gras, nom de la version, puis « Empreinte exacte · 12 840 téléchargements ». -->
            <li class="card">
              <span class="clang" title={languageLabel(r.language)}>{r.language.toLowerCase()}</span>
              <div class="cbody">
              <span class="title" title={r.release}>{r.release}</span>
              <p class="meta">
                <span class={r.moviehash_match ? "meta-ok" : ""}>{r.moviehash_match ? "Empreinte exacte" : "Titre et épisode"}</span>
                · {formatDownloads(r.download_count)} · {formatRating(r.ratings, r.votes)} · {formatUploadDate(r.upload_date)}{#if r.uploader_name} · {r.uploader_name}{/if}
              </p>
              {#if flagsOf(r).filter((f) => f.key !== "moviehash_match").length > 0}
                <p class="meta">{flagsOf(r).filter((f) => f.key !== "moviehash_match").map((f) => f.label).join(" · ")}</p>
              {/if}
              {#if r.file_name && r.file_name !== r.release}<p class="release">{r.file_name}</p>{/if}
                <!-- « Appliquer » (aperçu + calage, puis ajout au fichier) et « Télécharger » (fichier enregistré où l'on veut).
                     Quota épuisé : seul un sous-titre déjà en cache reste utilisable. -->
                <span class="act">
                  {#if dl?.state === "loading"}
                    <span class="status"><Loader size={12} stroke={2} color="var(--color-accent)" speed={0.8} /> Récupération…</span>
                  {:else}
                    <Button size="sm" variant="secondary" disabled={!single || !editable || blocked}
                      title={!editable ? "Fichier déjà traité ou en cours : ajout impossible" : resumable ? "Rouvrir le calage là où vous l'aviez laissé" : `Prévisualiser, caler puis ajouter au fichier (${quotaHint})`}
                      onclick={() => void apply(r)}>
                      {resumable ? "Reprendre le calage" : dl?.state === "error" && !blocked ? "Réessayer" : "Appliquer"}
                    </Button>
                    <Button size="sm" variant="ghost" disabled={blocked} busy={!!saving[r.file_id]}
                      title={`Enregistrer le fichier de sous-titre sur le disque (${quotaHint})`}
                      onclick={() => void saveAs(r)}>
                      <Download class="ico" aria-hidden="true" />Télécharger
                    </Button>
                  {/if}
                </span>
              {#if dl?.state === "error"}<p class="status status--warn" role="alert">{dl.message}</p>{/if}
              </div>
            </li>
          {/each}
        </ul>
      {/if}

      <!-- Sous-titres externes déjà ajoutés au fichier (maquette L2-07 : « Externes ajoutés ») -->
      {#if single}
        <ExternalSubRows rows={externalRows} onRemove={editable ? removeExternal : undefined} />
      {/if}

      <!-- 7. Quota, replié -->
      <DetailsFold title="Quota et téléchargements" aside={quotaAside}>
        <div class="arow">
          <span class="alabel">Restant</span>
          <span class="val">{quotaLine(search.quota)}</span>
        </div>
        {#if search.quota?.reset_at}
          <div class="arow">
            <span class="alabel">Remise à zéro</span>
            <span class="val">{resetIn(search.quota.reset_at, Date.now()) ?? "—"}</span>
          </div>
        {/if}
        <div class="note"><Note>{QUOTA_NOTE}</Note></div>
      </DetailsFold>
    {/if}
  {/if}
</div>

<style>
  /* Mêmes gabarits qu'Infos / Nom de sortie : filets fins, étiquette à gauche, titres de section discrets. */
  .sub { display: flex; flex-direction: column; }
  .sub--ghost { opacity: 0.6; }
  .nact { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); padding: var(--sp-4) var(--sp-6) var(--sp-6); border-bottom: 1px solid var(--color-border); }
  /* État vide (maquette L2-06) : icône de sous-titres au-dessus du titre, puis un filet. */
  .sempty { display: flex; flex-direction: column; align-items: center; padding-top: var(--sp-7); border-bottom: 1px solid var(--color-border); }
  .sempty :global(.sempty-ico) { width: 24px; height: 24px; color: var(--color-subtext); }
  .note { padding: var(--sp-3) var(--sp-5); }
  .status { margin: 0; padding: var(--sp-1) var(--sp-5); display: flex; align-items: center; gap: var(--sp-2, 8px); font-size: var(--fs-sm); color: var(--color-text); }
  .card .status, .act .status { padding: 0; }
  .status--warn { color: var(--color-warning); }
  /* Titres de section : même grammaire que ConfigSection (13 px semi-gras, résumé discret à droite, filet entre sections). */
  .asec { display: flex; align-items: baseline; gap: var(--sp-6); min-width: 0; padding: var(--sp-6) var(--sp-6) var(--sp-3); }
  .asec--first { border-top: 0; }
  .asec-t { margin: 0; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .asec-t--sub { font-size: var(--fs-xs); color: var(--color-subtext); }
  .asec-a--end { margin-left: auto; }
  .asec-a { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .asec-a--warn { color: var(--color-warning); }
  .arow { display: flex; align-items: center; min-width: 0; padding: var(--sp-2) var(--sp-6); }
  .arow--first { padding-top: var(--sp-6); }
  .alabel { flex: 0 0 6rem; min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .val { font-size: var(--fs-xs); color: var(--color-text); user-select: text; }
  .flts { display: flex; flex-direction: column; gap: var(--sp-2, 8px); min-width: 0; }
  .flt { display: inline-flex; align-items: center; gap: var(--sp-2, 8px); font-size: var(--fs-xs); color: var(--color-subtext); }
  .results { list-style: none; margin: 0; padding: 0; }
  /* Résultat (maquette L2-07) : langue dans une colonne de 40 px, puis nom, correspondance (vert si empreinte exacte),
     actions ; filet en retrait. */
  .card {
    display: flex; gap: var(--sp-4); min-width: 0; padding: var(--sp-4) var(--sp-6) var(--sp-5);
    background-image: linear-gradient(var(--row-line), var(--row-line));
    background-size: calc(100% - 2 * var(--sp-6)) 1px; background-position: var(--sp-6) 100%; background-repeat: no-repeat;
  }
  .card:hover { background-color: var(--row-hover); }
  .clang { flex: 0 0 32px; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .cbody { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; flex: 1; }
  .title { min-width: 0; font-size: var(--fs-xs); color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .meta-ok { color: var(--color-success); }
  .act { display: inline-flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2, 8px); margin-top: var(--sp-1); }
  .release { margin: 0; font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-subtext); word-break: break-all; user-select: text; }
  .meta { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
