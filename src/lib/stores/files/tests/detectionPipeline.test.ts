import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Tests de bout en bout du pipeline de détection distante (lot 6a) : ajout de fichiers → `lookup_kinds` →
 * événements `kind-lookup-result` → verdict rangé → préréglage / profil recalculés.
 *
 * Aucun réseau : `invoke` est simulé par un MINI-MOTEUR qui imite le Rust (cache par clé (type|titre|année),
 * TTL expiré = « stale » hors ligne, réseau coupé = « unreachable » pour les titres jamais vus) et répond par
 * les mêmes événements que le vrai backend. Le moteur compte les « requêtes réseau » qu'il aurait faites.
 */

type Entry = { remote: any; expired: boolean };
const calls: { cmd: string; args: any }[] = [];
const handlers = new Map<string, (e: { payload: any }) => void>();
const cache = new Map<string, Entry>();
let networkUp = true;
let netRequests = 0;
let fetchedAt = "2026-10-25T09:30:00Z";

/** Catalogue de la « base » : titre en minuscules → verdict (hors champs de cache). */
const CATALOG: Record<string, { media_type: "tv" | "movie"; title: string; is_animation: boolean; lang: string; countries: string[] }> = {
  bluey: { media_type: "tv", title: "Bluey", is_animation: true, lang: "en", countries: ["AU"] },
  "peppa pig": { media_type: "tv", title: "Peppa Pig", is_animation: true, lang: "en", countries: ["GB"] },
  naruto: { media_type: "tv", title: "Naruto", is_animation: true, lang: "ja", countries: ["JP"] },
  "one piece": { media_type: "tv", title: "One Piece", is_animation: true, lang: "ja", countries: ["JP"] },
  "dr house": { media_type: "tv", title: "House", is_animation: false, lang: "en", countries: ["US"] },
  "the crown": { media_type: "tv", title: "The Crown", is_animation: false, lang: "en", countries: ["GB"] },
  succession: { media_type: "tv", title: "Succession", is_animation: false, lang: "en", countries: ["US"] },
  // « Titre Inconnu » : absent du catalogue → confiance « none »
};

const keyOf = (q: any) => `${q.media_type ?? "any"}|${String(q.title).toLowerCase()}|${q.year ?? ""}`;

function verdictFor(q: any, from_cache: boolean, stale: boolean) {
  const hit = CATALOG[String(q.title).toLowerCase()];
  return hit
    ? { provider: "tmdb", provider_id: 1000 + Object.keys(CATALOG).indexOf(String(q.title).toLowerCase()), media_type: hit.media_type, title: hit.title,
        year: null, is_animation: hit.is_animation, original_language: hit.lang, origin_country: hit.countries, confidence: "exact",
        from_cache, fetched_at: fetchedAt, stale }
    : { provider: "tmdb", provider_id: null, media_type: null, title: "", year: null, is_animation: false, original_language: null,
        origin_country: [], confidence: "none", from_cache, fetched_at: fetchedAt, stale };
}

function emit(name: string, payload: unknown) { handlers.get(name)?.({ payload }); }

