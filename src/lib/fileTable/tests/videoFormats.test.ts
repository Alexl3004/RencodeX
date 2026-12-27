import { describe, expect, it } from "vitest";
import explorerMenu from "../../../../src-tauri/src/commands/explorer_menu.rs?raw";
import hooks from "../../../../src-tauri/windows/hooks.nsh?raw";
import { KNOWN_VIDEO_EXTENSIONS, VIDEO_EXTENSIONS, isSupportedVideo } from "../videoFormats";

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
