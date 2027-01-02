import { describe, expect, it } from "vitest";
import type { AppFile } from "#lib/stores/types";
import type { StatusCounts } from "#lib/fileTable/sortFilter";
import { filesOfWork, seriesViews, statusViews, workKeys, workProgress, workSummary, workViews } from "#lib/fileTable/queueViewsModel";
import { queueViewsShown, QUEUE_VIEWS_MIN_WIDTH } from "#lib/stores/app/queueViews.svelte";

const counts = (over: Partial<StatusCounts> = {}): StatusCounts => ({
  all: 0, ready: 0, queued: 0, encoding: 0, done: 0, skipped: 0, cancelled: 0, check: 0, error: 0, ...over,
});

describe("statusViews", () => {
  it("statusViews", () => {
    // garde « Tous » et les vues non vides, dans l'ordre
    {
      const v = statusViews(counts({ all: 5, ready: 3, error: 2 }), "all");
      expect(v.map((x) => x.key)).toEqual(["all", "ready", "error"]);
      expect(v.find((x) => x.key === "error")?.tone).toBe("danger");
    }
    // garde la vue active même vide (pour pouvoir en sortir)
    {
      expect(statusViews(counts({ all: 2, ready: 2 }), "done").map((x) => x.key)).toEqual(["all", "ready", "done"]);
    }
  });
});

describe("seriesViews", () => {
  let n = 0;
  const f = (title: string, se: string) =>
    ({ path: `/v/${++n}.mkv`, filename: `${n}.mkv`, cleaned: { title, season_episode: se } }) as unknown as AppFile;

  it("compte les épisodes par série, dans l'ordre d'apparition, sans les films", () => {
    const v = seriesViews([f("Breaking Bad", "S02E01"), f("Severance", "S01E01"), f("breaking bad", "S02E02"), f("Dune", "")]);
    expect(v.map((x) => [x.title, x.count])).toEqual([["Breaking Bad", 2], ["Severance", 1]]);
    expect(v[0].norm).toBe("breaking bad");
  });
});

describe("queueViewsShown", () => {
  it("respecte le choix de l'utilisateur et se replie sous la largeur minimale", () => {
    expect(queueViewsShown(false, QUEUE_VIEWS_MIN_WIDTH)).toBe(true);
    expect(queueViewsShown(true, 1600)).toBe(false);
    expect(queueViewsShown(false, QUEUE_VIEWS_MIN_WIDTH - 1)).toBe(false);
  });
});

describe("workViews", () => {
  const ep = (title: string, se: string) =>
    ({ path: `/v/${title}${se}.mkv`, filename: "x.mkv", output_name: title, cleaned: { title, season_episode: se }, streams: [] }) as unknown as AppFile;
  const film = (title: string) =>
    ({ path: `/v/${title}.mkv`, filename: "x.mkv", output_name: title, cleaned: { title, season_episode: "" }, streams: [], content_kind_override: "movie", animation_override: false }) as unknown as AppFile;

  it("liste les séries puis les films, triés par titre", () => {
    const v = workViews([film("Past Lives"), ep("Dark", "S01E01"), film("Dune"), ep("Dark", "S01E02")]);
    expect(v.map((w) => [w.kind, w.title, w.count])).toEqual([
      ["series", "Dark", 2], ["movie", "Dune", 1], ["movie", "Past Lives", 1],
    ]);
    expect(v[1]).toMatchObject({ kind: "movie", path: "/v/Dune.mkv" });
  });
});