/** Imite `lookup_kinds` (cache d'abord) et `refresh_kind` (réseau d'abord, repli sur l'entrée périmée). */
function engine(cmd: "lookup_kinds" | "refresh_kind", args: any) {
  let resolved = 0, unreachable = 0, fromCache = 0;
  const groups = new Map<string, any>();
  for (const q of args.queries) {
    const k = keyOf(q);
    const hit = cache.get(k);
    let lookup: any;
    if (cmd === "lookup_kinds" && hit && !hit.expired) {
      lookup = { state: "resolved", remote: { ...hit.remote, from_cache: true, stale: false } };
      fromCache++;
    } else if (networkUp) {
      netRequests++;
      const remote = verdictFor(q, false, false);
      cache.set(k, { remote, expired: false });
      lookup = { state: "resolved", remote };
    } else if (hit) {
      lookup = { state: "resolved", remote: { ...hit.remote, from_cache: true, stale: true } };
      fromCache++;
    } else {
      lookup = { state: "unreachable", remote: null };
    }
    lookup.state === "resolved" ? resolved++ : unreachable++;
    groups.set(q.path, lookup);
  }
  // Les événements partent APRÈS le retour de la commande (le vrai `lookup_kinds` rend la main tout de suite).
  void Promise.resolve().then(() => {
    for (const [path, lookup] of groups) emit("kind-lookup-result", { epoch: args.epoch, key: "k", year: null, paths: [path], lookup });
    emit("kind-lookup-done", { epoch: args.epoch, files: args.queries.length, groups: groups.size, resolved, unreachable, from_cache: fromCache, cancelled: false });
  });
}

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string, args: any) => {
    calls.push({ cmd, args });
    if (cmd === "analyze_file") {
      const path = args.path as string;
      return Promise.resolve({
        path, filename: path.split("/").pop(), size_mb: 100, duration_secs: 7 * 60, fps: 24,
        audio_langs: ["eng"], sub_langs: [],
        streams: [{ index: 0, codec_type: "audio", codec_name: "aac", language: "eng" }], hdr_format: "",
      });
    }
    if (cmd === "clean_filename") {
      const raw = args.raw as string;
      const m = /^(.*?) - (\d+)\./.exec(raw);
      return Promise.resolve({
        title: m?.[1] ?? "Film", year: "", season_episode: m ? `E${m[2]}` : "", edition: "", resolution: "",
        source: "", hdr: "", provider: "", audio_tags: "", suggested: "",
      });
    }
    if (cmd === "check_paths_exist") return Promise.resolve(args.paths);
    if (cmd === "lookup_kinds" || cmd === "refresh_kind") { engine(cmd, args); return Promise.resolve(undefined); }
    return Promise.resolve(undefined);
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn((name: string, cb: (e: { payload: any }) => void) => {
    handlers.set(name, cb);
    return Promise.resolve(() => handlers.delete(name));
  }),
}));

import { filesStore } from "../files.store.svelte";
import { prefs } from "../../prefs/prefs.store.svelte";
import { detectProfileKey } from "../../encoding/contentProfiles";
import { resolveDetection } from "../resolveDetection";
import { detectionHistory } from "../../prefs/detectionHistory.svelte";
import type { AppFile } from "../../types";

const tick = () => vi.advanceTimersByTimeAsync(0);
const lookupCalls = () => calls.filter((c) => c.cmd === "lookup_kinds");
const refreshCalls = () => calls.filter((c) => c.cmd === "refresh_kind");
const byPath = (p: string): AppFile => filesStore.files.find((f) => f.path === p)!;
const sentTitles = (c: { args: any }) => c.args.queries.map((q: any) => q.title as string).sort();

const SHOWS = ["Bluey", "Peppa Pig", "Naruto", "One Piece", "Dr House", "The Crown", "Succession", "Titre Inconnu"];
const batch = (shows = SHOWS, eps = 5) => shows.flatMap((s) => Array.from({ length: eps }, (_, i) => `/v/${s} - ${i + 1}.mkv`));

