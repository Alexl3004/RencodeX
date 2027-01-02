import { describe, it, expect } from "vitest";
import type { AppFile } from "#lib/stores/types";
import {
  groupFiles, resolveGroupBy, hasSeriesMeta, seriesInfo, isGroupBy, GROUP_BY_VALUES, DEFAULT_GROUP_BY,
  NO_SERIES_LABEL, isWorkGroupKey, filterAndSortFiles,
} from "#lib/fileTable/sortFilter";

let n = 0;
function file(over: Record<string, unknown> = {}): AppFile {
  n++;
  return {
    path: `/v/f${n}.mkv`, filename: `f${n}.mkv`, size_mb: 100, duration_secs: 3000, fps: 24,
    audio_langs: [], sub_langs: [], streams: [], status: "ready",
    output_name: `f${n}`, output_ext: ".mkv", external_subs: [], sub_extract_status: "none",
    ...over,
  } as unknown as AppFile;
}
const ep = (title: string, se: string, over: Record<string, unknown> = {}) =>
  file({ cleaned: { title, season_episode: se }, ...over });
const movie = (title: string, over: Record<string, unknown> = {}) =>
  file({ cleaned: { title, season_episode: "" }, content_kind_override: "movie", animation_override: false, ...over });
const labels = (gs: ReturnType<typeof groupFiles>) => gs.map((g) => g.label);
const ids = (fs: AppFile[]) => fs.map((f) => f.path);

describe("GroupBy", () => {
  it("valeurs et défaut", () => {
    expect(GROUP_BY_VALUES).toEqual(["none", "season", "series", "status"]);
    expect(DEFAULT_GROUP_BY).toBe("season");
    expect(isGroupBy("series")).toBe(true);
    expect(isGroupBy("kind")).toBe(false);
    expect(isGroupBy(undefined)).toBe(false);
  });
});

const film2 = (filename: string) => file({ filename, cleaned: { title: filename, season_episode: "" }, content_kind_override: "movie", animation_override: false });

describe("seriesInfo / hasSeriesMeta / resolveGroupBy", () => {
  it("seriesInfo / hasSeriesMeta / resolveGroupBy", () => {
    // exige un titre ET un marqueur d'épisode
    {
      expect(seriesInfo(ep("Severance", "S02E03"))).toMatchObject({ title: "Severance", season: 2 });
      expect(seriesInfo(ep("One Piece", "E1180"))).toMatchObject({ season: null });
      expect(seriesInfo(ep("Severance", "s10e01"))?.season).toBe(10);
      expect(seriesInfo(movie("Inception"))).toBeNull();
      expect(seriesInfo(ep("", "S01E01"))).toBeNull();
      expect(seriesInfo(file())).toBeNull(); // fichier sans `cleaned`
    }
    // normalise le titre (casse, accents, ponctuation)
    {
      expect(seriesInfo(ep("Les Mystères d'Eté", "S01E01"))?.norm).toBe(seriesInfo(ep("les mysteres d ete.", "S01E02"))?.norm);
    }
    // repli sur « none » sans métadonnées de série ; « status » s'applique toujours
    {
      const films = [movie("A"), movie("B"), file()];
      expect(hasSeriesMeta(films)).toBe(false);
      expect(resolveGroupBy("season", films)).toBe("none");
      expect(resolveGroupBy("series", films)).toBe("none");
      expect(resolveGroupBy("status", films)).toBe("status");
      expect(resolveGroupBy("none", films)).toBe("none");
      expect(resolveGroupBy("season", [...films, ep("X", "S01E01")])).toBe("season");
      expect(resolveGroupBy("season", [])).toBe("none");
      // un film en plusieurs versions suffit à regrouper
      expect(resolveGroupBy("series", [...films, film2("x tmdb-5.mkv"), film2("y tmdb-5.mkv")])).toBe("series");
    }
  });
});

