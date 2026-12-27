import { describe, expect, it } from "vitest";
import type { AppFile } from "#lib/stores/types";
import { commonWork, mediaHead, totalClock, selectionTitle } from "../mediaHead";

const file = (over: Record<string, unknown> = {}) =>
  ({ filename: "Frieren S01E01.mkv", output_name: "Frieren S01E01", duration_secs: 1420, cleaned: { title: "Frieren", year: "2023", season_episode: "S01E01" }, ...over }) as unknown as AppFile;

describe("mediaHead", () => {
  it("un fichier : œuvre et épisode, puis année, type et durée", () => {
    expect(mediaHead([file()], "Animé")).toEqual({ title: "Frieren", episode: "S01E01", sub: "2023 · Animé · 23 min 40 s" });
  });
  it("sans titre nettoyé : le nom du fichier, sans épisode inventé", () => {
    const h = mediaHead([file({ cleaned: undefined, duration_secs: 0, output_name: "", filename: "IMG_4821.mov" })], "Film");
    expect(h.title).toContain("IMG_4821");
    expect(h.episode).toBe("");
    expect(h.sub).toBe("Film");
  });
  it("plusieurs fichiers : œuvre commune et durée totale", () => {
    const list = Array.from({ length: 6 }, () => file());
    expect(mediaHead(list, "")).toEqual({ title: "6 fichiers sélectionnés", episode: "", sub: "Frieren, saison 1 · 2 h 22 min" });
  });
  it("aucune œuvre commune : rien n'est inventé", () => {
    expect(commonWork([file(), file({ cleaned: { title: "Dune", year: "", season_episode: "" } })])).toBe("");
    expect(commonWork([file(), file({ cleaned: { title: "Frieren", year: "", season_episode: "S02E01" } })])).toBe("Frieren");
  });
  it("aucun fichier : une invite", () => expect(mediaHead([], "").title).toBe("Aucun fichier sélectionné"));
  it("durée totale", () => {
    expect(totalClock(0)).toBe("");
    expect(totalClock(8520)).toBe("2 h 22 min");
  });
});

describe("selectionTitle", () => {
  it("accords singulier / pluriel", () => {
    expect(selectionTitle(1)).toBe("1 fichier sélectionné");
    expect(selectionTitle(12)).toBe("12 fichiers sélectionnés");
  });
});