async function addBatch(paths: string[]) {
  const run = filesStore.addFiles(paths);
  for (let i = 0; i < 6; i++) await tick();
  await run;
  for (let i = 0; i < 3; i++) await tick();
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  calls.length = 0;
  cache.clear();
  networkUp = true;
  netRequests = 0;
  fetchedAt = "2026-10-25T09:30:00Z";
  filesStore.clearSession();
  detectionHistory.clear();
  filesStore.setLogger(() => {});
  filesStore.setDetectionEnabledProbe(() => true);
  vi.spyOn(prefs, "autoPresetFor").mockImplementation((_s, kind) =>
    kind === "animation_series" ? "p-anim-s" : kind === "anime" ? "p-anime" : null);
  await filesStore.listenKindLookup();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("pipeline de détection — scénario 1 : lot de 40 fichiers, cache froid", () => {
  it("pipeline de détection — scénario 1 : lot de 40 fichiers, cache froid", async () => {
    const resetBeforeTest = async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      calls.length = 0;
      cache.clear();
      networkUp = true;
      netRequests = 0;
      fetchedAt = "2026-10-25T09:30:00Z";
      filesStore.clearSession();
      detectionHistory.clear();
      filesStore.setLogger(() => {});
      filesStore.setDetectionEnabledProbe(() => true);
      vi.spyOn(prefs, "autoPresetFor").mockImplementation((_s, kind) =>
        kind === "animation_series" ? "p-anim-s" : kind === "anime" ? "p-anime" : null);
      await filesStore.listenKindLookup();
    };
    const cleanupAfterTest = async () => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    };
    // une requête par titre distinct, verdicts rangés sur tous les fichiers, profils et préréglages recalculés
    {
      await resetBeforeTest();
      const paths = batch();
      expect(paths).toHaveLength(40);
      await addBatch(paths);
  
      expect(filesStore.files).toHaveLength(40);
      expect(lookupCalls()).toHaveLength(1);                       // UNE commande pour tout le lot
      expect(sentTitles(lookupCalls()[0])).toEqual([...SHOWS].sort());
      expect(netRequests).toBe(SHOWS.length);                      // 8 titres → 8 requêtes (pas 40)
  
      for (const p of paths.filter((x) => x.includes("Bluey") || x.includes("Peppa"))) {
        expect(byPath(p)).toMatchObject({ remote_state: "resolved", preset_id: "p-anim-s", preset_auto: true });
        expect(detectProfileKey(byPath(p))).toBe("animation_series");
        expect(resolveDetection(byPath(p)).source).toBe("remote");
      }
      for (const p of paths.filter((x) => x.includes("Naruto") || x.includes("One Piece"))) {
        expect(detectProfileKey(byPath(p))).toBe("anime");
        expect(byPath(p).preset_id).toBe("p-anime");
      }
      // Séries live : la base pose son veto, quelle que soit l'heuristique « Nom - N » de la phase 1.
      for (const p of paths.filter((x) => x.includes("House") || x.includes("Crown") || x.includes("Succession"))) {
        expect(byPath(p).remote_kind?.is_animation).toBe(false);
        expect(detectProfileKey(byPath(p))).toBe("series");
      }
      await cleanupAfterTest();
    }
    // titre introuvable : verdict « none » rangé, l'heuristique décide, aucune panne signalée
    {
      await resetBeforeTest();
      const paths = batch(["Titre Inconnu"], 2);
      await addBatch(paths);
      expect(byPath(paths[0]).remote_kind?.confidence).toBe("none");
      expect(byPath(paths[0]).remote_state).toBe("resolved");
      expect(resolveDetection(byPath(paths[0])).source).toBe("heuristic");
      await cleanupAfterTest();
    }
  });
});

describe("pipeline de détection — scénario 2 : même lot, cache chaud", () => {
  it("aucune requête réseau, from_cache=true partout, mêmes types qu'à froid", async () => {
    const paths = batch();
    await addBatch(paths);
    const cold = new Map(paths.map((p) => [p, detectProfileKey(byPath(p))]));
    expect(netRequests).toBe(SHOWS.length);

    filesStore.clearSession();
    calls.length = 0;
    await addBatch(paths);

    expect(netRequests).toBe(SHOWS.length);                      // inchangé : zéro requête
    expect(lookupCalls()).toHaveLength(1);                       // la commande part, le cache répond
    for (const p of paths) {
      expect(byPath(p).remote_kind?.from_cache).toBe(true);
      expect(byPath(p).remote_kind?.stale).toBe(false);
      expect(detectProfileKey(byPath(p))).toBe(cold.get(p));
    }
  });
});

