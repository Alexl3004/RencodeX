import { describe, it, expect } from "vitest";
import {
  activeCues,
  computeTwoPointSync,
  fpsSyncPreset,
  nearestCue,
  parseAss,
  parseSrt,
  retimeTrack,
  scaleTrack,
  serializeSrt,
  shiftTrack,
  syncOnCue,
  type SubtitleTrack,
} from "../subtitleModel";

/** Piste de test : `[startMs, endMs, text]`. */
function mk(rows: [number, number, string][]): SubtitleTrack {
  return {
    cues: rows.map(([startMs, endMs, text], i) => ({ index: i + 1, startMs, endMs, text })),
    format: "srt",
    encoding: "utf-8",
  };
}

const simple = (eol: string) =>
  ["1", "00:00:01,000 --> 00:00:03,500", "Bonjour", "", "2", "00:00:05,000 --> 00:00:06,000", "Salut"].join(eol);

describe("parseSrt", () => {
  it("parseSrt", () => {
    // fichier vide → aucune réplique
    {
      expect(parseSrt("")).toEqual({ cues: [], format: "srt", encoding: "utf-8" });
      expect(parseSrt("  \n\n ").cues).toEqual([]);
    }
    // retire le BOM
    {
      const t = parseSrt("\uFEFF" + simple("\n"));
      expect(t.cues).toHaveLength(2);
      expect(t.cues[0]).toEqual({ index: 1, startMs: 1000, endMs: 3500, text: "Bonjour" });
    }
    // fins de ligne \r\n, \n et \r donnent le même résultat
    {
      const ref = parseSrt(simple("\n"));
      expect(parseSrt(simple("\r\n"))).toEqual(ref);
      expect(parseSrt(simple("\r"))).toEqual(ref);
      const mixed = "1\r\n00:00:01,000 --> 00:00:03,500\nBonjour\r\r2\n00:00:05,000 --> 00:00:06,000\r\nSalut";
      expect(parseSrt(mixed).cues.map((c) => c.text)).toEqual(["Bonjour", "Salut"]);
    }
    // numérotation cassée (1, 3, 2) → triées par début
    {
      const s = "1\n00:00:01,000 --> 00:00:02,000\nA\n\n3\n00:00:09,000 --> 00:00:10,000\nC\n\n2\n00:00:05,000 --> 00:00:06,000\nB";
      expect(parseSrt(s).cues.map((c) => c.text)).toEqual(["A", "B", "C"]);
    }
    // numérotation absente acceptée
    {
      const t = parseSrt("00:00:01,000 --> 00:00:02,000\nA\n\n00:00:03,000 --> 00:00:04,000\nB");
      expect(t.cues.map((c) => [c.index, c.text])).toEqual([[1, "A"], [2, "B"]]);
    }
    // numéro de réplique non séparé par une ligne vide
    {
      const t = parseSrt("1\n00:00:01,000 --> 00:00:02,000\nA\n2\n00:00:03,000 --> 00:00:04,000\nB");
      expect(t.cues.map((c) => c.text)).toEqual(["A", "B"]);
    }
    // séparateur `.` accepté, millisecondes courtes complétées
    {
      const t = parseSrt("1\n00:00:01.250 --> 00:00:02.5\nA");
      expect(t.cues[0]).toMatchObject({ startMs: 1250, endMs: 2500 });
    }
    // heures absentes (MM:SS,mmm)
    {
      const t = parseSrt("1\n00:05,000 --> 00:07,500\nA");
      expect(t.cues[0]).toMatchObject({ startMs: 5000, endMs: 7500 });
    }
    // heures > 0
    {
      expect(parseSrt("1\n01:02:03,004 --> 01:02:04,000\nA").cues[0].startMs).toBe(3_723_004);
    }
    // balises HTML et {\an8} conservées
    {
      const t = parseSrt("1\n00:00:01,000 --> 00:00:02,000\n{\\an8}<i>Haut</i> <b>gras</b>");
      expect(t.cues[0].text).toBe("{\\an8}<i>Haut</i> <b>gras</b>");
    }
    // lignes vides multiples ignorées
    {
      const t = parseSrt("\n\n1\n00:00:01,000 --> 00:00:02,000\nA\n\n\n\n\n2\n00:00:03,000 --> 00:00:04,000\nB\n\n\n");
      expect(t.cues).toHaveLength(2);
    }
    // texte multi-ligne préservé
    {
      const t = parseSrt("1\n00:00:01,000 --> 00:00:02,000\nLigne 1\nLigne 2");
      expect(t.cues[0].text).toBe("Ligne 1\nLigne 2");
    }
    // end < start → corrigée (end = start), texte conservé
    {
      const t = parseSrt("1\n00:00:05,000 --> 00:00:02,000\nA");
      expect(t.cues[0]).toMatchObject({ startMs: 5000, endMs: 5000, text: "A" });
    }
    // minutage malformé → réplique ignorée, les autres lues
    {
      const s = "1\n00:00:0x,000 --> 00:00:02,000\nCassée\n\n2\n00:00:03,000 --> 00:00:04,000\nBonne";
      expect(parseSrt(s).cues.map((c) => c.text)).toEqual(["Bonne"]);
    }
    // octets UTF-8 et Windows-1252
    {
      const src = "1\n00:00:01,000 --> 00:00:02,000\nCafé\n";
      const utf8 = parseSrt(new TextEncoder().encode(src));
      expect(utf8.cues[0].text).toBe("Café");
      expect(utf8.encoding).toBe("utf-8");
      const cp1252 = parseSrt(Uint8Array.from(src, (ch) => ch.charCodeAt(0)));
      expect(cp1252.cues[0].text).toBe("Café");
      expect(cp1252.encoding).toBe("windows-1252");
    }
  });
});

