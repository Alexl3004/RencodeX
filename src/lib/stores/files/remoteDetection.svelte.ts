// remoteDetection.svelte.ts — détection distante du type (verdicts de la base de métadonnées) pour la liste de fichiers.
// Sortie de files.store.svelte.ts : même comportement, l'état de la liste reste dans le store (accès par `ctx`).
//
// Le réseau n'est JAMAIS sur le chemin d'analyse : `lookup_kinds` rend la main tout de suite, les verdicts arrivent
// par événements (`kind-lookup-result`) et sont rangés sur `AppFile.remote_kind`. Toute la décision (type, animation)
// reste dans `resolveDetection` ; la logique de données est dans `remoteLookup.ts` (pur, testé). Ici : état
// transitoire en mémoire, minuterie, journal, abonnements.

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { AppFile, KindLookup, RemoteMediaType } from "../types";
import { canSetContentKind } from "./presetAssign";
import {
  applyKindLookup,
  buildLookupPlan,
  buildRefreshPlan,
  describeChange,
  LOOKUP_FRONT_TIMEOUT_MS,
  lookupTitleOf,
  type LookupPlan,
} from "./remoteLookup";
import { isKindLookup, isTmdbPreview, type TmdbPreview } from "./remoteKind";
import { detectionHistory } from "../prefs/detectionHistory.svelte";
import { describeLookup, errorEntry, type HistoryCommand, type NewHistoryEntry } from "../prefs/detectionHistory";

type LogLevel = "info" | "warn" | "error" | "success";

/** Ce que la détection lit et écrit dans le store des fichiers. */
export interface DetectionCtx {
  getFiles(): AppFile[];
  setFiles(files: AppFile[]): void;
  log(msg: string, level?: LogLevel): void;
  nameFor(f: AppFile): string;
  autoPresetFor: Parameters<typeof applyKindLookup>[3]["autoPresetFor"];
  /** Époque d'analyse courante : un résultat d'une époque révolue (liste vidée, analyse annulée) est ignoré. */
  epoch(): number;
}

