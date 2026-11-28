import { describe, expect, it } from "vitest";
import { defaultLibrarySortConfig } from "../encoding/librarySort";
import {
  DEFAULT_LIBRARY_PROFILE_NAME, LIBRARY_PROFILES_MAX, addLibraryProfile, buildLibraryProfilesFile, libraryConfigRoots,
  libraryProfileConfig, planLibraryProfilesImport, readLibraryProfilesFile, removeLibraryProfile, renameLibraryProfile,
  sanitizeLibraryProfiles, switchLibraryProfile, type LibraryProfilesState,
} from "../encoding/libraryProfiles";

const cfg = (root: string) => ({ ...defaultLibrarySortConfig(), enabled: true, root });

/** Deux profils : « Principal » actif (config D:\Médias), « Externe » (config E:\Médias). */
function twoProfiles(): { st: LibraryProfilesState; current: ReturnType<typeof cfg>; externalId: string } {
  const r = addLibraryProfile(sanitizeLibraryProfiles(undefined), "Externe", cfg("E:\\Médias"));
  if (!r.ok) throw new Error(r.message);
  return { st: r.profiles, current: cfg("D:\\Médias"), externalId: r.id };
}

describe("sanitizeLibraryProfiles (migration)", () => {
  it("absent : un seul profil « Principal », actif, sans config rangée (la config actuelle reste celle de library_sort)", () => {
    const st = sanitizeLibraryProfiles(undefined);
    expect(st.items).toHaveLength(1);
    expect(st.items[0]).toMatchObject({ name: DEFAULT_LIBRARY_PROFILE_NAME, config: null });
    expect(st.active).toBe(st.items[0].id);
  });

  it("écarte doublons et entrées abîmées, garde exactement un actif", () => {
    const st = sanitizeLibraryProfiles({
      active: "lp_absent",
      items: [
        { id: "lp_a", name: "Maison", config: null },
        { id: "lp_a", name: "Doublon d'id", config: cfg("X:\\") },
        { id: "lp_b", name: "maison", config: cfg("X:\\") },
        { id: "pas-un-id", name: "Invalide", config: cfg("X:\\") },
        { id: "lp_c", name: "Externe", config: cfg("E:\\") },
      ],
    });
    expect(st.items.map((i) => i.name)).toEqual(["Maison", "Externe"]);
    expect(st.active).toBe("lp_a");
    expect(st.items[0].config).toBeNull();
    expect(st.items[1].config?.root).toBe("E:\\");
  });
});

describe("changement de profil", () => {
  it("échange la config active et celle du profil visé, dans les deux sens", () => {
    const { st, current, externalId } = twoProfiles();
    const a = switchLibraryProfile(st, current, externalId)!;
    expect(a.config.root).toBe("E:\\Médias");
    expect(a.profiles.active).toBe(externalId);
    const mainId = st.active;
    expect(libraryProfileConfig(a.profiles, a.config, mainId)?.root).toBe("D:\\Médias");

    const b = switchLibraryProfile(a.profiles, a.config, mainId)!;
    expect(b.config.root).toBe("D:\\Médias");
    expect(libraryProfileConfig(b.profiles, b.config, externalId)?.root).toBe("E:\\Médias");
  });

  it("ne modifie pas l'état d'entrée", () => {
    const { st, current, externalId } = twoProfiles();
    const before = JSON.stringify(st);
    switchLibraryProfile(st, current, externalId);
    expect(JSON.stringify(st)).toBe(before);
  });
});

describe("ajout, renommage, suppression", () => {
  it("refuse un nom déjà pris (casse ignorée) et au-delà du maximum", () => {
    const { st } = twoProfiles();
    expect(addLibraryProfile(st, "externe", cfg("")).ok).toBe(false);
    let s = st;
    for (let i = s.items.length; i < LIBRARY_PROFILES_MAX; i++) {
      const r = addLibraryProfile(s, `P${i}`, cfg(""));
      if (!r.ok) throw new Error(r.message);
      s = r.profiles;
    }
    expect(addLibraryProfile(s, "Un de trop", cfg("")).ok).toBe(false);
  });

  it("renomme sans conflit avec soi-même", () => {
    const { st, externalId } = twoProfiles();
    const r = renameLibraryProfile(st, externalId, "EXTERNE");
    expect(r.ok && r.profiles.items[1].name).toBe("EXTERNE");
    expect(renameLibraryProfile(st, externalId, DEFAULT_LIBRARY_PROFILE_NAME).ok).toBe(false);
  });

  it("supprimer l'actif active son voisin ; le dernier profil ne se supprime pas", () => {
    const { st, current, externalId } = twoProfiles();
    const r = removeLibraryProfile(st, current, st.active)!;
    expect(r.profiles.items.map((i) => i.id)).toEqual([externalId]);
    expect(r.profiles.active).toBe(externalId);
    expect(r.config.root).toBe("E:\\Médias");
    expect(removeLibraryProfile(r.profiles, r.config, externalId)).toBeNull();
  });
});

describe("libraryConfigRoots", () => {
  it("racine commune + racines propres des types rangés seulement", () => {
    const c = cfg("D:\\Médias");
    c.anime = { ...c.anime, enabled: true, root: "E:\\Animés" };
    c.movie = { ...c.movie, enabled: false, root: "F:\\Films" };
    expect(libraryConfigRoots(c)).toEqual(["D:\\Médias", "E:\\Animés"]);
  });
});

describe("export / import par lot", () => {
  it("aller-retour : les profils choisis sont ajoutés, renommés si le nom existe", () => {
    const { st, current, externalId } = twoProfiles();
    const file = buildLibraryProfilesFile(st, current, [st.active, externalId]);
    expect(file.profiles.map((p) => p.name)).toEqual([DEFAULT_LIBRARY_PROFILE_NAME, "Externe"]);

    const check = readLibraryProfilesFile(JSON.parse(JSON.stringify(file)));
    if (!check.ok) throw new Error(check.error);
    const plan = planLibraryProfilesImport(st, check.file, [1]);
    expect(plan.added).toEqual([{ name: "Externe (2)", renamedFrom: "Externe" }]);
    expect(plan.profiles.items).toHaveLength(3);
    expect(plan.profiles.items[2].config?.root).toBe("E:\\Médias");
    expect(plan.profiles.active).toBe(st.active);
  });

  it("rejette un fichier d'un autre format ou d'une version plus récente", () => {
    expect(readLibraryProfilesFile({ format: "autre" }).ok).toBe(false);
    expect(readLibraryProfilesFile({ format: "rencodex-library-profiles", schema_version: 99, profiles: [] }).ok).toBe(false);
    expect(readLibraryProfilesFile({ format: "rencodex-library-profiles", schema_version: 1, profiles: [] }).ok).toBe(false);
  });
});
