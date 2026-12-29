import { describe, expect, it } from "vitest";
import { countSummary, fileAlerts, fileNamer, groupAlerts, groupByTracks, groupTitle, groupsHead, langSummary, lockedText, mergeTracks, type GroupEntry } from "#lib/inspector/trackGroupsModel";
import { derivePistesViews } from "#lib/inspector/pistesContext";
import type { AppFile, CleanedName, StreamInfo } from "#lib/stores/types";
import { STREAMS, ctxOf, st, withEdits } from "./tracksFixtures";

type Over = Parameters<typeof ctxOf>[0];
const entry = (name: string, se = "", over: Over = {}, status: AppFile["status"] = "ready", title = "Monster"): GroupEntry & { views: ReturnType<typeof derivePistesViews> } => {
  const ctx = ctxOf(over);
  return {
    file: { path: `C:\\V\\${name}`, filename: name, status, streams: ctx.streams as StreamInfo[], cleaned: { title, season_episode: se } as CleanedName },
    views: derivePistesViews(ctx),
  };
};
const ep = (n: number, over: Over = {}, season = 1) => entry(`Monster.S0${season}E0${n}.mkv`, `S0${season}E0${n}`, over);
const namer = (list: GroupEntry[]) => fileNamer(list.map((e) => e.file));
/** Piste 2 (audio français) retirée / piste 1 par défaut retirée. */
const NO_FR = { edits: withEdits({ edits: { "2": { included: false } } }) };
const merged = (list: GroupEntry[], mode: "after" | "before" | "diff" = "after") => mergeTracks(list, mode, namer(list));

describe("groupByTracks", () => {
  it("réunit les fichiers aux mêmes pistes, le plus grand groupe d'abord", () => {
    const other = ep(1, { streams: STREAMS.slice(0, 3) });
    const g = groupByTracks([other, ep(2), ep(3, NO_FR), ep(4)]);
    expect(g.map((x) => x.entries.map((e) => e.file.filename))).toEqual([["Monster.S01E02.mkv", "Monster.S01E03.mkv", "Monster.S01E04.mkv"], ["Monster.S01E01.mkv"]]);
  });
  it("sépare deux pistes de même langue dont la région diffère", () => {
    const vfq = STREAMS.map((s) => (s.index === 2 ? { ...s, region: "CA" } : s));
    expect(groupByTracks([ep(1), ep(2, { streams: vfq })])).toHaveLength(2);
  });
  it("laisse un fichier verrouillé seul et à la fin", () => {
    const g = groupByTracks([entry("a.mkv", "", {}, "done"), entry("b.mkv"), entry("c.mkv")]);
    expect(g.map((x) => [x.locked, x.entries.length])).toEqual([[false, 2], [true, 1]]);
  });
  it("la clé ne dépend pas des réglages", () => {
    expect(groupByTracks([ep(1)])[0].key).toBe(groupByTracks([ep(1, NO_FR)])[0].key);
  });
});

describe("fileNamer", () => {
  it("écrit les suites d'épisodes", () => {
    const l = [1, 2, 3, 5, 7, 8].map((n) => ep(n));
    const name = namer(l);
    expect(name(l.map((e) => e.file))).toBe("E01 à E03, E05, E07, E08");
    expect(groupTitle([l[0].file], name)).toBe("1 fichier : E01");
  });
  it("ajoute la saison quand il y en a plusieurs", () => {
    const l = [ep(1), ep(1, {}, 2)];
    expect(namer(l)([l[1].file])).toBe("S02E01");
  });
  it("revient aux noms de fichiers dès que le numéro serait ambigu", () => {
    const films = [entry("Soul.mkv"), entry("Up.mkv")];
    expect(groupTitle([films[0].file], namer(films))).toBe("Soul.mkv");
    expect(groupTitle(films.map((e) => e.file), namer(films))).toBe("2 fichiers");
    const mixed = [ep(1), entry("Autre.S01E02.mkv", "S01E02", {}, "ready", "Autre")];
    expect(namer(mixed)([mixed[0].file])).toBeNull();
    const twice = [ep(1), entry("Monster.S01E01.v2.mkv", "S01E01")];
    expect(namer(twice)([twice[0].file])).toBeNull();
  });
});

