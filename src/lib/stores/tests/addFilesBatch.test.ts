import { describe, it, expect, vi, beforeEach } from "vitest";

// `invoke` piloté à la main : chaque analyse reste en suspens jusqu'à ce que le test la libère.
const pending = new Map<string, () => void>();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string, args: Record<string, unknown>) => {
    if (cmd === "analyze_file") {
      const path = args.path as string;
      return new Promise((resolve, reject) => {
        pending.set(path, () => {
          if (path.includes("bad")) return reject(new Error("ffprobe a échoué"));
          resolve({
            path,
            filename: path.split("/").pop(),
            size_mb: 100,
            duration_secs: 60,
            fps: 24,
            audio_langs: ["fre"],
            sub_langs: [],
            streams: [],
            hdr_format: "",
          });
        });
      });
    }
    if (cmd === "clean_filename") {
      return Promise.resolve({
        title: "T", year: "", season_episode: "", edition: "", resolution: "",
        source: "", hdr: "", provider: "", audio_tags: "", suggested: "",
      });
    }
    return Promise.resolve(undefined);
  }),
}));

import { filesStore } from "../files/files.store.svelte";

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("addFiles — analyse par lot", () => {
  beforeEach(() => {
    pending.clear();
    filesStore.clearSession();
  });

  it("addFiles — analyse par lot", async () => {
    const resetBeforeTest = () => {
      pending.clear();
      filesStore.clearSession();
    };
    // n'ajoute aucune ligne tant que le lot n'est pas entièrement analysé
    {
      resetBeforeTest();
      const run = filesStore.addFiles(["/v/a.mkv", "/v/b.mkv", "/v/c.mkv"]);
      await flush();
  
      expect(filesStore.analysis).toEqual({ active: true, done: 0, total: 3 });
  
      pending.get("/v/b.mkv")!();
      await flush();
      // 1 fichier analysé sur 3 : la liste reste vide, seul le compteur avance
      expect(filesStore.files).toHaveLength(0);
      expect(filesStore.analysis).toMatchObject({ active: true, done: 1, total: 3 });
  
      pending.get("/v/a.mkv")!();
      pending.get("/v/c.mkv")!();
      await run;
  
      expect(filesStore.files.map((f) => f.path)).toEqual(["/v/a.mkv", "/v/b.mkv", "/v/c.mkv"]); // ordre demandé
      expect(filesStore.files.every((f) => f.status === "ready")).toBe(true);
      expect(filesStore.analysis.active).toBe(false);
    }
    // garde une ligne en erreur pour un fichier non analysable, sans bloquer le lot
    {
      resetBeforeTest();
      const run = filesStore.addFiles(["/v/ok.mkv", "/v/bad.mkv"]);
      await flush();
      pending.get("/v/ok.mkv")!();
      pending.get("/v/bad.mkv")!();
      await run;
  
      expect(filesStore.files.map((f) => [f.path, f.status])).toEqual([
        ["/v/ok.mkv", "ready"],
        ["/v/bad.mkv", "error"],
      ]);
    }
    // ignore un fichier déjà en cours d'analyse (double dépôt)
    {
      resetBeforeTest();
      const first = filesStore.addFiles(["/v/a.mkv"]);
      await flush();
      await filesStore.addFiles(["/v/a.mkv"]); // doublon : rien à faire
      expect(filesStore.analysis.total).toBe(1);
  
      pending.get("/v/a.mkv")!();
      await first;
      expect(filesStore.files).toHaveLength(1);
    }
    // abandonne le lot si la liste est vidée pendant l'analyse
    {
      resetBeforeTest();
      const run = filesStore.addFiles(["/v/a.mkv", "/v/b.mkv"]);
      await flush();
      filesStore.clearSession();
      expect(filesStore.analysis.active).toBe(false);
  
      pending.get("/v/a.mkv")!();
      pending.get("/v/b.mkv")!();
      await run;
  
      expect(filesStore.files).toHaveLength(0);
      expect(filesStore.analysis.active).toBe(false);
    }
  });
});

describe("cancelAnalysis", () => {
  beforeEach(() => {
    pending.clear();
    filesStore.clearSession();
  });

  it("cancelAnalysis", async () => {
    const resetBeforeTest = () => {
      pending.clear();
      filesStore.clearSession();
    };
    // annule le lot : rien n'est ajouté et les fichiers restants ne sont pas analysés
    {
      resetBeforeTest();
      const paths = ["/v/1.mkv", "/v/2.mkv", "/v/3.mkv", "/v/4.mkv", "/v/5.mkv", "/v/6.mkv", "/v/7.mkv", "/v/8.mkv", "/v/9.mkv", "/v/10.mkv", "/v/11.mkv", "/v/12.mkv"];
      const run = filesStore.addFiles(paths);
      await flush();
      const started = pending.size;
      expect(started).toBeLessThan(paths.length); // concurrence bornée
  
      filesStore.cancelAnalysis();
      expect(filesStore.analysis.active).toBe(false);
  
      [...pending.values()].forEach((release) => release());
      await run;
  
      expect(filesStore.files).toHaveLength(0);
      expect(pending.size).toBe(started); // aucune nouvelle analyse lancée après l'annulation
      expect(filesStore.analysis.active).toBe(false);
    }
    // permet de rajouter les mêmes fichiers après une annulation
    {
      resetBeforeTest();
      const run = filesStore.addFiles(["/v/a.mkv"]);
      await flush();
      filesStore.cancelAnalysis();
      pending.get("/v/a.mkv")!();
      await run;
  
      pending.clear();
      const again = filesStore.addFiles(["/v/a.mkv"]);
      await flush();
      pending.get("/v/a.mkv")!();
      await again;
      expect(filesStore.files.map((f) => f.path)).toEqual(["/v/a.mkv"]);
    }
  });
});
