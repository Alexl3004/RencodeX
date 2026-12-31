import { describe, expect, it } from "vitest";
import { addedSubRows, sideLeftText, sideNotice, sideSubOf, sideSubRows, withSubPatch, type SideFound, type SideSub, type SubFileSource } from "#lib/inspector/subtitleFilesModel";
import { fileNamer } from "#lib/inspector/trackGroupsModel";
import { deriveTracksForFile, externalDefaults, outputDefault } from "#lib/inspector/tracksModel";
import { derivePistesViews } from "#lib/inspector/pistesContext";
import type { CleanedName, ExternalSubtitleTrack } from "#lib/stores/types";
import { STREAMS, ctxOf, withEdits } from "./tracksFixtures";

const side = (name: string, link: SideFound["link"] = "name"): SideSub => sideSubOf({ path: `C:\\V\\${name}`, name, link });
const src = (n: number, subs: SideSub[], external_subs: ExternalSubtitleTrack[] = [], streams = STREAMS.slice(0, 3)): SubFileSource => {
  const filename = `Monster.S01E0${n}.mkv`;
  return {
    file: { path: `C:\\V\\${filename}`, filename, cleaned: { title: "Monster", season_episode: `S01E0${n}` } as CleanedName, external_subs },
    side: subs, after: derivePistesViews(ctxOf({ streams, subSel: new Set(["fre", "eng"]) })).after, defaults: external_subs.map(() => false),
  };
};
const rows = (list: SubFileSource[]) => sideSubRows(list, fileNamer(list.map((s) => s.file)));
const texts = (list: SubFileSource[]) => rows(list).map((r) => r.notes.map((n) => n.text));

describe("sideSubOf", () => {
  it("lit la langue, le drapeau et le format dans le nom", () => {
    expect(side("Film.fr.forced.srt").draft).toMatchObject({ language: "fre", forced: true, codec: "subrip", title: "Français (forcé)" });
    expect(side("Film.eng.ssa").draft).toMatchObject({ language: "eng", codec: "ass", title: "Anglais" });
    expect(side("Subs\\texte.srt").draft).toMatchObject({ language: "und", title: "" });
  });
});

describe("withSubPatch", () => {
  const t = side("Film.fr.srt").draft;
  it("un titre automatique suit la langue et le drapeau", () => {
    expect(withSubPatch(t, { language: "eng" }).title).toBe("Anglais");
    expect(withSubPatch(t, { forced: true }).title).toBe("Français (forcé)");
  });
  it("un titre écrit à la main reste ; vidé, il redevient automatique", () => {
    const own = withSubPatch(t, { title: "Fansub" });
    expect(withSubPatch(own, { language: "eng" }).title).toBe("Fansub");
    expect(withSubPatch(own, { title: "" }).title).toBe("Français");
  });
});

describe("une vidéo", () => {
  it("proposé décoché, avec le nom du fichier", () => {
    const [r] = rows([src(1, [side("Monster.S01E01.fr.srt")])]);
    expect(r).toMatchObject({ added: false, langLabel: "Français", format: "SRT", notes: [{ text: "Monster.S01E01.fr.srt" }] });
  });
  it("prévient d'un nom différent et d'une langue déjà présente", () => {
    expect(texts([src(1, [side("Subs\\2_French.srt", "alone")], [], STREAMS)])[0]).toEqual([
      "Subs\\2_French.srt", "Nom différent de la vidéo, seule dans son dossier : à vérifier",
    ]); // la piste française de la source est forcée : elle ne compte pas
    expect(texts([src(1, [side("a.en.srt")], [], STREAMS)])[0]).toContain("La vidéo a déjà des sous-titres en anglais");
  });
  it("ajouté : montre la piste telle qu'elle est réglée, et n'est pas listé deux fois", () => {
    const f = side("a.fr.srt");
    const s = src(1, [f], [{ ...f.draft, path: f.path.toUpperCase(), language: "eng", title: "Fansub", offset_ms: 1500 }, { path: "D:\\x\\b.srt", language: "und", codec: "subrip" }]);
    expect(rows([s])).toMatchObject([{ added: true, lang: "eng", title: "Fansub", notes: [{ text: "« Fansub », a.fr.srt, décalé de +1,5 s" }] }]);
    expect(addedSubRows(s)).toMatchObject([{ side: false, langLabel: "Langue inconnue", notes: [{ text: "b.srt" }, { text: "Choisissez sa langue", warn: true }] }]);
  });
});

