import { describe, it, expect } from "vitest";
import type { AppFile, LibrarySortConfig } from "../types";
import {
  assignFileLibrary, canSetFileLibrary, cloneLibrarySortConfig, defaultLibrarySortConfig, exampleLibraryJob,
  fileLibraryMode, isDefaultLibrarySortConfig, libraryJobFor, librarySortFeedback, sanitizeLibrarySortConfig,
  DEFAULT_LIBRARY_TEMPLATES, LIBRARY_PROFILES,
} from "../encoding/librarySort";

const file = (o: Partial<AppFile> = {}): AppFile => ({
  path: "D:\\in\\Dark.S02E05.mkv", filename: "Dark.S02E05.mkv", size_mb: 1, duration_secs: 3000, fps: 24,
  audio_langs: [], sub_langs: [], streams: [{ index: 0, codec_type: "video", codec_name: "h264", language: "" } as any],
  status: "ready", output_name: "Dark S02E05", output_ext: ".mkv", sub_extract_status: "none", external_subs: [],
  cleaned: { title: "Dark", year: "2017", season_episode: "S02E05" } as any,
  ...o,
});

describe("défauts", () => {
  it("désactivé par défaut, 5 règles actives avec leurs modèles", () => {
    const c = defaultLibrarySortConfig();
    expect(c.enabled).toBe(false);
    expect(c.no_season).toBe("omit");
    expect(c.if_exists).toBe("number");
    expect(c.only_if_verified).toBe(true);
    expect(c.title_source).toBe("file");
    expect(c.merge_variants).toBe(true);
    for (const p of LIBRARY_PROFILES) {
      expect(c[p]).toEqual({ enabled: true, root: "", template: DEFAULT_LIBRARY_TEMPLATES[p] });
    }
    expect(isDefaultLibrarySortConfig(c)).toBe(true);
  });

  it("chaque appel renvoie un objet neuf (jamais partagé)", () => {
    const a = defaultLibrarySortConfig();
    a.movie.template = "X";
    expect(defaultLibrarySortConfig().movie.template).toBe(DEFAULT_LIBRARY_TEMPLATES.movie);
  });
});

describe("sanitizeLibrarySortConfig", () => {
  it("valeur absente ou invalide : défaut complet", () => {
    for (const v of [undefined, null, 3, "x", []]) expect(sanitizeLibrarySortConfig(v)).toEqual(defaultLibrarySortConfig());
  });

  it("champ par champ : le valide est gardé, l'invalide revient au défaut", () => {
    const c = sanitizeLibrarySortConfig({
      enabled: true, root: "D:\\Médias", no_season: "bidon", if_exists: "skip", only_if_verified: "oui",
      title_source: "tmdb_exact", series: { template: "S/{title}", enabled: 1 }, movie: "n'importe quoi",
    });
    expect(c.enabled).toBe(true);
    expect(c.root).toBe("D:\\Médias");
    expect(c.no_season).toBe("omit");
    expect(c.if_exists).toBe("skip");
    expect(c.only_if_verified).toBe(true);
    expect(c.title_source).toBe("tmdb_exact");
    expect(c.merge_variants).toBe(true);
    expect(sanitizeLibrarySortConfig({ merge_variants: false }).merge_variants).toBe(false);
    expect(sanitizeLibrarySortConfig({ merge_variants: "non" }).merge_variants).toBe(true);
    expect(c.series).toEqual({ enabled: true, root: "", template: "S/{title}" });
    expect(c.movie).toEqual(defaultLibrarySortConfig().movie);
  });

  it("ne rogne pas les chaînes (saisie en cours)", () => {
    const c = sanitizeLibrarySortConfig({ root: "D:\\Mé ", series: { template: "Séries/ " } });
    expect(c.root).toBe("D:\\Mé ");
    expect(c.series.template).toBe("Séries/ ");
  });

  it("un modèle vidé reste vide (Rust le signalera)", () => {
    expect(sanitizeLibrarySortConfig({ anime: { template: "" } }).anime.template).toBe("");
  });

  it("aller-retour JSON stable", () => {
    const c: LibrarySortConfig = { ...defaultLibrarySortConfig(), enabled: true, root: "E:\\B" };
    expect(sanitizeLibrarySortConfig(JSON.parse(JSON.stringify(c)))).toEqual(c);
  });

  it("clone profond", () => {
    const a = defaultLibrarySortConfig();
    const b = cloneLibrarySortConfig(a);
    b.series.template = "autre";
    expect(a.series.template).toBe(DEFAULT_LIBRARY_TEMPLATES.series);
  });
});

