import { describe, it, expect } from "vitest";
import { computeDelta, hasDelta } from "#lib/inspector/trackDelta";
import { deriveTrackViews, deriveTracksForFile, type TrackView } from "#lib/inspector/tracksModel";
import { ctxOf, withEdits } from "./tracksFixtures";

const viewsOf = (over = {}): TrackView[] => {
  const ctx = ctxOf(over);
  return deriveTrackViews(ctx, deriveTracksForFile(ctx));
};
const [V, A1, A2, S1, S2] = viewsOf();
const fields = (d: { field: string }[]) => d.map((x) => x.field);
// « Après » d'une piste avec une correction, « Avant » = sans correction (fixture par défaut).
const after = (i: number, edit: Record<string, unknown>, over = {}) =>
  viewsOf({ edits: withEdits({ edits: { [String(i)]: edit } }), ...over })[i];

describe("computeDelta", () => {
  it("computeDelta", () => {
    // aucune différence
    {
      expect(computeDelta(A1, A1)).toEqual([]);
      expect(computeDelta(A1, { ...A1 })).toEqual([]);
      expect(hasDelta(computeDelta(S1, S1))).toBe(false);
    }
    // langue changée
    {
      // « jpn » est cochée dans la fixture : la piste reste dans la sortie, seul `lang` change.
      const a = viewsOf({ audioLangOv: { "2": "jpn" } })[2];
      expect(computeDelta(A2, a)).toEqual([{ field: "lang", from: "fre", to: "jpn" }]);
    }
    // langue vers une langue non cochée : la piste sort de la sortie (lang + included)
    {
      const a = viewsOf({ audioLangOv: { "2": "eng" } })[2];
      expect(fields(computeDelta(A2, a))).toEqual(["lang", "included"]);
    }
    // langue : vide ≡ « und », pas de faux écart
    {
      expect(computeDelta({ ...A1, lang: "" }, { ...A1, lang: "und" })).toEqual([]);
    }
    // drapeau changé
    {
      expect(computeDelta(S2, after(4, { forced: true }))).toEqual([{ field: "forced", from: false, to: true }]);
      expect(computeDelta(A2, after(2, { default: false }))).toEqual([{ field: "default", from: true, to: false }]);
    }
    // chaque drapeau est comparé (default, forced, commentary, original, sdh, ad)
    {
      const flipped: TrackView = { ...A1, isDefault: !A1.isDefault, isForced: !A1.isForced, isCommentary: !A1.isCommentary, isOriginal: !A1.isOriginal, isSdh: !A1.isSdh, isAudioDescription: !A1.isAudioDescription };
      expect(fields(computeDelta(A1, flipped))).toEqual(["default", "forced", "commentary", "original", "sdh", "ad"]);
    }
    // attributs réels : SDH sur un sous-titre, AD sur un audio
    {
      expect(computeDelta(S1, after(3, { hearing_impaired: true }))).toEqual([{ field: "sdh", from: false, to: true }]);
      expect(computeDelta(A2, after(2, { visual_impaired: true }))).toEqual([{ field: "ad", from: false, to: true }]);
    }
    // nom changé, y compris vers un titre vide
    {
      expect(computeDelta(A2, after(2, { title: "Mon titre" }))).toEqual([{ field: "title", from: "FR AAC 2.0", to: "Mon titre" }]);
      expect(computeDelta(A2, after(2, { title: "" }))).toEqual([{ field: "title", from: "FR AAC 2.0", to: "" }]);
    }
    // inclusion changée
    {
      expect(computeDelta(A2, after(2, { included: false }))).toEqual([{ field: "included", from: true, to: false }]);
    }
    // codec audio : compare output.text
    {
      const a = after(2, { audio_action: "reencode", audio_codec: "opus" });
      expect(computeDelta(A2, a)).toEqual([{ field: "codec", from: "AAC · 2.0", to: "Opus · 2.0" }]);
    }
    // codec : jamais pour un sous-titre
    {
      const changed: TrackView = { ...S1, output: { ...S1.output, text: "ASS" } };
      expect(computeDelta(S1, changed)).toEqual([]);
    }
    // plusieurs changements simultanés, dans l'ordre fixe
    {
      const a = after(2, { title: "Nouveau", forced: true, included: false, audio_action: "reencode", audio_codec: "opus" }, { audioLangOv: { "2": "jpn" } });
      expect(fields(computeDelta(A2, a))).toEqual(["lang", "title", "forced", "included", "codec"]);
      expect(hasDelta(computeDelta(A2, a))).toBe(true);
    }
    // une valeur remise à la source ne laisse aucun écart
    {
      expect(computeDelta(A2, after(2, { forced: false }))).toEqual([]);
    }
  });
});

describe("computeDelta — piste vidéo (non éditable)", () => {
  it("computeDelta — piste vidéo (non éditable)", () => {
    // langue et titre seulement
    {
      const a = after(0, { language: "fre", title: "Film" });
      expect(computeDelta(V, a)).toEqual([
        { field: "lang", from: "und", to: "fre" },
        { field: "title", from: V.title, to: "Film" },
      ]);
    }
    // drapeaux, inclusion et codec ignorés
    {
      const noisy: TrackView = { ...V, isDefault: !V.isDefault, isForced: !V.isForced, isSdh: !V.isSdh, included: !V.included, output: { ...V.output, text: "AV1" } };
      expect(computeDelta(V, noisy)).toEqual([]);
    }
  });
});

describe("hasDelta", () => {
  it("vrai seulement s'il y a au moins un écart", () => {
    expect(hasDelta([])).toBe(false);
    expect(hasDelta([{ field: "lang", from: "a", to: "b" }])).toBe(true);
  });
});
