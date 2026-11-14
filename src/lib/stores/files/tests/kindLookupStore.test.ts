import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ── Tauri simulé : `invoke` (analyse + recherche) et `listen` (événements du Rust) ─────────────────
const calls: { cmd: string; args: any }[] = [];
let lookupFails = false;
let refreshFails: string | null = null;
const handlers = new Map<string, (e: { payload: any }) => void>();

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
    if (cmd === "lookup_kinds" && lookupFails) return Promise.reject("boom");
    if (cmd === "refresh_kind" && refreshFails) return Promise.reject(refreshFails);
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
import type { AppFile, RemoteKindResult } from "../../types";

const remote = (o: Partial<RemoteKindResult> = {}): RemoteKindResult => ({
  provider: "tmdb", provider_id: 82728, media_type: "tv", title: "Bluey", year: 2018, is_animation: true,
  original_language: "en", origin_country: ["AU"], confidence: "exact", from_cache: false,
  fetched_at: "2026-10-25T09:30:00Z", stale: false, ...o,
});

let logs: string[] = [];
const emit = (name: string, payload: unknown) => handlers.get(name)!({ payload });
const lookupCalls = () => calls.filter((c) => c.cmd === "lookup_kinds");
/** Époque courante = celle de l'appel `lookup_kinds` le plus récent. */
const lastEpoch = () => lookupCalls().at(-1)!.args.epoch as number;
const tick = () => vi.advanceTimersByTimeAsync(0);