describe("serializeSrt", () => {
  it("serializeSrt", () => {
    // piste simple → SRT strict, numérotation 1…N, un seul \n final
    {
      const t = mk([[1000, 3500, "Bonjour"], [3_723_004, 3_724_000, "A\nB"]]);
      expect(serializeSrt(t)).toBe(
        "1\n00:00:01,000 --> 00:00:03,500\nBonjour\n\n2\n01:02:03,004 --> 01:02:04,000\nA\nB\n",
      );
    }
    // ignore cue.index (renumérote)
    {
      const t = mk([[0, 1, "A"], [2, 3, "B"]]);
      t.cues[0].index = 42;
      t.cues[1].index = 7;
      expect(serializeSrt(t).startsWith("1\n")).toBe(true);
      expect(serializeSrt(t)).toContain("\n\n2\n");
    }
    // aller-retour : parse(serialize(t)) garde les mêmes réplique
    {
      const t = mk([[0, 0, "Zéro"], [1000, 3500, "<i>A</i>\n{\\an8}B"], [3_723_004, 3_724_000, "Fin"]]);
      const back = parseSrt(serializeSrt(t));
      expect(back.cues.map(({ startMs, endMs, text }) => ({ startMs, endMs, text }))).toEqual(
        t.cues.map(({ startMs, endMs, text }) => ({ startMs, endMs, text })),
      );
    }
    // 0 réplique → chaîne vide
    {
      expect(serializeSrt(mk([]))).toBe("");
    }
  });
});

describe("shiftTrack", () => {
  it("shiftTrack", () => {
    // +1000 ms décale toutes les répliques
    {
      const r = shiftTrack(mk([[1000, 2000, "A"], [5000, 6000, "B"]]), 1000);
      expect(r.cues.map((c) => [c.startMs, c.endMs])).toEqual([[2000, 3000], [6000, 7000]]);
    }
    // −500 ms sur une réplique à 300 ms → clamp à 0, jamais end < start
    {
      const r = shiftTrack(mk([[300, 800, "A"]]), -500);
      expect(r.cues[0]).toMatchObject({ startMs: 0, endMs: 300 });
    }
    // grand décalage négatif : réplique conservée en 0 → 0
    {
      const r = shiftTrack(mk([[300, 800, "A"], [9000, 9500, "B"]]), -5000);
      expect(r.cues[0]).toMatchObject({ startMs: 0, endMs: 0, text: "A" });
      expect(r.cues[1]).toMatchObject({ startMs: 4000, endMs: 4500 });
    }
    // ne mute pas l'entrée
    {
      const t = mk([[1000, 2000, "A"]]);
      const copy = structuredClone(t);
      const r = shiftTrack(t, 500);
      expect(t).toEqual(copy);
      expect(r).not.toBe(t);
      expect(r.cues[0]).not.toBe(t.cues[0]);
    }
  });
});

