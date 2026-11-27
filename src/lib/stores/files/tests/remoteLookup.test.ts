import { describe, it, expect } from "vitest";
import { applyKindLookup, buildLookupPlan, buildRefreshPlan, describeChange, lookupTitleOf, needsLookup } from "../remoteLookup";
import type { AppFile, KindLookup, RemoteKindResult } from "../../types";

const MIN = 60;
const remote = (o: Partial<RemoteKindResult> = {}): RemoteKindResult => ({
  provider: "tmdb", provider_id: 82728, media_type: "tv", title: "Bluey", year: 2018, is_animation: true,
  original_language: "en", origin_country: ["AU"], confidence: "exact", from_cache: false,
  fetched_at: "2026-10-25T09:30:00Z", stale: false, ...o,
});
const resolved = (o: Partial<RemoteKindResult> = {}): KindLookup => ({ state: "resolved", remote: remote(o) });

const file = (o: Partial<AppFile> = {}): AppFile => ({
  path: "C:\\TV\\Bluey\\Season 1\\Bluey - 12.mkv", filename: "Bluey - 12.mkv", size_mb: 1, duration_secs: 7 * MIN, fps: 24,
  audio_langs: ["eng"], sub_langs: [], streams: [{ index: 0, codec_type: "audio", codec_name: "aac", language: "eng" }] as any,
  status: "ready", output_name: "Bluey calculé", output_ext: ".mkv", sub_extract_status: "none", external_subs: [],
  cleaned: { title: "Bluey", season_episode: "E12", year: "" } as any, ...o,
});

const auto = (_s: unknown, kind: string | null) => (kind === "animation_series" ? "p-anim-s" : kind === "anime" ? "p-anime" : null);
const deps = { autoPresetFor: auto as any, nameFor: (f: AppFile) => `NOM[${f.preset_id ?? "-"}]` };

describe("buildLookupPlan", () => {
  it("buildLookupPlan", () => {
    // 24 épisodes d'une même série = UNE recherche (dédoublonnage côté front)
    {
      const files = Array.from({ length: 24 }, (_, i) =>
        file({ path: `C:\\TV\\Bluey\\Bluey - ${i + 1}.mkv`, cleaned: { title: "Bluey", season_episode: `E${i + 1}`, year: "" } as any }));
      const plan = buildLookupPlan(files);
      expect(plan.queries).toHaveLength(1);
      expect(plan.queries[0]).toMatchObject({ title: "Bluey", year: null, media_type: "tv", path: files[0].path });
      expect(plan.groups.get(files[0].path)).toHaveLength(24);
    }
    // titres, types ou années différents = recherches distinctes ; casse / accents ignorés pour le dédoublonnage
    {
      const a = file({ path: "a", cleaned: { title: "Le Roi Lion", season_episode: "", year: "1994" } as any, duration_secs: 90 * MIN });
      const b = file({ path: "b", cleaned: { title: "LE ROI LION", season_episode: "", year: "1994" } as any, duration_secs: 90 * MIN });
      const c = file({ path: "c", cleaned: { title: "Le Roi Lion", season_episode: "", year: "2019" } as any, duration_secs: 118 * MIN });
      const d = file({ path: "d", cleaned: { title: "Le Roi Lion", season_episode: "S01E01", year: "1994" } as any });
      const plan = buildLookupPlan([a, b, c, d]);
      expect(plan.queries.map((q) => [q.path, q.year, q.media_type])).toEqual([["a", 1994, "movie"], ["c", 2019, "movie"], ["d", 1994, "tv"]]);
      expect(plan.groups.get("a")).toEqual(["a", "b"]);
    }
    // seuls les fichiers prêts, sans verdict, non injoignables, hors `skip` sont envoyés
    {
      const files = [
        file({ path: "ok" }), file({ path: "queued", status: "queued" }), file({ path: "pending", status: "pending" }),
        file({ path: "done", status: "done" }), file({ path: "has", remote_kind: remote() }),
        file({ path: "down", remote_state: "unreachable" }), file({ path: "skipme", cleaned: { title: "Autre", season_episode: "E1", year: "" } as any }),
      ];
      const plan = buildLookupPlan(files, new Set(["skipme"]));
      expect([...plan.groups.keys()]).toEqual(["ok"]);
      expect(needsLookup(files[0])).toBe(true);
      expect(needsLookup(files[5])).toBe(false);
    }
    // sans titre exploitable, le fichier n'est pas envoyé (l'heuristique décide)
    {
      const f = file({ path: "C:\\Episode 03.mkv", cleaned: { title: "Episode 03", season_episode: "", year: "" } as any });
      expect(buildLookupPlan([f]).queries).toEqual([]);
    }
    // type inconnu → media_type null ; année lue dans cleaned.year
    {
      const f = file({ path: "x", cleaned: { title: "Heat", season_episode: "", year: "(1995)" } as any, duration_secs: 5 * MIN });
      expect(buildLookupPlan([f]).queries[0]).toMatchObject({ title: "Heat", year: 1995, media_type: null });
    }
  });
});

