import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve(undefined)) }));

import { filesStore } from "../files/files.store.svelte";
import { prefs } from "../prefs/prefs.store.svelte";
import { losesSubs, summarizeTracks } from "../encoding/startRecap";
import type { AppFile, EncodeJob, StreamInfo } from "../types";

const sub = (index: number, language: string): StreamInfo => ({ index, codec_type: "subtitle", codec_name: "ass", language });
const file = (streams: StreamInfo[], extra: Partial<AppFile> = {}) => ({ path: "C:\\v\\ep01.mkv", streams, ...extra }) as unknown as AppFile;
const kept = (f: AppFile) => [...filesStore.subSelFor(f)].sort();

describe("sous-titres sans langue correspondante", () => {
  beforeEach(() => {
    filesStore.clearAll();
    prefs.setDefaultSubLangs(["fre"]);
    prefs.setKeepUnmatchedSubs(true);
  });

  it("garde tout quand aucun ne correspond, trie comme avant dès qu'un seul correspond", () => {
    const none = filesStore.trackSelFor(file([sub(1, "eng"), sub(2, "ger")]), "subs");
    expect([...none.langs].sort()).toEqual(["eng", "ger"]);
    expect([...none.unmatched!]).toEqual(["fre"]);
    expect(kept(file([sub(1, "eng"), sub(2, "fre")]))).toEqual(["fre"]);
  });

  it("réglage strict : seules les langues demandées", () => {
    prefs.setKeepUnmatchedSubs(false);
    expect(kept(file([sub(1, "eng")]))).toEqual(["fre"]);
  });

  it("aucune langue demandée = aucun sous-titre voulu", () => {
    prefs.setDefaultSubLangs([]);
    expect(kept(file([sub(1, "eng")]))).toEqual([]);
  });

  it("un choix fait à la main n'est jamais élargi", () => {
    const f = file([sub(1, "eng")]);
    filesStore.setFileLangSel(f.path, null, new Set(["ger"]));
    expect(kept(f)).toEqual(["ger"]);
  });

  it("un sous-titre externe ne compte que s'il est dans une langue demandée", () => {
    const ext = (language: string) => ({ external_subs: [{ path: "x.srt", language, title: "", codec: "subrip" }] }) as unknown as Partial<AppFile>;
    expect(kept(file([sub(1, "eng")], ext("fre")))).toEqual(["fre"]);
    expect(kept(file([sub(1, "eng")], ext("ger")))).toEqual(["eng"]);
  });

  it("l'extraction ne prend que les langues demandées", () => {
    expect([...filesStore.wantedSubsFor(file([sub(1, "eng")]))]).toEqual(["fre"]);
  });

  it("la revue repère un fichier qui perd tous ses sous-titres", () => {
    const job = (sub_langs: string[], external_subs: unknown[] = []) =>
      summarizeTracks({ streams: [sub(1, "eng")], audio_langs: [], sub_langs, external_subs } as unknown as EncodeJob);
    expect(losesSubs(job(["fre"]))).toBe(true);
    expect(losesSubs(job(["eng"]))).toBe(false);
    expect(losesSubs(job(["fre"], [{}]))).toBe(false);
  });
});
