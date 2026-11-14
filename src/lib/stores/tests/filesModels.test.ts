import { describe, it, expect } from "vitest";
import { analysisConcurrency, runWithConcurrency } from "../files/concurrency";
import { toggled, without, reorder, patchExternalSub, normalizeOffsetMs, baseName } from "../files/fileOps";
import {
  assignFilePreset, releaseToAuto, assignContentKind, assignAnimation, reapplyAuto, dropPresetRefs, presetRefsOf, restorePresetRefs,
  canSetFilePreset, canSetContentKind,
} from "../files/presetAssign";
import {
  parseSession, planRestore, serializeSession, objToMap, mapToObj, pruneRecord, pruneSetMap, SESSION_VERSION,
} from "../files/sessionModel";
import { isNameLocked } from "../files/outputName";
import type { AppFile } from "../types";

const file = (o: Partial<AppFile> = {}): AppFile => ({
  path: "a.mkv", filename: "a.mkv", size_mb: 1, duration_secs: 60, fps: 24,
  audio_langs: [], sub_langs: [], streams: [{ index: 0, codec_type: "video", codec_name: "h264", language: "" } as any],
  status: "ready", output_name: "a", output_ext: ".mkv", sub_extract_status: "none", external_subs: [], ...o,
});

describe("concurrency", () => {
  it("concurrency", async () => {
    // borne le nombre de cœurs entre 2 et 8
    {
      expect(analysisConcurrency(1)).toBe(2);
      expect(analysisConcurrency(4)).toBe(4);
      expect(analysisConcurrency(64)).toBe(8);
    }
    // ne dépasse jamais la limite et traite tout
    {
      let live = 0, peak = 0, done = 0;
      await runWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async () => {
        live++; peak = Math.max(peak, live);
        await new Promise((r) => setTimeout(r, 2));
        live--; done++;
      });
      expect(done).toBe(7);
      expect(peak).toBeLessThanOrEqual(3);
    }
  });
});

describe("fileOps", () => {
  it("fileOps", () => {
    // toggled / without ne modifient pas l'original
    {
      const s = new Set(["a"]);
      expect([...toggled(s, "b")]).toEqual(["a", "b"]);
      expect([...toggled(s, "a")]).toEqual([]);
      expect([...without(s, "a")]).toEqual([]);
      expect([...s]).toEqual(["a"]);
    }
    // reorder déplace, et renvoie la même liste si rien à faire
    {
      const l = [file({ path: "1" }), file({ path: "2" }), file({ path: "3" })];
      expect(reorder(l, "1", "3").map((f) => f.path)).toEqual(["2", "3", "1"]);
      expect(reorder(l, "1", "1")).toBe(l);
      expect(reorder(l, "x", "1")).toBe(l);
    }
    // patchExternalSub ne touche que la piste visée
    {
      const l = [file({ external_subs: [{ path: "s1", language: "fre" } as any, { path: "s2", language: "eng" } as any] })];
      const r = patchExternalSub(l, "a.mkv", "s2", { language: "jpn" });
      expect(r[0].external_subs.map((s) => s.language)).toEqual(["fre", "jpn"]);
    }
    // normalizeOffsetMs / baseName
    {
      expect(normalizeOffsetMs(12.6)).toBe(13);
      expect(normalizeOffsetMs(NaN)).toBe(0);
      expect(baseName("C:\\v\\x.mkv")).toBe("x.mkv");
      expect(baseName("/v/x.mkv")).toBe("x.mkv");
    }
  });
});

describe("presetAssign", () => {
  it("presetAssign", () => {
    // assignFilePreset ignore les fichiers verrouillés et compte les changements
    {
      const l = [file({ path: "1" }), file({ path: "2", status: "encoding" }), file({ path: "3", preset_id: "q", preset_auto: true })];
      const r = assignFilePreset(l, ["1", "2", "3"], "p");
      expect(r.changed).toBe(2);
      expect(r.files[0].preset_id).toBe("p");
      expect(r.files[1].preset_id).toBeUndefined();
      expect(r.files[2].preset_auto).toBeUndefined(); // choix manuel : plus piloté par les règles
      expect(assignFilePreset(l, ["1"], null).changed).toBe(0);
    }
    // assignContentKind rejoue les règles auto mais pas sur un préréglage manuel
    {
      const auto = () => "auto-id";
      const l = [file({ path: "1" }), file({ path: "2", preset_id: "manual" })];
      const r = assignContentKind(l, ["1", "2"], "movie" as any, auto);
      expect(r.changed).toBe(2);
      expect(r.presetChanged).toBe(1);
      expect(r.files[0]).toMatchObject({ content_kind_override: "movie", preset_id: "auto-id", preset_auto: true });
      expect(r.files[1].preset_id).toBe("manual");
      expect(assignContentKind(r.files, ["1"], "movie" as any, auto).changed).toBe(0);
    }
    // assignAnimation pose / retire l'override
    {
      const r = assignAnimation([file()], ["a.mkv"], true, () => null);
      expect(r.files[0].animation_override).toBe(true);
      const back = assignAnimation(r.files, ["a.mkv"], null, () => null);
      expect("animation_override" in back.files[0]).toBe(false);
    }
    // reapplyAuto saute les préréglages manuels et les fichiers sans pistes
    {
      const l = [file({ path: "1" }), file({ path: "2", preset_id: "m" }), file({ path: "3", streams: [] })];
      const r = reapplyAuto(l, () => "x");
      expect(r.changed).toBe(1);
      expect(r.files[0].preset_id).toBe("x");
      expect(r.files[1].preset_id).toBe("m");
    }
    // dropPresetRefs
    {
      const r = dropPresetRefs([file({ preset_id: "p", preset_auto: true }), file({ path: "b", preset_id: "q" })], "p");
      expect(r.changed).toBe(1);
      expect(r.files[0].preset_id).toBeUndefined();
      expect(r.files[1].preset_id).toBe("q");
    }
    // restorePresetRefs annule dropPresetRefs (sauf fichier réattribué entre-temps)
    {
      const before = [file({ preset_id: "p", preset_auto: true }), file({ path: "b", preset_id: "p" }), file({ path: "c" })];
      const refs = presetRefsOf(before, "p");
      expect(refs).toEqual([{ path: before[0].path, auto: true }, { path: "b", auto: false }]);
      const dropped = dropPresetRefs(before, "p").files;
      dropped[1] = { ...dropped[1], preset_id: "q" };
      const r = restorePresetRefs(dropped, "p", refs);
      expect(r.changed).toBe(1);
      expect(r.files[0]).toMatchObject({ preset_id: "p", preset_auto: true });
      expect(r.files[1].preset_id).toBe("q");
      expect(r.files[2].preset_id).toBeUndefined();
    }
    // gardes d'éligibilité
    {
      expect(canSetFilePreset(file({ status: "queued" }))).toBe(false);
      expect(canSetFilePreset(file())).toBe(true);
      expect(canSetContentKind(file({ status: "analysing" }))).toBe(false);
    }
  });
});

