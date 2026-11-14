import { describe, it, expect, vi } from "vitest";
import {
  batFilename, buildFfmpegCommand, commandsToBatch, commandsToPlainText, escapeForBat, exportAsBat,
  usableCommands, type PreviewFn,
} from "#lib/inspector/commandModel";
import type { AppFile } from "#lib/stores/types";

const f = (name: string): AppFile => ({
  path: `D:\\${name}`, filename: name, size_mb: 1, duration_secs: 1, fps: 24, audio_langs: [], sub_langs: [],
  streams: [], status: "ready", output_name: "", output_ext: "mkv", sub_extract_status: "none", external_subs: [],
});
const ok: PreviewFn = async (file) => ({
  command: `ffmpeg -i "${file.path}" out.mkv`, multiline: `ffmpeg\n  -i "${file.path}"\n  out.mkv`, warning: null,
});

describe("buildFfmpegCommand", () => {
  it("buildFfmpegCommand", async () => {
    // renvoie la commande et le nom source
    {
      const e = await buildFfmpegCommand(f("a.mkv"), ok);
      expect(e).toMatchObject({ file: "a.mkv", path: "D:\\a.mkv", error: null, warning: null });
      expect(e.command).toContain("ffmpeg -i");
    }
    // ne rejette jamais : l'échec devient `error`
    {
      const e = await buildFfmpegCommand(f("a.mkv"), async () => { throw new Error("boom"); });
      expect(e.error).toBe("boom");
      expect(e.command).toBe("");
    }
    // erreur non-Error (chaîne de Tauri)
    {
      const e = await buildFfmpegCommand(f("a.mkv"), () => Promise.reject("texte"));
      expect(e.error).toBe("texte");
    }
    // propage l'avertissement du backend
    {
      const e = await buildFfmpegCommand(f("a.mkv"), async () => ({ command: "x", multiline: "x", warning: "attention" }));
      expect(e.warning).toBe("attention");
    }
  });
});

describe("commandsToBatch", () => {
  it("commandsToBatch", async () => {
    // garde l'ordre des fichiers ; un échec n'empêche pas les autres
    {
      const preview = vi.fn<PreviewFn>(async (file) => {
        if (file.filename === "b.mkv") throw new Error("nope");
        return ok(file);
      });
      const r = await commandsToBatch([f("a.mkv"), f("b.mkv"), f("c.mkv")], preview);
      expect(r.map((e) => e.file)).toEqual(["a.mkv", "b.mkv", "c.mkv"]);
      expect(r.map((e) => !!e.error)).toEqual([false, true, false]);
      expect(usableCommands(r).map((e) => e.file)).toEqual(["a.mkv", "c.mkv"]);
    }
    // liste vide → []
    {
      expect(await commandsToBatch([], ok)).toEqual([]);
    }
  });
});

describe("commandsToPlainText", () => {
  const failB: PreviewFn = async (file) => {
    if (file.filename === "b.mkv") throw new Error("x");
    return ok(file);
  };
  it("commandsToPlainText", async () => {
    // mono : la commande seule, sans préfixe
    {
      const r = await commandsToBatch([f("a.mkv")], ok);
      expect(commandsToPlainText(r)).toBe('ffmpeg -i "D:\\a.mkv" out.mkv');
    }
    // mono en erreur : chaîne vide
    {
      const r = await commandsToBatch([f("b.mkv")], failB);
      expect(commandsToPlainText(r)).toBe("");
    }
    // multi : « # nom » + commande, blocs séparés par une ligne vide
    {
      const r = await commandsToBatch([f("a.mkv"), f("c.mkv")], ok);
      expect(commandsToPlainText(r)).toBe(
        '# a.mkv\nffmpeg -i "D:\\a.mkv" out.mkv\n\n# c.mkv\nffmpeg -i "D:\\c.mkv" out.mkv',
      );
    }
    // multi avec une erreur : « # nom — erreur » à la place, ordre conservé
    {
      const r = await commandsToBatch([f("a.mkv"), f("b.mkv"), f("c.mkv")], failB);
      const blocks = commandsToPlainText(r).split("\n\n");
      expect(blocks).toHaveLength(3);
      expect(blocks[1]).toBe("# b.mkv — erreur");
      expect(blocks[0].startsWith("# a.mkv\nffmpeg")).toBe(true);
    }
    // un nom avec retour à la ligne ne casse pas le commentaire
    {
      const r = await commandsToBatch([f("a\nb.mkv"), f("c.mkv")], ok);
      expect(commandsToPlainText(r).startsWith("# a b.mkv\n")).toBe(true);
    }
  });
});