async function addBluey(n = 3) {
  const paths = Array.from({ length: n }, (_, i) => `/v/Bluey - ${i + 1}.mkv`);
  const run = filesStore.addFiles(paths);
  await tick();
  await tick();
  await run;
  await tick();
  return paths;
}
const byPath = (p: string): AppFile => filesStore.files.find((f) => f.path === p)!;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  calls.length = 0;
  logs = [];
  lookupFails = false;
  refreshFails = null;
  filesStore.clearSession();
  filesStore.setLogger((m) => logs.push(m));
  filesStore.setDetectionEnabledProbe(() => true);
  await filesStore.listenKindLookup();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("détection distante dans le store", () => {
  it("détection distante dans le store", async () => {
    const resetBeforeTest = async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      calls.length = 0;
      logs = [];
      lookupFails = false;
      refreshFails = null;
      filesStore.clearSession();
      filesStore.setLogger((m) => logs.push(m));
      filesStore.setDetectionEnabledProbe(() => true);
      await filesStore.listenKindLookup();
    };
    const cleanupAfterTest = async () => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    };
    // après un lot : UNE commande lookup_kinds, dédoublonnée, l'analyse n'attend pas le réseau
    {
      await resetBeforeTest();
      const paths = await addBluey(3);
      expect(filesStore.files).toHaveLength(3);
      expect(lookupCalls()).toHaveLength(1);
      expect(lookupCalls()[0].args.queries).toEqual([{ path: paths[0], title: "Bluey", year: null, media_type: "tv" }]);
      expect(typeof lookupCalls()[0].args.epoch).toBe("number");
      // Heuristique d'abord : Bluey - N → Animé (phase 1)
      expect(detectProfileKey(byPath(paths[0]))).toBe("anime");
      await cleanupAfterTest();
    }
    // détection désactivée côté front : aucune commande
    {
      await resetBeforeTest();
      filesStore.setDetectionEnabledProbe(() => false);
      await addBluey(2);
      expect(lookupCalls()).toHaveLength(0);
      await cleanupAfterTest();
    }
    // détection désactivée mais option cache activée : la commande part (lecture du cache seulement)
    {
      await resetBeforeTest();
      filesStore.setDetectionEnabledProbe(() => false);
      filesStore.setCacheLookupProbe(() => true);
      await addBluey(2);
      expect(lookupCalls()).toHaveLength(1);
      filesStore.setCacheLookupProbe(() => false);
      await cleanupAfterTest();
    }
    // verdict exact : rangé sur TOUS les fichiers du groupe, profil recalculé, ligne de journal, préréglage auto
    {
      await resetBeforeTest();
      vi.spyOn(prefs, "autoPresetFor").mockImplementation((_s, kind) => (kind === "animation_series" ? "p-anim-s" : null));
      const paths = await addBluey(3);
      logs.length = 0;
      emit("kind-lookup-result", { epoch: lastEpoch(), key: "tv:bluey", year: null, paths: [paths[0]], lookup: { state: "resolved", remote: remote() } });
      for (const p of paths) {
        expect(byPath(p)).toMatchObject({ remote_state: "resolved", preset_id: "p-anim-s", preset_auto: true });
        expect(byPath(p).remote_kind?.title).toBe("Bluey");
        expect(detectProfileKey(byPath(p))).toBe("animation_series");
      }
      expect(logs.filter((l) => l.startsWith("Détection mise à jour"))).toEqual(
        paths.map((p) => `Détection mise à jour · ${p.split("/").pop()} · Série d'animation (base distante)`),
      );
      await cleanupAfterTest();
    }
    // nom édité à la main : conservé à l'arrivée du verdict ; nom calculé : recalculé
    {
      await resetBeforeTest();
      vi.spyOn(prefs, "autoPresetFor").mockImplementation((_s, kind) => (kind === "animation_series" ? "p-anim-s" : null));
      const base = prefs.settingsFor(undefined);
      vi.spyOn(prefs, "settingsFor").mockImplementation((id) => ({ ...base, videoCodec: id === "p-anim-s" ? "h264" : base.videoCodec, videoMode: "encode" as any }));
      const paths = await addBluey(2);
      filesStore.renameFile(paths[0], "Nom édité");
      expect(byPath(paths[0]).output_name_edited).toBe(true);
      expect(byPath(paths[1]).output_name_edited).toBeUndefined();
      const before = byPath(paths[1]).output_name;
      emit("kind-lookup-result", { epoch: lastEpoch(), key: "k", year: null, paths: [paths[0]], lookup: { state: "resolved", remote: remote() } });
      expect(byPath(paths[0])).toMatchObject({ output_name: "Nom édité", output_name_edited: true, preset_id: "p-anim-s" });
      expect(byPath(paths[1]).preset_id).toBe("p-anim-s");
      expect(byPath(paths[1]).output_name).not.toBe(before);
      await cleanupAfterTest();
    }
    // valider le même nom n'est pas une édition ; un recalcul forcé des noms efface le drapeau
    {
      await resetBeforeTest();
      const [p] = await addBluey(1);
      filesStore.renameFile(p, byPath(p).output_name);
      expect(byPath(p).output_name_edited).toBeUndefined();
      filesStore.renameFile(p, "À moi");
      expect(byPath(p).output_name_edited).toBe(true);
      filesStore.refreshOutputNames();
      expect(byPath(p)).toMatchObject({ output_name: "À moi", output_name_edited: true });
      filesStore.refreshOutputNames({ force: true });
      expect(byPath(p).output_name_edited).toBeUndefined();
      expect(byPath(p).output_name).not.toBe("À moi");
      await cleanupAfterTest();
    }
    // fichier mis en file entre-temps : verdict ignoré, rien n'est recalculé
    {
      await resetBeforeTest();
      vi.spyOn(prefs, "autoPresetFor").mockImplementation((_s, kind) => (kind === "animation_series" ? "p-anim-s" : null));
      const paths = await addBluey(2);
      filesStore.files = filesStore.files.map((f) => (f.path === paths[1] ? { ...f, status: "queued" as const } : f));
      emit("kind-lookup-result", { epoch: lastEpoch(), key: "k", year: null, paths: [paths[0]], lookup: { state: "resolved", remote: remote() } });
      expect(byPath(paths[0]).remote_kind).toBeDefined();
      expect(byPath(paths[1]).remote_kind).toBeUndefined();
      expect(byPath(paths[1]).preset_id).toBeUndefined();
      await cleanupAfterTest();
    }
    // charge utile invalide : ignorée
    {
      await resetBeforeTest();
      const paths = await addBluey(1);
      const epoch = lastEpoch();
      emit("kind-lookup-result", { epoch, key: "k", year: null, paths, lookup: { state: "resolved", remote: { title: "mal formé" } } });
      emit("kind-lookup-result", { epoch, key: "k", year: null, paths, lookup: { state: "bidon", remote: null } });
      emit("kind-lookup-result", { epoch, key: "k", year: null, paths: "pas un tableau", lookup: { state: "resolved", remote: remote() } });
      expect(byPath(paths[0]).remote_kind).toBeUndefined();
      expect(byPath(paths[0]).remote_state).toBeUndefined();
      await cleanupAfterTest();
    }
    // époque révolue (liste vidée puis fichier ré-ajouté) : l'ancien résultat est ignoré
    {
      await resetBeforeTest();
      const paths = await addBluey(1);
      const oldEpoch = lastEpoch();
      filesStore.clearAll();                               // epoch++ : les recherches en vol sont abandonnées
      await addBluey(1);
      expect(lastEpoch()).toBeGreaterThan(oldEpoch);
      emit("kind-lookup-result", { epoch: oldEpoch, key: "k", year: null, paths, lookup: { state: "resolved", remote: remote() } });
      expect(byPath(paths[0]).remote_kind).toBeUndefined();
      emit("kind-lookup-result", { epoch: lastEpoch(), key: "k", year: null, paths, lookup: { state: "resolved", remote: remote() } });
      expect(byPath(paths[0]).remote_kind).toBeDefined();
      await cleanupAfterTest();
    }
    // état « disabled » : aucun effet, aucune ligne de journal
    {
      await resetBeforeTest();
      const paths = await addBluey(1);
      logs.length = 0;
      emit("kind-lookup-result", { epoch: lastEpoch(), key: "k", year: null, paths, lookup: { state: "disabled", remote: null } });
      emit("kind-lookup-done", { epoch: lastEpoch(), files: 1, groups: 1, resolved: 0, unreachable: 0, from_cache: 0, cancelled: false });
      expect(byPath(paths[0]).remote_kind).toBeUndefined();
      expect(byPath(paths[0]).remote_state).toBeUndefined();
      expect(logs).toEqual([]);
      await cleanupAfterTest();
    }
    // base injoignable : le fichier est marqué, heuristique conservée, pas de relance au lot suivant
    {
      await resetBeforeTest();
      const paths = await addBluey(2);
      emit("kind-lookup-result", { epoch: lastEpoch(), key: "k", year: null, paths: [paths[0]], lookup: { state: "unreachable", remote: null } });
      expect(byPath(paths[0])).toMatchObject({ remote_state: "unreachable" });
      expect(detectProfileKey(byPath(paths[0]))).toBe("anime");
      const n = lookupCalls().length;
      // Nouveau lot : seuls les NOUVEAUX fichiers sont interrogés, pas ceux déjà marqués
      const run = filesStore.addFiles(["/v/Autre - 1.mkv"]);
      await tick(); await tick(); await run; await tick();
      expect(lookupCalls()).toHaveLength(n + 1);
      expect(lookupCalls().at(-1)!.args.queries.map((q: any) => q.title)).toEqual(["Autre"]);
      await cleanupAfterTest();
    }
    // aucune réponse en 60 s : fichiers marqués injoignables, une ligne d'avertissement
    {
      await resetBeforeTest();
      const paths = await addBluey(2);
      vi.advanceTimersByTime(59_000);
      expect(byPath(paths[0]).remote_state).toBeUndefined();
      vi.advanceTimersByTime(1_500);
      for (const p of paths) expect(byPath(p).remote_state).toBe("unreachable");
      expect(logs.some((l) => l.includes("2 fichiers sans réponse"))).toBe(true);
      await cleanupAfterTest();
    }
    // la commande échoue : repli immédiat sur l'heuristique, sans boucle
    {
      await resetBeforeTest();
      lookupFails = true;
      const paths = await addBluey(1);
      expect(byPath(paths[0]).remote_state).toBe("unreachable");
      expect(logs.some((l) => l.includes("Détection distante indisponible"))).toBe(true);
      expect(lookupCalls()).toHaveLength(1);
      await cleanupAfterTest();
    }
    // kind-lookup-done : résumé journalisé, sans action sur les fichiers
    {
      await resetBeforeTest();
      const paths = await addBluey(1);
      logs.length = 0;
      emit("kind-lookup-done", { epoch: lastEpoch(), files: 1, groups: 1, resolved: 3, unreachable: 1, from_cache: 2, cancelled: false });
      expect(logs).toEqual(["Détection distante : 3 titres résolus (dont 2 en cache), 1 injoignable"]);
      expect(byPath(paths[0]).remote_kind).toBeUndefined();
      await cleanupAfterTest();
    }
    // session restaurée : « injoignable » d'hier est réessayé, un verdict obtenu est conservé
    {
      await resetBeforeTest();
      const mk = (path: string, extra: Partial<AppFile>): AppFile => ({
        path, filename: path.split("/").pop()!, size_mb: 1, duration_secs: 420, fps: 24, audio_langs: ["eng"], sub_langs: [],
        streams: [], status: "ready", output_name: "x", output_ext: ".mkv", sub_extract_status: "none", external_subs: [],
        cleaned: { title: "Bluey", season_episode: "E1", year: "" } as any, ...extra,
      });
      const saved = [
        mk("/v/down.mkv", { remote_state: "unreachable" }),
        mk("/v/known.mkv", { remote_kind: remote(), remote_state: "resolved" }),
      ];
      vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ v: 1, files: saved }), setItem: () => {}, removeItem: () => {} });
      try {
        await filesStore.restoreSession();
        await tick();
      } finally {
        vi.unstubAllGlobals();
      }
      expect(byPath("/v/down.mkv").remote_state).toBeUndefined();          // remis à zéro
      expect(byPath("/v/known.mkv")).toMatchObject({ remote_state: "resolved" });
      expect(byPath("/v/known.mkv").remote_kind?.title).toBe("Bluey");
      expect(lookupCalls()).toHaveLength(1);
      expect(lookupCalls()[0].args.queries.map((q: any) => q.path)).toEqual(["/v/down.mkv"]);   // seul le fichier sans verdict
      await cleanupAfterTest();
    }
  });
});

