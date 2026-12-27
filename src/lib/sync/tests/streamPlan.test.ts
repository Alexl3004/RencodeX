import { describe, expect, it } from "vitest";
import { AHEAD_HIGH, AHEAD_LOW, KEEP_AHEAD, KEEP_BEHIND, LEAD_IN, planEvict, planTick, rangeAt, toRanges, type TickInput } from "../streamPlan";

const base: TickInput = { ranges: [], cur: 0, streamStart: null, streamLive: false, paused: false, total: 3600 };

describe("rangeAt / toRanges", () => {
  it("rangeAt / toRanges", () => {
    // tolère quelques ms au début d'une plage, exclut la fin
    {
      const rs = [{ start: 10.05, end: 20 }];
      expect(rangeAt(rs, 10)).toEqual(rs[0]);
      expect(rangeAt(rs, 20)).toBeNull();
      expect(rangeAt(rs, 9)).toBeNull();
    }
    // convertit un TimeRanges
    {
      const tr = { length: 2, start: (i: number) => [0, 50][i], end: (i: number) => [10, 60][i] };
      expect(toRanges(tr)).toEqual([{ start: 0, end: 10 }, { start: 50, end: 60 }]);
    }
  });
});

describe("planTick, avance réduite (copie directe à haut débit)", () => {
  it("met en pause à l'avance demandée, reprend à la moitié", () => {
    const at = (ahead: number, paused: boolean) =>
      planTick({ ...base, ranges: [{ start: 0, end: 100 + ahead }], cur: 100, streamStart: 0, streamLive: true, paused, aheadHigh: 20 }).pause;
    expect(at(19, false)).toBe(false);
    expect(at(21, false)).toBe(true);
    expect(at(11, true)).toBe(true);
    expect(at(9, true)).toBe(false);
  });
});

describe("planTick", () => {
  it("planTick", () => {
    // premier saut hors tampon, sans flux : relance un peu avant la position
    {
      expect(planTick({ ...base, cur: 600 })).toEqual({ restartAt: 600 - LEAD_IN, pause: false });
    }
    // un flux qui vient de partir à cette position : on attend
    {
      expect(planTick({ ...base, cur: 600, streamStart: 599, streamLive: true })).toEqual({ restartAt: null, pause: false });
    }
    // saut loin du flux en cours : relance
    {
      const p = planTick({ ...base, ranges: [{ start: 100, end: 130 }], cur: 900, streamStart: 100, streamLive: true });
      expect(p.restartAt).toBe(900 - LEAD_IN);
    }
    // contre-pression avec hystérésis dans la plage du flux
    {
      const at = (ahead: number, paused: boolean) =>
        planTick({ ...base, ranges: [{ start: 100, end: 100 + ahead + 10 }], cur: 110, streamStart: 100, streamLive: true, paused }).pause;
      expect(at(AHEAD_HIGH + 1, false)).toBe(true);
      expect(at(AHEAD_HIGH - 1, false)).toBe(false);
      expect(at(AHEAD_LOW + 1, true)).toBe(true);
      expect(at(AHEAD_LOW - 1, true)).toBe(false);
    }
    // plage déjà lue dont on approche de la fin : relance à sa fin
    {
      const ranges = [{ start: 0, end: 40 }, { start: 500, end: 560 }];
      const p = planTick({ ...base, ranges, cur: 37, streamStart: 500, streamLive: true });
      expect(p.restartAt).toBeCloseTo(39.5);
    }
    // plage déjà lue loin de sa fin : le flux qui remplit ailleurs est mis en pause
    {
      const ranges = [{ start: 0, end: 40 }, { start: 500, end: 560 }];
      expect(planTick({ ...base, ranges, cur: 10, streamStart: 500, streamLive: true })).toEqual({ restartAt: null, pause: true });
    }
    // fin du fichier atteinte : pas de relance
    {
      const p = planTick({ ...base, ranges: [{ start: 3500, end: 3600 }], cur: 3598, streamStart: 3500, streamLive: false });
      expect(p.restartAt).toBeNull();
    }
  });
});

describe("planEvict", () => {
  it("purge d'abord loin derrière, puis loin devant", () => {
    expect(planEvict([{ start: 0, end: 400 }], 300, 3600)).toEqual({ start: 0, end: 300 - KEEP_BEHIND });
    expect(planEvict([{ start: 290, end: 700 }], 300, 3600)).toEqual({ start: 300 + KEEP_AHEAD, end: 3600 });
    expect(planEvict([{ start: 280, end: 400 }], 300, 3600)).toBeNull();
    expect(planEvict([], 0, 10)).toBeNull();
  });
});
