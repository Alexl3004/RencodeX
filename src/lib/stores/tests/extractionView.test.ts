import { describe, expect, it } from "vitest";
import { buildList, doneLine, failures, langPicks, pickState, refsOf, rowAside, rowNotes, trackRole, usedSettings } from "#lib/stores/extraction/extractionView";
import { trackId, type ExtractSummary, type PlanFile, type PlanTrack } from "#lib/stores/extraction/extraction.types";

const track = (key: string, language: string, over: Partial<PlanTrack> = {}): PlanTrack => ({
  key, track_index: Number(key), language, title: "", codec: "ass", is_image: false, forced: false, sdh: false, default: false,
  action: "text", extractable: true, note: null, desired_path: "", out_path: `C:\\v\\x.${language}.srt`, collision: "none", ...over,
});
const plan = (path: string, tracks: PlanTrack[], error: string | null = null): PlanFile => ({ path, error, duration_secs: 60, tracks });
const named = (path: string, title: string, season_episode: string) => ({ path, filename: path, cleaned: { title, season_episode, source: "" } as never });

const FILES = new Map([
  ...["1", "2", "3"].map((n) => named(`m${n}.mkv`, "Monster", `S01E0${n}`)),
  named("n1.mkv", "Monster", "S02E01"),
  named("soul.mkv", "Soul", ""),
].map((f) => [f.path, f]));
const list = (...files: PlanFile[]) => buildList(files, (p) => FILES.get(p));
const subs = () => [track("2", "fre"), track("3", "eng")];
const season = () => list(plan("m1.mkv", subs()), plan("m2.mkv", subs()), plan("m3.mkv", [track("2", "fre")])).groups[0];
const all = (refs: ReturnType<typeof refsOf>) => new Set(refs.map((r) => trackId(r.path, r.track.key)));

describe("regroupement", () => {
  it("réunit les épisodes d'une saison, avec une ligne par sous-titre", () => {
    const { groups } = list(plan("m1.mkv", subs()), plan("m2.mkv", subs()), plan("soul.mkv", subs()));
    expect(groups.map((g) => [g.title, g.detail])).toEqual([["Monster", "2 épisodes"], ["Soul", "2 sous-titres"]]);
    expect(groups[0].rows.map((r) => [r.lang, r.refs.length])).toEqual([["Français", 2], ["Anglais", 2]]);
  });
  it("sépare deux saisons et les nomme ; un épisode seul garde son nom de fichier", () => {
    const { groups } = list(plan("m1.mkv", subs()), plan("m2.mkv", subs()), plan("n1.mkv", subs()));
    expect(groups.map((g) => g.title)).toEqual(["Monster, saison 1", "n1.mkv"]);
  });
  it("ne mélange ni forcés et complets, ni image et texte, ni deux pistes au même nom", () => {
    const t = () => [track("2", "fre", { forced: true }), track("3", "fre"), track("4", "fre"), track("5", "fre", { is_image: true })];
    expect(list(plan("m1.mkv", t()), plan("m2.mkv", t())).groups[0].rows.map((r) => r.refs.length)).toEqual([2, 2, 2, 2]);
  });
  it("met à part les fichiers sans sous-titre ou illisibles", () => {
    const l = list(plan("m1.mkv", []), plan("inconnu.mkv", [], "Lecture impossible"));
    expect(l.groups).toEqual([]);
    expect(l.empty.map((e) => [e.text, e.error])).toEqual([["m1.mkv ne contient aucun sous-titre.", false], ["inconnu.mkv : Lecture impossible", true]]);
  });
});