describe("lookupTitleOf", () => {
  it("titre nettoyé sinon dossier parent, en sautant Season / Saison / S01 / Specials", () => {
    expect(lookupTitleOf(file())).toBe("Bluey");
    const generic = { path: "C:\\TV\\Bluey\\Season 1\\Episode 03.mkv", cleaned: { title: "Episode 03" } as any };
    expect(lookupTitleOf(generic)).toBe("Bluey");
    expect(lookupTitleOf({ path: "C:\\TV\\Les Simpson\\Saison 02\\E03.mkv", cleaned: { title: "E03" } as any })).toBe("Les Simpson");
    expect(lookupTitleOf({ path: "C:\\TV\\Show\\S01\\12.mkv", cleaned: { title: "" } as any })).toBe("Show");
    expect(lookupTitleOf({ path: "E03.mkv", cleaned: { title: "E03" } as any })).toBeNull();
  });
});

describe("applyKindLookup", () => {
  const paths = (...p: string[]) => new Set(p);

  it("applyKindLookup", () => {
    // range le verdict, rejoue préréglage + nom, et décrit le changement
    {
      const f = file();
      const r = applyKindLookup([f], paths(f.path), resolved(), deps);
      expect(r.files[0]).toMatchObject({
        remote_kind: remote(), remote_state: "resolved", preset_id: "p-anim-s", preset_auto: true, output_name: "NOM[p-anim-s]",
      });
      expect(r.stored).toBe(1);
      expect(r.changes).toHaveLength(1);
      expect(r.changes[0]).toMatchObject({ profileBefore: "anime", profileAfter: "animation_series", source: "remote", presetChanged: true, nameChanged: true });
      expect(describeChange(r.changes[0])).toBe("Détection mise à jour · Bluey - 12.mkv · Série d'animation (base distante)");
    }
    // un verdict qui confirme l'heuristique est rangé mais ne génère aucune ligne de changement
    {
      // nom déjà à jour (le faux calcul de nom ne dépend que du préréglage, inchangé ici)
      const f = file({ output_name: "NOM[-]", cleaned: { title: "Show", season_episode: "E12", year: "" } as any });
      // Japonais + animation : l'heuristique disait déjà « animé »
      const r = applyKindLookup([f], paths(f.path), resolved({ original_language: "ja", origin_country: ["JP"], title: "Show" }), { ...deps, autoPresetFor: (() => null) as any });
      expect(r.files[0].remote_kind).toBeDefined();
      expect(r.changes).toEqual([]);
      expect(r.stored).toBe(1);
    }
    // jamais un fichier en file / en cours / terminé / pas analysé : ni verdict, ni préréglage, ni nom
    {
      for (const status of ["queued", "encoding", "done", "pending", "analysing"] as const) {
        const f = file({ status });
        const r = applyKindLookup([f], paths(f.path), resolved(), deps);
        expect(r.files[0]).toBe(f);
        expect(r.stored).toBe(0);
      }
    }
    // préréglage manuel conservé, verdict rangé quand même
    {
      const f = file({ preset_id: "manuel" });
      const r = applyKindLookup([f], paths(f.path), resolved(), deps);
      // le nom est recalculé avec le verdict (année / titre TMDB), le préréglage manuel ne bouge pas
      expect(r.files[0]).toMatchObject({ preset_id: "manuel", output_name: "NOM[manuel]", remote_state: "resolved" });
      expect(r.files[0].preset_auto).toBeUndefined();
    }
    // le verdict change le nom sans changer le préréglage (ex. année d'une fiche exacte) : nom recalculé
    {
      const f = file({ preset_id: "p", preset_auto: true, output_name: "Bluey S01E12" });
      const byYear = { autoPresetFor: (() => "p") as any, nameFor: (x: AppFile) => (x.remote_kind?.year ? `Bluey (${x.remote_kind.year}) S01E12` : "Bluey S01E12") };
      const r = applyKindLookup([f], paths(f.path), resolved(), byYear);
      expect(r.files[0]).toMatchObject({ preset_id: "p", output_name: "Bluey (2018) S01E12" });
    }
    // renommage manuel : le nom reste, même si le préréglage automatique change
    {
      const f = file({ output_name: "Mon nom", output_name_edited: true });
      const r = applyKindLookup([f], paths(f.path), resolved(), deps);
      expect(r.files[0]).toMatchObject({ preset_id: "p-anim-s", output_name: "Mon nom", output_name_edited: true });
      expect(r.changes[0]).toMatchObject({ presetChanged: true, nameChanged: false });
    }
    // ne touche que les chemins demandés
    {
      const a = file({ path: "a" }), b = file({ path: "b" });
      const r = applyKindLookup([a, b], paths("a"), resolved(), deps);
      expect(r.files[1]).toBe(b);
    }
    // disabled / pending / verdict mal formé : aucun effet
    {
      const f = file();
      for (const l of [
        { state: "disabled", remote: null }, { state: "pending", remote: null },
        { state: "resolved", remote: null }, { state: "resolved", remote: { title: "x" } as any },
      ] as KindLookup[]) {
        const r = applyKindLookup([f], paths(f.path), l, deps);
        expect(r.files[0]).toBe(f);
        expect(r.stored).toBe(0);
      }
    }
    // unreachable : marque les fichiers SANS verdict, n'écrase jamais un verdict existant, ne recalcule rien
    {
      const bare = file({ path: "bare" });
      const has = file({ path: "has", remote_kind: remote(), remote_state: "resolved" });
      const r = applyKindLookup([bare, has], paths("bare", "has"), { state: "unreachable", remote: null }, deps);
      expect(r.files[0]).toMatchObject({ remote_state: "unreachable" });
      expect(r.files[0].remote_kind).toBeUndefined();
      expect(r.files[0].preset_id).toBeUndefined();
      expect(r.files[1]).toBe(has);
      expect(r.changes).toEqual([]);
      expect(r.stored).toBe(1);
      // Marqué : plus candidat à une recherche automatique (aucune boucle)
      expect(needsLookup(r.files[0])).toBe(false);
    }
    // même verdict reçu deux fois (cache puis réseau) : second passage sans effet
    {
      const f = file();
      const once = applyKindLookup([f], paths(f.path), resolved(), deps);
      const twice = applyKindLookup(once.files, paths(f.path), resolved(), deps);
      expect(twice.files[0]).toBe(once.files[0]);
      expect(twice.stored).toBe(0);
    }
  });
});