describe("pipeline de détection — scénario 3 : réseau coupé pendant l'analyse", () => {
  it("pipeline de détection — scénario 3 : réseau coupé pendant l'analyse", async () => {
    const resetBeforeTest = async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      calls.length = 0;
      cache.clear();
      networkUp = true;
      netRequests = 0;
      fetchedAt = "2026-10-25T09:30:00Z";
      filesStore.clearSession();
      detectionHistory.clear();
      filesStore.setLogger(() => {});
      filesStore.setDetectionEnabledProbe(() => true);
      vi.spyOn(prefs, "autoPresetFor").mockImplementation((_s, kind) =>
        kind === "animation_series" ? "p-anim-s" : kind === "anime" ? "p-anime" : null);
      await filesStore.listenKindLookup();
    };
    const cleanupAfterTest = async () => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    };
    // titres jamais vus → unreachable (heuristique) ; titres déjà en cache (périmés) → stale, verdict conservé
    {
      await resetBeforeTest();
      await addBatch(batch(["Bluey", "Naruto"], 3));
      for (const e of cache.values()) e.expired = true;            // TTL dépassé : n'est plus servi qu'hors ligne
      networkUp = false;
      filesStore.clearSession();
      calls.length = 0;
      const requestsBefore = netRequests;
  
      const known = batch(["Bluey", "Naruto"], 3);
      const unseen = batch(["Succession", "Titre Inconnu"], 3);
      await addBatch([...known, ...unseen]);
  
      expect(netRequests).toBe(requestsBefore);                    // rien n'est parti sur le réseau
      for (const p of known) {
        expect(byPath(p)).toMatchObject({ remote_state: "resolved" });
        expect(byPath(p).remote_kind).toMatchObject({ stale: true, from_cache: true });
      }
      expect(detectProfileKey(byPath("/v/Bluey - 1.mkv"))).toBe("animation_series");
      for (const p of unseen) {
        expect(byPath(p)).toMatchObject({ remote_state: "unreachable" });
        expect(byPath(p).remote_kind).toBeUndefined();
        expect(resolveDetection(byPath(p)).source).toBe("heuristic");
      }
      await cleanupAfterTest();
    }
    // un fichier marqué unreachable n'est pas relancé en boucle au lot suivant
    {
      await resetBeforeTest();
      networkUp = false;
      await addBatch(batch(["Succession"], 2));
      expect(lookupCalls()).toHaveLength(1);
      await addBatch(["/v/Bluey - 1.mkv"]);
      expect(lookupCalls()).toHaveLength(2);
      expect(sentTitles(lookupCalls()[1])).toEqual(["Bluey"]);    // pas « Succession »
      await cleanupAfterTest();
    }
  });
});

describe("pipeline de détection — scénario 4 : l'override manuel reste prioritaire", () => {
  it("pipeline de détection — scénario 4 : l'override manuel reste prioritaire", async () => {
    const resetBeforeTest = async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      calls.length = 0;
      cache.clear();
      networkUp = true;
      netRequests = 0;
      fetchedAt = "2026-10-25T09:30:00Z";
      filesStore.clearSession();
      detectionHistory.clear();
      filesStore.setLogger(() => {});
      filesStore.setDetectionEnabledProbe(() => true);
      vi.spyOn(prefs, "autoPresetFor").mockImplementation((_s, kind) =>
        kind === "animation_series" ? "p-anim-s" : kind === "anime" ? "p-anime" : null);
      await filesStore.listenKindLookup();
    };
    const cleanupAfterTest = async () => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    };
    // correction manuelle conservée quand un verdict (puis un nouveau lot) arrive
    {
      await resetBeforeTest();
      const [first, ...rest] = batch(["Bluey"], 3);
      networkUp = false;
      await addBatch([first, ...rest]);                            // heuristique d'abord : Animé
      filesStore.setContentKind([first], "movie");
      expect(resolveDetection(byPath(first)).source).toBe("override");
  
      networkUp = true;
      await filesStore.refreshKinds([first]);                      // verdict exact « série d'animation » arrive
      for (let i = 0; i < 3; i++) await tick();
      expect(byPath(first).remote_kind?.is_animation).toBe(true);
      expect(byPath(first).content_kind_override).toBe("movie");
      expect(resolveDetection(byPath(first))).toMatchObject({ kind: "movie", source: "override" });
  
      await addBatch(["/v/Naruto - 1.mkv"]);                       // nouveau lot : l'override survit
      expect(byPath(first).content_kind_override).toBe("movie");
      expect(resolveDetection(byPath(first)).kind).toBe("movie");
      // L'actualisation ne vise que le fichier demandé : ses voisins du même titre n'ont pas reçu de verdict.
      expect(byPath(rest[0]).remote_kind).toBeUndefined();
      await cleanupAfterTest();
    }
    // « Revenir à la détection » (null) rend la main à la base
    {
      await resetBeforeTest();
      const [p] = batch(["Bluey"], 1);
      await addBatch([p]);
      filesStore.setContentKind([p], "movie");
      expect(resolveDetection(byPath(p)).source).toBe("override");
      filesStore.setContentKind([p], null);
      expect(byPath(p).remote_kind).toBeDefined();                 // le verdict n'a pas été perdu
      expect(resolveDetection(byPath(p)).source).toBe("remote");
      expect(detectProfileKey(byPath(p))).toBe("animation_series");
      await cleanupAfterTest();
    }
  });
});