describe("textes d'une ligne", () => {
  it("dit le rôle en clair, sans répéter la langue", () => {
    expect(trackRole(track("1", "fre", { title: "French Forced", forced: true, default: true }))).toBe("Forcés, par défaut");
    expect(trackRole(track("1", "eng", { sdh: true }))).toBe("Pour malentendants");
    expect(trackRole(track("1", "fre", { title: "Français SRT" }))).toBe("");
    expect(trackRole(track("1", "fre", { title: "Français complet" }))).toBe("Complet");
  });
  it("signale les épisodes à part", () => {
    const g = season();
    expect(rowNotes(g.rows[1], g).map((n) => n.text)).toEqual(["Dans 2 épisodes, absent de E03"]);
    g.rows[0].refs[0].track.collision = "exists_skip";
    expect(rowNotes(g.rows[0], g).map((n) => n.text)).toEqual(["Déjà extrait pour E01, laissé tel quel"]);
  });
  it("explique une image et réunit les échecs de même raison", () => {
    const pgs = track("2", "fre", { codec: "hdmv_pgs_subtitle", is_image: true, extractable: false, action: "none" });
    const film = list(plan("soul.mkv", [pgs])).groups[0];
    expect(rowNotes(film.rows[0], film)[0].text).toBe("Image : ne peut pas devenir du texte");
    const g = season();
    const errors = { [trackId("m1.mkv", "2")]: "Piste abîmée", [trackId("m2.mkv", "2")]: "Piste abîmée" };
    expect(rowNotes(g.rows[0], g, errors)).toEqual([{ text: "E01, E02 : Piste abîmée", tone: "error" }]);
  });
  it("montre le format, puis l'écart, puis l'avancement", () => {
    const g = season();
    const row = g.rows[0];
    const picked = all(row.refs);
    expect(rowAside(row, g, picked, {}, "ready")).toEqual({ from: "ASS →", text: "SRT", tone: "" });
    expect(rowAside(row, g, new Set(), {}, "ready").tone).toBe("muted");
    picked.delete(trackId("m2.mkv", "2"));
    expect(rowAside(row, g, picked, {}, "ready").text).toBe("Sauf E02");
    picked.delete(trackId("m1.mkv", "2"));
    expect(rowAside(row, g, picked, {}, "ready").text).toBe("1 sur 3");
    const st = (a: string, b: string, c: string) => ({ [trackId("m1.mkv", "2")]: a, [trackId("m2.mkv", "2")]: b, [trackId("m3.mkv", "2")]: c }) as never;
    expect(rowAside(row, g, picked, st("ok", "running", "pending"), "running").text).toBe("1 sur 3");
    expect(rowAside(row, g, picked, st("ok", "ok", "ok"), "done")).toEqual({ from: "", text: "Extraits", tone: "ok" });
    expect(rowAside(row, g, picked, st("ok", "error", "ok"), "done")).toEqual({ from: "", text: "1 échec", tone: "error" });
    expect(rowAside(row, g, picked, st("ok", "cancelled", "cancelled"), "done").text).toBe("1 sur 3");
  });
});

describe("cases", () => {
  it("compte les pistes cochables seulement", () => {
    const g = season();
    g.rows[0].refs[0].track.collision = "exists_skip";
    expect(pickState(refsOf(g), all(g.rows[0].refs))).toEqual({ can: 4, on: 2, all: false, some: true });
    expect(pickState([], new Set())).toEqual({ can: 0, on: 0, all: false, some: false });
  });
  it("propose les langues dès qu'il y a plusieurs groupes", () => {
    expect(langPicks([season()])).toEqual([]);
    const l = list(plan("m1.mkv", subs()), plan("soul.mkv", [track("2", "fre"), track("3", "und")]));
    expect(langPicks(l.groups).map((p) => [p.lang, p.refs.length])).toEqual([["Français", 2], ["Anglais", 1], ["Langue inconnue", 1]]);
  });
});

describe("résumés", () => {
  const sum = (over: Partial<ExtractSummary>): ExtractSummary => ({ results: [], ok: 0, skipped: 0, errors: 0, cancelled: false, elapsed_ms: 0, zip_path: null, zip_error: null, ...over });
  it("décrit les réglages et la fin du lot", () => {
    expect(usedSettings({ format: "ass", naming: "cleaned", pathMode: "downloads", zip: true }).map((r) => r.value)).toEqual(["Téléchargements", "ASS, dans un .zip", "Titre et épisode seulement"]);
    const l = list(plan("m1.mkv", subs()), plan("m2.mkv", subs()));
    const ko = { path: "m2.mkv", key: "2", status: "error" as const, out_path: "", error: "Piste vide" };
    expect(failures(sum({ errors: 1, results: [ko] }), l)).toEqual([{ where: "Monster E02 · Français", reason: "Piste vide" }]);
    expect(failures(sum({ errors: 2, results: [ko, { ...ko, path: "m1.mkv" }] }), l)).toEqual([{ where: "2 sous-titres", reason: "Piste vide" }]);
    expect(doneLine(sum({ ok: 24 }))).toEqual({ text: "24 sous-titres extraits", tone: "ok" });
    expect(doneLine(sum({ ok: 23, errors: 1 }))).toEqual({ text: "23 extraits, 1 échec", tone: "warn" });
    expect(doneLine(sum({ cancelled: true })).text).toBe("Arrêté : rien n'a été extrait");
    expect(doneLine(sum({ ok: 3, zip_path: "C:\\v\\a.zip" })).text).toBe("3 extraits dans a.zip");
  });
});