describe("sessionModel", () => {
  it("sessionModel", () => {
    // round-trip des Map<string, Set>
    {
      const m = new Map([["a", new Set(["x", "y"])]]);
      expect(objToMap(mapToObj(m)).get("a")).toEqual(new Set(["x", "y"]));
    }
    // parseSession rejette l'illisible, l'autre version et la liste vide
    {
      expect(parseSession(null)).toBeNull();
      expect(parseSession("{nope")).toBeNull();
      expect(parseSession(JSON.stringify({ v: 99, files: [file()] }))).toBeNull();
      expect(parseSession(JSON.stringify({ v: SESSION_VERSION, files: [] }))).toBeNull();
      expect(parseSession(JSON.stringify({ v: SESSION_VERSION, files: [file()] }))).not.toBeNull();
    }
    // serializeSession → parseSession
    {
      const json = JSON.stringify(serializeSession({
        files: [file()], selAudioOverride: new Set(["fre"]), selSubsOverride: null,
        fileSelAudio: new Map(), fileSelSubs: new Map(),
        audioOverrides: {}, subOverrides: {}, regionOverrides: {}, trackEdits: {}, globalCodecOverride: {},
      }));
      expect(parseSession(json).selAudioOverride).toEqual(["fre"]);
    }
    // planRestore : disparus écartés, interrompus à ré-analyser, statuts transitoires remis à ready
    {
      const saved = [
        file({ path: "gone" }),
        file({ path: "half", status: "analysing" }),
        file({ path: "enc", status: "encoding", sub_extract_status: "extracting" }),
        file({ path: "dup" }),
      ];
      const r = planRestore(saved, new Set(["half", "enc", "dup"]), new Set(["dup"]));
      expect(r.missing).toBe(1);
      expect(r.interrupted.map((f) => f.path)).toEqual(["half"]);
      expect(r.usable.map((f) => f.path)).toEqual(["enc"]);
      expect(r.usable[0]).toMatchObject({ status: "ready", sub_extract_status: "none" });
    }
    // prune
    {
      const keep = new Set(["a"]);
      expect(pruneRecord({ a: 1, b: 2 }, keep)).toEqual({ a: 1 });
      expect([...pruneSetMap(new Map([["a", new Set<string>()], ["b", new Set<string>()]]), keep).keys()]).toEqual(["a"]);
    }
  });
});

describe("outputName", () => {
  it("isNameLocked", () => {
    expect(isNameLocked({ status: "encoding" })).toBe(true);
    expect(isNameLocked({ status: "done" })).toBe(true);
    expect(isNameLocked({ status: "ready" })).toBe(false);
  });
});

describe("releaseToAuto", () => {
  it("rend aux règles les seuls préréglages choisis à la main, sur les fichiers modifiables", () => {
    const l = [
      file({ path: "1", preset_id: "manual" }),
      file({ path: "2", preset_id: "auto", preset_auto: true }),
      file({ path: "3", preset_id: "manual", status: "done" }),
      file({ path: "4", preset_id: "manual" }),
    ];
    const r = releaseToAuto(l, ["1", "2", "3", "4"], (_s, _k) => null);
    expect(r.changed).toBe(2);
    expect(r.files[0].preset_id).toBeUndefined();            // aucune règle : réglages globaux
    expect(r.files[1]).toBe(l[1]);                           // déjà automatique : inchangé
    expect(r.files[2]).toBe(l[2]);                           // terminé : verrouillé
    const viaRule = releaseToAuto(l, ["4"], () => "remux").files[3];
    expect(viaRule).toMatchObject({ preset_id: "remux", preset_auto: true });
  });
});