describe("versions d'un même film", () => {
  let n = 0;
  const film = (filename: string, title: string, year = "2026", over: Record<string, unknown> = {}) =>
    ({ path: `/f/${++n}.mkv`, filename, output_name: title, size_mb: 1024, status: "ready", audio_langs: [], cleaned: { title, year, season_episode: "" }, streams: [], content_kind_override: "movie", animation_override: false, ...over }) as unknown as AppFile;
  const tmdb = (id: number, media_type = "movie") => ({ remote_kind: { provider: "tmdb", provider_id: id, media_type } });

  it("même identifiant TMDB : une œuvre, avec son nombre de versions et sa taille totale", () => {
    const files = [
      film("Avengers.Doomsday.2026.2160p.DCP.{tmdb-1003596}.mkv", "Avengers Doomsday"),
      film("Avengers.Doomsday.2026.1080p.[tmdbid=1003596].mkv", "Avengers : Doomsday VO"),
      film("a.mkv", "Autre titre", "", tmdb(1003596)),
    ];
    const works = workViews(files);
    expect(works.map((w) => [w.kind, w.count])).toEqual([["movie", 3]]);
    expect(filesOfWork(files, works[0])).toEqual(files);
    expect(workSummary(works[0], files).content.replace(/\u00a0/g, " ")).toBe("3 versions · 3,00 Go");
  });
  it("deux films de même titre restent séparés ; sans identifiant, titre et année décident", () => {
    expect(workViews([film("Dune tmdb-841.mkv", "Dune"), film("Dune tmdb-438631.mkv", "Dune")])).toHaveLength(2);
    expect(workViews([film("a.mkv", "Dune", "1984"), film("b.mkv", "Dune", "2021")])).toHaveLength(2);
    expect(workViews([film("a.mkv", "Dune", "2021"), film("b.mkv", "dune", "2021")])).toHaveLength(1);
  });
  it("un fichier sans identifiant rejoint le seul film identifié du même nom, jamais l'un de plusieurs", () => {
    const sure = [film("a tmdb-841.mkv", "Dune", "1984"), film("b.mkv", "Dune", "1984")];
    expect(workViews(sure)).toHaveLength(1);
    expect(workViews([...sure, film("c tmdb-999.mkv", "Dune", "1984")])).toHaveLength(3);
  });
  it("l'identifiant d'une série ne sert pas de clé à un film", () => {
    expect(workViews([film("a.mkv", "Dune", "1984", tmdb(7, "tv")), film("b.mkv", "Alien", "1979", tmdb(7, "tv"))])).toHaveLength(2);
  });
});

describe("workProgress / workSummary", () => {
  let n = 0;
  const ep = (se: string, status: string, size = 1024) =>
    ({ path: `/w/${++n}.mkv`, filename: `${n}.mkv`, status, size_mb: size, audio_langs: [], cleaned: { title: "Severance", season_episode: se } }) as unknown as AppFile;

  it("compteur « terminés / total » et pastille d'état", () => {
    expect(workProgress([ep("S01E01", "ready"), ep("S01E02", "ready")])).toMatchObject({ countLabel: "2", tone: null });
    expect(workProgress([ep("S01E01", "done"), ep("S01E02", "ready")])).toMatchObject({ countLabel: "1/2", tone: null });
    expect(workProgress([ep("S01E01", "done"), ep("S01E02", "done")])).toMatchObject({ countLabel: "2", tone: "success" });
    expect(workProgress([ep("S01E01", "error"), ep("S01E02", "ready")]).tone).toBe("danger");
    // un fichier en cours prime sur une erreur ; un fichier du lot pas encore commencé ne compte pas comme « en cours »
    const running = ep("S01E02", "encoding");
    expect(workProgress([ep("S01E01", "error"), running]).tone).toBe("accent");
    expect(workProgress([ep("S01E01", "error"), running], new Set([running.path])).tone).toBe("danger");
  });

  it("résume saisons, épisodes, taille et avancement", () => {
    const files = [ep("S01E01", "done"), ep("S02E01", "ready"), ep("S03E04", "error")];
    const [w] = workViews(files);
    expect(filesOfWork(files, w)).toHaveLength(3);
    expect(workKeys(files)(files[0])).toBe(w.key);
    const s = workSummary(w, files);
    expect(s.title).toBe("Severance");
    expect(s.meta).toContain("Non identifié");
    expect(s.content.replace(/ /g, " ")).toBe("Saisons 1 à 3 · 3 épisodes · 3,00 Go");
    expect(s.progress.replace(/ /g, " ")).toBe("1 terminé · 1 erreur");
  });
});