describe("pipeline de détection — scénario 5 : activation sur une liste existante", () => {
  it("désactivée : aucune commande ; activée puis nouveau lot : les fichiers déjà listés sans verdict sont rattrapés", async () => {
    filesStore.setDetectionEnabledProbe(() => false);
    const early = batch(["Bluey", "Naruto"], 2);
    await addBatch(early);
    expect(lookupCalls()).toHaveLength(0);
    expect(early.every((p) => byPath(p).remote_kind === undefined)).toBe(true);

    // Limite connue (⚠ documentée dans CONTEXT.md §6) : changer le réglage SEUL ne relance rien ;
    // `_startKindLookup` n'est appelée qu'à l'ajout d'un lot, au vidage de la liste et à la reprise de session.
    filesStore.setDetectionEnabledProbe(() => true);
    await tick();
    expect(lookupCalls()).toHaveLength(0);

    await addBatch(["/v/Succession - 1.mkv"]);
    expect(lookupCalls()).toHaveLength(1);
    expect(sentTitles(lookupCalls()[0])).toEqual(["Bluey", "Naruto", "Succession"]);
    for (const p of early) expect(byPath(p).remote_state).toBe("resolved");
    expect(detectProfileKey(byPath("/v/Bluey - 1.mkv"))).toBe("animation_series");
  });
});

describe("pipeline de détection — scénario 6 : actualisation isolée", () => {
  it("pipeline de détection — scénario 6 : actualisation isolée", async () => {
    const resetBeforeTest = async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      calls.length = 0;
      cache.clear();
      networkUp = true;
      netRequests = 0;
      fetchedAt = "2026-10-25T09:30:00Z";
      filesStore.clearSession();
      detectionHistory.clear();
      filesStore.setLogger(() => {});
      filesStore.setDetectionEnabledProbe(() => true);
      vi.spyOn(prefs, "autoPresetFor").mockImplementation((_s, kind) =>
        kind === "animation_series" ? "p-anim-s" : kind === "anime" ? "p-anime" : null);
      await filesStore.listenKindLookup();
    };
    const cleanupAfterTest = async () => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    };
    // seule la fiche du fichier actualisé change ; les autres fichiers (même titre ou non) gardent leur verdict
    {
      await resetBeforeTest();
      const paths = batch(["Bluey", "Naruto", "Succession"], 2);
      await addBatch(paths);
      const snapshot = new Map(paths.map((p) => [p, JSON.stringify(byPath(p).remote_kind)]));
  
      fetchedAt = "2026-10-26T08:00:00Z";
      const requestsBefore = netRequests;
      const r = await filesStore.refreshKinds(["/v/Bluey - 1.mkv"]);
      for (let i = 0; i < 3; i++) await tick();
  
      expect(r).toEqual({ sent: 1, error: null });                 // un seul fichier visé, UNE recherche
      expect(refreshCalls()).toHaveLength(1);
      expect(refreshCalls()[0].args.queries).toHaveLength(1);
      expect(netRequests).toBe(requestsBefore + 1);
  
      for (const p of paths) {
        const changed = p === "/v/Bluey - 1.mkv";
        expect(JSON.stringify(byPath(p).remote_kind) !== snapshot.get(p)).toBe(changed);
        if (changed) expect(byPath(p).remote_kind?.fetched_at).toBe("2026-10-26T08:00:00Z");
      }
      expect(filesStore.isKindRefreshing("/v/Bluey - 1.mkv")).toBe(false);
      await cleanupAfterTest();
    }
    // réseau coupé : l'ancien verdict est conservé, rien d'autre ne bouge
    {
      await resetBeforeTest();
      const paths = batch(["Bluey", "Naruto"], 1);
      await addBatch(paths);
      const before = paths.map((p) => JSON.stringify(byPath(p).remote_kind));
      networkUp = false;
      await filesStore.refreshKinds([paths[0]]);
      for (let i = 0; i < 3; i++) await tick();
      // Le moteur repart sur l'entrée de cache (stale) : le TYPE ne change pas, l'autre fichier est intact.
      expect(detectProfileKey(byPath(paths[0]))).toBe("animation_series");
      expect(JSON.stringify(byPath(paths[1]).remote_kind)).toBe(before[1]);
      await cleanupAfterTest();
    }
  });
});