export function createRemoteDetection(ctx: DetectionCtx) {
  // Le réseau n'est JAMAIS sur le chemin d'analyse : `lookup_kinds` rend la main tout de suite, les
  // verdicts arrivent par événements (`kind-lookup-result`) et sont rangés sur `AppFile.remote_kind`.
  // Toute la décision (type, animation) reste dans `resolveDetection` ; la logique de données est dans
  // `remoteLookup.ts` (pur, testé). Ici : état transitoire en mémoire, minuterie, journal, abonnements.

  /** Fichiers dont la recherche est partie et n'a pas encore de réponse (mémoire seulement, jamais persisté). */
  const lookupPending = new Set<string>();
  /** Version réactive de `lookupPending` (l'Inspector affiche « recherche en cours »). */
  let pendingVersion = $state(0);
  const _bumpPending = () => { pendingVersion++; };
  /** Chemin représentant d'une recherche → tous les fichiers qu'elle couvre (dédoublonnage côté front). */
  const lookupGroups = new Map<string, string[]>();
  const lookupTimers = new Set<ReturnType<typeof setTimeout>>();
  /** Détection activée ? Aucun réglage côté TS avant la page Paramètres (lot 5) : le Rust répond `disabled` sinon. */
  let detectionEnabled: () => boolean = () => true;

  function setDetectionEnabledProbe(fn: () => boolean) {
    detectionEnabled = fn;
  }

  /** Option « utiliser le cache même désactivée » : le lot part au Rust, qui ne lit alors que le cache local (aucun réseau). */
  let cacheLookupEnabled: () => boolean = () => false;

  function setCacheLookupProbe(fn: () => boolean) {
    cacheLookupEnabled = fn;
  }

  /** Fichiers dont une ACTUALISATION manuelle est en cours (réactif : l'Inspector / le menu grisent leur bouton). */
  let refreshing = $state.raw<ReadonlySet<string>>(new Set());

  function _setRefreshing(paths: readonly string[], on: boolean) {
    if (paths.length === 0) return;
    const next = new Set(refreshing);
    for (const p of paths) {
      if (on) next.add(p);
      else next.delete(p);
    }
    if (next.size !== refreshing.size) refreshing = next;
  }

  /** Une recherche distante (lot ou actualisation) est-elle en vol pour ce fichier ? Réactif. */
  function isKindPending(path: string): boolean {
    void pendingVersion;
    return lookupPending.has(path);
  }

  /** Une actualisation manuelle est-elle en cours pour ce fichier ? */
  function isKindRefreshing(path: string): boolean {
    return refreshing.has(path);
  }

  /** Titre / année envoyés pour le fichier représentant d'une recherche (jamais le chemin). */
  function _queryOf(path: string): { title: string; year: number | null } | null {
    const f = ctx.getFiles().find((x) => x.path === path);
    const title = f ? lookupTitleOf(f) : null;
    if (!f || !title) return null;
    const m = /\d{4}/.exec(f.cleaned?.year ?? "");
    return { title, year: m ? Number(m[0]) : null };
  }

  /** Une ligne d'historique par titre distinct parmi `paths` (représentants ou fichiers d'un lot sans réponse). */
  function _recordHistory(paths: readonly string[], command: HistoryCommand, build: (base: Pick<NewHistoryEntry, "command" | "title" | "year" | "files">) => NewHistoryEntry | null) {
    const seen = new Set<string>();
    const rows: NewHistoryEntry[] = [];
    for (const p of paths) {
      const q = _queryOf(p);
      if (!q) continue;
      const key = `${q.title.toLowerCase()}|${q.year ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const row = build({ command, title: q.title, year: q.year, files: lookupGroups.get(p)?.length ?? 1 });
      if (row) rows.push(row);
    }
    detectionHistory.record(rows);
  }

  function _resetKindLookup() {
    if (refreshing.size > 0) refreshing = new Set();
    lookupPending.clear();
    _bumpPending();
    lookupGroups.clear();
    lookupTimers.forEach((t) => clearTimeout(t));
    lookupTimers.clear();
  }

  /** Range un résultat sur `targets` ; journalise chaque fichier dont la détection a visiblement changé. */
  function _applyLookup(targets: Set<string>, lookup: KindLookup) {
    const r = applyKindLookup(ctx.getFiles(), targets, lookup, { autoPresetFor: ctx.autoPresetFor, nameFor: ctx.nameFor });
    if (r.files !== ctx.getFiles()) ctx.setFiles(r.files);
    for (const c of r.changes) ctx.log(describeChange(c), "info");
  }

  /** Lot sans réponse (délai, erreur de commande) : les fichiers encore en attente passent « injoignables ». */
  function _expireLookup(epoch: number, paths: string[], reason = "Aucune réponse dans le délai imparti (60 s)") {
    if (epoch !== ctx.epoch()) return;
    const left = paths.filter((p) => lookupPending.has(p));
    if (left.length === 0) return;
    _recordHistory(left, refreshing.has(left[0]) ? "refresh" : "lookup", (base) => errorEntry(base, reason));
    left.forEach((p) => lookupPending.delete(p));
    _bumpPending();
    _setRefreshing(left, false);
    _applyLookup(new Set(left), { state: "unreachable", remote: null });
    ctx.log(`Détection distante : ${left.length} fichier${left.length > 1 ? "s" : ""} sans réponse — heuristique conservée`, "warn");
  }

  /**
   * Lance la recherche distante des fichiers prêts sans verdict (une seule commande, non bloquante).
   * Appelée après l'ajout d'un lot et à la reprise de session. Sans effet si rien à chercher.
   */
  async function _startKindLookup() {
    if (!detectionEnabled() && !cacheLookupEnabled()) return;
    await _dispatchLookup(buildLookupPlan(ctx.getFiles(), lookupPending), "lookup_kinds");
  }

  /**
   * Envoie un plan au Rust (`lookup_kinds` : lot normal, cache d'abord ; `refresh_kind` : actualisation, réseau d'abord)
   * et arme la minuterie de secours. Retourne le message d'erreur si la commande a échoué, sinon `null`.
   */
  async function _dispatchLookup(plan: LookupPlan, command: "lookup_kinds" | "refresh_kind"): Promise<string | null> {
    if (plan.queries.length === 0) return null;

    const epoch = ctx.epoch();
    const sent: string[] = [];
    for (const [rep, members] of plan.groups) {
      lookupGroups.set(rep, members);
      for (const p of members) {
        lookupPending.add(p);
        sent.push(p);
      }
    }
    _bumpPending();
    if (command === "refresh_kind") _setRefreshing(sent, true);
    // Ceinture et bretelles : le Rust a son budget (60 s) ; si `kind-lookup-done` ne vient jamais, on bascule.
    const timer = setTimeout(() => {
      lookupTimers.delete(timer);
      _expireLookup(epoch, sent);
    }, LOOKUP_FRONT_TIMEOUT_MS);
    lookupTimers.add(timer);

    try {
      await invoke(command, { queries: plan.queries, epoch });
      return null;
    } catch (e) {
      clearTimeout(timer);
      lookupTimers.delete(timer);
      ctx.log(`Détection distante indisponible — ${e}`, "warn");
      _expireLookup(epoch, sent, String(e));
      return String(e);
    }
  }

  /**
   * « Relancer la détection » (base injoignable) : relance la recherche distante de ces fichiers en ignorant le cache.
   * Non bloquant : le verdict arrive par `kind-lookup-result` comme pour une recherche normale. Un fichier déjà
   * classé garde son verdict si la base ne répond pas. `sent` = nombre de fichiers dont la recherche est partie.
   */
  async function refreshKinds(paths: string[]): Promise<{ sent: number; error: string | null }> {
    if (!detectionEnabled()) return { sent: 0, error: "La détection distante est désactivée (Paramètres › Détection)." };
    const wanted = new Set(paths);
    if (!ctx.getFiles().some((f) => wanted.has(f.path))) return { sent: 0, error: "Fichier introuvable dans la liste." };
    const plan = buildRefreshPlan(ctx.getFiles(), wanted, lookupPending);
    if (plan.queries.length === 0) {
      const busy = paths.some((p) => lookupPending.has(p));
      return {
        sent: 0,
        error: busy
          ? "Actualisation déjà en cours pour ce fichier."
          : "Aucun fichier actualisable (en file, en cours, terminé, ou titre introuvable).",
      };
    }
    const count = [...plan.groups.values()].reduce((n, m) => n + m.length, 0);
    const error = await _dispatchLookup(plan, "refresh_kind");
    return { sent: error ? 0 : count, error };
  }

  /**
   * « Choisir l'œuvre » : toutes les fiches TMDB proches d'un titre, la plus proche d'abord (`search_tmdb`). Aucun fichier
   * n'est touché. Fonctionne même détection automatique désactivée (clé exigée côté Rust).
   */
  async function searchTmdb(title: string, year: number | null, mediaType: RemoteMediaType | null): Promise<{ results: TmdbPreview[]; error: string | null }> {
    try {
      const found: unknown = await invoke("search_tmdb", { title, year, mediaType });
      return Array.isArray(found) ? { results: found.filter(isTmdbPreview), error: null } : { results: [], error: "Réponse TMDB inattendue." };
    } catch (e) {
      return { results: [], error: String(e) };
    }
  }

  /**
   * « Choisir l'œuvre » : lit la fiche désignée (identifiant + série / film) pour la MONTRER avant
   * validation (`preview_tmdb_id` : titre, année, résumé, affiche). Aucun fichier n'est touché, rien n'est mis en cache.
   * Fonctionne même détection automatique désactivée (clé exigée côté Rust).
   */
  async function previewTmdbId(tmdbId: number, mediaType: RemoteMediaType): Promise<{ preview: TmdbPreview | null; error: string | null }> {
    try {
      const preview: unknown = await invoke("preview_tmdb_id", { tmdbId, mediaType });
      return isTmdbPreview(preview) ? { preview, error: null } : { preview: null, error: "Réponse TMDB inattendue." };
    } catch (e) {
      return { preview: null, error: String(e) };
    }
  }

  /**
   * « Choisir l'œuvre », après validation : range le verdict de l'aperçu sur les fichiers
   * modifiables parmi `paths`, comme n'importe quel verdict distant (la décision reste dans `resolveDetection` :
   * un type forcé à la main garde la priorité). Synchrone : la requête réseau a déjà eu lieu.
   */
  function applyTmdbIdentification(paths: string[], preview: TmdbPreview): { applied: number; title: string | null; error: string | null } {
    const wanted = new Set(paths);
    const targets = ctx.getFiles().filter((f) => wanted.has(f.path) && canSetContentKind(f)).map((f) => f.path);
    if (targets.length === 0) {
      return { applied: 0, title: null, error: "Aucun fichier modifiable (en file, en cours d'encodage ou terminé)." };
    }
    const r = preview.remote;
    const title = r.title ? `${r.title}${r.year ? ` (${r.year})` : ""}` : null;
    _recordHistory(targets, "identify", (base) => ({
      ...base, outcome: "found", origin: "network", confidence: r.confidence, matched: title, message: null,
    }));
    _applyLookup(new Set(targets), { state: "resolved", remote: r });
    return { applied: targets.length, title, error: null };
  }

  interface KindLookupEventPayload { epoch: number; paths: string[]; lookup: KindLookup }
  interface LookupSummaryPayload { epoch: number; files: number; resolved: number; unreachable: number; from_cache: number; cancelled: boolean }

  function _onKindLookupResult(ev: KindLookupEventPayload) {
    // Époque révolue (liste vidée / analyse annulée) ou charge utile mal formée : ignoré.
    if (!ev || ev.epoch !== ctx.epoch() || !Array.isArray(ev.paths) || !isKindLookup(ev.lookup)) return;
    const outcome = describeLookup(ev.lookup);
    if (outcome) _recordHistory(ev.paths, ev.paths.some((p) => refreshing.has(p)) ? "refresh" : "lookup", (base) => ({ ...base, ...outcome }));
    const targets = new Set<string>();
    for (const rep of ev.paths) {
      for (const p of lookupGroups.get(rep) ?? [rep]) targets.add(p);
      lookupGroups.delete(rep);
    }
    targets.forEach((p) => lookupPending.delete(p));
    _bumpPending();
    _setRefreshing([...targets], false);
    _applyLookup(targets, ev.lookup);
  }

  function _onKindLookupDone(s: LookupSummaryPayload) {
    if (!s || s.epoch !== ctx.epoch() || s.cancelled) return;
    // Détection désactivée (ou lot vide) : rien n'a été résolu ni perdu, aucune ligne de journal.
    if (s.resolved + s.unreachable === 0) return;
    const cache = s.from_cache > 0 ? ` (dont ${s.from_cache} en cache)` : "";
    const down = s.unreachable > 0 ? `, ${s.unreachable} injoignable${s.unreachable > 1 ? "s" : ""}` : "";
    ctx.log(`Détection distante : ${s.resolved} titre${s.resolved > 1 ? "s" : ""} résolu${s.resolved > 1 ? "s" : ""}${cache}${down}`, s.unreachable > 0 ? "warn" : "info");
  }

  /** Abonnement aux événements du Rust ; retourne la fonction de désabonnement. À appeler une fois au démarrage. */
  async function listenKindLookup(): Promise<() => void> {
    const u1 = await listen<KindLookupEventPayload>("kind-lookup-result", (e) => _onKindLookupResult(e.payload));
    const u2 = await listen<LookupSummaryPayload>("kind-lookup-done", (e) => _onKindLookupDone(e.payload));
    const all: UnlistenFn[] = [u1, u2];
    return () => all.forEach((u) => u());
  }

  return {
    setDetectionEnabledProbe,
    setCacheLookupProbe,
    isKindPending,
    isKindRefreshing,
    refreshKinds,
    searchTmdb,
    previewTmdbId,
    applyTmdbIdentification,
    listenKindLookup,
    /** Lance la recherche des fichiers prêts sans verdict (après un ajout, à la reprise de session). */
    startKindLookup: _startKindLookup,
    /** Abandonne les recherches en vol (nouvelle époque d'analyse). */
    resetKindLookup: _resetKindLookup,
  };
}