describe("scaleTrack", () => {
  it("scaleTrack", () => {
    // échelle 1, décalage 0 → identique
    {
      const t = mk([[1000, 2000, "A"]]);
      expect(scaleTrack(t, 1, 0)).toEqual(t);
    }
    // 23.976 → 25 (échelle 23.976/25) : calcul arrondi
    {
      const r = scaleTrack(mk([[10_000, 12_000, "A"]]), 23.976 / 25, 0);
      expect(r.cues[0]).toMatchObject({ startMs: 9590, endMs: 11_508 });
    }
    // échelle puis décalage
    {
      const r = scaleTrack(mk([[10_000, 12_000, "A"]]), 1.05, 100);
      expect(r.cues[0]).toMatchObject({ startMs: 10_600, endMs: 12_700 });
    }
    // échelle hors plage (0.8, 1.2, NaN) → RangeError
    {
      const t = mk([[0, 1, "A"]]);
      expect(() => scaleTrack(t, 0.8, 0)).toThrow(RangeError);
      expect(() => scaleTrack(t, 1.2, 0)).toThrow(RangeError);
      expect(() => scaleTrack(t, NaN, 0)).toThrow(RangeError);
    }
    // ne mute pas l'entrée
    {
      const t = mk([[1000, 2000, "A"]]);
      const copy = structuredClone(t);
      scaleTrack(t, 1.05, 10);
      expect(t).toEqual(copy);
    }
  });
});

describe("retimeTrack", () => {
  it("retimeTrack", () => {
    // options par défaut : identité
    {
      const t = mk([[1000, 2000, "A"]]);
      expect(retimeTrack(t, {})).toEqual(t);
    }
    // clampNegative: false supprime les répliques dont la fin tombe à <= 0
    {
      const r = retimeTrack(mk([[300, 500, "A"], [900, 1500, "B"], [5000, 6000, "C"]]), {
        offsetMs: -1000,
        clampNegative: false,
      });
      // A (fin −500) supprimée ; B chevauche 0 → conservée, début ramené à 0.
      expect(r.cues.map((c) => [c.text, c.startMs, c.endMs])).toEqual([["B", 0, 500], ["C", 4000, 5000]]);
    }
    // échelle <= 0 ou décalage non fini → RangeError
    {
      const t = mk([[0, 1, "A"]]);
      expect(() => retimeTrack(t, { scale: 0 })).toThrow(RangeError);
      expect(() => retimeTrack(t, { offsetMs: Infinity })).toThrow(RangeError);
    }
  });
});

describe("syncOnCue", () => {
  it("syncOnCue", () => {
    // réplique 0 à 5000 ms, vidéo à 3500 ms → −1500 ms
    {
      expect(syncOnCue(mk([[5000, 6000, "A"]]), 0, 3500)).toEqual({ offsetMs: -1500 });
    }
    // index hors bornes ou non entier → RangeError
    {
      const t = mk([[5000, 6000, "A"]]);
      expect(() => syncOnCue(t, 1, 0)).toThrow(RangeError);
      expect(() => syncOnCue(t, -1, 0)).toThrow(RangeError);
      expect(() => syncOnCue(t, 0.5, 0)).toThrow(RangeError);
    }
  });
});

