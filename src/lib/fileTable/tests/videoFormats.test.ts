import { describe, expect, it } from "vitest";
import explorerMenu from "../../../../src-tauri/src/commands/explorer_menu.rs?raw";
import hooks from "../../../../src-tauri/windows/hooks.nsh?raw";
import { KNOWN_VIDEO_EXTENSIONS, VIDEO_EXTENSIONS, isSupportedVideo, notVideoNotice } from "../videoFormats";

describe("formats vidéo acceptés", () => {
  it("même liste que le clic droit de l'Explorateur (Rust)", () => {
    const rust = /VIDEO_EXTENSIONS: \[&str; \d+\] = \[([^\]]+)\]/.exec(explorerMenu)?.[1] ?? "";
    expect([...rust.matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual([...VIDEO_EXTENSIONS]);
  });

  it("la désinstallation retire le clic droit de chaque extension", () => {
    for (const e of VIDEO_EXTENSIONS) expect(hooks).toContain(`SystemFileAssociations\\.${e}\\shell\\RenCodeX`);
  });

  it("aucun format à la fois accepté et refusé", () => {
    expect(new Set(KNOWN_VIDEO_EXTENSIONS).size).toBe(KNOWN_VIDEO_EXTENSIONS.length);
    expect(isSupportedVideo("C:\\v\\00012.MTS")).toBe(true);
    expect(isSupportedVideo("C:\\v\\film.vob")).toBe(false);
  });
});

describe("fichiers qui ne sont pas des vidéos (ALE-152)", () => {
  it("les nomme, seuls ou avec de vraies vidéos", () => {
    expect(notVideoNotice(["D:\\a\\liste_courses.txt"])).toBe("1 fichier ignoré : liste_courses.txt n'est pas une vidéo.");
    expect(notVideoNotice(["D:\\film.mkv", "D:\\a.txt", "D:\\b.jpg", "D:\\c.pdf"])).toBe("3 fichiers ignorés : a.txt, b.jpg et 1 autre ne sont pas des vidéos.");
    expect(notVideoNotice(["D:\\film.mkv"])).toBe("");
  });
  it("un sous-titre ajouté avec sa vidéo n'est pas annoncé comme ignoré", () => {
    expect(notVideoNotice(["D:\\film.mkv", "D:\\film.srt"])).toBe("");
    expect(notVideoNotice(["D:\\film.srt"])).toContain("film.srt n'est pas une vidéo");
  });
});
