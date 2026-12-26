import { describe, it, expect } from "vitest";
import cases from "../../../../shared/library_custom_type_cases.json";
import type { AppFile, LibrarySortConfig } from "../types";
import {
  assignFileLibrary, canSetFileLibrary, cloneLibrarySortConfig, defaultLibrarySortConfig, exampleLibraryJob,
  fileLibraryMode, isDefaultLibrarySortConfig, libraryJobFor, librarySortFeedback, sanitizeLibrarySortConfig,
  DEFAULT_LIBRARY_TEMPLATES, LIBRARY_PROFILES, buildLibraryTemplate, parseLibraryTemplate, profileHasSeason, libraryTreeOf,
  LIBRARY_LAYOUTS, detectLibraryLayout, withLibraryLayout, illustrateTemplate, LIBRARY_EXAMPLES,
  LIBRARY_TYPE_NAME_MAX, LIBRARY_CUSTOM_TYPES_MAX, LIBRARY_ATTACHMENT_RULES_MAX, LIBRARY_ATTACHMENT_VALUE_MAX,
  DEFAULT_CUSTOM_TYPE_TEMPLATE, clampLibraryTypeName, normalizeLibraryTypeName, validateLibraryTypeName,
  isLibraryCustomTypeId, newLibraryCustomTypeId, sanitizeLibraryAttachmentRule, sanitizeLibraryAttachmentRules,
  sanitizeLibraryCustomType, sanitizeLibraryCustomTypes, createLibraryCustomType, findLibraryCustomType,
  libraryTypeNameKey, LIBRARY_PROFILE_LABELS, libraryTypeEntries, libraryCustomTemplateFor, libraryExampleFor, isLegacyLibrarySortConfig, migrateLibrarySortConfig,
} from "../encoding/librarySort";

const file = (o: Partial<AppFile> = {}): AppFile => ({
  path: "D:\\in\\Dark.S02E05.mkv", filename: "Dark.S02E05.mkv", size_mb: 1, duration_secs: 3000, fps: 24,
  audio_langs: [], sub_langs: [], streams: [{ index: 0, codec_type: "video", codec_name: "h264", language: "" } as any],
  status: "ready", output_name: "Dark S02E05", output_ext: ".mkv", sub_extract_status: "none", external_subs: [],
  cleaned: { title: "Dark", year: "2017", season_episode: "S02E05" } as any,
  ...o,
});

describe("défauts", () => {
  it("défauts", () => {
    // désactivé par défaut, 5 règles actives avec leurs modèles
    {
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
    }
    // chaque appel renvoie un objet neuf (jamais partagé)
    {
      const a = defaultLibrarySortConfig();
      a.movie.template = "X";
      expect(defaultLibrarySortConfig().movie.template).toBe(DEFAULT_LIBRARY_TEMPLATES.movie);
    }
  });
});

describe("sanitizeLibrarySortConfig", () => {
  it("sanitizeLibrarySortConfig", () => {
    // valeur absente ou invalide : défaut complet
    {
      for (const v of [undefined, null, 3, "x", []]) expect(sanitizeLibrarySortConfig(v)).toEqual(defaultLibrarySortConfig());
    }
    // champ par champ : le valide est gardé, l'invalide revient au défaut
    {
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
    }
    // ne rogne pas les chaînes (saisie en cours)
    {
      const c = sanitizeLibrarySortConfig({ root: "D:\\Mé ", series: { template: "Séries/ " } });
      expect(c.root).toBe("D:\\Mé ");
      expect(c.series.template).toBe("Séries/ ");
    }
    // un modèle vidé reste vide (Rust le signalera)
    {
      expect(sanitizeLibrarySortConfig({ anime: { template: "" } }).anime.template).toBe("");
    }
    // aller-retour JSON stable
    {
      const c: LibrarySortConfig = { ...defaultLibrarySortConfig(), enabled: true, root: "E:\\B" };
      expect(sanitizeLibrarySortConfig(JSON.parse(JSON.stringify(c)))).toEqual(c);
    }
    // clone profond
    {
      const a = defaultLibrarySortConfig();
      const b = cloneLibrarySortConfig(a);
      b.series.template = "autre";
      expect(a.series.template).toBe(DEFAULT_LIBRARY_TEMPLATES.series);
    }
  });
});

