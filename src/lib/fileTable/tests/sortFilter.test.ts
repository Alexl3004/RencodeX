import { describe, it, expect } from "vitest";
import type { AppFile } from "#lib/stores/types";
import { SORT_KEYS, filterAndSortFiles, isSortKey, nextSort, sortFiles, type SortState } from "#lib/fileTable/sortFilter";
import { PROFILE_KEYS, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";

let n = 0;
function file(over: Record<string, unknown> = {}): AppFile {
  n++;
  return {
    path: `/v/f${n}.mkv`, filename: `f${n}.mkv`, size_mb: 100, duration_secs: 3000, fps: 24,
    audio_langs: [], sub_langs: [], streams: [], status: "ready",
    output_name: `f${n}`, output_ext: ".mkv", external_subs: [], sub_extract_status: "none",
    ...over,
  } as unknown as AppFile;
}
const video = (codec_name: string) => ({ codec_type: "video", codec_name, width: 1920, height: 1080 });
const names = (fs: AppFile[]) => fs.map((f) => f.output_name);
const run = (files: AppFile[], sort: SortState, pending = new Set<string>()) =>
  filterAndSortFiles(files, { status: "all", text: "", sort, pending });

describe("tri « Type de média » : ordre de PROFILE_LABELS, pas l'alphabet", () => {
  const mk = (name: string, over: Record<string, unknown>) => file({ output_name: name, ...over });
  const files = [
    mk("serieAnim", { content_kind_override: "series", animation_override: true }),
    mk("anime", { content_kind_override: "anime" }),
    mk("film", { content_kind_override: "movie", animation_override: false }),
    mk("filmAnim", { content_kind_override: "movie", animation_override: true }),
    mk("serie", { content_kind_override: "series", animation_override: false }),
  ];

  it("tri « Type de média » : ordre de PROFILE_LABELS, pas l'alphabet", () => {
    // l'ordre de profil correspond à celui des libellés
    {
      expect(PROFILE_KEYS.map((k) => PROFILE_LABELS[k])).toEqual(
        ["Film", "Série", "Animé", "Film d'animation", "Série d'animation"],
      );
    }
    // asc : Film, Série, Animé, Film d'animation, Série d'animation (Animé après Film)
    {
      expect(names(run(files, { key: "mediaKind", dir: "asc" }))).toEqual(["film", "serie", "anime", "filmAnim", "serieAnim"]);
    }
    // desc : ordre inverse
    {
      expect(names(run(files, { key: "mediaKind", dir: "desc" }))).toEqual(["serieAnim", "filmAnim", "anime", "serie", "film"]);
    }
  });
});

describe("tri « Codec » : alphabétique insensible à la casse, inconnus en fin", () => {
  const mk = (name: string, codec?: string) =>
    file({ output_name: name, streams: codec ? [video(codec)] : [] });
  const files = [mk("b", "h264"), mk("none"), mk("a", "av1"), mk("c", "HEVC"), mk("d", "vp9")];

  it("tri « Codec » : alphabétique insensible à la casse, inconnus en fin", () => {
    // asc
    {
      expect(names(run(files, { key: "codec", dir: "asc" }))).toEqual(["a", "b", "c", "d", "none"]);
    }
    // desc : l'inconnu reste en fin de liste
    {
      expect(names(run(files, { key: "codec", dir: "desc" }))).toEqual(["d", "c", "b", "a", "none"]);
    }
  });
});

describe("tris conservés", () => {
  it("tris conservés", () => {
    // nom
    {
      const fs = [file({ output_name: "b" }), file({ output_name: "a" }), file({ output_name: "c" })];
      expect(names(run(fs, { key: "name", dir: "asc" }))).toEqual(["a", "b", "c"]);
      expect(names(run(fs, { key: "name", dir: "desc" }))).toEqual(["c", "b", "a"]);
    }
    // taille
    {
      const fs = [file({ output_name: "x", size_mb: 30 }), file({ output_name: "y", size_mb: 10 }), file({ output_name: "z", size_mb: 20 })];
      expect(names(run(fs, { key: "size", dir: "asc" }))).toEqual(["y", "z", "x"]);
    }
    // statut (ordre métier) et file d'attente
    {
      const done = file({ output_name: "done", status: "done" });
      const enc = file({ output_name: "enc", status: "encoding" });
      const ready = file({ output_name: "ready", status: "ready" });
      const pend = file({ output_name: "pend", status: "ready" });
      const out = run([done, ready, enc, pend], { key: "status", dir: "asc" }, new Set([pend.path]));
      expect(names(out)).toEqual(["enc", "pend", "ready", "done"]);
    }
    // audio / sous-titres : par nombre de pistes
    {
      const fs = [
        file({ output_name: "two", audio_langs: ["fra", "eng"], sub_langs: [] }),
        file({ output_name: "zero" }),
        file({ output_name: "one", audio_langs: ["fra"], sub_langs: ["fra", "eng", "jpn"] }),
      ];
      expect(names(run(fs, { key: "audio", dir: "asc" }))).toEqual(["zero", "one", "two"]);
      expect(names(run(fs, { key: "subs", dir: "desc" }))).toEqual(["one", "two", "zero"]);
    }
    // sans clé : liste inchangée (même référence) ; ne mute jamais l'entrée
    {
      const fs = [file({ output_name: "b" }), file({ output_name: "a" })];
      const copy = [...fs];
      expect(sortFiles(fs, { key: null, dir: "asc" }, new Set())).toBe(fs);
      sortFiles(fs, { key: "name", dir: "asc" }, new Set());
      expect(fs).toEqual(copy);
    }
    // égalités : ordre d'origine conservé (tri stable)
    {
      const fs = [file({ output_name: "p", size_mb: 5 }), file({ output_name: "q", size_mb: 5 }), file({ output_name: "r", size_mb: 5 })];
      expect(names(run(fs, { key: "size", dir: "desc" }))).toEqual(["p", "q", "r"]);
    }
  });
});

describe("clés de tri", () => {
  it("les 8 clés sont valides et nextSort cycle asc → desc → aucun", () => {
    expect(SORT_KEYS).toHaveLength(8);
    expect(SORT_KEYS.every(isSortKey)).toBe(true);
    expect(isSortKey("duration")).toBe(true);
    expect(isSortKey("bitrate")).toBe(false);
    let s: SortState = { key: null, dir: "asc" };
    s = nextSort(s, "codec"); expect(s).toEqual({ key: "codec", dir: "asc" });
    s = nextSort(s, "codec"); expect(s).toEqual({ key: "codec", dir: "desc" });
    s = nextSort(s, "codec"); expect(s).toEqual({ key: null, dir: "asc" });
  });
});

describe("tri « Durée »", () => {
  const mk = (name: string, duration_secs: number) => file({ output_name: name, duration_secs });
  const fs = [mk("b", 600), mk("inconnue", 0), mk("a", 60), mk("c", 3600)];
  it("asc / desc, durée inconnue toujours en fin de liste", () => {
    expect(names(run(fs, { key: "duration", dir: "asc" }))).toEqual(["a", "b", "c", "inconnue"]);
    expect(names(run(fs, { key: "duration", dir: "desc" }))).toEqual(["c", "b", "a", "inconnue"]);
  });
});

describe("compatibilité : anciennes préférences de colonnes", () => {
  it("compatibilité : anciennes préférences de colonnes", async () => {
    // sanitizeTablePrefs ignore colWidths / clés de tri disparues
    {
      const { sanitizeTablePrefs } = await import("#lib/fileTable/tablePrefs");
      expect(sanitizeTablePrefs({ colWidths: { name: 40 }, sort: { key: "bitrate", dir: "desc" } }).sort)
        .toEqual({ key: null, dir: "asc" });
      expect(sanitizeTablePrefs({ sort: { key: "size", dir: "desc" } }).sort).toEqual({ key: "size", dir: "desc" });
    }
    // purgeLegacyColumnsPrefs supprime la clé v2 et tolère un stockage absent ou défaillant
    {
      const { purgeLegacyColumnsPrefs } = await import("#lib/fileTable/tablePrefs");
      const removed: string[] = [];
      purgeLegacyColumnsPrefs({ removeItem: (k: string) => { removed.push(k); } });
      expect(removed).toEqual(["rencodex.fileTable.v2"]);
      expect(() => purgeLegacyColumnsPrefs(null)).not.toThrow();
      expect(() => purgeLegacyColumnsPrefs({ removeItem: () => { throw new Error("x"); } })).not.toThrow();
    }
  });
});
