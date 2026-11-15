import { describe, it, expect } from "vitest";
import {
  trackWarnings, titleSaysForced, titleSaysSdh, titleSaysCommentary, titleSaysAudioDescription,
  subDefaultIsAutomatic, type WarnTrack,
} from "../encoding/trackWarnings";

const t = (index: number, lang: string, o: Partial<WarnTrack> = {}): WarnTrack => ({
  index, lang, title: "", isDefault: false, isForced: false, ...o,
});
const label = (c: string) => c.toUpperCase();
const codes = (w: ReturnType<typeof trackWarnings>) => w.map((x) => x.code);

describe("trackWarnings", () => {
  it("trackWarnings", () => {
    // rien à signaler sur un fichier propre
    {
      const w = trackWarnings("audio", [t(1, "jpn", { isDefault: true }), t(2, "fre")], label);
      expect(w).toEqual([]);
    }
    // aucune piste par défaut (audio)
    {
      expect(codes(trackWarnings("audio", [t(1, "jpn"), t(2, "fre")], label))).toEqual(["no_default"]);
    }
    // pas d'alerte « aucune par défaut » si la règle automatique décide, ni sans piste, ni en sous-titres
    {
      expect(trackWarnings("audio", [t(1, "jpn")], label, { defaultIsAutomatic: true })).toEqual([]);
      expect(trackWarnings("audio", [], label)).toEqual([]);
      expect(trackWarnings("subtitle", [t(3, "fre")], label)).toEqual([]);
    }
    // deux pistes forcées dans la même langue
    {
      const w = trackWarnings("subtitle", [t(3, "fre", { isForced: true }), t(4, "fre", { isForced: true }), t(5, "eng", { isForced: true })], label);
      expect(codes(w)).toEqual(["duplicate_forced"]);
      expect(w[0].indexes).toEqual([3, 4]);
    }
    // piste « Indéfini » incluse (und, vide)
    {
      const w = trackWarnings("subtitle", [t(3, "und"), t(4, "")], label);
      expect(codes(w)).toEqual(["undefined_language"]);
      expect(w[0].indexes).toEqual([3, 4]);
    }
    // sous-titre intitulé « forcé » sans drapeau
    {
      const w = trackWarnings("subtitle", [t(3, "fre", { title: "Français (forcé)" }), t(4, "eng", { title: "Forced", isForced: true })], label);
      expect(codes(w)).toEqual(["unmarked_forced"]);
      expect(w[0].indexes).toEqual([3]);
    }
    // l'heuristique de titre ne se déclenche pas à tort
    {
      expect(titleSaysForced("Enforced peace")).toBe(false);
      expect(titleSaysForced("Forcés")).toBe(true);
      expect(titleSaysForced("FORCED")).toBe(true);
      expect(titleSaysForced(undefined)).toBe(false);
    }
  });
});

describe("plusieurs pistes par défaut (multiple_default)", () => {
  it("plusieurs pistes par défaut (multiple_default)", () => {
    // audio : deux pistes par défaut dans la sortie
    {
      const w = trackWarnings("audio", [t(1, "jpn", { isDefault: true }), t(2, "fre", { isDefault: true }), t(3, "eng")], label);
      expect(codes(w)).toEqual(["multiple_default"]);
      expect(w[0].indexes).toEqual([1, 2]);
      expect(w[0].message).toBe("2 pistes audio sont marquées « par défaut » : le lecteur n'en retiendra qu'une.");
    }
    // sous-titres : même contrôle, accord au masculin
    {
      const w = trackWarnings("subtitle", [t(3, "fre", { isDefault: true }), t(4, "eng", { isDefault: true })], label);
      expect(codes(w)).toEqual(["multiple_default"]);
      expect(w[0].message).toBe("2 sous-titres sont marqués « par défaut » : le lecteur n'en retiendra qu'un.");
    }
    // une seule piste par défaut : rien
    {
      expect(trackWarnings("audio", [t(1, "jpn", { isDefault: true }), t(2, "fre")], label)).toEqual([]);
      expect(trackWarnings("subtitle", [t(3, "fre", { isDefault: true }), t(4, "eng")], label)).toEqual([]);
    }
    // silencieux quand une règle automatique décide
    {
      const tracks = [t(1, "jpn", { isDefault: true }), t(2, "fre", { isDefault: true })];
      expect(trackWarnings("audio", tracks, label, { defaultIsAutomatic: true })).toEqual([]);
    }
    // une piste désignée à la main est la seule par défaut : le flag de la source sur les autres est ignoré
    {
      const tracks = [t(1, "jpn", { isDefault: true }), t(2, "fre", { isDefault: true, defaultManual: true })];
      expect(trackWarnings("audio", tracks, label)).toEqual([]);
      expect(trackWarnings("audio", tracks, label, { defaultIsAutomatic: true })).toEqual([]);
    }
  });
});

