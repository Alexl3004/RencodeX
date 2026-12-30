import { describe, expect, it } from "vitest";
import type { AppFile } from "../../types";
import { assignPersonal, isPersonal, looksPersonal, wrongCodecInName } from "../personalVideo";
import { personalDefault } from "../personalDefault.svelte";
import { keepVff } from "../outputName";

const f = (filename: string, extra: Partial<AppFile> = {}) => ({ path: `C:\\v\\${filename}`, filename, ...extra }) as AppFile;

describe("looksPersonal", () => {
  it.each(["20180117_212240.mp4", "VID_20240712_101500.mp4", "IMG_0042.MOV", "GOPR0123.MP4", "vacances été 2024 (1).mp4", "Noël 2023.mov", "vacances_plage.mp4"])("reconnaît %s", (n) => {
    expect(looksPersonal(f(n))).toBe(true);
  });
  it.each(["Vacances.2015.1080p.BluRay.x264.mkv", "Noel.2024.MULTi.1080p.WEB.mp4", "Le.Phare.2019.1080p.mkv", "2012.2009.1080p.mkv", "Show.S01E02.mp4", "Voyage.mkv"])("laisse %s à la détection", (n) => {
    expect(looksPersonal(f(n))).toBe(false);
  });
  it("s'efface devant une fiche TMDB sûre", () => {
    expect(looksPersonal(f("vacances.mp4", { remote_kind: { confidence: "exact" } as AppFile["remote_kind"] }))).toBe(false);
  });
});

describe("« Vidéos personnelles » choisi dans l'assistant (ALE-159)", () => {
  it("une vidéo ordinaire est personnelle, pas une version de film ou d'épisode", () => {
    personalDefault.set(true);
    try {
      expect(looksPersonal(f("chat qui dort.mp4"))).toBe(true);
      expect(looksPersonal(f("Le.Phare.2019.1080p.mp4"))).toBe(false);
      expect(looksPersonal(f("Show.S01E02.mp4"))).toBe(false);
    } finally { personalDefault.set(false); }
    expect(looksPersonal(f("chat qui dort.mp4"))).toBe(false);
  });
});

describe("isPersonal", () => {
  it("le choix de l'utilisateur prime dans les deux sens", () => {
    expect(isPersonal(f("Le.Phare.2019.mkv", { personal: true }))).toBe(true);
    expect(isPersonal(f("20180117_212240.mp4", { personal: false }))).toBe(false);
    expect(isPersonal(f("20180117_212240.mp4", { content_kind_override: "movie" }))).toBe(false);
  });
  it("revenir à l'automatique retire le champ", () => {
    const r = assignPersonal([f("a.mp4", { personal: true })], ["C:\\v\\a.mp4"], null, () => true);
    expect(r.changed).toBe(1);
    expect("personal" in r.files[0]).toBe(false);
  });
});

describe("wrongCodecInName", () => {
  it("signale un codec que la sortie n'aura pas", () => {
    expect(wrongCodecInName("vacances x264", "hevc", "encode")).toMatch(/H\.264.*H\.265/);
    expect(wrongCodecInName("film HEVC", "h264", "encode")).toMatch(/H\.265.*H\.264/);
  });
  it("se tait si le nom est juste, neutre, ou la vidéo copiée", () => {
    expect(wrongCodecInName("film x265", "hevc", "encode")).toBeNull();
    expect(wrongCodecInName("20180117_212240", "hevc", "encode")).toBeNull();
    expect(wrongCodecInName("vacances x264", "hevc", "copy")).toBeNull();
  });
});

describe("keepVff", () => {
  it("garde VFF quand la source le dit, sans toucher aux autres tags", () => {
    expect(keepVff("VF", "Le.Passeur.2021.VFF.1080p.mkv")).toBe("VFF");
    expect(keepVff("VF", "Le.Passeur.2021.FRENCH.1080p.mkv")).toBe("VF");
    expect(keepVff("MULTI", "Le.Passeur.2021.VFF.1080p.mkv")).toBe("MULTI");
  });
});