describe("computeTwoPointSync", () => {
  it("computeTwoPointSync", () => {
    // deux paires cohérentes → échelle 1, décalage cohérent
    {
      const r = computeTwoPointSync({ cue1: { startMs: 5000 }, video1Ms: 6500, cue2: { startMs: 105_000 }, video2Ms: 106_500 });
      expect(r).toEqual({ scale: 1, offsetMs: 1500 });
    }
    // dérive 23.976 → 25 : échelle ≈ 0.959
    {
      const r = computeTwoPointSync({ cue1: { startMs: 0 }, video1Ms: 0, cue2: { startMs: 3_600_000 }, video2Ms: 3_452_544 });
      if ("error" in r) throw new Error(r.error);
      expect(r.scale).toBeCloseTo(0.95904, 5);
      expect(r.offsetMs).toBeCloseTo(0, 5);
    }
    // échelle hors plage → { error }
    {
      const r = computeTwoPointSync({ cue1: { startMs: 0 }, video1Ms: 0, cue2: { startMs: 1000 }, video2Ms: 2000 });
      expect("error" in r).toBe(true);
    }
    // même début pour les deux répliques → { error }
    {
      const r = computeTwoPointSync({ cue1: { startMs: 1000 }, video1Ms: 0, cue2: { startMs: 1000 }, video2Ms: 5000 });
      expect("error" in r).toBe(true);
    }
    // valeur non finie → { error }
    {
      const r = computeTwoPointSync({ cue1: { startMs: 0 }, video1Ms: NaN, cue2: { startMs: 1000 }, video2Ms: 1000 });
      expect("error" in r).toBe(true);
    }
  });
});

describe("fpsSyncPreset", () => {
  it("fpsSyncPreset", () => {
    // 23.976 → 25
    {
      const r = fpsSyncPreset(23.976, 25);
      expect(r?.scale).toBeCloseTo(0.95904, 5);
      expect(r?.offsetMs).toBe(0);
    }
    // 25 → 23.976
    {
      expect(fpsSyncPreset(25, 23.976)?.scale).toBeCloseTo(1.0427, 4);
    }
    // 24 → 24 et 23.976 → 23.976 : échelle 1
    {
      expect(fpsSyncPreset(24, 24)).toEqual({ scale: 1, offsetMs: 0 });
      expect(fpsSyncPreset(23.976, 23.976)).toEqual({ scale: 1, offsetMs: 0 });
    }
    // tolérance flottante (23.9761 reconnu)
    {
      expect(fpsSyncPreset(23.9761, 25)?.scale).toBeCloseTo(0.95904, 5);
    }
    // cadence inconnue ou non finie → null
    {
      expect(fpsSyncPreset(23.5, 25)).toBeNull();
      expect(fpsSyncPreset(25, 0)).toBeNull();
      expect(fpsSyncPreset(NaN, 25)).toBeNull();
    }
    // toutes les cadences connues sont combinables
    {
      expect(fpsSyncPreset(29.97, 30)?.scale).toBeCloseTo(0.999, 3);
      expect(fpsSyncPreset(60, 59.94)?.scale).toBeCloseTo(1.001, 3);
    }
  });
});

describe("activeCues", () => {
  const t = mk([[1000, 2000, "A"], [3000, 4000, "B"]]);

  it("activeCues", () => {
    // entre deux répliques → []
    {
      expect(activeCues(t, 2500)).toEqual([]);
    }
    // pile au début → la réplique
    {
      expect(activeCues(t, 1000).map((c) => c.text)).toEqual(["A"]);
    }
    // pile à la fin → [] (fin exclue)
    {
      expect(activeCues(t, 2000)).toEqual([]);
    }
    // chevauchement → les deux, dans l'ordre
    {
      const o = mk([[1000, 5000, "A"], [2000, 3000, "B"], [4000, 6000, "C"]]);
      expect(activeCues(o, 2500).map((c) => c.text)).toEqual(["A", "B"]);
      expect(activeCues(o, 4500).map((c) => c.text)).toEqual(["A", "C"]);
    }
    // temps négatif ou NaN → []
    {
      expect(activeCues(t, -1)).toEqual([]);
      expect(activeCues(t, NaN)).toEqual([]);
    }
    // piste vide → []
    {
      expect(activeCues(mk([]), 0)).toEqual([]);
    }
    // 5000 répliques : recherche correcte et rapide
    {
      const rows: [number, number, string][] = Array.from({ length: 5000 }, (_, i) => [i * 1000, i * 1000 + 800, `c${i}`]);
      const big = mk(rows);
      const t0 = performance.now();
      const r = activeCues(big, 4_321_500);
      expect(performance.now() - t0).toBeLessThan(100);
      expect(r.map((c) => c.text)).toEqual(["c4321"]);
      expect(activeCues(big, 4_321_900)).toEqual([]);
    }
  });
});