describe("commentaire / audiodescription par défaut (default_commentary_or_ad)", () => {
  it("commentaire / audiodescription par défaut (default_commentary_or_ad)", () => {
    // audio : drapeau commentaire sur la piste par défaut
    {
      const w = trackWarnings("audio", [t(1, "eng", { isDefault: true, isCommentary: true }), t(2, "jpn")], label);
      expect(codes(w)).toEqual(["default_commentary_or_ad"]);
      expect(w[0].indexes).toEqual([1]);
      expect(w[0].message).toBe("Une piste audio « commentaire » est définie par défaut : la piste principale risque de ne pas être lue par défaut.");
    }
    // audio : audiodescription (drapeau) par défaut
    {
      const w = trackWarnings("audio", [t(1, "fre", { isDefault: true, isVisualImpaired: true })], label);
      expect(codes(w)).toEqual(["default_commentary_or_ad"]);
      expect(w[0].message).toContain("« audiodescription »");
    }
    // repère aussi le titre, même sans drapeau
    {
      const w = trackWarnings("audio", [t(1, "eng", { isDefault: true, title: "Director's Commentary" })], label);
      expect(codes(w)).toContain("default_commentary_or_ad");
    }
    // commentaire ET audiodescription : les deux sont cités, accord au pluriel
    {
      const w = trackWarnings("audio", [
        t(1, "eng", { isDefault: true, isCommentary: true }),
        t(2, "fre", { isDefault: true, isVisualImpaired: true }),
      ], label);
      const d = w.find((x) => x.code === "default_commentary_or_ad")!;
      expect(d.indexes).toEqual([1, 2]);
      expect(d.message).toBe("2 pistes audio « commentaire » ou « audiodescription » sont définies par défaut : la piste principale risque de ne pas être lue par défaut.");
    }
    // sous-titres : seul le commentaire compte (pas d'audiodescription)
    {
      const w = trackWarnings("subtitle", [t(3, "eng", { isDefault: true, isCommentary: true }), t(4, "fre", { isDefault: true, isVisualImpaired: true })], label);
      const d = w.find((x) => x.code === "default_commentary_or_ad")!;
      expect(d.indexes).toEqual([3]);
      expect(d.message).toBe("Un sous-titre « commentaire » est défini par défaut : le sous-titre principal risque de ne pas être affiché par défaut.");
    }
    // rien si la piste de commentaire n'est pas la piste par défaut
    {
      const w = trackWarnings("audio", [t(1, "jpn", { isDefault: true }), t(2, "eng", { isCommentary: true })], label);
      expect(w).toEqual([]);
    }
    // silencieux avec une règle automatique, sauf si une piste a été désignée à la main
    {
      const auto = { defaultIsAutomatic: true };
      expect(trackWarnings("audio", [t(1, "eng", { isDefault: true, isCommentary: true })], label, auto)).toEqual([]);
      const manual = trackWarnings("audio", [t(1, "eng", { isDefault: true, isCommentary: true, defaultManual: true })], label, auto);
      expect(codes(manual)).toEqual(["default_commentary_or_ad"]);
    }
  });
});

describe("SDH et forcé ensemble (sdh_and_forced)", () => {
  it("SDH et forcé ensemble (sdh_and_forced)", () => {
    // signale un sous-titre cumulant les deux drapeaux
    {
      const w = trackWarnings("subtitle", [t(3, "fre", { isHearingImpaired: true, isForced: true }), t(4, "eng", { isForced: true })], label);
      expect(codes(w)).toEqual(["sdh_and_forced"]);
      expect(w[0].indexes).toEqual([3]);
      expect(w[0].message).toContain("SDH et Forcé");
    }
    // accorde au pluriel
    {
      const w = trackWarnings("subtitle", [
        t(3, "fre", { isHearingImpaired: true, isForced: true }),
        t(4, "eng", { isHearingImpaired: true, isForced: true }),
      ], label);
      const x = w.find((y) => y.code === "sdh_and_forced")!;
      expect(x.message.startsWith("2 sous-titres sont à la fois SDH et Forcé")).toBe(true);
    }
    // ne concerne pas l'audio, ni un seul des deux drapeaux
    {
      expect(trackWarnings("audio", [t(1, "jpn", { isDefault: true, isHearingImpaired: true, isForced: true })], label)).toEqual([]);
      expect(trackWarnings("subtitle", [t(3, "fre", { isHearingImpaired: true })], label)).toEqual([]);
    }
  });
});