describe("libraryJobFor", () => {
  const cfg = { ...defaultLibrarySortConfig(), enabled: true, root: "D:\\Biblio" };

  it("libraryJobFor", () => {
    // reprend titre, année et saison du fichier, mode « auto » par défaut
    {
      const j = libraryJobFor(file(), cfg);
      expect(j).toMatchObject({ title: "Dark", year: "2017", season_episode: "S02E05", file_mode: "auto", custom_dir: "" });
      expect(j.config).toEqual(cfg);
      expect(j.config).not.toBe(cfg);
    }
    // sans analyse : titre vide (Rust répondra « titre introuvable »)
    {
      const j = libraryJobFor(file({ cleaned: undefined }), cfg);
      expect(j.title).toBe("");
      expect(j.season_episode).toBe("");
    }
    // le nom saisi à la main n'est transmis que si le fichier a été renommé
    {
      expect(libraryJobFor(file({ output_name: "Autre (2020).mkv" }), cfg).renamed_to).toBeUndefined();
      const j = libraryJobFor(file({ output_name: "Autre (2020).mkv", output_name_edited: true }), cfg);
      expect(j.renamed_to).toBe("Autre (2020).mkv");
    }
    // transmet la surcharge du fichier
    {
      const j = libraryJobFor(file({ library_mode: "custom", library_dir: '  "D:\\Perso"  ' }), cfg);
      expect(j.file_mode).toBe("custom");
      expect(j.custom_dir).toBe("D:\\Perso");
      expect(libraryJobFor(file({ library_mode: "off" }), cfg).file_mode).toBe("off");
      expect(libraryJobFor(file({ library_mode: "n'importe quoi" as any }), cfg).file_mode).toBe("auto");
    }
    // le type suit la détection (correction manuelle prioritaire)
    {
      expect(libraryJobFor(file({ content_kind_override: "movie" } as any), cfg).profile).toBe("movie");
    }
  });
});

