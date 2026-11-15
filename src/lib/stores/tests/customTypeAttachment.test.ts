import { describe, it, expect } from "vitest";
import {
  attachmentRuleMatches, detectProfileKey, profileLabel, PROFILE_KEYS, PROFILE_LABELS, resolveLibraryType,
  type LibraryTypeContext,
} from "../encoding/contentProfiles";
import { createLibraryCustomType, sanitizeLibraryCustomTypes } from "../encoding/librarySort";
import type { KindInput } from "../files/mediaKind";
import type { LibraryAttachmentRule, LibraryCustomType } from "../types";

const file = (over: Partial<KindInput> = {}): KindInput => ({
  audio_langs: ["eng"],
  filename: "Planete.Terre.S01E03.mkv",
  path: "E:\\Videos\\Documentaires\\Planete.Terre.S01E03.mkv",
  cleaned: { title: "Planète Terre", season_episode: "S01E03" },
  ...over,
});

const rule = (over: Partial<LibraryAttachmentRule> = {}): LibraryAttachmentRule => ({
  field: "filename", op: "contains", value: "planete", ...over,
});

let n = 0;
const ctype = (name: string, rules: LibraryAttachmentRule[] = [], over: Partial<LibraryCustomType> = {}): LibraryCustomType => ({
  ...createLibraryCustomType(name, "by_category", new Set([`seed${n++}`])),
  rules,
  ...over,
});

describe("sans type personnalisé : la détection intégrée est inchangée", () => {
  it("sans type personnalisé : la détection intégrée est inchangée", () => {
    // renvoie exactement detectProfileKey(file) pour chaque type intégré
    {
      const files: KindInput[] = [
        file({ content_kind_override: "movie" }),
        file({ content_kind_override: "series" }),
        file({ content_kind_override: "anime" }),
        file({ animation_override: true, content_kind_override: "movie" }),
        file({ animation_override: true, content_kind_override: "series" }),
      ];
      const seen = new Set<string>();
      for (const f of files) {
        const plain = detectProfileKey(f);
        expect(detectProfileKey(f, { customTypes: [] })).toBe(plain);
        expect(resolveLibraryType(f, { customTypes: [] })).toEqual({ ref: plain, source: "detection" });
        seen.add(plain);
      }
      expect([...seen].sort()).toEqual([...PROFILE_KEYS].sort());
    }
    // types sans règle ou sans correspondance : aucun effet
    {
      const ctx: LibraryTypeContext = { customTypes: [ctype("Docs"), ctype("Autre", [rule({ value: "zzz" })])] };
      expect(resolveLibraryType(file(), ctx).source).toBe("detection");
    }
    // detectProfileKey(f) sans contexte reste un ProfileKey, même appelé en callback (index en 2e argument)
    {
      const keys = [file({ content_kind_override: "series" })].map(detectProfileKey as (f: KindInput) => string);
      expect(keys).toEqual(["series"]);
    }
  });
});

describe("priorité : manuel > règles perso > détection", () => {
  it("priorité : manuel > règles perso > détection", () => {
    // un fichier affecté à la main reste dans son type même si la règle d'un autre type correspond
    {
      const documentaire = ctype("Documentaire");               // aucune règle : attribution manuelle seulement
      const autre = ctype("Autre", [rule()]);                    // sa règle correspond au fichier
      const ctx: LibraryTypeContext = { customTypes: [autre, documentaire], manual: documentaire.id };
      expect(resolveLibraryType(file(), ctx)).toEqual({ ref: documentaire.id, source: "manual" });
      expect(detectProfileKey(file(), ctx)).toBe(documentaire.id);
    }
    // l'affectation manuelle l'emporte aussi sur une règle du MÊME type et sur la correction manuelle du type intégré
    {
      const t = ctype("Docs", [rule()]);
      const r = resolveLibraryType(file({ content_kind_override: "anime" }), { customTypes: [t], manual: t.id });
      expect(r.source).toBe("manual");
    }
    // sans affectation, la règle d'un type perso l'emporte sur la détection (même avec un type intégré corrigé à la main)
    {
      const t = ctype("Documentaire", [rule()]);
      const f = file({ content_kind_override: "series" });
      expect(detectProfileKey(f)).toBe("series");
      expect(resolveLibraryType(f, { customTypes: [t] })).toEqual({ ref: t.id, source: "rule", ruleIndex: 0 });
    }
    // sans affectation ni règle satisfaite : détection intégrée
    {
      const t = ctype("Documentaire", [rule({ value: "introuvable" })]);
      const f = file({ content_kind_override: "series" });
      expect(resolveLibraryType(f, { customTypes: [t] })).toEqual({ ref: "series", source: "detection" });
    }
  });
});

