// ghostParity.test.ts — le fantôme (aucune cible) reprend les libellés de la vue réelle de chaque onglet.
// Modèles : constantes partagées. Composants Svelte : test sur la source (pas de rendu DOM dans ce projet).
import { describe, it, expect } from "vitest";
import { INFO_GHOST_LABELS, INFO_ROW_LABELS, INFO_KIND_LABEL, INFO_PRESET_LABEL, formatFileInfo } from "#lib/inspector/infosModel";
import { COMMAND_SECTION_TITLES, commandSections } from "#lib/inspector/commandModel";
import { RECAP_GHOST_LABELS, profileRecap } from "#lib/stores/encoding/profileRecap";
import type { AppFile } from "#lib/stores/types";

const raw = import.meta.glob<string>("/src/ui/inspector/*.svelte", { query: "?raw", import: "default", eager: true });
const src = (name: string): string => {
  const text = raw[`/src/ui/inspector/${name}.svelte`];
  if (text === undefined) throw new Error(`source introuvable : ${name}`);
  return text;
};
const count = (text: string, needle: string) => text.split(needle).length - 1;

describe("fantôme — modèles", () => {
  it("Infos : INFO_GHOST_LABELS = lignes réelles + Type + Préréglage, dans l'ordre", () => {
    const file = {
      path: "a", filename: "a", size_mb: 1, duration_secs: 60, fps: 24, container: "matroska", bit_rate: 1_000_000,
      streams: [{ index: 0, codec_type: "video", codec_name: "hevc", width: 1920, height: 1080 }],
    } as unknown as AppFile;
    const ctx = { kindBadge: "", kindLabel: "", presetLabel: "" , warning: null };
    const real = formatFileInfo(file, ctx).rows.map((r) => r.label);
    expect(INFO_GHOST_LABELS).toEqual([...real, INFO_KIND_LABEL, INFO_PRESET_LABEL]);
    expect(real).toEqual(Object.values(INFO_ROW_LABELS));
  });

  it("Commande : COMMAND_SECTION_TITLES = les 7 familles produites par commandSections", () => {
    const multiline = [
      "ffmpeg", "-i in.mkv", "-map 0:v", "-c:v hevc_nvenc", "-c:a aac", "-c:s copy", "-metadata title=x", "out.mkv",
    ].join("\n");
    expect(commandSections(multiline).map((s) => s.label)).toEqual([...COMMAND_SECTION_TITLES]);
    expect(COMMAND_SECTION_TITLES).toHaveLength(7);
  });

  it("Configuration : RECAP_GHOST_LABELS = libellés du récap réel (mode encodage vidéo)", () => {
    const settings = {
      videoMode: "encode", videoCodec: "hevc", crf: 20, preset: "p5", spatialAq: true, temporalAq: false, aqStrength: 8,
      multipass: "qres", preserveDv: true, audioCodecRules: [], audioBitrate: 192, container: "mkv", trackTitleMode: "keep",
    } as unknown as Parameters<typeof profileRecap>[0];
    expect(profileRecap(settings).map((r) => r.label)).toEqual([...RECAP_GHOST_LABELS]);
  });
});

// Pour chaque libellé : présent dans la branche réelle ET dans la branche `ghost` (≥ 2 occurrences).
const SOURCE_LABELS: Record<string, string[]> = {
  ApercuTab: ["Nom de sortie", "Taille estimée", '"Source"', '"Sortie"', '"Dossier"', '"Durée"'],
  ChapitreTab: ["Chapitres", "Ajouter", "Recharger depuis la source", "Importer / exporter les chapitres"],
  PistesTab: ["<PistesHeader", "<PisteTable"],
  ConfigurationTab: ["Type de média", "Préréglage du fichier", "Dossier de sortie", "Récapitulatif d'encodage", "Voir le détail", "Choisir…", ">Par défaut<"],
};

describe("fantôme — sources des onglets", () => {
  for (const [tab, labels] of Object.entries(SOURCE_LABELS)) {
    const text = src(tab);
    it(`${tab} : prop ghost + branche ghost`, () => {
      expect(text).toContain("ghost = false");
      expect(text).toContain("{:else if ghost}");
    });
    for (const l of labels) {
      it(`${tab} : « ${l} » dans la vue réelle et le fantôme`, () => {
        expect(count(text, l)).toBeGreaterThanOrEqual(2);
      });
    }
  }
  for (const tab of ["InfosTab", "CommandeTab"]) {
    it(`${tab} : prop ghost + branche ghost`, () => {
      const text = src(tab);
      expect(text).toContain("ghost = false");
      expect(text).toContain("{:else if ghost}");
    });
  }
});

describe("fichier en cours d'encodage — branchements", () => {
  it("Infos : bloc Progression ; Commande : commande lancée ; Pistes / Chapitre / Configuration : bandeau verrouillé", () => {
    expect(src("InfosTab")).toContain("<EncodingProgress");
    expect(src("CommandeTab")).toContain("liveCommand(");
    for (const t of ["PistesTab", "ChapitreTab", "ConfigurationTab"]) expect(src(t)).toContain("lockedNote(");
  });
});