describe("pipeline de détection — historique des requêtes (Paramètres › Détection › Historique)", () => {
  it("pipeline de détection — historique des requêtes (Paramètres › Détection › Historique)", async () => {
    const resetBeforeTest = async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      calls.length = 0;
      cache.clear();
      networkUp = true;
      netRequests = 0;
      fetchedAt = "2026-10-25T09:30:00Z";
      filesStore.clearSession();
      detectionHistory.clear();
      filesStore.setLogger(() => {});
      filesStore.setDetectionEnabledProbe(() => true);
      vi.spyOn(prefs, "autoPresetFor").mockImplementation((_s, kind) =>
        kind === "animation_series" ? "p-anim-s" : kind === "anime" ? "p-anime" : null);
      await filesStore.listenKindLookup();
    };
    const cleanupAfterTest = async () => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    };
    // une ligne par titre distinct : origine réseau à froid, cache à chaud, sans chemin
    {
      await resetBeforeTest();
      await addBatch(batch(["Bluey", "Naruto", "Titre Inconnu"], 4));
      const cold = detectionHistory.entries;
      expect(cold).toHaveLength(3);
      expect(cold.map((e) => e.title).sort()).toEqual(["Bluey", "Naruto", "Titre Inconnu"]);
      expect(cold.find((e) => e.title === "Bluey")).toMatchObject({ outcome: "found", origin: "network", files: 4, matched: "Bluey" });
      expect(cold.find((e) => e.title === "Titre Inconnu")).toMatchObject({ outcome: "notfound", matched: null });
      expect(JSON.stringify(cold)).not.toContain("/v/");
  
      filesStore.clearSession();
      await addBatch(batch(["Bluey"], 4));
      expect(detectionHistory.entries[0]).toMatchObject({ title: "Bluey", origin: "cache", outcome: "found" });
      await cleanupAfterTest();
    }
    // réseau coupé : « injoignable » pour un titre jamais vu, « cache périmé » pour un titre connu
    {
      await resetBeforeTest();
      await addBatch(batch(["Bluey"], 2));
      for (const e of cache.values()) e.expired = true;
      networkUp = false;
      filesStore.clearSession();
      detectionHistory.clear();
      await addBatch([...batch(["Bluey"], 2), ...batch(["Succession"], 2)]);
      const byTitle = (t: string) => detectionHistory.entries.find((e) => e.title === t);
      expect(byTitle("Bluey")).toMatchObject({ outcome: "found", origin: "stale" });
      expect(byTitle("Succession")).toMatchObject({ outcome: "unreachable", origin: null });
      await cleanupAfterTest();
    }
    // actualisation : marquée « Actualisation »
    {
      await resetBeforeTest();
      const [p] = batch(["Bluey"], 1);
      await addBatch([p]);
      await filesStore.refreshKinds([p]);
      for (let i = 0; i < 3; i++) await tick();
      expect(detectionHistory.entries[0]).toMatchObject({ title: "Bluey", command: "refresh", origin: "network" });
      await cleanupAfterTest();
    }
    // commande en erreur : ligne « Erreur » avec le message
    {
      await resetBeforeTest();
      const mod: any = await import("@tauri-apps/api/core");
      const original = mod.invoke.getMockImplementation();
      mod.invoke.mockImplementation((cmd: string, args: any) =>
        cmd === "lookup_kinds" ? Promise.reject("clé refusée par TMDB") : original(cmd, args));
      try {
        await addBatch(batch(["Bluey"], 2));
      } finally {
        mod.invoke.mockImplementation(original);
      }
      expect(detectionHistory.entries[0]).toMatchObject({ title: "Bluey", outcome: "error", message: "clé refusée par TMDB", files: 2 });
      await cleanupAfterTest();
    }
  });
});

