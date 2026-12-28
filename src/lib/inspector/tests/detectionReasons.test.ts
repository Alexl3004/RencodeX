import { describe, expect, it } from "vitest";
import { resolveDetection } from "#lib/stores/files/resolveDetection";
import { explainReasons } from "../detectionReasons";

type In = Parameters<typeof resolveDetection>[0];
const input = (over: Record<string, unknown>) =>
  ({ filename: "x.mkv", path: "D:\\x.mkv", audio_langs: [], duration_secs: 0, streams: [], ...over }) as unknown as In;
const remote = (over: Record<string, unknown>) => ({ title: "Dune", year: 2021, confidence: "exact", is_animation: false, original_language: "en", origin_country: [], provider_id: 1, media_type: "movie", ...over });
/** Raisons RÉELLES du calcul : le test casse si un libellé d'origine change sans sa traduction. */
const explained = (over: Record<string, unknown>) => explainReasons(resolveDetection(input(over)).reasons);
const RAW = /heuristique|base \(|score |override|→/;

describe("explainReasons", () => {
  it("animé d'après les pistes et la durée", () => {
    const v = explained({ audio_langs: ["jpn"], duration_secs: 1420, cleaned: { title: "Frieren", year: "", season_episode: "S01E01" } });
    expect(v.score).toBe("5 points, seuil 3");
    expect(v.lines.map((l) => l.text)).toEqual(["Une piste audio japonaise", "Le japonais en première piste audio", "Pas d'audio anglais", "Une durée d'épisode d'animé"]);
  });
  it("film et série : le numéro d'épisode décide", () => {
    expect(explained({}).lines).toEqual([{ text: "Pas de numéro d'épisode dans le nom", against: false }]);
    expect(explained({ cleaned: { title: "X", year: "", season_episode: "S01E01" } }).lines[0].text).toBe("Un numéro d'épisode dans le nom");
  });
  it("indice contraire signalé", () => {
    const v = explained({ audio_langs: ["jpn", "eng"], duration_secs: 3000, cleaned: { title: "X", year: "", season_episode: "S01E01" } });
    expect(v.lines).toContainEqual({ text: "Une durée longue pour un épisode d'animé", against: true });
    expect(v.score).toContain("animé écarté");
  });
  it("choix manuel et fiche TMDB", () => {
    expect(explained({ content_kind_override: "anime" }).lines[0].text).toBe("Vous avez choisi le type « Animé »");
    expect(explained({ remote_kind: remote({}) }).lines.map((l) => l.text)).toEqual(["La fiche TMDB « Dune » (2021) n'est pas une animation"]);
    expect(explained({ remote_kind: remote({ is_animation: true, original_language: "ja" }) }).lines[0].text).toContain("est une animation japonaise");
  });
  it("aucun terme du calcul ne reste à l'écran", () => {
    const cases = [
      { remote_kind: remote({ confidence: "close" }) }, { remote_kind: remote({ confidence: "close", is_animation: true }) },
      { remote_kind: remote({ confidence: "ambiguous" }) }, { remote_state: "unreachable" }, { animation_override: true },
      { filename: "[Subs] Show OVA animation.mkv" }, { path: "D:\\Films d'animation\\x.mkv" },
    ];
    for (const c of cases) for (const l of explained(c).lines) expect(l.text).not.toMatch(RAW);
  });
  it("raison inconnue : rendue telle quelle", () => expect(explainReasons(["autre chose"]).lines[0].text).toBe("autre chose"));
});