describe("parseAss", () => {
  const ass = [
    "[Script Info]",
    "ScriptType: v4.00+",
    "",
    "[V4+ Styles]",
    "Style: Default,Arial,20",
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    "Dialogue: 0,0:00:01.50,0:00:03.00,Default,,0,0,0,,{\\i1}Bonjour{\\i0}, monde\\Nligne 2",
    "Comment: 0,0:00:04.00,0:00:05.00,Default,,0,0,0,,ignoré",
    "Dialogue: 0,1:02:03.04,1:02:04.00,Default,,0,0,0,,Fin",
  ].join("\r\n");

  it("parseAss", () => {
    // extrait les Dialogue de [Events], texte avec virgules intact
    {
      const t = parseAss(ass);
      expect(t.format).toBe("ass");
      expect(t.cues).toHaveLength(2);
      expect(t.cues[0].text).toBe("Bonjour, monde\nligne 2");
    }
    // retire les balises {\i1}…{\i0}
    {
      expect(parseAss(ass).cues[0].text).not.toContain("{");
    }
    // centisecondes H:MM:SS.cc → ms
    {
      const t = parseAss(ass);
      expect(t.cues[0]).toMatchObject({ startMs: 1500, endMs: 3000 });
      expect(t.cues[1].startMs).toBe(3_723_040);
    }
    // ScriptType: v4.00 → ssa
    {
      expect(parseAss(ass.replace("v4.00+", "v4.00")).format).toBe("ssa");
    }
    // sans section [Events] → aucune réplique
    {
      expect(parseAss("[Script Info]\nTitle: x\n").cues).toEqual([]);
    }
    // colonnes réordonnées par la ligne Format
    {
      const s = "[Events]\nFormat: Start, End, Text\nDialogue: 0:00:01.00,0:00:02.00,A, B";
      expect(parseAss(s).cues[0]).toMatchObject({ startMs: 1000, endMs: 2000, text: "A, B" });
    }
    // répliques triées par début
    {
      const s = "[Events]\nDialogue: 0,0:00:09.00,0:00:10.00,D,,0,0,0,,B\nDialogue: 0,0:00:01.00,0:00:02.00,D,,0,0,0,,A";
      expect(parseAss(s).cues.map((c) => [c.index, c.text])).toEqual([[1, "A"], [2, "B"]]);
    }
  });
});

describe("nearestCue", () => {
  const t = mk([[1000, 2000, "A"], [5000, 6000, "B"], [9000, 9500, "C"]]);

  it("nearestCue", () => {
    // instant exact → cette réplique
    {
      expect(nearestCue(t, 5000)?.text).toBe("B");
    }
    // entre deux répliques → la plus proche (égalité : la plus tôt)
    {
      expect(nearestCue(t, 4000)?.text).toBe("B");
      expect(nearestCue(t, 2900)?.text).toBe("A");
      expect(nearestCue(t, 3000)?.text).toBe("A");
    }
    // avant la première / après la dernière
    {
      expect(nearestCue(t, 0)?.text).toBe("A");
      expect(nearestCue(t, 99_000)?.text).toBe("C");
    }
    // piste vide → null
    {
      expect(nearestCue(mk([]), 1000)).toBeNull();
    }
  });
});