describe("buildRefreshPlan (Actualiser les métadonnées)", () => {
  it("buildRefreshPlan (Actualiser les métadonnées)", () => {
    // inclut les fichiers déjà classés ou déclarés injoignables, que buildLookupPlan écarte
    {
      const files = [
        file({ path: "has", remote_kind: remote() }),
        file({ path: "down", remote_state: "unreachable" }),
        file({ path: "none", cleaned: { title: "Autre", season_episode: "E1", year: "" } as any }),
      ];
      expect(buildLookupPlan(files).queries.map((q) => q.path)).toEqual(["none"]);
      const plan = buildRefreshPlan(files, new Set(["has", "down"]));
      expect(plan.queries.map((q) => q.path)).toEqual(["has"]);       // même titre « Bluey » : dédoublonnés
      expect(plan.groups.get("has")).toEqual(["has", "down"]);
    }
    // ne vise que les chemins demandés
    {
      const files = [file({ path: "a" }), file({ path: "b", cleaned: { title: "Autre", season_episode: "E1", year: "" } as any })];
      expect(buildRefreshPlan(files, new Set(["b"])).queries.map((q) => q.path)).toEqual(["b"]);
    }
    // écarte les fichiers en file / en cours / terminés / pas encore analysés et ceux déjà en attente (`skip`)
    {
      const files = ["queued", "encoding", "done", "pending", "analysing"].map((status) => file({ path: status, status: status as any }))
        .concat([file({ path: "busy" }), file({ path: "ok", cleaned: { title: "Film", season_episode: "", year: "2001" } as any, duration_secs: 100 * MIN })]);
      const wanted = new Set(files.map((f) => f.path));
      const plan = buildRefreshPlan(files, wanted, new Set(["busy"]));
      expect(plan.queries.map((q) => q.path)).toEqual(["ok"]);
    }
    // fichier sans titre exploitable : ignoré
    {
      const f = file({ path: "C:\\x.mkv", cleaned: { title: "", season_episode: "", year: "" } as any });
      expect(buildRefreshPlan([f], new Set([f.path])).queries).toEqual([]);
    }
  });
});
