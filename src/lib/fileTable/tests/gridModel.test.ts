import { describe, expect, it } from "vitest";
import type { AppFile } from "#lib/stores/types";
import type { ListItem } from "#lib/fileTable/listItems";
import type { FileGroup } from "#lib/fileTable/sortFilter";
import { compactDuration, compactSize, gridBlocks, gridStep, packGridBlocks, thumbAt, tileColumns, tileMeta, tileStretch } from "#lib/fileTable/gridModel";

const f = (path: string) => ({ path }) as AppFile;
const g = (key: string, collapsed = false): ListItem =>
  ({ type: "group", key: `g:${key}`, group: { key } as FileGroup, collapsed });
const fi = (path: string, groupKey = ""): ListItem => ({ type: "file", key: `f:${path}`, file: f(path), groupKey });

describe("gridBlocks", () => {
  it("gridBlocks", () => {
    // un bloc par en-tête, un groupe replié garde son en-tête sans tuiles
    {
      const b = gridBlocks([g("a"), fi("1"), fi("2"), g("b", true), g("c"), fi("3")]);
      expect(b.map((x) => [x.group?.key ?? null, x.files.map((y) => y.path)])).toEqual([
        ["g:a", ["1", "2"]], ["g:b", []], ["g:c", ["3"]],
      ]);
    }
    // sans groupement : un seul bloc sans en-tête
    {
      expect(gridBlocks([fi("1"), fi("2")])).toEqual([{ group: null, files: [f("1"), f("2")] }]);
      expect(gridBlocks([])).toEqual([]);
    }
  });
});

describe("packGridBlocks", () => {
  // groupe de `n` fichiers (taille totale, même replié)
  const blk = (key: string, n: number, shown = n) => ({
    group: { type: "group", key: `g:${key}`, group: { key, files: Array.from({ length: n }, (_, i) => f(`${key}${i}`)) } as unknown as FileGroup, collapsed: shown === 0 } as const,
    files: Array.from({ length: shown }, (_, i) => f(`${key}${i}`)),
  });
  const shape = (rows: ReturnType<typeof packGridBlocks>) =>
    rows.map((r) => (r.kind === "single" ? r.block.group?.key ?? null : r.blocks.map((b) => b.group!.key)));

  it("packGridBlocks", () => {
    // les petits groupes consécutifs partagent une trame ; les grands restent seuls ; l'ordre est conservé
    {
      const rows = packGridBlocks([blk("a", 1), blk("b", 2), blk("c", 13), blk("d", 1), blk("e", 3), blk("f", 1)]);
      expect(shape(rows)).toEqual([["g:a", "g:b"], "g:c", ["g:d"], "g:e", ["g:f"]]);
    }
    // la taille vient du groupe : un grand groupe replié reste seul, un petit replié est rangé
    {
      expect(shape(packGridBlocks([blk("a", 9, 0), blk("b", 1, 0), blk("c", 2)]))).toEqual(["g:a", ["g:b", "g:c"]]);
    }
    // sans groupement : le bloc sans en-tête reste seul ; seuil réglable
    {
      expect(shape(packGridBlocks([{ group: null, files: [f("1")] }]))).toEqual([null]);
      expect(shape(packGridBlocks([blk("a", 3), blk("b", 3)], 3))).toEqual([["g:a", "g:b"]]);
    }
  });
});

describe("gridStep", () => {
  it("gridStep", () => {
    // ← / → d'un fichier, ↑ / ↓ d'une rangée, bornés
    {
      expect(gridStep(5, 20, "ArrowRight", 4)).toBe(6);
      expect(gridStep(5, 20, "ArrowLeft", 4)).toBe(4);
      expect(gridStep(5, 20, "ArrowDown", 4)).toBe(9);
      expect(gridStep(5, 20, "ArrowUp", 4)).toBe(1);
      expect(gridStep(1, 20, "ArrowUp", 4)).toBe(0);
      expect(gridStep(18, 20, "ArrowDown", 4)).toBe(19);
    }
    // sans focus : premier ou dernier ; liste vide : -1
    {
      expect(gridStep(-1, 10, "ArrowDown", 3)).toBe(0);
      expect(gridStep(-1, 10, "ArrowUp", 3)).toBe(9);
      expect(gridStep(0, 0, "ArrowRight", 3)).toBe(-1);
    }
  });
});

describe("tileColumns", () => {
  // 4 colonnes de 228 px tiennent dans 960 px.
  const cols = (n: number) => tileColumns(n, 960, 228, 8).cols;
  it("remplit la rangée d'une œuvre courte", () => { expect([1, 2, 3, 4].map(cols)).toEqual([1, 2, 3, 4]); });
  it("retire une colonne seulement si cela évite un trou", () => { expect([6, 7, 8, 9].map(cols)).toEqual([3, 4, 4, 3]); });
  it("garde au moins une colonne en fenêtre étroite", () => { expect(tileColumns(3, 100, 228, 8)).toEqual({ base: 1, cols: 1 }); });
  it("agrandit l'image avec la case, dans une limite", () => {
    expect(tileStretch({ base: 4, cols: 4 })).toBe(1);
    expect(tileStretch({ base: 4, cols: 3 })).toBeCloseTo(4 / 3);
    expect(tileStretch({ base: 4, cols: 1 })).toBe(1.5);
  });
});

describe("thumbAt", () => {
  it("vise 10 % de la durée, bornée, 5 s par défaut", () => {
    expect(thumbAt(2826)).toBe("00:04:42");
    expect(thumbAt(5)).toBe("00:00:01");
    expect(thumbAt(0)).toBe("00:00:05");
    expect(thumbAt(7 * 3600)).toBe("00:42:00");
  });
});

describe("tileMeta", () => {
  it("tileMeta", () => {
    // assemble épisode, résolution et durée connus
    {
      const file = {
        cleaned: { season_episode: "S02E04" },
        streams: [{ index: 0, codec_type: "video", codec_name: "h264", language: "", width: 1920, height: 1080 }],
        duration_secs: 2826,
        size_mb: 2355,
      } as unknown as AppFile;
      expect(tileMeta(file)).toEqual({ info: "S02E04 · 1080p · 47m", size: "2,3 Go" });
      expect(tileMeta({ cleaned: undefined, streams: [], duration_secs: 0, size_mb: 0 } as unknown as AppFile)).toEqual({ info: "", size: "" });
    }
    // formats compacts
    {
      expect(compactDuration(3909)).toBe("1h05");
      expect(compactDuration(20)).toBe("1m");
      expect(compactSize(845.4)).toBe("845 Mo");
      expect(compactSize(0)).toBe("");
      expect(compactSize(0.3)).toBe("0,3 Mo");  // sous 10 Mo : une décimale, jamais « 0 Mo »
    }
  });
});
