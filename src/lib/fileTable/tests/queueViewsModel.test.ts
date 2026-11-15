import { describe, expect, it } from "vitest";
import type { AppFile } from "#lib/stores/types";
import type { StatusCounts } from "#lib/fileTable/sortFilter";
import { seriesViews, statusViews, workViews } from "#lib/fileTable/queueViewsModel";
import { queueViewsShown, QUEUE_VIEWS_MIN_WIDTH } from "#lib/stores/app/queueViews.svelte";

const counts = (over: Partial<StatusCounts> = {}): StatusCounts => ({
  all: 0, ready: 0, queued: 0, encoding: 0, done: 0, skipped: 0, cancelled: 0, error: 0, ...over,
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
