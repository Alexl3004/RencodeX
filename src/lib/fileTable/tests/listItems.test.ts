import { describe, it, expect } from "vitest";
import type { AppFile } from "#lib/stores/types";
import { groupFiles } from "#lib/fileTable/sortFilter";
import {
  flattenGroups, visualFiles, collapsedFilePaths, countHiddenSelected, precedingGroupIndexes, itemIndexOfFile,
  groupCountLabel, groupItemKey, fileItemKey,
} from "#lib/fileTable/listItems";
import { planRangeSelect, nextFocusIndex } from "#lib/fileTable/selection";

let n = 0;
const ep = (title: string, se: string): AppFile => {
  n++;
  return { path: `/v/${n}.mkv`, filename: `${n}.mkv`, size_mb: 10, status: "ready", audio_langs: [], sub_langs: [], streams: [], duration_secs: 0, cleaned: { title, season_episode: se } } as unknown as AppFile;
};
const A1 = ep("A", "S01E01"), A2 = ep("A", "S01E02"), B1 = ep("B", "S01E01"), B2 = ep("B", "S01E02"), C1 = ep("C", "S01E01");
const groups = groupFiles([A1, A2, B1, B2, C1], "season");
const kA = "season:a:1", kB = "season:b:1";

describe("flattenGroups", () => {
  it("flattenGroups", () => {
    // en-têtes + fichiers, dans l'ordre
    {
      const items = flattenGroups(groups, new Set(), true);
      expect(items.map((i) => i.type)).toEqual(["group", "file", "file", "group", "file", "file", "group", "file"]);
      expect(items[0].key).toBe(groupItemKey(kA));
      expect(items[1].key).toBe(fileItemKey(A1.path));
    }
    // groupe replié : l'en-tête reste, ses fichiers disparaissent
    {
      const items = flattenGroups(groups, new Set([kB]), true);
      expect(items.map((i) => i.type)).toEqual(["group", "file", "file", "group", "group", "file"]);
      const head = items[3];
      expect(head.type === "group" && head.collapsed).toBe(true);
      expect(visualFiles(items)).toEqual([A1, A2, C1]);
    }
    // sans groupement : aucun en-tête, le repli est ignoré
    {
      const flat = groupFiles([A1, B1], "none");
      const items = flattenGroups(flat, new Set(["none"]), false);
      expect(items.every((i) => i.type === "file")).toBe(true);
      expect(visualFiles(items)).toEqual([A1, B1]);
    }
  });
});

describe("repli : fichiers cachés et compteur", () => {
  it("repli : fichiers cachés et compteur", () => {
    // collapsedFilePaths
    {
      expect([...collapsedFilePaths(groups, new Set([kA, kB]), true)].sort()).toEqual([A1, A2, B1, B2].map((f) => f.path).sort());
      expect(collapsedFilePaths(groups, new Set([kA]), false).size).toBe(0);
    }
    // countHiddenSelected compte une seule fois un chemin présent dans les deux sélections
    {
      const hidden = collapsedFilePaths(groups, new Set([kB]), true);
      expect(countHiddenSelected(hidden, [A1.path, B1.path], [B1.path, B2.path])).toBe(2);
      expect(countHiddenSelected(new Set(), [A1.path])).toBe(0);
    }
  });
});

describe("index d'items", () => {
  const items = flattenGroups(groups, new Set(), true);
  it("index d'items", () => {
    // precedingGroupIndexes : en-tête gouvernant chaque item
    {
      expect(precedingGroupIndexes(items)).toEqual([0, 0, 0, 3, 3, 3, 6, 6]);
      expect(precedingGroupIndexes(flattenGroups(groupFiles([A1], "none"), new Set(), false))).toEqual([-1]);
    }
    // itemIndexOfFile : -1 pour un fichier caché
    {
      expect(itemIndexOfFile(items, B1.path)).toBe(4);
      expect(itemIndexOfFile(flattenGroups(groups, new Set([kB]), true), B1.path)).toBe(-1);
    }
    // groupCountLabel
    {
      expect(groupCountLabel(1)).toBe("1 fichier");
      expect(groupCountLabel(12)).toBe("12 fichiers");
    }
  });
});

describe("sélection par plage et clavier : ordre VISUEL, groupes repliés ignorés", () => {
  const visual = visualFiles(flattenGroups(groups, new Set([kB]), true)); // A1 A2 C1
  it("sélection par plage et clavier : ordre VISUEL, groupes repliés ignorés", () => {
    // la plage A1 → C1 ne prend pas les fichiers du groupe replié
    {
      const plan = planRangeSelect(visual, A1.path, A1.path, C1.path, []);
      expect(plan.encodeSelection).toEqual([A1.path, A2.path, C1.path]);
      expect(plan.encodeSelection).not.toContain(B1.path);
    }
    // les flèches enjambent le groupe replié
    {
      const i = visual.findIndex((f) => f.path === A2.path);
      expect(visual[nextFocusIndex(i, visual.length, 1)]).toBe(C1);
    }
  });
});
