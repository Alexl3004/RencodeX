import { describe, expect, it } from "vitest";
import { buildFeed, cleanText, feedCopyText, splitTime, type FeedEntry } from "../logFeed";

const start = { id: 1, kind: "start" as const, at: 0 };
const batch = { id: 2, kind: "batch" as const, at: 0 };
let n = 0;
const e = (msg: string, level: FeedEntry["level"] = "info", section: FeedEntry["section"] = start, detail?: string): FeedEntry =>
  ({ id: ++n, msg: `[00:12:0${n % 10}] ${msg}`, level, section, detail });

describe("logFeed", () => {
  it("sépare l'heure et nettoie les filets décoratifs", () => {
    expect(splitTime("[13:22:04] Bonjour")).toEqual({ time: "13:22:04", text: "Bonjour" });
    expect(cleanText("── Démarrage de l'encodage — 2 fichiers ──")).toBe("Démarrage de l'encodage — 2 fichiers");
    expect(cleanText("  [1/2] En file : a.mkv")).toBe("[1/2] En file : a.mkv");
  });

  it("regroupe les messages identiques consécutifs", () => {
    const feed = buildFeed([e("Dossier de sortie : D:\\x"), e("Dossier de sortie : D:\\x"), e("Autre"), e("Dossier de sortie : D:\\x")]);
    expect(feed).toHaveLength(1);
    expect(feed[0].lines.map((l) => [l.text, l.count])).toEqual([
      ["Dossier de sortie : D:\\x", 2], ["Autre", 1], ["Dossier de sortie : D:\\x", 1],
    ]);
    expect(feed[0].lines[0].times).toHaveLength(2);
  });

  it("ne fusionne pas des entrées qui portent un détail", () => {
    const feed = buildFeed([e("Échec", "error", start, "stderr 1"), e("Échec", "error", start, "stderr 2")]);
    expect(feed[0].lines).toHaveLength(2);
  });

  it("range par section, avec un bilan de la section", () => {
    const feed = buildFeed([e("Prêt"), e("Lancement", "info", batch), e("Piste absente", "warn", batch), e("Fin", "success", batch)]);
    expect(feed.map((s) => s.kind)).toEqual(["start", "batch"]);
    expect(feed[1].label).toMatch(/^Lot de /);
    expect(feed[1].summary).toBe("1 alerte · 3 messages");
  });

  it("filtre « Problèmes » et recherche ; les sections vides disparaissent", () => {
    const entries = [e("Prêt"), e("Piste absente", "warn", batch), e("Erreur ffmpeg", "error", batch)];
    const problems = buildFeed(entries, { problemsOnly: true });
    expect(problems.map((s) => s.kind)).toEqual(["batch"]);
    expect(problems[0].lines).toHaveLength(2);
    expect(buildFeed(entries, { query: "ffmpeg" })[0].lines.map((l) => l.text)).toEqual(["Erreur ffmpeg"]);
  });

  it("copie toutes les entrées filtrées, détail indenté", () => {
    const text = feedCopyText([e("A"), e("B", "error", start, "l1\nl2")], { problemsOnly: true });
    expect(text).toMatch(/B\n {4}l1\n {4}l2$/);
    expect(text).not.toMatch(/\] A/);
  });
});