describe("pipeline de détection — scénario 7 : détection forcée sur la sélection (interrupteur coupé)", () => {
  it("pipeline de détection — scénario 7 : détection forcée sur la sélection (interrupteur coupé)", async () => {
    const resetBeforeTest = async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      calls.length = 0;
      cache.clear();
      networkUp = true;
      netRequests = 0;
      fetchedAt = "2026-10-25T09:30:00Z";
      filesStore.clearSession();
      detectionHistory.clear();
      filesStore.setLogger(() => {});
      filesStore.setDetectionEnabledProbe(() => true);
      vi.spyOn(prefs, "autoPresetFor").mockImplementation((_s, kind) =>
        kind === "animation_series" ? "p-anim-s" : kind === "anime" ? "p-anime" : null);
      await filesStore.listenKindLookup();
    };
    const cleanupAfterTest = async () => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    };
    // sans force : refusé ; avec force : refresh_kind{force:true}, verdict rangé UNIQUEMENT sur les fichiers visés
    {
      await resetBeforeTest();
      filesStore.setDetectionEnabledProbe(() => false);
      const paths = batch(["Bluey", "Naruto"], 2);
      await addBatch(paths);
      expect(lookupCalls()).toHaveLength(0);                       // détection coupée : rien ne part à l'ajout
  
      const refused = await filesStore.refreshKinds([paths[0]]);
      expect(refused.sent).toBe(0);
      expect(refused.error).toContain("désactivée");
      expect(refreshCalls()).toHaveLength(0);
  
      const r = await filesStore.refreshKinds([paths[0], paths[2]], { force: true });   // Bluey - 1 et Naruto - 1
      for (let i = 0; i < 3; i++) await tick();
      expect(r).toEqual({ sent: 2, error: null });
      expect(refreshCalls()).toHaveLength(1);
      expect(refreshCalls()[0].args).toMatchObject({ force: true });
      expect(refreshCalls()[0].args.queries).toHaveLength(2);
  
      expect(byPath(paths[0])).toMatchObject({ remote_state: "resolved" });
      expect(detectProfileKey(byPath(paths[0]))).toBe("animation_series");
      expect(detectProfileKey(byPath(paths[2]))).toBe("anime");
      // Les autres fichiers (même titre compris) ne sont pas touchés.
      expect(byPath(paths[1]).remote_kind).toBeUndefined();
      expect(byPath(paths[3]).remote_kind).toBeUndefined();
      expect(detectionHistory.entries.map((e) => e.command)).toEqual(["refresh", "refresh"]);
      await cleanupAfterTest();
    }
    // le paramètre force n'est envoyé qu'à refresh_kind forcé : l'actualisation normale reste inchangée
    {
      await resetBeforeTest();
      const [p] = batch(["Bluey"], 1);
      await addBatch([p]);
      await filesStore.refreshKinds([p]);
      expect("force" in refreshCalls()[0].args).toBe(false);
      expect("force" in lookupCalls()[0].args).toBe(false);
      await cleanupAfterTest();
    }
    // sans clé (le Rust refuse) : erreur lisible, aucun verdict
    {
      await resetBeforeTest();
      filesStore.setDetectionEnabledProbe(() => false);
      const mod: any = await import("@tauri-apps/api/core");
      const original = mod.invoke.getMockImplementation();
      mod.invoke.mockImplementation((cmd: string, args: any) =>
        cmd === "refresh_kind" ? Promise.reject("La détection distante est désactivée ou sans clé API (Paramètres › Détection).") : original(cmd, args));
      const [p] = batch(["Bluey"], 1);
      try {
        await addBatch([p]);
        const r = await filesStore.refreshKinds([p], { force: true });
        expect(r).toMatchObject({ sent: 0 });
        expect(r.error).toContain("sans clé API");
      } finally {
        mod.invoke.mockImplementation(original);
      }
      expect(byPath(p).remote_kind).toBeUndefined();
      await cleanupAfterTest();
    }
  });
});
