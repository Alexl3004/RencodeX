import { describe, it, expect } from "vitest";
import { avoidSource, isBesideSource, moveOutput, plainOutput } from "../outputPath";

const SRC = "D:\\Vidéos\\IMG_4821.mkv";

describe("sortie et fichier source", () => {
  it("la sortie ne vise jamais la source, casse et barres ignorées", () => {
    expect(avoidSource(SRC, SRC)).toBe("D:\\Vidéos\\IMG_4821 (1).mkv");
    expect(avoidSource("D:/vidéos/img_4821.MKV", SRC)).toBe("D:\\Vidéos\\IMG_4821 (1).mkv");
    expect(avoidSource(SRC, "D:\\Vidéos\\IMG_4821.mp4")).toBe("D:\\Vidéos\\IMG_4821.mp4");
    expect(avoidSource(SRC, "E:\\Sortie\\IMG_4821.mkv")).toBe("E:\\Sortie\\IMG_4821.mkv");
  });

  it("plainOutput ne retire que le « (1) » ajouté ici", () => {
    expect(plainOutput(SRC, "D:\\Vidéos\\IMG_4821 (1).mkv")).toBe(SRC);
    expect(plainOutput(SRC, "E:\\Sortie\\IMG_4821 (1).mkv")).toBe("E:\\Sortie\\IMG_4821 (1).mkv");
    expect(isBesideSource(SRC, "D:\\Vidéos\\IMG_4821 (1).mkv")).toBe(true);
    expect(isBesideSource(SRC, "D:\\Vidéos\\Autre (1).mkv")).toBe(false);
  });

  it("changer de dossier retire ou ajoute le « (1) »", () => {
    expect(moveOutput(SRC, "D:\\Vidéos\\IMG_4821 (1).mkv", "E:\\Sortie\\")).toBe("E:\\Sortie\\IMG_4821.mkv");
    expect(moveOutput(SRC, "E:\\Sortie\\IMG_4821.mkv", "D:\\Vidéos")).toBe("D:\\Vidéos\\IMG_4821 (1).mkv");
    expect(moveOutput(SRC, "E:\\Sortie\\Film (2024).mkv", "F:\\X")).toBe("F:\\X\\Film (2024).mkv");
  });
});
