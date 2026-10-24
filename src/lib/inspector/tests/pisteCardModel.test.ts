import { describe, it, expect } from "vitest";
import {
  applicableFlags,
  displayCodec,
  flagChips,
  flagDef,
  isExcluded,
  langCode,
  langOptions,
  showEditors,
  warningTip,
} from "#lib/inspector/pisteCardModel";
import { computeDelta } from "#lib/inspector/trackDelta";
import { deriveTrackViews, deriveTracksForFile, type TrackView } from "#lib/inspector/tracksModel";
import { ctxOf, withEdits } from "./tracksFixtures";

const viewsOf = (over = {}): TrackView[] => {
  const ctx = ctxOf(over);
  return deriveTrackViews(ctx, deriveTracksForFile(ctx));
};
const [V, A1, , S1] = viewsOf();
const withFlags = (t: TrackView, p: Partial<TrackView>): TrackView => ({ ...t, ...p });

describe("applicableFlags", () => {
  it("vidéo : aucun éditeur de drapeau", () => expect(applicableFlags("video")).toEqual([]));
  it("audio : AD mais pas SDH", () => {
    expect(applicableFlags("audio")).toEqual(["default", "forced", "commentary", "original", "ad"]);
  });
  it("sous-titre : SDH mais pas AD", () => {
    expect(applicableFlags("subtitle")).toEqual(["default", "forced", "commentary", "original", "sdh"]);
  });
});

describe("flagChips", () => {
  const none = { isDefault: false, isForced: false, isCommentary: false, isOriginal: false, isSdh: false, isAudioDescription: false };
  it("aucun drapeau actif → aucune pastille", () => {
    expect(flagChips(withFlags(A1, none), "after")).toEqual([]);
  });
  it("uniquement les drapeaux à true, dans l'ordre fixe", () => {
    const t = withFlags(S1, { ...none, isSdh: true, isDefault: true });
    expect(flagChips(t, "after").map((c) => c.flag)).toEqual(["default", "sdh"]);
    expect(flagChips(t, "before").every((c) => c.status === "on")).toBe(true);
  });
  it("diff : posé = added, inchangé = on, retiré = removed (barré)", () => {
    const before = withFlags(S1, { ...none, isDefault: true, isForced: true });
    const after = withFlags(S1, { ...none, isDefault: true, isSdh: true });
    const chips = flagChips(after, "diff", computeDelta(before, after));
    expect(chips.map((c) => [c.flag, c.status])).toEqual([
      ["default", "on"],
      ["forced", "removed"],
      ["sdh", "added"],
    ]);
  });
  it("hors diff, un delta est ignoré (pas de pastille barrée)", () => {
    const before = withFlags(S1, { ...none, isForced: true });
    const after = withFlags(S1, none);
    expect(flagChips(after, "after", computeDelta(before, after))).toEqual([]);
  });
  it("vidéo : drapeaux affichés tels quels (lecture seule), jamais de diff de drapeau", () => {
    const v = withFlags(V, { ...none, isDefault: true });
    expect(flagChips(v, "diff", computeDelta(V, v)).map((c) => c.status)).toEqual(["on"]);
  });
});

describe("flagDef", () => {
  it("réutilise les libellés d'ATTR_FLAGS", () => {
    expect(flagDef("sdh").short).toBe("SDH");
    expect(flagDef("original").short).toBe("VO");
    expect(flagDef("default").label).toBe("Par défaut");
  });
});

describe("displayCodec", () => {
  it("avant : codec source ; après : codec de sortie (audio) ; vidéo : toujours la source", () => {
    expect(displayCodec(A1, "before")).toBe(A1.codec);
    expect(displayCodec(A1, "after")).toBe(A1.output.text);
    expect(displayCodec(V, "after")).toBe(V.codec);
  });
});

describe("divers", () => {
  it("langCode : vide ≡ und", () => {
    expect(langCode("")).toBe("und");
    expect(langCode(" fre ")).toBe("fre");
  });
  it("isExcluded : jamais pour la vidéo", () => {
    expect(isExcluded(V)).toBe(false);
    expect(isExcluded({ ...A1, included: false })).toBe(true);
  });
  it("showEditors : éditable + dépliée + pas « avant »", () => {
    expect(showEditors(true, true, "after")).toBe(true);
    expect(showEditors(true, true, "diff")).toBe(true);
    expect(showEditors(true, true, "before")).toBe(false);
    expect(showEditors(false, true, "after")).toBe(false);
    expect(showEditors(true, false, "after")).toBe(false);
  });
  it("langOptions : ajoute la langue courante si inconnue", () => {
    expect(langOptions(["fre", "eng"], "eng")).toEqual(["fre", "eng"]);
    expect(langOptions(["fre", "eng"], "fil")).toEqual(["fre", "eng", "fil"]);
    expect(langOptions(["fre", "und"], "")).toEqual(["fre", "und"]);
  });
  it("warningTip : messages joints, repli générique", () => {
    expect(warningTip(["a", "b"])).toBe("a\nb");
    expect(warningTip(undefined)).toMatch(/avertissement/);
  });
  it("delta de langue vidéo bien comparé (sanity fixture)", () => {
    const v = viewsOf({ edits: withEdits({ edits: { "0": { language: "jpn" } } }) })[0];
    expect(computeDelta(V, v).map((d) => d.field)).toContain("lang");
  });
});