describe("mergeTracks", () => {
  it("fichiers réglés pareil : aucune note", () => {
    const m = merged([ep(1), ep(2)]);
    expect(m.tracks.map((t) => t.index)).toEqual([0, 1, 2, 3, 4]);
    expect([...m.cells.values()].flatMap((c) => c.notes)).toEqual([]);
    expect(m.exceptions.size).toBe(0);
  });
  it("dit où une piste n'est pas gardée", () => {
    const m = merged([ep(1), ep(2), ep(3, NO_FR)]);
    expect(m.tracks.find((t) => t.index === 2)?.included).toBe(true);
    expect(m.cells.get(2)).toMatchObject({ keptPartly: true, notes: expect.arrayContaining(["Gardée, sauf dans E03"]) });
    expect(m.exceptions.get("C:\\V\\Monster.S01E03.mkv")).toContain("FRE audio retiré");
  });
  it("gardée dans une minorité de fichiers", () => {
    expect(merged([ep(1), ep(2, NO_FR), ep(3, NO_FR)]).cells.get(2)?.notes).toContain("Gardée seulement dans E01");
  });
  it("retirée partout : la ligne est décochée, sans note", () => {
    const m = merged([ep(1, NO_FR), ep(2, NO_FR)]);
    expect(m.tracks.find((t) => t.index === 2)?.included).toBe(false);
    expect(m.cells.get(2)?.notes).toEqual([]);
  });
  it("un drapeau posé dans une partie des fichiers n'est pas annoncé comme acquis", () => {
    const noForced = withEdits({ edits: { "3": { forced: false } } });
    const m = merged([ep(1), ep(2), ep(3, { edits: noForced })]);
    expect(m.tracks.find((t) => t.index === 3)?.isForced).toBe(false);
    expect(m.cells.get(3)).toMatchObject({ forcedPartly: "dans 2 fichiers sur 3", notes: ["Forcés, sauf dans E03"] });
  });
  it("langue corrigée dans un seul fichier", () => {
    const m = merged([ep(1), ep(2), ep(3, { subLangOv: { "4": "spa" } })]);
    expect(m.tracks.find((t) => t.index === 4)?.lang).toBe("eng");
    expect(m.cells.get(4)).toMatchObject({ langDiffers: true, notes: expect.arrayContaining(["Langue différente dans E03"]) });
  });
  it("titres différents : aucun n'est montré comme commun", () => {
    const named = STREAMS.map((s) => (s.index === 4 ? { ...s, title: "Signs & Songs" } : s));
    const m = merged([ep(1), ep(2, { streams: named })]);
    expect(m.tracks.find((t) => t.index === 4)?.title).toBe("");
    expect(m.cells.get(4)).toMatchObject({ titleDiffers: true, notes: ["Titre différent selon les fichiers"] });
  });
  it("source : les réglages n'y paraissent pas", () => {
    const m = merged([ep(1), ep(2, NO_FR)], "before");
    expect(m.cells.get(2)?.notes).toEqual([]);
    expect(m.exceptions.size).toBe(0);
  });
  it("vidéo absente du même rang dans un fichier : ignorée pour lui", () => {
    const shifted = [st(9, "video", "hevc", "und"), ...STREAMS.slice(1)];
    expect(merged([ep(1), ep(2, { streams: shifted })]).tracks.map((t) => t.index)).toEqual([0, 1, 2, 3, 4]);
  });
});

describe("textes", () => {
  it("tête de l'onglet", () => {
    const one = groupByTracks([ep(1), ep(2)]);
    const after = one[0].entries[0].views.after;
    expect(groupsHead(one, after, 0, "after", 1)).toEqual({ title: "2 pistes audio, 1 sous-titre", note: "Mêmes pistes dans les 2 fichiers, 1 réglé autrement" });
    const other = ep(3, { streams: STREAMS.slice(0, 3) });
    expect(groupsHead(groupByTracks([ep(1), ep(2), other]), after, 0, "after", 0)).toEqual({ title: "2 fichiers sur 3 ont les mêmes pistes", note: "1 fichier est à part, plus bas" });
    const done = entry("d.mkv", "", {}, "done");
    expect(groupsHead(groupByTracks([ep(1), other, done]), after, 0, "after", 0)).toEqual({ title: "2 fichiers, tous différents", note: "Cliquez sur un fichier pour voir ses pistes. 1 autre n'est plus modifiable" });
    expect(groupsHead(groupByTracks([ep(1), done]), after, 0, "after", 0).title).toBe("1 fichier modifiable sur 2");
    expect(groupsHead(groupByTracks([done, entry("e.mkv", "", {}, "queued")]), [], 0, "after", 0).title).toBe("2 fichiers verrouillés");
  });
  it("résumés d'un groupe", () => {
    const t = ep(1, NO_FR).views.after;
    expect(langSummary(t, ["Espagnol"])).toBe("Audio : jpn. Sous-titres : fre, espagnol");
    expect(langSummary([])).toBe("Audio : aucun. Sous-titres : aucun");
    expect(countSummary(t, 0, "after")).toBe("1 piste audio, 1 sous-titre, 2 retirées");
    expect(countSummary(t, 1, "before")).toBe("2 pistes audio, 2 sous-titres");
  });
  it("alertes : une fois chacune, fichiers nommés s'ils ne sont pas tous concernés", () => {
    const l = [ep(1), ep(2)];
    const files = l.map((e) => e.file);
    expect(groupAlerts([{ file: files[0], alerts: ["A", "B"] }, { file: files[1], alerts: ["A"] }], namer(l))).toEqual(["A", "E01 : B"]);
  });
  it("alertes d'un fichier : pas de son", () => {
    const e = ep(1, { edits: withEdits({ edits: { "1": { included: false }, "2": { included: false } } }) });
    expect(fileAlerts({}, e.views.model, e.views.after)).toContain("Le fichier final n'aura pas de son.");
  });
  it("fichier verrouillé", () => expect(lockedText("done")).toBe("Déjà encodé : ses pistes ne changent plus"));
});
