import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve(undefined)) }));

import { ALL_LANGS, expandAllLangs, langCodesText } from "../allLangs";
import { filesStore } from "../../files/files.store.svelte";
import { unmatchedAudioLogs } from "../../files/unmatchedAudio";
import { langName } from "../../naming";
import { prefs } from "../../prefs/prefs.store.svelte";
import { cleanLangs } from "../autoTracks";
import type { AppFile, StreamInfo } from "../../types";

const track = (index: number, codec_type: "audio" | "subtitle", language: string): StreamInfo => ({ index, codec_type, codec_name: "x", language });
const file = (streams: StreamInfo[], extra: Partial<AppFile> = {}) => ({ path: "C:\\v\\ep01.mkv", streams, ...extra }) as unknown as AppFile;
const STREAMS = [track(1, "audio", "fre"), track(2, "audio", "pol"), track(3, "audio", "und"), track(4, "subtitle", "eng"), track(5, "subtitle", "ara")];

describe("toutes les langues", () => {
  beforeEach(() => {
    filesStore.clearAll();
    prefs.setKeepUnmatchedSubs(true);
    prefs.setDefaultAudioLangs([ALL_LANGS]);
    prefs.setDefaultSubLangs([ALL_LANGS]);
  });

  it("garde chaque piste du fichier, sans la signaler comme un repli", () => {
    const f = file(STREAMS);
    expect([...filesStore.audioSelFor(f)].sort()).toEqual(["fre", "pol", "und"]);
    expect([...filesStore.subSelFor(f)].sort()).toEqual(["ara", "eng"]);
    expect(filesStore.trackSelFor(f, "audio").unmatched).toBeUndefined();
    expect(filesStore.trackSelFor(f, "subs").unmatched).toBeUndefined();
  });

  it("vaut aussi avec le réglage strict des sous-titres", () => {
    prefs.setKeepUnmatchedSubs(false);
    expect([...filesStore.subSelFor(file(STREAMS))].sort()).toEqual(["ara", "eng"]);
  });

  it("l'extraction prend tous les sous-titres, et n'invente rien quand il n'y en a pas", () => {
    expect([...filesStore.wantedSubsFor(file(STREAMS))].sort()).toEqual(["ara", "eng"]);
    expect(filesStore.wantedSubsFor(file([STREAMS[0]])).size).toBe(0);
  });

  it("un choix fait à la main pour un fichier l'emporte", () => {
    const f = file(STREAMS);
    filesStore.setFileLangSel(f.path, new Set(["fre"]), null);
    expect([...filesStore.audioSelFor(f)]).toEqual(["fre"]);
  });

  it("ne laisse jamais sortir la marque vers le job", () => {
    for (const f of [file(STREAMS), file([])]) {
      expect(filesStore.audioSelFor(f).has(ALL_LANGS)).toBe(false);
      expect(filesStore.subSelFor(f).has(ALL_LANGS)).toBe(false);
    }
  });

  it("n'écrit pas d'avertissement « aucune piste dans les langues choisies »", () => {
    const a = { filename: "a.mkv", streams: [STREAMS[1], STREAMS[2]], audio_langs: ["pol", "ger"] } as never;
    expect(unmatchedAudioLogs([a], new Set([ALL_LANGS]))).toEqual([]);
  });

  it("se lit dans les résumés et passe par les exceptions enregistrées", () => {
    expect(langCodesText([ALL_LANGS], "aucune")).toBe("toutes");
    expect(langCodesText([], "aucune")).toBe("aucune");
    expect(langName(ALL_LANGS)).toBe("Toutes les langues");
    expect(cleanLangs([ALL_LANGS])).toEqual([ALL_LANGS]);
    expect([...expandAllLangs(new Set(["fre"]), ["eng"])]).toEqual(["fre"]);
  });
});
