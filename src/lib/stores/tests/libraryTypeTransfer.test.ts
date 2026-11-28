import { describe, expect, it } from "vitest";
import { defaultLibrarySortConfig } from "../encoding/librarySort";
import { addCustomType, addAttachmentRule, updateAttachmentRule } from "../app/libraryWizardModel";
import {
  buildLibraryTypeFile, freeLibraryTypeName, libraryTypeFileName, planLibraryTypeImport, readLibraryTypeFile,
} from "../prefs/libraryTypeTransfer";
import type { LibrarySortConfig } from "../types";

function withDocs(): { cfg: LibrarySortConfig; id: `ct_${string}` } {
  const r = addCustomType(defaultLibrarySortConfig(), "Documentaire");
  if (!r.ok) throw new Error("setup");
  let cfg = addAttachmentRule(r.config, r.id, "folder");
  cfg = updateAttachmentRule(cfg, r.id, 0, { value: "Docs" });
  return { cfg, id: r.id as `ct_${string}` };
}

describe("export / import d'un type de contenu", () => {
  it("export / import d'un type de contenu", () => {
    // aller-retour d'un type personnalisé : ajouté avec un nouvel id, sans id exporté
    (() => {
      const { cfg, id } = withDocs();
      const file = buildLibraryTypeFile(cfg, id)!;
      expect(JSON.stringify(file)).not.toContain(id);
      const check = readLibraryTypeFile(JSON.parse(JSON.stringify(file)));
      expect(check.ok).toBe(true);
      if (!check.ok) return;
      const plan = planLibraryTypeImport(defaultLibrarySortConfig(), check.file);
      expect(plan.ok && plan.action).toBe("add");
      if (!plan.ok || plan.action !== "add") return;
      const t = plan.config.custom_types[0];
      expect(t).toMatchObject({ name: "Documentaire", rules: [{ value: "Docs" }] });
      expect(t.id).toBe(plan.ref);
    })();
    // nom déjà pris → « Nom (2) » ; les deux types coexistent
    {
      const { cfg, id } = withDocs();
      const check = readLibraryTypeFile(buildLibraryTypeFile(cfg, id));
      if (!check.ok) throw new Error("read");
      const plan = planLibraryTypeImport(cfg, check.file);
      expect(plan.ok && plan.action === "add" && plan.label).toBe("Documentaire (2)");
      expect(plan.ok && plan.config.custom_types).toHaveLength(2);
      expect(freeLibraryTypeName(cfg, "film")).toBe("film (2)");
    }
    // type intégré : remplace sa règle, ne crée rien
    {
      const cfg = defaultLibrarySortConfig();
      cfg.series.root = "E:\\Séries";
      const check = readLibraryTypeFile(buildLibraryTypeFile(cfg, "series"));
      if (!check.ok) throw new Error("read");
      const plan = planLibraryTypeImport(defaultLibrarySortConfig(), check.file);
      expect(plan.ok && plan.action).toBe("replace");
      expect(plan.ok && plan.config.series.root).toBe("E:\\Séries");
      expect(plan.ok && plan.config.custom_types).toHaveLength(0);
    }
    // refuse les fichiers invalides
    {
      expect(readLibraryTypeFile(null).ok).toBe(false);
      expect(readLibraryTypeFile({ format: "autre", schema_version: 1 }).ok).toBe(false);
      expect(readLibraryTypeFile({ format: "rencodex-library-type", schema_version: 99, type: { name: "x" } }).ok).toBe(false);
      expect(readLibraryTypeFile({ format: "rencodex-library-type", schema_version: 1, type: { name: "  " } }).ok).toBe(false);
    }
    // nom de fichier
    {
      expect(libraryTypeFileName("Émissions TV")).toBe("rencodex-type-emissions-tv.json");
    }
  });
});

describe("export / import de plusieurs types", () => {
  it("un seul type garde le format unitaire ; plusieurs types partent dans un fichier lot", async () => {
    const { buildLibraryTypesFile } = await import("../prefs/libraryTypeTransfer");
    const { cfg, id } = withDocs();
    expect(buildLibraryTypesFile(cfg, [id])?.format).toBe("rencodex-library-type");
    expect(buildLibraryTypesFile(cfg, ["movie", id])?.format).toBe("rencodex-library-types");
  });

  it("aller-retour : intégré remplacé, personnalisé ajouté, les deux formats sont lus", async () => {
    const { buildLibraryTypesFile, readLibraryTypeEntries, planLibraryTypesImport } = await import("../prefs/libraryTypeTransfer");
    const { cfg, id } = withDocs();
    const src: LibrarySortConfig = { ...cfg, movie: { ...cfg.movie, root: "F:\Films" } };
    const lot = readLibraryTypeEntries(JSON.parse(JSON.stringify(buildLibraryTypesFile(src, ["movie", id]))));
    if (!lot.ok) throw new Error(lot.error);
    expect(lot.entries).toHaveLength(2);
    const plan = planLibraryTypesImport(defaultLibrarySortConfig(), lot.entries);
    expect(plan.done.map((d) => d.action)).toEqual(["replace", "add"]);
    expect(plan.config.movie.root).toBe("F:\Films");
    expect(plan.config.custom_types.map((t) => t.name)).toEqual(["Documentaire"]);

    const single = readLibraryTypeEntries(JSON.parse(JSON.stringify(buildLibraryTypesFile(src, [id]))));
    expect(single.ok && single.entries.length).toBe(1);
  });

  it("deux types du même nom dans un lot : le second est renommé", async () => {
    const { planLibraryTypesImport } = await import("../prefs/libraryTypeTransfer");
    const { cfg, id } = withDocs();
    const t = buildLibraryTypeFile(cfg, id)!.type;
    const plan = planLibraryTypesImport(defaultLibrarySortConfig(), [{ type: t }, { type: t }]);
    expect(plan.config.custom_types.map((x) => x.name)).toEqual(["Documentaire", "Documentaire (2)"]);
  });
});