describe("règles : première qui correspond gagne, ordre modifiable", () => {
  const a = ctype("A", [rule({ value: "planete" })]);
  const b = ctype("B", [rule({ value: "terre" })]);

  it("règles : première qui correspond gagne, ordre modifiable", () => {
    // deux types satisfaits : le premier de la liste gagne
    {
      expect(resolveLibraryType(file(), { customTypes: [a, b] }).ref).toBe(a.id);
    }
    // inverser l'ordre des types change le gagnant
    {
      expect(resolveLibraryType(file(), { customTypes: [b, a] }).ref).toBe(b.id);
    }
    // un type non satisfait en tête n'empêche pas les suivants
    {
      const miss = ctype("Miss", [rule({ value: "zzz" })]);
      expect(resolveLibraryType(file(), { customTypes: [miss, a, b] }).ref).toBe(a.id);
    }
    // dans un type, les règles sont en OU et la première satisfaite donne ruleIndex
    {
      const t = ctype("T", [rule({ value: "zzz" }), rule({ value: "terre" }), rule({ value: "planete" })]);
      expect(resolveLibraryType(file(), { customTypes: [t] })).toEqual({ ref: t.id, source: "rule", ruleIndex: 1 });
    }
    // réordonner les règles d'un type change ruleIndex, pas le type
    {
      const rules = [rule({ value: "zzz" }), rule({ value: "terre" }), rule({ value: "planete" })];
      const r1 = resolveLibraryType(file(), { customTypes: [ctype("T", rules)] });
      const r2 = resolveLibraryType(file(), { customTypes: [ctype("T", [rules[2], rules[1], rules[0]])] });
      expect([r1.ruleIndex, r2.ruleIndex]).toEqual([1, 0]);
    }
    // l'ordre vient de la liste telle que la lit la config (sanitize conserve l'ordre)
    {
      const list = sanitizeLibraryCustomTypes([
        { id: "ct_aaaaaaaa01", name: "A", rules: [{ field: "filename", op: "contains", value: "planete" }] },
        { id: "ct_bbbbbbbb02", name: "B", rules: [{ field: "path", op: "contains", value: "documentaires" }] },
      ]);
      expect(resolveLibraryType(file(), { customTypes: list }).ref).toBe("ct_aaaaaaaa01");
      expect(resolveLibraryType(file(), { customTypes: [...list].reverse() }).ref).toBe("ct_bbbbbbbb02");
    }
  });
});

describe("type supprimé ou désactivé : retour à la détection normale, sans erreur", () => {
  const f = file({ content_kind_override: "series" });

  it("type supprimé ou désactivé : retour à la détection normale, sans erreur", () => {
    // désactivé : ses règles ne s'appliquent plus
    {
      const t = ctype("Docs", [rule()], { enabled: false });
      expect(resolveLibraryType(f, { customTypes: [t] })).toEqual({ ref: "series", source: "detection" });
    }
    // désactivé : une affectation manuelle y est ignorée
    {
      const t = ctype("Docs", [], { enabled: false });
      expect(resolveLibraryType(f, { customTypes: [t], manual: t.id })).toEqual({ ref: "series", source: "detection" });
    }
    // supprimé : une affectation manuelle vers un id absent ne plante pas
    {
      expect(resolveLibraryType(f, { customTypes: [], manual: "ct_supprime001" })).toEqual({ ref: "series", source: "detection" });
      expect(detectProfileKey(f, { customTypes: [ctype("Autre")], manual: "ct_supprime001" })).toBe("series");
    }
    // désactiver un type en tête laisse la main au type suivant, puis à la détection
    {
      const first = ctype("First", [rule()]);
      const second = ctype("Second", [rule({ value: "terre" })]);
      expect(resolveLibraryType(f, { customTypes: [first, second] }).ref).toBe(first.id);
      expect(resolveLibraryType(f, { customTypes: [{ ...first, enabled: false }, second] }).ref).toBe(second.id);
      expect(resolveLibraryType(f, { customTypes: [{ ...first, enabled: false }, { ...second, enabled: false }] }).ref).toBe("series");
    }
    // affectation morte : le fichier se comporte comme sans affectation (une règle d'un autre type peut alors le prendre)
    {
      const dead = ctype("Mort", [], { enabled: false });
      const live = ctype("Vivant", [rule()]);
      expect(resolveLibraryType(f, { customTypes: [dead, live], manual: dead.id })).toEqual({ ref: live.id, source: "rule", ruleIndex: 0 });
    }
    // réactiver le type rétablit le rattachement (rien n'a été perdu)
    {
      const t = ctype("Docs", [rule()]);
      expect(resolveLibraryType(f, { customTypes: [{ ...t, enabled: false }], manual: t.id }).source).toBe("detection");
      expect(resolveLibraryType(f, { customTypes: [t], manual: t.id }).source).toBe("manual");
    }
  });
});