describe("titre sans drapeau correspondant", () => {
  it("titre sans drapeau correspondant", () => {
    // SDH : sous-titre intitulé SDH / CC / sourds sans drapeau
    {
      const w = trackWarnings("subtitle", [
        t(3, "eng", { title: "English SDH" }),
        t(4, "fre", { title: "Français (sourds et malentendants)" }),
        t(5, "spa", { title: "Español SDH", isHearingImpaired: true }),
        t(6, "ita", { title: "Italiano" }),
      ], label);
      expect(codes(w)).toEqual(["unmarked_sdh"]);
      expect(w[0].indexes).toEqual([3, 4]);
      expect(w[0].message).toBe("2 sous-titres sont intitulés « SDH » sans avoir le drapeau SDH.");
    }
    // SDH : singulier, et jamais en audio
    {
      const one = trackWarnings("subtitle", [t(3, "eng", { title: "SDH" })], label);
      expect(one[0].message).toBe("Un sous-titre est intitulé « SDH » mais n'a pas le drapeau SDH.");
      expect(trackWarnings("audio", [t(1, "eng", { isDefault: true, title: "SDH" })], label)).toEqual([]);
    }
    // audiodescription : titre « AD » / « Audio Description » sans drapeau (audio seulement)
    {
      const w = trackWarnings("audio", [
        t(1, "eng", { isDefault: true }),
        t(2, "eng", { title: "English AD 5.1" }),
        t(3, "fre", { title: "Audiodescription" }),
        t(4, "spa", { title: "Audio Description", isVisualImpaired: true }),
      ], label);
      expect(codes(w)).toEqual(["unmarked_audio_description"]);
      expect(w[0].indexes).toEqual([2, 3]);
      expect(w[0].message).toBe("2 pistes audio sont intitulées « audiodescription » sans avoir le drapeau Audiodescription.");
      expect(trackWarnings("subtitle", [t(3, "eng", { title: "English AD" })], label)).toEqual([]);
    }
    // audiodescription : singulier au féminin
    {
      const w = trackWarnings("audio", [t(1, "eng", { isDefault: true }), t(2, "eng", { title: "AD" })], label);
      expect(w[0].message).toBe("Une piste audio est intitulée « audiodescription » mais n'a pas le drapeau Audiodescription.");
    }
    // commentaire : audio et sous-titres
    {
      const a = trackWarnings("audio", [t(1, "jpn", { isDefault: true }), t(2, "eng", { title: "Commentary" })], label);
      expect(codes(a)).toEqual(["unmarked_commentary"]);
      expect(a[0].message).toBe("Une piste audio est intitulée « commentaire » mais n'a pas le drapeau Commentaire.");
      const s = trackWarnings("subtitle", [t(3, "fre", { title: "Commentaires du réalisateur" })], label);
      expect(s[0].message).toBe("Un sous-titre est intitulé « commentaire » mais n'a pas le drapeau Commentaire.");
    }
    // pas d'avertissement quand le drapeau est posé
    {
      expect(trackWarnings("audio", [
        t(1, "jpn", { isDefault: true }),
        t(2, "eng", { title: "Commentary", isCommentary: true }),
        t(3, "fre", { title: "AD", isVisualImpaired: true }),
      ], label)).toEqual([]);
    }
    // une piste cumule plusieurs avertissements indépendants
    {
      const w = trackWarnings("audio", [t(1, "eng", { isDefault: true, title: "Commentary + AD" })], label);
      expect(codes(w)).toEqual(["default_commentary_or_ad", "unmarked_audio_description", "unmarked_commentary"]);
    }
  });
});

describe("heuristiques de titre", () => {
  it("heuristiques de titre", () => {
    // SDH / CC / sourds, en mots entiers
    {
      for (const ok of ["SDH", "English (SDH)", "FR - CC", "Sourds et malentendants", "Hearing impaired", "Closed Captions", "sdh"]) {
        expect(titleSaysSdh(ok), ok).toBe(true);
      }
      for (const no of ["Accord", "Accessible", "Shadow", "Français", "Forced", "", undefined]) {
        expect(titleSaysSdh(no), String(no)).toBe(false);
      }
    }
    // commentaire : plusieurs langues, jamais dans un mot plus long
    {
      for (const ok of ["Commentary", "Commentaire audio", "Commentaires", "Comentarios", "Kommentar", "Director's COMMENTARY"]) {
        expect(titleSaysCommentary(ok), ok).toBe(true);
      }
      for (const no of ["Commentator", "Français", "", undefined]) {
        expect(titleSaysCommentary(no), String(no)).toBe(false);
      }
    }
    // audiodescription : « AD » en mot entier seulement
    {
      for (const ok of ["AD", "English AD 5.1", "Audio Description", "Audio-description", "Audiodescription", "Descriptive Audio", "Malvoyants", "Visually impaired"]) {
        expect(titleSaysAudioDescription(ok), ok).toBe(true);
      }
      for (const no of ["Download", "Canada", "Adventure", "Dolby Atmos", "Français", "", undefined]) {
        expect(titleSaysAudioDescription(no), String(no)).toBe(false);
      }
    }
  });
});

describe("subDefaultIsAutomatic", () => {
  it("subDefaultIsAutomatic", () => {
    // vide : les flags de la source sont conservés
    {
      expect(subDefaultIsAutomatic("", ["fre"])).toBe(false);
      expect(subDefaultIsAutomatic(undefined, ["fre"])).toBe(false);
    }
    // « aucun » : toujours automatique
    {
      expect(subDefaultIsAutomatic("__none__", [])).toBe(true);
    }
    // une langue : automatique seulement si elle est présente en sortie (casse ignorée)
    {
      expect(subDefaultIsAutomatic("fre", ["eng", "FRE"])).toBe(true);
      expect(subDefaultIsAutomatic("fre", ["eng"])).toBe(false);
    }
  });
});
