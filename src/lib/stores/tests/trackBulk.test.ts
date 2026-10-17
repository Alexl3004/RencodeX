import { describe, it, expect } from "vitest";
import {
  clampDelayMs,
  clearDefaultMany,
  delayField,
  formatDelayMs,
  indexesWithLang,
  isEmptyTrackEdits,
  normalizeTrackEdits,
  patchEdit,
  setDefaultFlag,
  setDelayMany,
  setForcedMany,
  setIncludedMany,
  setTrackDelay,
  trackDelayMs,
  trackEditCount,
} from "../encoding/trackEdits";
import { clickSelection, EMPTY_SELECTION, pruneSelection } from "../encoding/trackSelection";
import type { FileTrackEdits, StreamInfo } from "../types";

const NONE: FileTrackEdits = { edits: {}, audio_order: [], sub_order: [] };

function st(index: number, codec_type: string, language: string): StreamInfo {
  return { index, codec_type, codec_name: codec_type === "audio" ? "ac3" : "subrip", language, title: "" };
}
/** 0 vidéo · audio 1 jpn, 2 fre · ST 3 eng, 4 fre, 5 fre */
const STREAMS: StreamInfo[] = [
  { index: 0, codec_type: "video", codec_name: "hevc", language: "und" },
  st(1, "audio", "jpn"),
  st(2, "audio", "fre"),
  st(3, "subtitle", "eng"),
  st(4, "subtitle", "fre"),
  st(5, "subtitle", "fre"),
];

describe("décalage des sous-titres internes", () => {
  it("le champ dépend du type de piste (la vidéo n'en a pas)", () => {
    expect(delayField("audio")).toBe("audio_delay_ms");
    expect(delayField("subtitle")).toBe("sub_delay_ms");
    expect(delayField("video")).toBeNull();
    expect(setTrackDelay(NONE, 0, "video", 500)).toBe(NONE);
  });

  it("impose, relit et retire un décalage (0 = plus de correction)", () => {
    const t = setTrackDelay(NONE, 4, "subtitle", 1500);
    expect(t.edits["4"]).toEqual({ sub_delay_ms: 1500 });
    expect(trackDelayMs(t.edits["4"], "subtitle")).toBe(1500);
    expect(trackDelayMs(t.edits["4"], "audio")).toBe(0);
    expect(isEmptyTrackEdits(setTrackDelay(t, 4, "subtitle", 0))).toBe(true);
  });

  it("borne et arrondit ; NaN vaut 0", () => {
    expect(clampDelayMs(12.6)).toBe(13);
    expect(clampDelayMs(9_999_999)).toBe(600_000);
    expect(clampDelayMs(-9_999_999)).toBe(-600_000);
    expect(clampDelayMs(Number.NaN)).toBe(0);
  });

  it("compte la piste comme corrigée et survit à la normalisation", () => {
    const t = setTrackDelay(NONE, 3, "subtitle", -250);
    expect(trackEditCount(t)).toBe(1);
    expect(normalizeTrackEdits(t, STREAMS).edits["3"]).toEqual({ sub_delay_ms: -250 });
  });

  it("formate en millisecondes", () => {
    expect(formatDelayMs(0)).toBe("");
    expect(formatDelayMs(1500)).toBe("+1500 ms");
    expect(formatDelayMs(-250)).toBe("-250 ms");
  });
});