describe("attachmentRuleMatches", () => {
  const f = file();
  const m = (r: Partial<LibraryAttachmentRule>) => attachmentRuleMatches(rule(r), f);

  it("attachmentRuleMatches", () => {
    // opérateurs, sans casse
    {
      expect(m({ op: "contains", value: "S01E03" })).toBe(true);
      expect(m({ op: "contains", value: "PLANETE" })).toBe(true);
      expect(m({ op: "starts_with", value: "planete" })).toBe(true);
      expect(m({ op: "starts_with", value: "terre" })).toBe(false);
      expect(m({ op: "ends_with", value: ".MKV" })).toBe(true);
      expect(m({ op: "equals", value: "planete.terre.s01e03.mkv" })).toBe(true);
      expect(m({ op: "equals", value: "planete" })).toBe(false);
    }
    // champ `title` : titre nettoyé ; absent (fichier non analysé) → jamais de correspondance
    {
      expect(m({ field: "title", op: "equals", value: "planète terre" })).toBe(true);
      expect(attachmentRuleMatches(rule({ field: "title" }), file({ cleaned: undefined }))).toBe(false);
    }
    // champ `path` : dossier source, séparateurs Windows et POSIX équivalents
    {
      expect(m({ field: "path", value: "Documentaires" })).toBe(true);
      expect(m({ field: "path", value: "videos/documentaires" })).toBe(true);
      expect(m({ field: "path", value: "Videos\\Documentaires" })).toBe(true);
      expect(m({ field: "path", op: "starts_with", value: "E:/Videos/" })).toBe(true);
      expect(attachmentRuleMatches(rule({ field: "path", value: "Documentaires" }), file({ path: "/home/u/Films/x.mkv" }))).toBe(false);
    }
    // champ `filename` : repli sur le dernier segment du chemin si `filename` manque
    {
      expect(attachmentRuleMatches(rule({ op: "equals", value: "x.mkv" }), file({ filename: undefined, path: "D:\\a\\b\\x.mkv" }))).toBe(true);
    }
    // accents : formes Unicode NFC / NFD équivalentes, mais « e » ne vaut pas « è »
    {
      expect(attachmentRuleMatches(rule({ field: "title", value: "plane\u0300te" }), f)).toBe(true);   // valeur NFD, titre NFC
      expect(attachmentRuleMatches(rule({ field: "title", value: "planète" }), file({ cleaned: { title: "Plane\u0300te Terre" } }))).toBe(true);
      expect(attachmentRuleMatches(rule({ field: "title", value: "planete" }), f)).toBe(false);
    }
    // valeur vide ou blanche, champ / opérateur inconnus : jamais de correspondance
    {
      expect(m({ value: "" })).toBe(false);
      expect(m({ value: "   " })).toBe(false);
      expect(m({ field: "inconnu" as never })).toBe(false);
      expect(m({ op: "regex" as never })).toBe(false);
    }
    // `base` : la règle ne vaut que pour les fichiers que la détection range déjà dans ce type intégré
    {
      const series = file({ content_kind_override: "series" });
      const movie = file({ content_kind_override: "movie" });
      const r = rule({ field: "path", value: "Documentaires", base: "series" });
      expect(attachmentRuleMatches(r, series)).toBe(true);
      expect(attachmentRuleMatches(r, movie)).toBe(false);
      const t = ctype("Docs séries", [r]);
      expect(resolveLibraryType(series, { customTypes: [t] }).ref).toBe(t.id);
      expect(resolveLibraryType(movie, { customTypes: [t] })).toEqual({ ref: "movie", source: "detection" });
    }
  });
});

describe("libellés", () => {
  const docs = ctype("Documentaire");

  it("libellés", () => {
    // types intégrés : PROFILE_LABELS inchangé
    {
      for (const k of PROFILE_KEYS) expect(profileLabel(k, [docs])).toBe(PROFILE_LABELS[k]);
      expect(PROFILE_LABELS.animation_movie).toBe("Film d'animation");
    }
    // type personnalisé : son nom ; id inconnu : la référence brute, sans erreur
    {
      expect(profileLabel(docs.id, [docs])).toBe("Documentaire");
      expect(profileLabel("ct_supprime001", [docs])).toBe("ct_supprime001");
      expect(profileLabel(docs.id)).toBe(docs.id);
    }
    // renommer un type ne change pas son rattachement (l'id est stable)
    {
      const renamed = { ...docs, name: "Docs", rules: [rule()] };
      const r = resolveLibraryType(file(), { customTypes: [renamed] });
      expect(r.ref).toBe(docs.id);
      expect(profileLabel(r.ref, [renamed])).toBe("Docs");
    }
  });
});