describe("libraryJobFor", () => {
  const cfg = { ...defaultLibrarySortConfig(), enabled: true, root: "D:\\Biblio" };

  it("reprend titre, année et saison du fichier, mode « auto » par défaut", () => {
    const j = libraryJobFor(file(), cfg);
    expect(j).toMatchObject({ title: "Dark", year: "2017", season_episode: "S02E05", file_mode: "auto", custom_dir: "" });
    expect(j.config).toEqual(cfg);
    expect(j.config).not.toBe(cfg);
  });

  it("sans analyse : titre vide (Rust répondra « titre introuvable »)", () => {
    const j = libraryJobFor(file({ cleaned: undefined }), cfg);
    expect(j.title).toBe("");
    expect(j.season_episode).toBe("");
  });

  it("transmet la surcharge du fichier", () => {
    const j = libraryJobFor(file({ library_mode: "custom", library_dir: '  "D:\\Perso"  ' }), cfg);
    expect(j.file_mode).toBe("custom");
    expect(j.custom_dir).toBe("D:\\Perso");
    expect(libraryJobFor(file({ library_mode: "off" }), cfg).file_mode).toBe("off");
    expect(libraryJobFor(file({ library_mode: "n'importe quoi" as any }), cfg).file_mode).toBe("auto");
  });

  it("le type suit la détection (correction manuelle prioritaire)", () => {
    expect(libraryJobFor(file({ content_kind_override: "movie" } as any), cfg).profile).toBe("movie");
  });
});

describe("surcharge par fichier", () => {
  it("fileLibraryMode : absent = auto", () => {
    expect(fileLibraryMode({})).toBe("auto");
    expect(fileLibraryMode({ library_mode: "off" })).toBe("off");
  });

  it("assignFileLibrary : off, custom, retour à auto", () => {
    const a = file(), b = file({ path: "D:\\in\\b.mkv" });
    let r = assignFileLibrary([a, b], [a.path], "off");
    expect(r.changed).toBe(1);
    expect(r.files[0].library_mode).toBe("off");
    expect(r.files[1]).toBe(b);

    r = assignFileLibrary(r.files, [a.path], "custom", ' "D:\\Perso" ');
    expect(r.files[0]).toMatchObject({ library_mode: "custom", library_dir: "D:\\Perso" });

    r = assignFileLibrary(r.files, [a.path], "auto");
    expect(r.changed).toBe(1);
    expect("library_mode" in r.files[0]).toBe(false);
    expect("library_dir" in r.files[0]).toBe(false);
  });

  it("custom sans dossier : refusé, rien ne change", () => {
    const a = file();
    for (const dir of [null, "", "  ", '""']) {
      const r = assignFileLibrary([a], [a.path], "custom", dir);
      expect(r.changed).toBe(0);
      expect(r.files[0]).toBe(a);
    }
  });

  it("idempotent : même valeur = 0 changement", () => {
    const a = file({ library_mode: "off" });
    expect(assignFileLibrary([a], [a.path], "off").changed).toBe(0);
  });

  it("verrouillé une fois en file / terminé", () => {
    const done = file({ status: "done" });
    expect(canSetFileLibrary(done)).toBe(false);
    expect(assignFileLibrary([done], [done.path], "off").changed).toBe(0);
    expect(canSetFileLibrary(file())).toBe(true);
  });
});

describe("retour utilisateur", () => {
  it("rangé = succès ; non fait / impossible = avertissement", () => {
    expect(librarySortFeedback({ outcome: "moved", message: "ok" }).level).toBe("success");
    expect(librarySortFeedback({ outcome: "kept", message: "k" }).level).toBe("warn");
    expect(librarySortFeedback({ outcome: "failed", message: "f" }).level).toBe("warn");
    expect(librarySortFeedback({ outcome: "moved", message: "ok" }).log).toContain("ok");
  });
});

describe("exemples d'aperçu", () => {
  it("un job d'exemple par type, en mode auto", () => {
    const cfg = defaultLibrarySortConfig();
    for (const p of LIBRARY_PROFILES) {
      const { job, fileName } = exampleLibraryJob(p, cfg);
      expect(job.profile).toBe(p);
      expect(job.file_mode).toBe("auto");
      expect(job.title).not.toBe("");
      expect(fileName).toMatch(/\.mkv$/);
    }
    expect(exampleLibraryJob("movie", cfg).job.season_episode).toBe("");
    expect(exampleLibraryJob("series", cfg).job.season_episode).toMatch(/^S\d\dE\d\d$/);
  });
});

describe("validation (review)", () => {
  it("défaut « before » ; valeur invalide → défaut ; valeurs valides conservées", () => {
    expect(defaultLibrarySortConfig().review).toBe("before");
    expect(sanitizeLibrarySortConfig({ review: "bidon" }).review).toBe("before");
    for (const r of ["before", "after", "off"] as const) expect(sanitizeLibrarySortConfig({ review: r }).review).toBe(r);
  });

  it("retour utilisateur d'un fichier en attente : info", () => {
    expect(librarySortFeedback({ outcome: "pending", message: "attente" }).level).toBe("info");
  });
});
