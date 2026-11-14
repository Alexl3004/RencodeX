import { describe, it, expect } from "vitest";
import { buildTransferConfirm, headline } from "../prefs/transferConfirmModel";
import type { SectionPreview } from "../prefs/configTransfer";

const P = (id: string, label: string, o: Partial<SectionPreview> = {}): SectionPreview =>
  ({ id, label, defaultChecked: true, available: true, summary: `${label} résumé`, ...o }) as SectionPreview;

const previews = [
  P("audio_presets", "Presets audio", { summary: "2 presets" }),
  P("paths", "Chemins locaux", { defaultChecked: false, hint: "propres à chaque ordinateur", summary: "FFmpeg, 2 dossiers" }),
  P("shortcuts", "Raccourcis clavier", { available: false, summary: "non incluse dans l'export" }),
];
const sel = { audio_presets: true, paths: false, shortcuts: false } as const;

describe("buildTransferConfirm", () => {
  it("buildTransferConfirm", () => {
    // export : ordre conservé, chemins exclus expliqués, token jamais exporté
    {
      const m = buildTransferConfirm("export", previews, sel);
      expect(m.rows.map((r) => [r.id, r.included])).toEqual([["audio_presets", true], ["paths", false], ["shortcuts", false]]);
      expect(m.rows[1].summary).toBe("non inclus : propres à cet ordinateur");
      expect(m.includedCount).toBe(1);
      expect(m.headline).toBe("1 section sera exportée.");
      expect(m.confirmLabel).toBe("Choisir le fichier…");
      expect(m.notes[0]).toContain("token Discord");
      expect(m.notes[1]).toContain("exclus");
    }
    // export avec chemins : la section est incluse et la note le dit
    {
      const m = buildTransferConfirm("export", previews, { ...sel, paths: true });
      expect(m.rows[1]).toMatchObject({ id: "paths", included: true, summary: "FFmpeg, 2 dossiers" });
      expect(m.headline).toBe("2 sections seront exportées.");
      expect(m.notes[1]).toContain("inclus");
    }
    // import : garanties, date source, avertissement token en clair
    {
      const m = buildTransferConfirm("import", previews, sel, { sourceLine: "Exportée le X · schéma v2", plainToken: true });
      expect(m.title).toBe("Importer la configuration");
      expect(m.confirmLabel).toBe("Importer");
      expect(m.notes[0]).toBe("Exportée le X · schéma v2");
      expect(m.notes.join(" ")).toContain("sauvegarde");
      expect(m.warnings).toHaveLength(1);
      expect(m.rows[1]).toMatchObject({ included: false, available: true, summary: "FFmpeg, 2 dossiers" });
      expect(m.rows[2].summary).toBe("non incluse dans l'export"); // absente du fichier : sa raison est conservée
    }
    // aucune section : rien à confirmer
    {
      const m = buildTransferConfirm("import", previews, {});
      expect(m.includedCount).toBe(0);
      expect(m.headline).toBe("Aucune section à importer.");
    }
    // une section absente du fichier ne peut pas être incluse, même cochée
    {
      const m = buildTransferConfirm("import", previews, { shortcuts: true });
      expect(m.rows[2]).toMatchObject({ id: "shortcuts", included: false, available: false });
      expect(m.includedCount).toBe(0);
    }
    // headline : pluriel
    {
      expect(headline("import", 1)).toBe("1 section sera importée.");
      expect(headline("import", 3)).toBe("3 sections seront importées.");
    }
  });
});
