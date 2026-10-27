import { describe, it, expect } from "vitest";
import type { AppFile, LibrarySortConfig } from "../types";
import {
  assignFileLibrary, canSetFileLibrary, cloneLibrarySortConfig, defaultLibrarySortConfig, exampleLibraryJob,
  fileLibraryMode, isDefaultLibrarySortConfig, libraryJobFor, librarySortFeedback, sanitizeLibrarySortConfig,
  DEFAULT_LIBRARY_TEMPLATES, LIBRARY_PROFILES, buildLibraryTemplate, parseLibraryTemplate, profileHasSeason, libraryTreeOf,
  LIBRARY_LAYOUTS, detectLibraryLayout, withLibraryLayout, illustrateTemplate, LIBRARY_EXAMPLES,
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

describe("structure de dossiers par blocs", () => {
  it("chaque modèle par défaut est lisible par l'éditeur simple et se reconstruit à l'identique", () => {
    for (const p of LIBRARY_PROFILES) {
      const parts = parseLibraryTemplate(DEFAULT_LIBRARY_TEMPLATES[p]);
      expect(parts, p).not.toBeNull();
      expect(buildLibraryTemplate(parts!)).toBe(DEFAULT_LIBRARY_TEMPLATES[p]);
    }
  });

  it("lit les blocs d'une série et d'un film", () => {
    expect(parseLibraryTemplate("Séries/{title}/Saison {season}")).toEqual({ category: "Séries", year: false, season: "pad", seasonLabel: "Saison" });
    expect(parseLibraryTemplate("Films/{title} ({year})")).toEqual({ category: "Films", year: true, season: "none", seasonLabel: "Saison" });
    expect(parseLibraryTemplate("{title}/S {season_n}")).toEqual({ category: "", year: false, season: "plain", seasonLabel: "S" });
    expect(parseLibraryTemplate("{title}/{season}")?.seasonLabel).toBe("");
  });

  it("un modèle hors schéma reste personnalisé (null)", () => {
    for (const t of ["", "{kind}/{title}", "A/B/{title}", "{title}/A/{season}", "{title}\\{season}", "Films/{title} - {year}", "{year}/{title}", "Séries/{title}/Saison {x}", "{title}/S{season_n}"]) {
      expect(parseLibraryTemplate(t), t).toBeNull();
    }
  });

  it("construire : catégorie, année et saison sont indépendantes ; les caractères réservés sont retirés", () => {
    expect(buildLibraryTemplate({ category: "", year: false, season: "none", seasonLabel: "Saison" })).toBe("{title}");
    expect(buildLibraryTemplate({ category: "Mes {Séries}/HD", year: true, season: "plain", seasonLabel: "Saison" })).toBe("Mes SériesHD/{title} ({year})/Saison {season_n}");
    expect(buildLibraryTemplate({ category: "Séries", year: false, season: "pad", seasonLabel: "" })).toBe("Séries/{title}/{season}");
  });

  it("aller-retour stable, y compris avec un espace final tapé dans le libellé", () => {
    const p = { category: "Séries ", year: false, season: "pad" as const, seasonLabel: "Saison " };
    expect(parseLibraryTemplate(buildLibraryTemplate(p))).toEqual(p);
  });

  it("seuls les types à saison proposent le dossier de saison", () => {
    expect(LIBRARY_PROFILES.filter(profileHasSeason)).toEqual(["series", "anime", "animation_series"]);
  });
});

describe("arborescence de l'aperçu", () => {
  it("racine réglée puis dossiers puis fichier (séparateurs Windows)", () => {
    expect(libraryTreeOf("D:\\Médias\\Séries\\Dark\\Saison 02\\Dark S02E05.mkv", "D:\\Médias")).toEqual({
      root: "D:\\Médias", folders: ["Séries", "Dark", "Saison 02"], file: "Dark S02E05.mkv",
    });
  });
  it("racine insensible à la casse et au slash final ; séparateurs /", () => {
    expect(libraryTreeOf("/data/media/Films/Dune (2021)/Dune (2021).mkv", "/DATA/media/")).toEqual({
      root: "/DATA/media", folders: ["Films", "Dune (2021)"], file: "Dune (2021).mkv",
    });
  });
  it("sans correspondance avec la racine : le premier segment sert de racine", () => {
    expect(libraryTreeOf("E:\\X\\A\\f.mkv", "D:\\Médias")).toEqual({ root: "E:", folders: ["X", "A"], file: "f.mkv" });
  });
  it("aucun dossier intermédiaire (titre seul absent) et chemin vide", () => {
    expect(libraryTreeOf("D:\\Médias\\f.mkv", "D:\\Médias")).toEqual({ root: "D:\\Médias", folders: [], file: "f.mkv" });
    expect(libraryTreeOf("", "D:\\Médias")).toBeNull();
    expect(libraryTreeOf(undefined, "")).toBeNull();
  });
});

describe("schémas d'organisation", () => {
  it("la config par défaut est le schéma « Par catégorie »", () => {
    expect(detectLibraryLayout(defaultLibrarySortConfig())).toBe("by_category");
  });

  it("appliquer un schéma remplace les 5 modèles et seulement eux", () => {
    const base = defaultLibrarySortConfig();
    base.enabled = true; base.root = "D:\\M"; base.anime = { ...base.anime, enabled: false, root: "E:\\A" };
    for (const l of LIBRARY_LAYOUTS) {
      const out = withLibraryLayout(base, l.id);
      expect(detectLibraryLayout(out)).toBe(l.id);
      expect(out.enabled).toBe(true);
      expect(out.root).toBe("D:\\M");
      expect(out.anime.enabled).toBe(false);
      expect(out.anime.root).toBe("E:\\A");
    }
    expect(base.series.template).toBe(DEFAULT_LIBRARY_TEMPLATES.series); // l'entrée n'est pas modifiée
  });

  it("un modèle modifié à la main donne « custom »", () => {
    const c = defaultLibrarySortConfig();
    c.movie = { ...c.movie, template: "Cinéma/{title}" };
    expect(detectLibraryLayout(c)).toBe("custom");
  });

  it("les 3 schémas sont lisibles par l'éditeur par blocs", () => {
    for (const l of LIBRARY_LAYOUTS) for (const p of LIBRARY_PROFILES) expect(parseLibraryTemplate(l.templates[p]), `${l.id}/${p}`).not.toBeNull();
  });

  it("illustration : série et film pour chaque schéma", () => {
    const ser = LIBRARY_EXAMPLES.series, mov = LIBRARY_EXAMPLES.movie;
    const by = (id: string) => LIBRARY_LAYOUTS.find((l) => l.id === id)!.templates;
    expect(illustrateTemplate(by("by_category").series, ser)).toEqual(["Séries", "Dark", "Saison 02"]);
    expect(illustrateTemplate(by("by_category").movie, mov)).toEqual(["Films", "Dune (2021)"]);
    expect(illustrateTemplate(by("no_season").series, ser)).toEqual(["Séries", "Dark"]);
    expect(illustrateTemplate(by("by_title").series, ser)).toEqual(["Dark", "Saison 02"]);
    expect(illustrateTemplate(by("by_title").movie, { ...mov, year: "" })).toEqual(["Dune"]);
    expect(illustrateTemplate("{title}/Saison {season_n}", ser)).toEqual(["Dark", "Saison 2"]);
  });
});