// ── Lot 5b : « Actualiser les métadonnées » ─────────────────────────────────────
const refreshCalls = () => calls.filter((c) => c.cmd === "refresh_kind");
const resolveFor = (paths: string[], o: Partial<RemoteKindResult> = {}) =>
  emit("kind-lookup-result", { epoch: lastEpoch(), key: "k", year: null, paths, lookup: { state: "resolved", remote: remote(o) } });

describe("refreshKinds (Actualiser les métadonnées)", () => {
  it("refreshKinds (Actualiser les métadonnées)", async () => {
    const resetBeforeTest = async () => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      calls.length = 0;
      logs = [];
      lookupFails = false;
      refreshFails = null;
      filesStore.clearSession();
      filesStore.setLogger((m) => logs.push(m));
      filesStore.setDetectionEnabledProbe(() => true);
      await filesStore.listenKindLookup();
    };
    const cleanupAfterTest = async () => {
      vi.restoreAllMocks();
      vi.useRealTimers();
    };
    // fichier DÉJÀ classé : envoie refresh_kind (pas lookup_kinds), le nouveau verdict remplace l'ancien
    {
      await resetBeforeTest();
      const [p] = await addBluey(1);
      resolveFor([p], { is_animation: false, confidence: "close", from_cache: true });
      expect(byPath(p).remote_kind?.confidence).toBe("close");
      const lookups = lookupCalls().length;
  
      const r = await filesStore.refreshKinds([p]);
      expect(r).toEqual({ sent: 1, error: null });
      expect(lookupCalls()).toHaveLength(lookups);
      expect(refreshCalls()).toHaveLength(1);
      expect(refreshCalls()[0].args.queries).toEqual([{ path: p, title: "Bluey", year: null, media_type: "tv" }]);
      expect(refreshCalls()[0].args.epoch).toBe(lastEpoch());
      expect(filesStore.isKindRefreshing(p)).toBe(true);
  
      resolveFor([p], { confidence: "exact", from_cache: false });
      expect(filesStore.isKindRefreshing(p)).toBe(false);
      expect(byPath(p).remote_kind).toMatchObject({ confidence: "exact", is_animation: true, from_cache: false });
      await cleanupAfterTest();
    }
    // fichier jamais détecté (base injoignable au premier passage) : relance quand même, badge « ? » → verdict
    {
      await resetBeforeTest();
      const [p] = await addBluey(1);
      emit("kind-lookup-result", { epoch: lastEpoch(), key: "k", year: null, paths: [p], lookup: { state: "unreachable", remote: null } });
      expect(byPath(p)).toMatchObject({ remote_state: "unreachable" });
      expect(byPath(p).remote_kind).toBeUndefined();
  
      expect(await filesStore.refreshKinds([p])).toEqual({ sent: 1, error: null });
      resolveFor([p]);
      expect(byPath(p)).toMatchObject({ remote_state: "resolved" });
      expect(byPath(p).remote_kind?.title).toBe("Bluey");
      await cleanupAfterTest();
    }
    // un groupe de fichiers du même titre : UNE recherche, tous les fichiers mis à jour
    {
      await resetBeforeTest();
      const paths = await addBluey(3);
      resolveFor([paths[0]]);
      await filesStore.refreshKinds(paths);
      expect(refreshCalls()[0].args.queries).toHaveLength(1);
      expect(paths.every((p) => filesStore.isKindRefreshing(p))).toBe(true);
      resolveFor([paths[0]], { is_animation: false, confidence: "close" });
      for (const p of paths) {
        expect(filesStore.isKindRefreshing(p)).toBe(false);
        expect(byPath(p).remote_kind?.confidence).toBe("close");
      }
      await cleanupAfterTest();
    }
    // réseau coupé pendant l'actualisation : le verdict déjà obtenu est conservé
    {
      await resetBeforeTest();
      const [p] = await addBluey(1);
      resolveFor([p]);
      await filesStore.refreshKinds([p]);
      emit("kind-lookup-result", { epoch: lastEpoch(), key: "k", year: null, paths: [p], lookup: { state: "unreachable", remote: null } });
      expect(filesStore.isKindRefreshing(p)).toBe(false);
      expect(byPath(p).remote_kind?.title).toBe("Bluey");
      expect(byPath(p).remote_state).toBe("resolved");
      await cleanupAfterTest();
    }
    // commande en erreur : message renvoyé, journal, verdict conservé, plus « en cours »
    {
      await resetBeforeTest();
      const [p] = await addBluey(1);
      resolveFor([p]);
      refreshFails = "Aucun fichier à actualiser.";
      const r = await filesStore.refreshKinds([p]);
      expect(r.sent).toBe(0);
      expect(r.error).toContain("Aucun fichier à actualiser.");
      expect(filesStore.isKindRefreshing(p)).toBe(false);
      expect(byPath(p).remote_kind).toBeDefined();
      expect(logs.some((l) => l.startsWith("Détection distante indisponible"))).toBe(true);
      await cleanupAfterTest();
    }
    // détection désactivée : erreur lisible, aucune commande
    {
      await resetBeforeTest();
      const [p] = await addBluey(1);
      filesStore.setDetectionEnabledProbe(() => false);
      const r = await filesStore.refreshKinds([p]);
      expect(r.sent).toBe(0);
      expect(r.error).toMatch(/désactivée/);
      expect(refreshCalls()).toHaveLength(0);
      await cleanupAfterTest();
    }
    // chemin inconnu : erreur lisible, aucune commande
    {
      await resetBeforeTest();
      await addBluey(1);
      const r = await filesStore.refreshKinds(["/v/inconnu.mkv"]);
      expect(r).toEqual({ sent: 0, error: "Fichier introuvable dans la liste." });
      expect(refreshCalls()).toHaveLength(0);
      await cleanupAfterTest();
    }
    // fichier en file : non actualisable
    {
      await resetBeforeTest();
      const [p] = await addBluey(1);
      resolveFor([p]);
      filesStore.files = filesStore.files.map((f) => (f.path === p ? { ...f, status: "queued" as const } : f));
      const r = await filesStore.refreshKinds([p]);
      expect(r.sent).toBe(0);
      expect(r.error).toMatch(/Aucun fichier actualisable/);
      expect(refreshCalls()).toHaveLength(0);
      await cleanupAfterTest();
    }
    // recherche déjà en cours pour ce fichier : pas de doublon
    {
      await resetBeforeTest();
      const [p] = await addBluey(1);          // lookup_kinds parti, sans réponse
      const r = await filesStore.refreshKinds([p]);
      expect(r).toEqual({ sent: 0, error: "Actualisation déjà en cours pour ce fichier." });
      expect(refreshCalls()).toHaveLength(0);
      resolveFor([p]);
      expect((await filesStore.refreshKinds([p])).sent).toBe(1);
      expect((await filesStore.refreshKinds([p])).error).toMatch(/déjà en cours/);
      expect(refreshCalls()).toHaveLength(1);
      await cleanupAfterTest();
    }
    // aucune réponse en 60 s : le fichier n'est plus « en cours »
    {
      await resetBeforeTest();
      const [p] = await addBluey(1);
      resolveFor([p]);
      await filesStore.refreshKinds([p]);
      vi.advanceTimersByTime(61_000);
      expect(filesStore.isKindRefreshing(p)).toBe(false);
      expect(byPath(p).remote_kind).toBeDefined();
      await cleanupAfterTest();
    }
    // liste vidée pendant l'actualisation : plus rien « en cours »
    {
      await resetBeforeTest();
      const [p] = await addBluey(1);
      resolveFor([p]);
      await filesStore.refreshKinds([p]);
      filesStore.clearAll();
      expect(filesStore.isKindRefreshing(p)).toBe(false);
      await cleanupAfterTest();
    }
  });
});
