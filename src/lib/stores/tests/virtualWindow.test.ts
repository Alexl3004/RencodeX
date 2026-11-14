import { describe, it, expect } from "vitest";
import { computeWindow, scrollTargetForRow, VIRTUAL_MIN, OVERSCAN } from "../../fileTable/virtualWindow";

const base = { scrollTop: 0, viewH: 440, rowH: 44 };

describe("computeWindow", () => {
  it("computeWindow", () => {
    // n'agit pas sur une petite liste
    {
      expect(computeWindow({ ...base, total: VIRTUAL_MIN })).toEqual({ virtual: false, start: 0, end: VIRTUAL_MIN, padTop: 0, padBottom: 0 });
    }
    // en haut de liste : monte la zone visible + la marge du bas
    {
      const w = computeWindow({ ...base, total: 900 });
      expect(w.virtual).toBe(true);
      expect(w.start).toBe(0);
      expect(w.end).toBe(Math.ceil(440 / 44) + OVERSCAN);
      expect(w.padTop).toBe(0);
      expect(w.padBottom).toBe((900 - w.end) * 44);
    }
    // au milieu : fenêtre centrée, les espaces gardent la hauteur totale
    {
      const w = computeWindow({ ...base, total: 900, scrollTop: 20000 });
      expect(w.start).toBeGreaterThan(0);
      expect(w.end).toBeLessThan(900);
      expect(w.padTop + (w.end - w.start) * 44 + w.padBottom).toBe(900 * 44);
      // la ligne tout en haut de la zone visible est bien montée
      expect(Math.floor(20000 / 44)).toBeGreaterThanOrEqual(w.start);
      expect(Math.floor(20000 / 44)).toBeLessThan(w.end);
    }
    // tout en bas : va jusqu'à la dernière ligne
    {
      const total = 900;
      const w = computeWindow({ ...base, total, scrollTop: total * 44 - 440 });
      expect(w.end).toBe(total);
      expect(w.padBottom).toBe(0);
    }
    // défilement périmé après un vidage partiel : reste dans les bornes et monte au moins une ligne
    {
      const w = computeWindow({ ...base, total: 200, scrollTop: 900000 });
      expect(w.start).toBe(199);
      expect(w.end).toBe(200);
    }
  });
});

describe("scrollTargetForRow", () => {
  const v = { scrollTop: 1000, clientHeight: 440, rowH: 44 };
  it("scrollTargetForRow", () => {
    // null si la ligne est déjà visible
    {
      expect(scrollTargetForRow(30, v)).toBeNull(); // [1320, 1364] dans [1000, 1440]
    }
    // null pour une ligne entière tout en bas de la zone visible
    {
      expect(scrollTargetForRow(31, v)).toBeNull(); // [1364, 1408] ≤ 1440
    }
    // une ligne qui dépasse du bas est ramenée à ras du bas
    {
      expect(scrollTargetForRow(32, v)).toBe(32 * 44 + 44 - 440); // bottom 1452 > 1440
    }
    // remonte jusqu'en haut de la ligne pour une ligne au-dessus
    {
      expect(scrollTargetForRow(5, v)).toBe(5 * 44);
    }
    // première ligne : revient à 0
    {
      expect(scrollTargetForRow(0, v)).toBe(0);
    }
    // descend pour une ligne en dessous
    {
      expect(scrollTargetForRow(100, v)).toBe(100 * 44 + 44 - 440);
    }
  });
});

import { buildOffsets, itemIndexAt, computeItemWindow, scrollTargetForSpan } from "../../fileTable/virtualWindow";

describe("liste mixte (en-têtes + lignes)", () => {
  // g r r r g r r  → hauteurs : g = 30, r = 50
  const kinds = [true, false, false, false, true, false, false];
  const offs = buildOffsets(kinds, 50, 30);

  it("liste mixte (en-têtes + lignes)", () => {
    // buildOffsets : haut de chaque item et hauteur totale
    {
      expect(offs).toEqual([0, 30, 80, 130, 180, 210, 260, 310]);
    }
    // itemIndexAt : item qui contient la position, borné
    {
      expect(itemIndexAt(offs, 0)).toBe(0);
      expect(itemIndexAt(offs, 29)).toBe(0);
      expect(itemIndexAt(offs, 30)).toBe(1);
      expect(itemIndexAt(offs, 179)).toBe(3);
      expect(itemIndexAt(offs, 180)).toBe(4);
      expect(itemIndexAt(offs, 9999)).toBe(6);
      expect(itemIndexAt([0], 10)).toBe(0);
    }
    // petite liste : pas de fenêtrage
    {
      expect(computeItemWindow(offs, 0, 100)).toEqual({ virtual: false, start: 0, end: 7, padTop: 0, padBottom: 0 });
    }
    // grande liste : fenêtre cohérente, les espaces gardent la hauteur totale
    {
      // 100 groupes de 20 fichiers
      const k: boolean[] = [];
      for (let g = 0; g < 100; g++) { k.push(true); for (let i = 0; i < 20; i++) k.push(false); }
      const o = buildOffsets(k, 56, 32);
      const total = o[o.length - 1];
      for (const top of [0, 1234, 50_000, total - 600]) {
        const w = computeItemWindow(o, top, 600);
        expect(w.virtual).toBe(true);
        expect(w.padTop).toBe(o[w.start]);
        expect(w.padTop + (o[w.end] - o[w.start]) + w.padBottom).toBe(total);
        // l'item en haut et celui en bas de la zone visible sont montés
        expect(itemIndexAt(o, top)).toBeGreaterThanOrEqual(w.start);
        expect(itemIndexAt(o, top + 600)).toBeLessThan(w.end);
      }
    }
    // scrollTargetForSpan : tient compte de l'en-tête collant
    {
      const v = { scrollTop: 500, clientHeight: 400, stickyH: 32 };
      expect(scrollTargetForSpan(600, 56, v)).toBeNull();            // visible
      expect(scrollTargetForSpan(510, 56, v)).toBe(478);             // sous l'en-tête collant → remonte
      expect(scrollTargetForSpan(480, 56, v)).toBe(448);             // au-dessus
      expect(scrollTargetForSpan(880, 56, v)).toBe(536);             // en dessous
      expect(scrollTargetForSpan(10, 56, { scrollTop: 500, clientHeight: 400 })).toBe(10);
      expect(scrollTargetForSpan(10, 56, v)).toBe(0);                // jamais négatif
    }
  });
});
