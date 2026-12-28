import { describe, it, expect } from "vitest";
import { ORIGINAL_TEMPLATE } from "../../naming";
import { prefs } from "../../prefs/prefs.store.svelte";
import { computeFileOutputName, type FileNameInput, type NamingPrefs } from "../outputName";

const input = (over: Record<string, unknown> = {}): FileNameInput => ({
  filename: "[NF] One_Piece - 1180.mkv",
  cleaned: {
    title: "One Piece", year: "", season_episode: "E1180", edition: "", resolution: "", source: "", hdr: "",
    provider: "", audio_tags: "", suggested: "",
  },
  audio_langs: [], sub_langs: [], streams: [], ...over,
} as unknown as FileNameInput);
const original = { movie: ORIGINAL_TEMPLATE, series: ORIGINAL_TEMPLATE, anime: ORIGINAL_TEMPLATE };
const short = { movie: "{title}", series: "{title} {se}", anime: "{title} {se}" };
const withPrefs = (over: Partial<NamingPrefs>): NamingPrefs => new Proxy(prefs as unknown as NamingPrefs, {
  get: (t, k) => (k in over ? over[k as keyof NamingPrefs] : t[k as keyof NamingPrefs]),
});

describe("nom de sortie d'un fichier", () => {
  it("« Nom d'origine » : le nom source, lettre pour lettre", () => {
    expect(computeFileOutputName(prefs, input(), original)).toBe("[NF] One_Piece - 1180");
  });

  it("« Sans saison » s'applique au vrai nom, pas seulement à l'aperçu", () => {
    const a = computeFileOutputName(withPrefs({ episodeFormat: "EP1180" }), input(), short);
    const b = computeFileOutputName(withPrefs({ episodeFormat: "EP-1180" }), input(), short);
    expect(a).toContain("EP1180");
    expect(b).toContain("EP-1180");
  });
});
