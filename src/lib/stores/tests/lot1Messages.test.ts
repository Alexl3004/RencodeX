import { describe, it, expect, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve(undefined)) }));

import { aggregateFiles } from "../encoding/progressView";
import { unmatchedAudioLogs } from "../files/unmatchedAudio";
import { originalsNote, sourceActionFeedback } from "../encoding/sourceAction";
import { refusedNotice, refusedVideos } from "#lib/fileTable/videoFormats";
import { filesStore } from "../files/files.store.svelte";
import { notice } from "../app/notice.svelte";
import type { AppFile } from "../types";

const file = (status: string, size_mb: number) => ({ path: `${status}${size_mb}`, status, size_mb, sub_langs: [], external_subs: [] }) as unknown as AppFile;

describe("barre du bas", () => {
  it("le départ de l'estimation ne compte que les fichiers prêts", () => {
    const a = aggregateFiles([file("done", 1000), file("error", 500), file("ready", 200), file("ready", 100)]);
    expect(a).toMatchObject({ totalMb: 1800, readyMb: 300, readyCount: 2 });
  });
});

describe("audio sans langue choisie", () => {
  const wanted = new Set(["fre", "eng"]);
  const one = (filename: string, ...audio_langs: string[]) => ({ filename, audio_langs });

  it("vidéos ordinaires : une seule information pour tout l'ajout", () => {
    const logs = unmatchedAudioLogs(Array.from({ length: 6 }, (_, i) => one(`v${i}.mp4`, "und")), wanted);
    expect(logs).toHaveLength(1);
    expect(logs[0].level).toBe("info");
    expect(logs[0].msg).toContain("6 vidéos");
  });

  it("plusieurs langues étrangères : avertissement par fichier", () => {
    const logs = unmatchedAudioLogs([one("a.mkv", "ger", "pol"), one("b.mkv", "fre", "ger"), one("c.mkv")], wanted);
    expect(logs.map((l) => l.level)).toEqual(["warn"]);
    expect(logs[0].msg).toContain("a.mkv");
    expect(logs[0].msg).not.toMatch(/⚠|fallback/);
  });
});

describe("annulation : où sont les originaux", () => {
  const r = (outcome: string) => ({ source_action: { action: "move", outcome, message: "" } }) as never;
  it("suit ce qui a réellement été fait", () => {
    expect(originalsNote([null, undefined, r("kept"), r("failed")])).toBe("Vos fichiers d'origine sont intacts, à leur place.");
    expect(originalsNote([r("moved"), r("trashed"), r("trashed"), null])).toContain("1 a été déplacé, 2 sont dans la corbeille");
    expect(sourceActionFeedback({ action: "move", outcome: "failed", message: "Impossible" } as never).log).toBe("Impossible");
  });
});

describe("formats refusés", () => {
  it("compte les vidéos, pas les autres fichiers", () => {
    const refused = refusedVideos(["a.mp4", "b.VOB", "c.txt", "d.jpg", "sansextension"]);
    expect(refused).toEqual(["b.VOB"]);
    expect(refusedNotice(refused)).toBe("1 vidéo ignorée : format .vob non pris en charge");
    expect(refusedNotice(["a.vob", "b.rmvb", "c.rmvb"])).toBe("3 vidéos ignorées : formats .rmvb, .vob non pris en charge");
    expect(refusedNotice([])).toBe("");
  });

  it("le dit à l'écran quand on les ajoute", async () => {
    await filesStore.addFiles(["C:\\v\\x.vob", "C:\\v\\notes.txt"]);
    expect(notice.current?.text).toBe("1 vidéo ignorée : format .vob non pris en charge · 1 fichier ignoré : notes.txt n'est pas une vidéo.");
    expect(filesStore.files).toHaveLength(0);
  });
});