describe("groupFiles", () => {
  it("groupFiles", () => {
    // liste vide → aucun groupe ; « none » → un groupe sans segment d'en-tête
    {
      expect(groupFiles([], "season")).toEqual([]);
      const fs = [ep("A", "S01E01"), movie("B")];
      const g = groupFiles(fs, "none");
      expect(g).toHaveLength(1);
      expect(g[0].parts).toEqual([]);
      expect(g[0].files).toEqual(fs);
    }
    // season : un groupe par série et saison, saisons croissantes, ordre de la liste conservé dans le groupe
    {
      const a2e1 = ep("Severance", "S02E01"), a1e2 = ep("Severance", "S01E02"), a1e1 = ep("Severance", "S01E01");
      const b1e1 = ep("Dark", "S01E01");
      const g = groupFiles([a2e1, b1e1, a1e2, a1e1], "season");
      expect(g.map((x) => x.key)).toEqual(["season:severance:1", "season:severance:2", "season:dark:1"]);
      expect(g[0].files).toEqual([a1e2, a1e1]); // ordre d'entrée (déjà trié par l'appelant)
      expect(g[0].parts[0]).toBe("Severance");
      expect(g[0].parts[2]).toBe("Saison 1");
      expect(g[0].label).toBe(g[0].parts.join(" · "));
    }
    // season : l'en-tête est « Série · Type · Saison N », le type est commun à la série
    {
      const g = groupFiles([ep("Dark", "S01E01", { content_kind_override: "series", animation_override: false }),
                            ep("Dark", "S02E01", { content_kind_override: "series", animation_override: false })], "season");
      expect(labels(g)).toEqual(["Dark · Série · Saison 1", "Dark · Série · Saison 2"]);
    }
    // type majoritaire d'une série (une détection divergente ne scinde pas le groupe)
    {
      const k = (kind: string) => ({ content_kind_override: kind, animation_override: false });
      const g = groupFiles([ep("Dark", "S01E01", k("series")), ep("Dark", "S01E02", k("series")), ep("Dark", "S01E03", k("anime"))], "season");
      expect(g).toHaveLength(1);
      expect(g[0].parts[1]).toBe("Série");
    }
    // numérotation absolue (sans saison) : groupe sans « Saison », après les saisons numérotées
    {
      const g = groupFiles([ep("One Piece", "E1180", { content_kind_override: "anime" }), ep("One Piece", "S01E01", { content_kind_override: "anime" })], "season");
      expect(g.map((x) => x.key)).toEqual(["season:one piece:1", "season:one piece:-"]);
      expect(g[1].parts.some((p) => p.startsWith("Saison"))).toBe(false);
    }
    // series : une seule ligne par série, toutes saisons confondues
    {
      const fs = [ep("Dark", "S01E01"), ep("Dark", "S02E01"), ep("Lost", "S01E01")];
      const g = groupFiles(fs, "series");
      expect(g.map((x) => x.key)).toEqual(["series:dark:-", "series:lost:-"]);
      expect(g[0].files).toHaveLength(2);
      expect(g[0].parts.some((p) => p.startsWith("Saison"))).toBe(false);
    }
    // chaque film est une œuvre titrée, après les séries
    {
      const m = movie("Inception"), d = movie("Dune"), a = ep("Dark", "S01E01");
      const g = groupFiles([m, a, d], "season");
      expect(g.map((x) => x.parts[0])).toEqual(["Dark", "Inception", "Dune"]);
      expect(g[1].files).toEqual([m]);
      expect(g[1].key.startsWith("season:movie:")).toBe(true);
      expect(isWorkGroupKey(g[1].key)).toBe(true);
    }
    // deux fichiers du même film restent ensemble
    {
      const m1 = movie("Inception"), m2 = movie("Inception");
      const g = groupFiles([m1, m2], "series");
      expect(g).toHaveLength(1);
      expect(g[0].files).toEqual([m1, m2]);
    }
    // versions nommées différemment mais de même identifiant TMDB : un groupe ; identifiants différents : deux
    {
      const a = film2("Dune 2160p tmdb-5.mkv"), b = film2("Dune 1080p tmdb-5.mkv"), c = film2("Dune tmdb-6.mkv");
      expect(groupFiles([a, c, b], "series").map((g) => g.files)).toEqual([[a, b], [c]]);
    }
    // le reste sans série (ni film) va en dernier, dans « Sans série »
    {
      const m = movie("Inception"), x = file({ cleaned: { title: "Clip", season_episode: "" }, content_kind_override: "series" });
      const g = groupFiles([x, m], "series");
      expect(g.map((y) => y.parts[0])).toEqual(["Inception", NO_SERIES_LABEL]);
      expect(g.at(-1)!.files).toEqual([x]);
      expect(isWorkGroupKey(g.at(-1)!.key)).toBe(false);
    }
    // totaux : nombre de fichiers et taille cumulée
    {
      const g = groupFiles([ep("Dark", "S01E01", { size_mb: 1500 }), ep("Dark", "S01E02", { size_mb: 548 })], "season");
      expect(g[0].files).toHaveLength(2);
      expect(g[0].totalSizeMb).toBe(2048);
    }
    // status : ordre de STATUS_ORDER, un fichier « prêt » déjà dans la file compte « En file »
    {
      const done = file({ status: "done" }), err = file({ status: "error" }), rdy = file(), queued = file(), enc = file({ status: "encoding" });
      const g = groupFiles([done, err, rdy, queued, enc], "status", new Set([queued.path]));
      expect(g.map((x) => x.key)).toEqual(["status:encoding", "status:queued", "status:ready", "status:done", "status:error"]);
      expect(labels(g)).toEqual(["En cours", "En file", "Prêt", "Terminé", "Erreur"]);
      expect(ids(g[1].files)).toEqual([queued.path]);
    }
    // ne perd ni ne duplique aucun fichier, quel que soit le mode
    {
      const fs = [ep("A", "S01E01"), ep("A", "S02E01"), movie("M"), file({ status: "done" }), ep("B", "E10")];
      for (const m of ["none", "season", "series", "status"] as const) {
        const all = groupFiles(fs, m).flatMap((g) => g.files);
        expect(all).toHaveLength(fs.length);
        expect(new Set(all)).toEqual(new Set(fs));
      }
    }
    // les clés sont uniques et préfixées par le mode
    {
      const fs = [ep("A", "S01E01"), ep("A", "S02E01"), movie("M")];
      for (const m of ["season", "series", "status"] as const) {
        const keys = groupFiles(fs, m).map((g) => g.key);
        expect(new Set(keys).size).toBe(keys.length);
        expect(keys.every((k) => k.startsWith(`${m}:`))).toBe(true);
      }
    }
    // le tri s'applique à l'intérieur des groupes (tri → puis groupement)
    {
      const e1 = ep("Dark", "S01E01", { output_name: "b", size_mb: 10 });
      const e2 = ep("Dark", "S01E02", { output_name: "a", size_mb: 30 });
      const e3 = ep("Dark", "S01E03", { output_name: "c", size_mb: 20 });
      const sorted = filterAndSortFiles([e1, e2, e3], { status: "all", text: "", sort: { key: "size", dir: "desc" }, pending: new Set() });
      expect(groupFiles(sorted, "season")[0].files).toEqual([e2, e3, e1]);
    }
  });
});