describe("actions groupées", () => {
  it("inclut / exclut plusieurs pistes ; revenir à la règle retire la correction", () => {
    const auto = new Set([2]); // la règle de langue ne retient que la piste 2
    const off = setIncludedMany(NONE, [1, 2], false, auto);
    expect(off.edits["1"]).toBeUndefined(); // 1 est déjà exclue par la règle
    expect(off.edits["2"]).toEqual({ included: false });
    const on = setIncludedMany(off, [1, 2], true, auto);
    expect(on.edits["1"]).toEqual({ included: true });
    expect(on.edits["2"]).toBeUndefined();
  });

  it("« forcé » : retombe sur la source quand la valeur est identique", () => {
    const extras = [{ index: 4, default_flag: false, forced_flag: true }] as never;
    const t = setForcedMany(NONE, [3, 4], true, extras);
    expect(t.edits["3"]).toEqual({ forced: true }); // source : non forcé → correction
    expect(t.edits["4"]).toBeUndefined(); // source : déjà forcé → rien à écrire
    const off = setForcedMany(t, [3, 4], false, extras);
    expect(off.edits["3"]).toBeUndefined();
    expect(off.edits["4"]).toEqual({ forced: false });
  });

  it("retire le drapeau « défaut » de plusieurs pistes (« non » explicite)", () => {
    const t = clearDefaultMany(NONE, [3, 4]);
    expect(t.edits["3"]).toEqual({ default: false });
    expect(t.edits["4"]).toEqual({ default: false });
  });

  it("une piste « défaut » désignée reste la seule du type", () => {
    const t = setDefaultFlag(NONE, 4, true, [3, 4, 5]);
    expect(t.edits["4"]).toEqual({ default: true });
    expect(t.edits["3"]).toEqual({ default: false });
    expect(t.edits["5"]).toEqual({ default: false });
  });

  it("applique un même décalage à de l'audio ET des sous-titres", () => {
    const targets = [STREAMS[1], STREAMS[4]];
    const t = setDelayMany(NONE, targets, 200);
    expect(t.edits["1"]).toEqual({ audio_delay_ms: 200 });
    expect(t.edits["4"]).toEqual({ sub_delay_ms: 200 });
    expect(isEmptyTrackEdits(setDelayMany(t, targets, 0))).toBe(true);
  });

  it("retrouve les pistes d'une langue effective (corrections de langue comprises)", () => {
    expect(indexesWithLang(STREAMS, "subtitle", "fre", undefined)).toEqual([4, 5]);
    expect(indexesWithLang(STREAMS, "subtitle", "fre", { "5": "eng" })).toEqual([4]);
    expect(indexesWithLang(STREAMS, "subtitle", "eng", { "5": "eng" })).toEqual([3, 5]);
    expect(indexesWithLang(STREAMS, "audio", "fre", undefined)).toEqual([2]);
  });

  it("n'écrase pas une correction existante d'un autre champ", () => {
    const base = patchEdit(NONE, 4, { title: "VFF" });
    const t = setDelayMany(base, [STREAMS[4]], 100);
    expect(t.edits["4"]).toEqual({ title: "VFF", sub_delay_ms: 100 });
  });
});

describe("sélection multiple des pistes", () => {
  const ORDER = [1, 2, 3, 4, 5];
  const click = (s = EMPTY_SELECTION, i = 1, ctrl = false, shift = false, cur: number | null = null) =>
    clickSelection(s, ORDER, i, { ctrl, shift }, cur);

  it("un clic simple sélectionne une seule piste", () => {
    const s = click(click(EMPTY_SELECTION, 2), 4);
    expect(s).toEqual({ picked: [4], anchor: 4 });
  });

  it("Ctrl+clic ajoute puis retire", () => {
    let s = click(EMPTY_SELECTION, 2);
    s = click(s, 4, true);
    expect(s.picked).toEqual([2, 4]);
    s = click(s, 2, true);
    expect(s.picked).toEqual([4]);
  });

  it("Ctrl+clic sans sélection part de la piste active", () => {
    const s = click(EMPTY_SELECTION, 4, true, false, 2);
    expect(s.picked).toEqual([2, 4]);
  });

  it("Maj+clic sélectionne la plage depuis l'ancre, dans les deux sens", () => {
    let s = click(EMPTY_SELECTION, 2);
    s = click(s, 4, false, true);
    expect(s.picked).toEqual([2, 3, 4]);
    s = click(s, 1, false, true);
    expect(s.picked).toEqual([1, 2]); // l'ancre reste 2
  });

  it("Ctrl+Maj+clic ajoute la plage à la sélection existante", () => {
    let s = click(EMPTY_SELECTION, 1);
    s = click(s, 4, true); // [1, 4], ancre 4
    s = click(s, 5, true, true);
    expect(s.picked.sort()).toEqual([1, 4, 5]);
  });

  it("ignore une piste non sélectionnable (vidéo)", () => {
    const s = click(EMPTY_SELECTION, 2);
    expect(click(s, 0)).toBe(s);
  });

  it("retire de la sélection les pistes disparues, dans l'ordre d'affichage", () => {
    expect(pruneSelection({ picked: [5, 2, 9], anchor: 2 }, ORDER)).toEqual([2, 5]);
  });
});