describe("plusieurs vidéos", () => {
  it("un numéro d'épisode sans le bon titre reste à vérifier, pas un titre reconnu", () => {
    const doubt = (link: SideFound["link"]) => rows([src(1, [side("Show_E01.ita.ass", link)])])[0].notes.filter((n) => n.warn).map((n) => n.text);
    expect(doubt("title")).toEqual([]);
    expect(doubt("episode")).toEqual(["Même numéro d'épisode, titre différent : à vérifier"]);
  });

  const ep = (n: number, subs: SideSub[] = [side(`E0${n}.fr.srt`)], added = false) => src(n, subs, added ? subs.map((s) => s.draft) : []);
  it("une ligne par sous-titre commun, et les vidéos sans rien sont nommées", () => {
    expect(texts([ep(1), ep(2), ep(3)])).toEqual([["Trouvé pour les 3 fichiers"]]);
    expect(texts([ep(1), ep(2), ep(3, [])])).toEqual([["Trouvé pour 2 fichiers, pas pour E03"]]);
    expect(texts([ep(1, undefined, true), ep(2, undefined, true), ep(3, [])])).toEqual([["Ajouté à 2 fichiers, rien trouvé pour E03"]]);
    expect(texts([ep(1, undefined, true), ep(2, undefined, true)])).toEqual([["Ajouté aux 2 fichiers"]]);
  });
  it("ajouté à une partie : case intermédiaire", () => {
    expect(rows([ep(1, undefined, true), ep(2)])[0]).toMatchObject({ added: false, partly: true, notes: [{ text: "Ajouté à 1 fichier sur 2" }] });
  });
  it("sépare forcés et complets, et garde la ligne quand une langue est corrigée", () => {
    expect(rows([ep(1, [side("a.fr.srt"), side("a.fr.forced.srt")]), ep(2, [side("b.fr.srt"), side("b.fr.forced.srt")])]).map((r) => [r.items.length, r.isForced])).toEqual([[2, false], [2, true]]);
    const edited = { ...side("a.fr.srt"), draft: withSubPatch(side("a.fr.srt").draft, { language: "eng" }) };
    expect(rows([ep(1, [edited]), ep(2)])).toMatchObject([{ lang: "", langLabel: "Langues différentes" }]);
  });
  it("tête", () => {
    expect(sideLeftText(rows([ep(1), ep(2)]), 2)).toBe("1 sous-titre à côté des vidéos, pas encore ajouté");
    expect(sideLeftText(rows([ep(1, undefined, true)]), 1)).toBe("");
  });
});

it("sideNotice", () => {
  expect(sideNotice(3, [])).toBe("");
  expect(sideNotice(1, [1])).toBe("Sous-titre trouvé à côté de la vidéo");
  expect(sideNotice(20, [2])).toBe("Sous-titres trouvés à côté d'un fichier");
  expect(sideNotice(20, Array(14).fill(1))).toBe("Sous-titres trouvés à côté de 14 fichiers");
});

describe("sous-titre par défaut, pistes ajoutées comprises", () => {
  const run = (over: Parameters<typeof ctxOf>[0]) => {
    const ctx = ctxOf({ subSel: new Set(["fre", "eng"]), externalSubLangs: ["spa", "ger"], ...over });
    const model = deriveTracksForFile(ctx);
    return [STREAMS.filter((s) => s.codec_type === "subtitle").map((s) => outputDefault(s, ctx, model)), externalDefaults(ctx, model.subtitle)];
  };
  const wants = (defaultSubLang: string) => ({ settings: { ...ctxOf().settings, defaultSubLang } });
  it("la règle automatique peut le désigner", () => {
    expect(run(wants("ger"))).toEqual([[false, false], [false, true]]);
    expect(run(wants("eng"))).toEqual([[false, true], [false, false]]);
  });
  it("son étoile l'emporte sur la règle et sur l'étoile d'une piste de la vidéo", () => {
    expect(run({ ...wants("eng"), edits: withEdits({ edits: { "3": { default: true } } }), externalSubDefaults: [true, undefined] })).toEqual([[false, false], [true, false]]);
  });
  it("l'étoile d'une piste de la vidéo écarte la règle", () => {
    expect(run({ ...wants("ger"), edits: withEdits({ edits: { "3": { default: true } } }) })).toEqual([[true, false], [false, false]]);
  });
});
