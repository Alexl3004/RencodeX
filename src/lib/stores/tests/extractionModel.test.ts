import { describe, it, expect } from "vitest";
import {
  baseNameFor,
  defaultSelected,
  isTrackSelected,
  countPlan,
  trackBadges,
  summaryText,
  formatElapsed,
  fileName,
  isActivePhase,
  fileEndStatus,
  sanitizeExtractionOpts,
} from "../extraction/extractionModel";
import { trackId, type PlanTrack, type PlanFile } from "../extraction/extraction.types";

function track(over: Partial<PlanTrack> = {}): PlanTrack {
  return {
    key: "1", track_index: 0, language: "fre", title: "", codec: "subrip",
    is_image: false, forced: false, sdh: false, default: false,
    action: "text", extractable: true, note: null,
    desired_path: "C:\\o\\a.fre.srt", out_path: "C:\\o\\a.fre.srt", collision: "none",
    ...over,
  };
}

describe("baseNameFor", () => {
  it("nom source : sans extension, séparateurs Windows et POSIX", () => {
    expect(baseNameFor({ path: "C:\\v\\Show.S01E01.mkv" }, "source")).toBe("Show.S01E01");
    expect(baseNameFor({ path: "/v/Film.2020.mkv" }, "source")).toBe("Film.2020");
  });
  it("nom nettoyé : titre + SxxExx + source, espaces normalisés", () => {
    const f = { path: "C:\\v\\x.mkv", cleaned: { title: "Show", season_episode: "S01E01", source: "" } };
    expect(baseNameFor(f, "cleaned")).toBe("Show S01E01");
  });
  it("nom nettoyé indisponible → retombe sur le nom source", () => {
    expect(baseNameFor({ path: "C:\\v\\x.mkv" }, "cleaned")).toBe("x");
  });
});

describe("sélection par défaut", () => {
  it("jamais pour une piste non extractible ou déjà existante (skip)", () => {
    expect(defaultSelected(track({ extractable: false }), new Set(), true)).toBe(false);
    expect(defaultSelected(track({ collision: "exists_skip" }), new Set(), true)).toBe(false);
  });
  it("`und` décoché sauf option", () => {
    expect(defaultSelected(track({ language: "und" }), new Set(), false)).toBe(false);
    expect(defaultSelected(track({ language: "und" }), new Set(), true)).toBe(true);
  });
  it("ensemble de langues vide = toutes ; sinon filtre", () => {
    expect(defaultSelected(track({ language: "jpn" }), new Set(), false)).toBe(true);
    expect(defaultSelected(track({ language: "jpn" }), new Set(["fre"]), false)).toBe(false);
    expect(defaultSelected(track({ language: "fre" }), new Set(["fre"]), false)).toBe(true);
  });
  it("le choix manuel prime, sauf sur une piste non sélectionnable", () => {
    const ov = new Map([[trackId("p", "1"), false]]);
    expect(isTrackSelected("p", track(), ov, new Set(), false)).toBe(false);
    const ov2 = new Map([[trackId("p", "1"), true]]);
    expect(isTrackSelected("p", track({ language: "und" }), ov2, new Set(), false)).toBe(true);
    expect(isTrackSelected("p", track({ extractable: false }), ov2, new Set(), false)).toBe(false);
  });
});

describe("countPlan", () => {
  it("compte pistes sélectionnées, images ignorées et existantes", () => {
    const plan: PlanFile[] = [
      { path: "a", error: null, duration_secs: 1, tracks: [
        track({ key: "1" }),
        track({ key: "2", is_image: true, extractable: false, codec: "hdmv_pgs_subtitle" }),
        track({ key: "3", collision: "exists_skip" }),
      ] },
      { path: "b", error: null, duration_secs: 1, tracks: [track({ key: "1", language: "und" })] },
    ];
    const c = countPlan(plan, (p, t) => isTrackSelected(p, t, new Map(), new Set(), false));
    expect(c).toEqual({ files: 1, selected: 1, skippedImage: 1, exists: 1 });
  });
});

describe("libellés", () => {
  it("badges forced / SDH / défaut", () => {
    expect(trackBadges(track({ forced: true, sdh: true, default: true }))).toEqual(["FRE", "subrip", "forced", "SDH", "défaut"]);
  });
  it("résumé et durée", () => {
    const base = { results: [], ok: 1, skipped: 0, errors: 0, cancelled: false, elapsed_ms: 800 };
    expect(summaryText(base)).toBe("1 extrait");
    expect(summaryText({ ...base, ok: 3, skipped: 1, errors: 2 })).toBe("3 extraits · 1 ignoré · 2 erreurs");
    expect(summaryText({ ...base, ok: 2, cancelled: true })).toBe("Annulé — 2 sous-titres déjà extraits");
    expect(formatElapsed(800)).toBe("800 ms");
    expect(formatElapsed(2500)).toBe("2.5 s");
    expect(fileName("C:\\a\\b.mkv")).toBe("b.mkv");
  });
});

describe("isActivePhase", () => {
  it("running et paused sont actifs, le reste non", () => {
    expect(isActivePhase("running")).toBe(true);
    expect(isActivePhase("paused")).toBe(true);
    for (const p of ["idle", "probing", "ready", "done"] as const) expect(isActivePhase(p)).toBe(false);
  });
});

describe("fileEndStatus", () => {
  it("erreur prioritaire, tout ignoré = rien, sinon terminé", () => {
    expect(fileEndStatus(["ok", "error"])).toBe("error");
    expect(fileEndStatus(["skipped", "skipped"])).toBe("none");
    expect(fileEndStatus(["ok", "skipped"])).toBe("done");
    expect(fileEndStatus(["ok"])).toBe("done");
  });
});

describe("sanitizeExtractionOpts", () => {
  it("garde les valeurs valides", () => {
    expect(sanitizeExtractionOpts({ existsPolicy: "overwrite", includeTitle: true, includeUnd: true, imageMode: "copy" }))
      .toEqual({ existsPolicy: "overwrite", includeTitle: true, includeUnd: true, imageMode: "copy" });
  });
  it("valeurs inconnues ou entrée invalide → défauts", () => {
    const def = { existsPolicy: "skip", includeTitle: false, includeUnd: false, imageMode: "skip" };
    expect(sanitizeExtractionOpts({ existsPolicy: "boom", includeTitle: "oui", imageMode: "x" })).toEqual(def);
    expect(sanitizeExtractionOpts(null)).toEqual(def);
    expect(sanitizeExtractionOpts("texte")).toEqual(def);
  });
});