describe("surcharge par fichier", () => {
  it("surcharge par fichier", () => {
    // fileLibraryMode : absent = auto
    {
      expect(fileLibraryMode({})).toBe("auto");
      expect(fileLibraryMode({ library_mode: "off" })).toBe("off");
    }
    // assignFileLibrary : off, custom, retour à auto
    {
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
    }
    // custom sans dossier : refusé, rien ne change
    {
      const a = file();
      for (const dir of [null, "", "  ", '""']) {
        const r = assignFileLibrary([a], [a.path], "custom", dir);
        expect(r.changed).toBe(0);
        expect(r.files[0]).toBe(a);
      }
    }
    // idempotent : même valeur = 0 changement
    {
      const a = file({ library_mode: "off" });
      expect(assignFileLibrary([a], [a.path], "off").changed).toBe(0);
    }
    // verrouillé une fois en file / terminé
    {
      const done = file({ status: "done" });
      expect(canSetFileLibrary(done)).toBe(false);
      expect(assignFileLibrary([done], [done.path], "off").changed).toBe(0);
      expect(canSetFileLibrary(file())).toBe(true);
    }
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
  it("validation (review)", () => {
    // défaut « before » ; valeur invalide → défaut ; valeurs valides conservées
    {
      expect(defaultLibrarySortConfig().review).toBe("before");
      expect(sanitizeLibrarySortConfig({ review: "bidon" }).review).toBe("before");
      for (const r of ["before", "after", "off"] as const) expect(sanitizeLibrarySortConfig({ review: r }).review).toBe(r);
    }
    // retour utilisateur d'un fichier en attente : info
    {
      expect(librarySortFeedback({ outcome: "pending", message: "attente" }).level).toBe("info");
    }
  });
});

describe("structure de dossiers par blocs", () => {
  it("structure de dossiers par blocs", () => {
    // chaque modèle par défaut est lisible par l'éditeur simple et se reconstruit à l'identique
    {
      for (const p of LIBRARY_PROFILES) {
        const parts = parseLibraryTemplate(DEFAULT_LIBRARY_TEMPLATES[p]);
        expect(parts, p).not.toBeNull();
        expect(buildLibraryTemplate(parts!)).toBe(DEFAULT_LIBRARY_TEMPLATES[p]);
      }
    }
    // lit les blocs d'une série et d'un film
    {
      expect(parseLibraryTemplate("Séries/{title}/Saison {season}")).toEqual({ category: "Séries", year: false, season: "pad", seasonLabel: "Saison" });
      expect(parseLibraryTemplate("Films/{title} ({year})")).toEqual({ category: "Films", year: true, season: "none", seasonLabel: "Saison" });
      expect(parseLibraryTemplate("{title}/S {season_n}")).toEqual({ category: "", year: false, season: "plain", seasonLabel: "S" });
      expect(parseLibraryTemplate("{title}/{season}")?.seasonLabel).toBe("");
      // « S02 » : texte collé au numéro (aller-retour sans perte).
      const short = parseLibraryTemplate("Séries/{title}/S{season}");
      expect(short).toMatchObject({ season: "pad", seasonLabel: "S", seasonJoined: true });
      expect(buildLibraryTemplate(short!)).toBe("Séries/{title}/S{season}");
      // Même chose sans zéro : « S2 » (jeton {season_n}) est lisible et se reconstruit à l'identique.
      const plainShort = parseLibraryTemplate("{title}/S{season_n}");
      expect(plainShort).toMatchObject({ season: "plain", seasonLabel: "S", seasonJoined: true });
      expect(buildLibraryTemplate(plainShort!)).toBe("{title}/S{season_n}");
    }
    // un modèle hors schéma reste personnalisé (null)
    {
      for (const t of ["", "{kind}/{title}", "A/B/{title}", "{title}/A/{season}", "{title}\\{season}", "Films/{title} - {year}", "{year}/{title}", "Séries/{title}/Saison {x}", "{title}/S{x}{season_n}"]) {
        expect(parseLibraryTemplate(t), t).toBeNull();
      }
    }
    // construire : catégorie, année et saison sont indépendantes ; les caractères réservés sont retirés
    {
      expect(buildLibraryTemplate({ category: "", year: false, season: "none", seasonLabel: "Saison" })).toBe("{title}");
      expect(buildLibraryTemplate({ category: "Mes {Séries}/HD", year: true, season: "plain", seasonLabel: "Saison" })).toBe("Mes SériesHD/{title} ({year})/Saison {season_n}");
      expect(buildLibraryTemplate({ category: "Séries", year: false, season: "pad", seasonLabel: "" })).toBe("Séries/{title}/{season}");
    }
    // aller-retour stable, y compris avec un espace final tapé dans le libellé
    {
      const p = { category: "Séries ", year: false, season: "pad" as const, seasonLabel: "Saison " };
      expect(parseLibraryTemplate(buildLibraryTemplate(p))).toEqual(p);
    }
    // seuls les types à saison proposent le dossier de saison
    {
      expect(LIBRARY_PROFILES.filter(profileHasSeason)).toEqual(["series", "anime", "animation_series"]);
    }
  });
});

describe("arborescence de l'aperçu", () => {
  it("arborescence de l'aperçu", () => {
    // racine réglée puis dossiers puis fichier (séparateurs Windows)
    {
      expect(libraryTreeOf("D:\\Médias\\Séries\\Dark\\Saison 02\\Dark S02E05.mkv", "D:\\Médias")).toEqual({
        root: "D:\\Médias", folders: ["Séries", "Dark", "Saison 02"], file: "Dark S02E05.mkv",
      });
    }
    // racine insensible à la casse et au slash final ; séparateurs /
    {
      expect(libraryTreeOf("/data/media/Films/Dune (2021)/Dune (2021).mkv", "/DATA/media/")).toEqual({
        root: "/DATA/media", folders: ["Films", "Dune (2021)"], file: "Dune (2021).mkv",
      });
    }
    // sans correspondance avec la racine : le premier segment sert de racine
    {
      expect(libraryTreeOf("E:\\X\\A\\f.mkv", "D:\\Médias")).toEqual({ root: "E:", folders: ["X", "A"], file: "f.mkv" });
    }
    // aucun dossier intermédiaire (titre seul absent) et chemin vide
    {
      expect(libraryTreeOf("D:\\Médias\\f.mkv", "D:\\Médias")).toEqual({ root: "D:\\Médias", folders: [], file: "f.mkv" });
      expect(libraryTreeOf("", "D:\\Médias")).toBeNull();
      expect(libraryTreeOf(undefined, "")).toBeNull();
    }
  });
});

describe("schémas d'organisation", () => {
  it("schémas d'organisation", () => {
    // la config par défaut est le schéma « Par catégorie »
    {
      expect(detectLibraryLayout(defaultLibrarySortConfig())).toBe("by_category");
    }
    // appliquer un schéma remplace les 5 modèles et seulement eux
    {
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
    }
    // un modèle modifié à la main donne « custom »
    {
      const c = defaultLibrarySortConfig();
      c.movie = { ...c.movie, template: "Cinéma/{title}" };
      expect(detectLibraryLayout(c)).toBe("custom");
    }
    // les 3 schémas sont lisibles par l'éditeur par blocs
    {
      for (const l of LIBRARY_LAYOUTS) for (const p of LIBRARY_PROFILES) expect(parseLibraryTemplate(l.templates[p]), `${l.id}/${p}`).not.toBeNull();
    }
    // illustration : série et film pour chaque schéma
    {
      const ser = LIBRARY_EXAMPLES.series, mov = LIBRARY_EXAMPLES.movie;
      const by = (id: string) => LIBRARY_LAYOUTS.find((l) => l.id === id)!.templates;
      expect(illustrateTemplate(by("by_category").series, ser)).toEqual(["Séries", "Dark", "Saison 02"]);
      expect(illustrateTemplate(by("by_category").movie, mov)).toEqual(["Films", "Dune (2021)"]);
      expect(illustrateTemplate(by("no_season").series, ser)).toEqual(["Séries", "Dark"]);
      expect(illustrateTemplate(by("by_title").series, ser)).toEqual(["Dark", "Saison 02"]);
      expect(illustrateTemplate(by("by_title").movie, { ...mov, year: "" })).toEqual(["Dune"]);
      expect(illustrateTemplate("{title}/Saison {season_n}", ser)).toEqual(["Dark", "Saison 2"]);
    }
  });
});

// ─── Types de contenu personnalisés (phase 1 : modèle + migration) ───────────

const ct = (o: Record<string, unknown> = {}) => ({ id: "ct_abcdefgh12", name: "Documentaire", enabled: true, root: "", template: "{kind}/{title}", rules: [], ...o });

/** Config d'avant la fonctionnalité : 5 règles fixes, aucune clé `custom_types`. */
const legacyConfig = () => ({
  enabled: true, root: "D:\\Bibliothèque",
  movie: { enabled: true, root: "", template: "Films/{title} ({year})" },
  series: { enabled: false, root: "E:\\Séries", template: "{title}/S{season_n}" },
  anime: { enabled: true, root: "F:\\Animés", template: "Animés/{title}" },
  animation_movie: { enabled: true, root: "", template: "Films d'animation/{title} ({year})" },
  animation_series: { enabled: true, root: "", template: "Séries d'animation/{title}/Saison {season}" },
  no_season: "season1", if_exists: "skip", only_if_verified: false, title_source: "tmdb_exact", merge_variants: false, review: "after",
});

describe("types personnalisés : défauts et types intégrés", () => {
  it("types personnalisés : défauts et types intégrés", () => {
    // aucun type personnalisé par défaut ; les 5 intégrés sont inchangés
    {
      const c = defaultLibrarySortConfig();
      expect(c.custom_types).toEqual([]);
      expect([...LIBRARY_PROFILES]).toEqual(["movie", "series", "anime", "animation_movie", "animation_series"]);
      expect(DEFAULT_LIBRARY_TEMPLATES).toEqual({
        movie: "Films/{title} ({year})", series: "Séries/{title}/Saison {season}", anime: "Animés/{title}/Saison {season}",
        animation_movie: "Films d'animation/{title} ({year})", animation_series: "Séries d'animation/{title}/Saison {season}",
      });
      expect(isDefaultLibrarySortConfig(c)).toBe(true);
    }
    // un type personnalisé rend la config non par défaut ; la copie est profonde
    {
      const c = defaultLibrarySortConfig();
      c.custom_types = [createLibraryCustomType("Docs")];
      c.custom_types[0].rules.push({ field: "title", op: "contains", value: "x" });
      expect(isDefaultLibrarySortConfig(c)).toBe(false);
      const k = cloneLibrarySortConfig(c);
      expect(k).toEqual(c);
      k.custom_types[0].rules[0].value = "autre";
      k.custom_types[0].name = "Autre";
      expect(c.custom_types[0].rules[0].value).toBe("x");
      expect(c.custom_types[0].name).toBe("Docs");
    }
    // les types intégrés ne sont ni supprimables ni renommables ; les personnalisés suivent, dans l'ordre
    {
      const c = sanitizeLibrarySortConfig({ custom_types: [ct({ id: "ct_aaaaaaaa11", name: "B" }), ct({ id: "ct_bbbbbbbb22", name: "A" })] });
      const e = libraryTypeEntries(c);
      expect(e.map((x) => x.ref)).toEqual([...LIBRARY_PROFILES, "ct_aaaaaaaa11", "ct_bbbbbbbb22"]);
      for (const x of e.slice(0, 5)) expect(x).toMatchObject({ builtin: true, removable: false, renamable: false });
      for (const x of e.slice(5)) expect(x).toMatchObject({ builtin: false, removable: true, renamable: true });
      expect(e[0].label).toBe("Film");
      expect(e[5]).toMatchObject({ label: "B", rule: { enabled: true, template: "{kind}/{title}" } });
      expect(findLibraryCustomType(c, "ct_bbbbbbbb22")?.name).toBe("A");
      expect(findLibraryCustomType(c, "movie")).toBeUndefined();
    }
  });
});

describe("types personnalisés : noms", () => {
  it("types personnalisés : noms", () => {
    // troncature à 40 caractères (points de code), sans couper un emoji
    {
      expect(LIBRARY_TYPE_NAME_MAX).toBe(40);
      expect(clampLibraryTypeName("x".repeat(60))).toHaveLength(40);
      expect(Array.from(clampLibraryTypeName("🎬".repeat(45)))).toHaveLength(40);
      expect(normalizeLibraryTypeName("  a   b  ")).toBe("a b");
      expect(normalizeLibraryTypeName("y".repeat(60))).toHaveLength(40);
      const t = sanitizeLibraryCustomType(ct({ name: "z".repeat(55) }))!;
      expect(t.name).toBe("z".repeat(40));
    }
    // sanitize conserve les espaces de fin (saisie en cours) mais écarte vide / espaces seuls / non-chaîne
    {
      expect(sanitizeLibraryCustomType(ct({ name: "Mon " }))!.name).toBe("Mon ");
      for (const name of ["", "   ", "\t\n", 42, null, undefined]) expect(sanitizeLibraryCustomType(ct({ name })), String(name)).toBeNull();
      expect(sanitizeLibraryCustomType(ct({ name: "a\nb" }))!.name).toBe("ab");
    }
    // validateLibraryTypeName : vide, doublon (casse ignorée), nom d'un type intégré, renommage de soi-même
    {
      const list = [ct({ id: "ct_aaaaaaaa11", name: "Documentaire" }) as any];
      expect(validateLibraryTypeName("  Docu  mentaire ", [])).toEqual({ ok: true, name: "Docu mentaire" });
      expect(validateLibraryTypeName("   ", list)).toMatchObject({ ok: false, error: "empty" });
      expect(validateLibraryTypeName("documentaire", list)).toMatchObject({ ok: false, error: "duplicate" });
      expect(validateLibraryTypeName("DOCUMENTAIRE ", list)).toMatchObject({ ok: false, error: "duplicate" });
      expect(validateLibraryTypeName("documentaire", list, "ct_aaaaaaaa11")).toEqual({ ok: true, name: "documentaire" });
      expect(validateLibraryTypeName("film", [])).toMatchObject({ ok: false, error: "duplicate" });
      expect(validateLibraryTypeName("Série d'animation", [])).toMatchObject({ ok: false, error: "duplicate" });
      const long = validateLibraryTypeName("w".repeat(70), []);
      expect(long.ok && long.name.length).toBe(40);
    }
    // sanitize d'une liste : doublons (casse ignorée, le premier gagne) et noms d'intégrés écartés
    {
      const out = sanitizeLibraryCustomTypes([
        ct({ id: "ct_aaaaaaaa11", name: "Docs" }),
        ct({ id: "ct_bbbbbbbb22", name: "docs" }),
        ct({ id: "ct_cccccccc33", name: " DOCS " }),
        ct({ id: "ct_dddddddd44", name: LIBRARY_PROFILE_LABELS.anime.toUpperCase() }),
        ct({ id: "ct_eeeeeeee55", name: "" }),
        "nope", null, 7,
        ct({ id: "ct_ffffffff66", name: "Sport" }),
      ]);
      expect(out.map((t) => t.name)).toEqual(["Docs", "Sport"]);
      expect(out.map((t) => t.id)).toEqual(["ct_aaaaaaaa11", "ct_ffffffff66"]);
    }
    // sanitize d'une config : même règle de bout en bout
    {
      const c = sanitizeLibrarySortConfig({ custom_types: [ct({ name: "Docs" }), ct({ id: "ct_zzzzzzzz99", name: "docs" })] });
      expect(c.custom_types.map((t) => t.name)).toEqual(["Docs"]);
    }
    // au plus 50 types
    {
      const many = Array.from({ length: 80 }, (_, i) => ct({ id: `ct_id${String(i).padStart(8, "0")}`, name: `Type ${i}` }));
      expect(sanitizeLibraryCustomTypes(many)).toHaveLength(LIBRARY_CUSTOM_TYPES_MAX);
    }
  });
});

describe("types personnalisés : ids stables", () => {
  it("types personnalisés : ids stables", () => {
    // forme `ct_…`, jamais en collision avec un type intégré, absent de `taken`
    {
      const id = newLibraryCustomTypeId();
      expect(isLibraryCustomTypeId(id)).toBe(true);
      for (const p of LIBRARY_PROFILES) expect(isLibraryCustomTypeId(p)).toBe(false);
      for (const bad of ["", "ct_", "ct_ABCDEFGH12", "ct_court", 7, null, "xx_abcdefgh12"]) expect(isLibraryCustomTypeId(bad), String(bad)).toBe(false);
      const taken = new Set<string>();
      for (let i = 0; i < 200; i++) { const n = newLibraryCustomTypeId(taken); expect(taken.has(n)).toBe(false); taken.add(n); }
      let calls = 0;
      const rnd = () => (calls++ < 10 ? 0 : 0.5); // 1re tentative = « aaaaaaaaaa », déjà prise → 2e tentative
      expect(newLibraryCustomTypeId(new Set(["ct_aaaaaaaaaa"]), rnd)).not.toBe("ct_aaaaaaaaaa");
    }
    // l'id survit au renommage et aux re-sanitize ; un id absent / invalide / en double est régénéré
    {
      const a = sanitizeLibrarySortConfig({ custom_types: [ct({ id: "ct_stable0001", name: "Avant" })] });
      const renamed = sanitizeLibrarySortConfig({ ...a, custom_types: [{ ...a.custom_types[0], name: "Après" }] });
      expect(renamed.custom_types[0].id).toBe("ct_stable0001");
      expect(sanitizeLibrarySortConfig(renamed)).toEqual(renamed);
  
      const out = sanitizeLibraryCustomTypes([
        ct({ id: undefined, name: "Sans id" }),
        ct({ id: "pas valide", name: "Id invalide" }),
        ct({ id: "ct_dupdupdup1", name: "Un" }),
        ct({ id: "ct_dupdupdup1", name: "Deux" }),
      ]);
      expect(out).toHaveLength(4);
      expect(out.every((t) => isLibraryCustomTypeId(t.id))).toBe(true);
      expect(new Set(out.map((t) => t.id)).size).toBe(4);
      expect(out[2].id).toBe("ct_dupdupdup1");
    }
  });
});

describe("types personnalisés : champs et règles de rattachement", () => {
  it("types personnalisés : champs et règles de rattachement", () => {
    // valeurs par défaut des champs manquants ou invalides
    {
      expect(sanitizeLibraryCustomType({ name: "X" })).toMatchObject({
        name: "X", enabled: true, root: "", template: DEFAULT_CUSTOM_TYPE_TEMPLATE, rules: [],
      });
      expect(sanitizeLibraryCustomType({ name: "X", enabled: "oui", root: 3, template: null, rules: "x" })).toMatchObject({
        enabled: true, root: "", template: DEFAULT_CUSTOM_TYPE_TEMPLATE, rules: [],
      });
      // modèle vidé : conservé vide (comme les types intégrés), jamais réinventé
      expect(sanitizeLibraryCustomType({ name: "X", template: "" })!.template).toBe("");
      expect(sanitizeLibraryCustomType({ name: "X", enabled: false, root: "D:\\Docs" })).toMatchObject({ enabled: false, root: "D:\\Docs" });
    }
    // règle de rattachement : champ / opérateur connus, valeur non vide, `base` optionnelle
    {
      expect(sanitizeLibraryAttachmentRule({ field: "path", op: "contains", value: "Docs" })).toEqual({ field: "path", op: "contains", value: "Docs" });
      expect(sanitizeLibraryAttachmentRule({ field: "title", op: "equals", value: "X", base: "series" })).toEqual({ field: "title", op: "equals", value: "X", base: "series" });
      const noBase = sanitizeLibraryAttachmentRule({ field: "title", op: "equals", value: "X", base: "custom" })!;
      expect("base" in noBase).toBe(false);
      for (const bad of [null, "x", {}, { field: "genre", op: "contains", value: "a" }, { field: "path", op: "regex", value: "a" },
        { field: "path", op: "contains", value: "" }, { field: "path", op: "contains", value: "  " }, { field: "path", op: "contains", value: 5 }]) {
        expect(sanitizeLibraryAttachmentRule(bad), JSON.stringify(bad)).toBeNull();
      }
      expect(sanitizeLibraryAttachmentRule({ field: "path", op: "contains", value: "v".repeat(500) })!.value).toHaveLength(LIBRARY_ATTACHMENT_VALUE_MAX);
    }
    // liste de règles : inexploitables écartées, 20 au plus, ordre conservé
    {
      const good = (i: number) => ({ field: "title", op: "contains", value: `v${i}` });
      const out = sanitizeLibraryAttachmentRules([good(0), null, { op: "x" }, good(1)]);
      expect(out.map((r) => r.value)).toEqual(["v0", "v1"]);
      expect(sanitizeLibraryAttachmentRules(Array.from({ length: 40 }, (_, i) => good(i)))).toHaveLength(LIBRARY_ATTACHMENT_RULES_MAX);
      expect(sanitizeLibraryAttachmentRules("x")).toEqual([]);
      expect(sanitizeLibraryCustomType(ct({ rules: [good(0), "mauvaise"] }))!.rules).toHaveLength(1);
    }
  });
});

describe("types personnalisés : schémas de départ, jeton {kind} et exemples", () => {
  it("types personnalisés : schémas de départ, jeton {kind} et exemples", () => {
    // chaque schéma propose un modèle de départ ; « Par catégorie » est le défaut
    {
      expect(LIBRARY_LAYOUTS.map((l) => l.id)).toEqual(["by_category", "no_season", "by_title"]);
      for (const l of LIBRARY_LAYOUTS) expect(l.customTemplate, l.id).toContain("{title}");
      expect(libraryCustomTemplateFor("by_category")).toBe("{kind}/{title}/Saison {season}");
      expect(libraryCustomTemplateFor("no_season")).toBe("{kind}/{title}");
      expect(libraryCustomTemplateFor("by_title")).toBe("{title}/Saison {season}");
      expect(libraryCustomTemplateFor()).toBe(DEFAULT_CUSTOM_TYPE_TEMPLATE);
      expect(createLibraryCustomType("Sport", "no_season").template).toBe("{kind}/{title}");
    }
    // les schémas existants ignorent les types personnalisés (détection et application sur les 5 intégrés)
    {
      const c = sanitizeLibrarySortConfig({ custom_types: [ct({ template: "n'importe quoi" })] });
      expect(detectLibraryLayout(c)).toBe("by_category");
      const next = withLibraryLayout(c, "by_title");
      expect(next.custom_types).toEqual(c.custom_types);
      expect(next.movie.template).toBe("{title} ({year})");
    }
    // `{kind}` vaut le nom du type dans l'illustration ; vide pour un type intégré (inchangé)
    {
      const ex = { title: "Dark", year: "2017", season_episode: "S02E05" };
      expect(illustrateTemplate("{kind}/{title}/Saison {season}", ex, "Mes docs")).toEqual(["Mes docs", "Dark", "Saison 02"]);
      expect(illustrateTemplate("{kind}/{title}", ex)).toEqual(["Dark"]);
      expect(illustrateTemplate("{kind}/{title}", ex, "$& $1")).toEqual(["$& $1", "Dark"]); // pas d'interprétation de `$`
    }
    // exemple d'aperçu : un par type intégré, un exemple commun pour les personnalisés
    {
      for (const p of LIBRARY_PROFILES) expect(libraryExampleFor(p)).toBe(LIBRARY_EXAMPLES[p]);
      const e = libraryExampleFor("ct_abcdefgh12");
      expect(e.file).toMatch(/\.mkv$/);
      expect(e.season_episode).toMatch(/^S\d\dE\d\d$/);
    }
  });
});

describe("migration d'une config d'avant (5 champs fixes)", () => {
  it("migration d'une config d'avant (5 champs fixes)", () => {
    // se charge SANS PERTE : tous les champs conservés, `custom_types` = []
    {
      const old = legacyConfig();
      expect(isLegacyLibrarySortConfig(old)).toBe(true);
      const m = migrateLibrarySortConfig(old);
      expect(m).toEqual({ ...old, custom_types: [] });
      for (const p of LIBRARY_PROFILES) expect(m[p]).toEqual((old as any)[p]);
      expect(m.root).toBe("D:\\Bibliothèque");
      expect(m.review).toBe("after");
      expect(m.title_source).toBe("tmdb_exact");
      expect(m.merge_variants).toBe(false);
    }
    // idempotente ; migrate = sanitize ; la config migrée n'est plus « d'avant »
    {
      const m = migrateLibrarySortConfig(legacyConfig());
      expect(isLegacyLibrarySortConfig(m)).toBe(false);
      expect(migrateLibrarySortConfig(m)).toEqual(m);
      expect(migrateLibrarySortConfig(JSON.parse(JSON.stringify(m)))).toEqual(m);
      expect(sanitizeLibrarySortConfig(legacyConfig())).toEqual(m);
    }
    // fichier d'avant vide / absent / mal formé : défaut ; `custom_types` mal formé : []
    {
      for (const v of [undefined, null, 5, "x", [], {}]) expect(migrateLibrarySortConfig(v), String(v)).toEqual(defaultLibrarySortConfig());
      expect(isLegacyLibrarySortConfig(undefined)).toBe(false);
      expect(isLegacyLibrarySortConfig({ custom_types: "x" })).toBe(false);
      expect(migrateLibrarySortConfig({ ...legacyConfig(), custom_types: "x" }).custom_types).toEqual([]);
      expect(migrateLibrarySortConfig({ ...legacyConfig(), custom_types: { a: 1 } }).custom_types).toEqual([]);
    }
    // une config actuelle avec types personnalisés fait l'aller-retour JSON à l'identique
    {
      const c = defaultLibrarySortConfig();
      c.custom_types = [
        { ...createLibraryCustomType("Documentaire"), rules: [{ field: "path", op: "contains", value: "Docs", base: "movie" }] },
        { ...createLibraryCustomType("Sport", "by_title"), enabled: false, root: "G:\\Sport" },
      ];
      const back = migrateLibrarySortConfig(JSON.parse(JSON.stringify(c)));
      expect(back).toEqual(c);
      expect(back.custom_types.map((t) => t.id)).toEqual(c.custom_types.map((t) => t.id));
    }
    // le job envoyé à Rust transporte les types personnalisés sans partager d'objet avec le store
    {
      const c = defaultLibrarySortConfig();
      c.custom_types = [createLibraryCustomType("Docs")];
      const job = libraryJobFor(file(), c);
      expect(job.config.custom_types).toEqual(c.custom_types);
      job.config.custom_types[0].name = "Modifié";
      expect(c.custom_types[0].name).toBe("Docs");
    }
  });
});

describe("cas partagés avec Rust (shared/library_custom_type_cases.json)", () => {
  it("cas partagés avec Rust (shared/library_custom_type_cases.json)", () => {
    for (const c of cases.sanitize) {
      {
        const got = sanitizeLibraryCustomTypes(c.input) as unknown as Array<Record<string, unknown>>;
        const want = c.expected as Array<Record<string, unknown>>;
        expect(got).toHaveLength(want.length);
        const ids = new Set<unknown>();
        const norm = got.map((t, i) => {
          ids.add(t.id);
          if (want[i].id !== "<generated>") return t;
          expect(isLibraryCustomTypeId(t.id)).toBe(true);
          return { ...t, id: "<generated>" };
        });
        expect(ids.size).toBe(got.length);
        expect(norm).toEqual(want);
      }
    }
    // clés de comparaison des noms
    {
      for (const n of cases.name_keys) expect(libraryTypeNameKey(n.raw), JSON.stringify(n.raw)).toBe(n.key);
    }
  });
});