describe("escapeForBat", () => {
  it("escapeForBat", () => {
    // double les %
    {
      expect(escapeForBat('ffmpeg -i "100%.mkv" -t %1')).toBe('ffmpeg -i "100%%.mkv" -t %%1');
    }
    // échappe & | < > ( ) ^ hors guillemets seulement
    {
      expect(escapeForBat("a&b")).toBe("a^&b");
      expect(escapeForBat("a^b")).toBe("a^^b");
      expect(escapeForBat('-i "a&b (1).mkv"')).toBe('-i "a&b (1).mkv"');
      expect(escapeForBat('"a" & "b"')).toBe('"a" ^& "b"');
    }
    // un \" bascule l'état comme cmd (pas de connaissance de l'antislash)
    {
      // `\"` ferme les guillemets pour cmd : le & qui suit est HORS guillemets → il doit être échappé.
      expect(escapeForBat('"x\\"y&z"')).toBe('"x\\"y^&z"');
    }
    // texte sans caractère spécial : inchangé
    {
      expect(escapeForBat("ffmpeg -i in.mkv out.mkv")).toBe("ffmpeg -i in.mkv out.mkv");
    }
  });
});

describe("exportAsBat", () => {
  it("exportAsBat", async () => {
    // en-tête UTF-8, CRLF, REM + commande par fichier, pause final, sans BOM
    {
      const r = await commandsToBatch([f("a 100%.mkv"), f("b.mkv")], ok);
      const bat = exportAsBat(r);
      expect(bat.charCodeAt(0)).not.toBe(0xfeff);
      expect(bat.startsWith("@echo off\r\nchcp 65001 >nul\r\n")).toBe(true);
      expect(bat).toContain("REM a 100%%.mkv\r\n");
      expect(bat).toContain('ffmpeg -i "D:\\a 100%%.mkv" out.mkv\r\n');
      expect(bat.endsWith("pause\r\n")).toBe(true);
      expect(bat.replace(/\r\n/g, "")).not.toContain("\n");
    }
    // un fichier en erreur : REM « nom — erreur » à sa place, sans commande
    {
      const r = await commandsToBatch([f("a.mkv"), f("b.mkv"), f("c.mkv")], async (file) => {
        if (file.filename === "b.mkv") throw new Error("x");
        return ok(file);
      });
      const bat = exportAsBat(r);
      expect(bat).toContain("REM a.mkv\r\n");
      expect(bat).toContain("REM b.mkv — erreur\r\n");
      expect(bat).not.toContain("D:\\b.mkv");
      expect(bat.indexOf("REM a.mkv")).toBeLessThan(bat.indexOf("REM b.mkv"));
      expect(bat.indexOf("REM b.mkv")).toBeLessThan(bat.indexOf("REM c.mkv"));
    }
    // multi : même en-tête et même échappement que le mono
    {
      const mono = exportAsBat(await commandsToBatch([f("a.mkv")], ok));
      const multi = exportAsBat(await commandsToBatch([f("a.mkv"), f("b.mkv")], ok));
      expect(multi.startsWith("@echo off\r\nchcp 65001 >nul\r\n")).toBe(true);
      expect(multi.startsWith(mono.split("REM")[0])).toBe(true);
    }
    // un nom de fichier avec retour à la ligne ne casse pas le REM
    {
      const r = await commandsToBatch([f("a\nb.mkv")], ok);
      expect(exportAsBat(r)).toContain("REM a b.mkv\r\n");
    }
  });
});

describe("batFilename", () => {
  it("batFilename", async () => {
    // mono : nom du fichier sans extension, caractères interdits remplacés
    {
      const r = await commandsToBatch([f("Dune: Part 2.mkv")], ok);
      expect(batFilename(r)).toBe("Dune_ Part 2.bat");
    }
    // multi : nom générique
    {
      expect(batFilename(await commandsToBatch([f("a.mkv"), f("b.mkv")], ok))).toBe("rencodex-commandes.bat");
    }
  });
});

import { commandSections, optionSection } from "#lib/inspector/commandModel";

describe("commandSections", () => {
  it("commandSections", () => {
    // classe les options par famille, dans un ordre fixe
    {
      const ml = ["ffmpeg", "  -i in.mkv", "  -map 0:v:0", "  -c:v libx265", "  -crf 22", "  -c:a aac", "  -b:a 128k", "  -c:s copy", "  -map_chapters 0", "  -movflags +faststart out.mkv"].join("\n");
      const s = commandSections(ml);
      expect(s.map((x) => x.id)).toEqual(["input", "map", "video", "audio", "subs", "meta", "output"]);
      expect(s[0].lines).toEqual(["ffmpeg", "-i in.mkv"]);
      expect(s[2].lines).toEqual(["-c:v libx265", "-crf 22"]);
    }
    // omet les sections vides ; vide → []
    {
      expect(commandSections("ffmpeg\n  -i a.mkv").map((x) => x.id)).toEqual(["input"]);
      expect(commandSections("")).toEqual([]);
    }
    // optionSection
    {
      expect(optionSection("-b:a")).toBe("audio");
      expect(optionSection("-metadata:s:a:0")).toBe("meta");
      expect(optionSection("-foo")).toBe("output");
    }
  });
});
