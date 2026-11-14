import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Tauri simulé ───────────────────────────────────────────────────────────────────────────────
const calls: { cmd: string; args: any }[] = [];
let downloadImpl: () => Promise<any>;
let thumbImpl: (args: any) => Promise<string>;
let files: Record<string, Uint8Array | Error>;
let existingPaths: string[] = [];
let saveImpl: (args: any) => Promise<any>;

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string, args: any) => {
    calls.push({ cmd, args });
    if (cmd === "download_subtitle") return downloadImpl();
    if (cmd === "generate_thumbnail") return thumbImpl(args);
    if (cmd === "check_paths_exist") return Promise.resolve(existingPaths.filter((p) => args.paths.includes(p)));
    if (cmd === "save_synced_subtitle") return saveImpl(args);
    return Promise.resolve(undefined);
  }),
}));
vi.mock("@tauri-apps/plugin-fs", () => ({
  readFile: vi.fn(async (path: string) => {
    const f = files[path];
    if (!f || f instanceof Error) throw f ?? new Error("introuvable");
    return f;
  }),
}));

const SRT = [
  "1\n00:00:01,000 --> 00:00:02,000\nUn\n",
  "2\n00:00:05,000 --> 00:00:07,000\nDeux\n",
  "3\n00:00:10,000 --> 00:00:12,000\nTrois\n",
  "4\n00:00:20,000 --> 00:00:22,000\nQuatre\n",
  "5\n00:00:30,000 --> 00:00:31,000\nCinq\n",
].join("\n");
const bytes = (s: string) => new TextEncoder().encode(s);

const flush = () => new Promise((r) => setTimeout(r, 0));
const thumbCalls = () => calls.filter((c) => c.cmd === "generate_thumbnail");

let mod: typeof import("../syncStore.svelte");
let s: ReturnType<(typeof import("../syncStore.svelte"))["createSyncStore"]>;

beforeEach(async () => {
  calls.length = 0;
  existingPaths = [];
  saveImpl = (a) => Promise.resolve({ path: a.path, overwritten: a.overwrite });
  files = { "C:\\cache\\42.srt": bytes(SRT) };
  downloadImpl = () => Promise.resolve({ path: "C:\\cache\\42.srt", remaining: null, reset_at: null, file_name: "42.srt", from_cache: true });
  thumbImpl = (a) => Promise.resolve(`img-${a.timestamp}`);
  vi.resetModules();
  mod = await import("../syncStore.svelte");
  s = mod.createSyncStore();
});

const openOk = async () => {
  await s.open({ videoPath: "C:\\v\\film.mkv", fileId: 42 });
  await flush();
};

describe("chargement", () => {
  it("chargement", async () => {
    const resetBeforeTest = async () => {
      calls.length = 0;
      existingPaths = [];
      saveImpl = (a) => Promise.resolve({ path: a.path, overwritten: a.overwrite });
      files = { "C:\\cache\\42.srt": bytes(SRT) };
      downloadImpl = () => Promise.resolve({ path: "C:\\cache\\42.srt", remaining: null, reset_at: null, file_name: "42.srt", from_cache: true });
      thumbImpl = (a) => Promise.resolve(`img-${a.timestamp}`);
      vi.resetModules();
      mod = await import("../syncStore.svelte");
      s = mod.createSyncStore();
    };
    // appelle download_subtitle avec le bon fileId puis parse le SRT
    {
      await resetBeforeTest();
      await openOk();
      expect(calls.find((c) => c.cmd === "download_subtitle")?.args).toEqual({ fileId: 42 });
      expect(s.status).toBe("ready");
      expect(s.originalTrack.cues).toHaveLength(5);
      expect(s.currentTimeMs).toBe(1000);
    }
    // utilise le chemin connu sans appeler download_subtitle
    {
      await resetBeforeTest();
      await s.open({ videoPath: "v", fileId: 42, knownPath: "C:\\cache\\42.srt" });
      expect(calls.some((c) => c.cmd === "download_subtitle")).toBe(false);
      expect(s.status).toBe("ready");
    }
    // repasse par download_subtitle si le chemin connu est illisible (cache purgé)
    {
      await resetBeforeTest();
      await s.open({ videoPath: "v", fileId: 42, knownPath: "C:\\cache\\absent.srt" });
      expect(calls.filter((c) => c.cmd === "download_subtitle")).toHaveLength(1);
      expect(s.status).toBe("ready");
    }
    // erreur de download_subtitle → état error avec message lisible
    {
      await resetBeforeTest();
      downloadImpl = () => Promise.reject("Quota épuisé");
      await s.open({ videoPath: "v", fileId: 42 });
      expect(s.status).toBe("error");
      expect(s.error).toContain("Quota épuisé");
    }
    // fichier sans réplique → error
    {
      await resetBeforeTest();
      files["C:\\cache\\42.srt"] = bytes("n'importe quoi");
      await s.open({ videoPath: "v", fileId: 42 });
      expect(s.status).toBe("error");
    }
  });
});

describe("position et aperçu", () => {
  it("position et aperçu", async () => {
    const resetBeforeTest = async () => {
      calls.length = 0;
      existingPaths = [];
      saveImpl = (a) => Promise.resolve({ path: a.path, overwritten: a.overwrite });
      files = { "C:\\cache\\42.srt": bytes(SRT) };
      downloadImpl = () => Promise.resolve({ path: "C:\\cache\\42.srt", remaining: null, reset_at: null, file_name: "42.srt", from_cache: true });
      thumbImpl = (a) => Promise.resolve(`img-${a.timestamp}`);
      vi.resetModules();
      mod = await import("../syncStore.svelte");
      s = mod.createSyncStore();
    };
    // setTimeMs met à jour la position et demande l'image à la seconde
    {
      await resetBeforeTest();
      await openOk();
      calls.length = 0;
      s.setTimeMs(61999);
      await flush();
      expect(s.currentTimeMs).toBe(61999);
      expect(thumbCalls().map((c) => c.args)).toEqual([{ path: "C:\\v\\film.mkv", timestamp: "00:01:01" }]);
      expect(s.thumb).toEqual({ state: "ready", src: "img-00:01:01" });
    }
    // cache : même seconde → pas de nouvelle requête
    {
      await resetBeforeTest();
      await openOk();
      s.setTimeMs(61000);
      await flush();
      calls.length = 0;
      s.setTimeMs(61500);
      await flush();
      expect(thumbCalls()).toHaveLength(0);
      expect(s.thumb.state).toBe("ready");
    }
    // cache FIFO : plafonné à 50, la plus ancienne est purgée
    {
      await resetBeforeTest();
      await openOk(); // 1 entrée (seconde 1)
      for (let sec = 100; sec < 151; sec++) await s.loadThumbnail(sec * 1000); // 51 de plus
      expect(s.thumbCacheSize).toBe(mod.THUMB_CACHE_MAX);
      calls.length = 0;
      await s.loadThumbnail(100 * 1000); // déjà purgée : nouvelle requête
      expect(thumbCalls()).toHaveLength(1);
      calls.length = 0;
      await s.loadThumbnail(150 * 1000); // la plus récente : en cache
      expect(thumbCalls()).toHaveLength(0);
    }
    // époque : seule la dernière demande met l'aperçu à jour
    {
      await resetBeforeTest();
      await openOk();
      const pending: Record<string, (v: string) => void> = {};
      thumbImpl = (a) => new Promise((res) => { pending[a.timestamp] = res; });
      s.setTimeMs(10000);
      s.setTimeMs(20000);
      pending["00:00:20"]("img-20");
      await flush();
      pending["00:00:10"]("img-10"); // arrive en retard
      await flush();
      expect(s.thumb).toEqual({ state: "ready", src: "img-20" });
    }
    // échec de l'image → état error, puis réessayer
    {
      await resetBeforeTest();
      await openOk();
      thumbImpl = () => Promise.reject("ffmpeg introuvable");
      s.setTimeMs(50000);
      await flush();
      expect(s.thumb.state).toBe("error");
      thumbImpl = (a) => Promise.resolve(`img-${a.timestamp}`);
      s.retryThumbnail();
      await flush();
      expect(s.thumb.state).toBe("ready");
    }
    // anti-rebond : stepTime regroupe les demandes rapprochées
    {
      await resetBeforeTest();
      vi.useFakeTimers();
      try {
        await s.open({ videoPath: "v", fileId: 42 });
        await vi.advanceTimersByTimeAsync(0);
        calls.length = 0;
        s.stepTime(1000);
        s.stepTime(1000);
        s.stepTime(1000);
        expect(thumbCalls()).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(mod.THUMB_DEBOUNCE_MS + 10);
        expect(thumbCalls()).toHaveLength(1);
        expect(s.currentTimeMs).toBe(4000);
      } finally {
        vi.useRealTimers();
      }
    }
  });
});

describe("calage", () => {
  it("calage", async () => {
    const resetBeforeTest = async () => {
      calls.length = 0;
      existingPaths = [];
      saveImpl = (a) => Promise.resolve({ path: a.path, overwritten: a.overwrite });
      files = { "C:\\cache\\42.srt": bytes(SRT) };
      downloadImpl = () => Promise.resolve({ path: "C:\\cache\\42.srt", remaining: null, reset_at: null, file_name: "42.srt", from_cache: true });
      thumbImpl = (a) => Promise.resolve(`img-${a.timestamp}`);
      vi.resetModules();
      mod = await import("../syncStore.svelte");
      s = mod.createSyncStore();
    };
    // setOffset recalcule la piste calée sans toucher à l'origine
    {
      await resetBeforeTest();
      await openOk();
      expect(s.setOffset(1000)).toBeNull();
      expect(s.currentTrack.cues.map((c) => c.startMs)).toEqual([2000, 6000, 11000, 21000, 31000]);
      expect(s.originalTrack.cues[0].startMs).toBe(1000);
      expect(s.dirty).toBe(true);
    }
    // setOffset hors bornes → message, rien ne change
    {
      await resetBeforeTest();
      await openOk();
      expect(s.setOffset(1000000)).toContain("hors plage");
      expect(s.offsetMs).toBe(0);
    }
    // syncOnSelectedCue place la réplique sélectionnée sur l'image affichée
    {
      await resetBeforeTest();
      await openOk();
      expect(s.syncOnSelectedCue()).toContain("Sélectionnez");
      s.selectCue(2); // « Trois », 10 s
      s.setTimeMs(12000);
      expect(s.syncOnSelectedCue()).toBeNull();
      expect(s.offsetMs).toBe(2000);
      expect(s.currentTrack.cues[2].startMs).toBe(12000);
    }
    // preset de cadence 23.976→25 : échelle ≈ 0,959, décalage remis à 0
    {
      await resetBeforeTest();
      await openOk();
      s.setOffset(500);
      expect(s.applyFpsPreset(23.976, 25)).toBeNull();
      expect(s.scale).toBeCloseTo(0.95904, 5);
      expect(s.offsetMs).toBe(0);
      expect(s.canAdd).toBe(false); // une échelle ne passe pas par offset_ms
    }
    // calage à deux points : échelle et décalage appliqués
    {
      await resetBeforeTest();
      await openOk();
      const err = s.applyTwoPointSync({ cueIndex: 0, time: "00:00:02.000" }, { cueIndex: 4, time: "00:00:31.000" });
      expect(err).toBeNull();
      expect(s.scale).toBeCloseTo(29 / 29, 5); // 1 s → 2 s, 30 s → 31 s : Δ vidéo 29 s = Δ réplique 29 s
      expect(s.offsetMs).toBe(1000);
    }
    // calage à deux points : erreur de saisie renvoyée, état intact
    {
      await resetBeforeTest();
      await openOk();
      expect(s.applyTwoPointSync({ cueIndex: 0, time: "" }, { cueIndex: 4, time: "x" })).toBeTruthy();
      expect(s.offsetMs).toBe(0);
    }
    // reset : offset 0, échelle 1, piste d'origine
    {
      await resetBeforeTest();
      await openOk();
      s.setOffset(1500);
      s.applyFpsPreset(25, 24);
      s.reset();
      expect(s.offsetMs).toBe(0);
      expect(s.scale).toBe(1);
      expect(s.currentTrack).toBe(s.originalTrack);
      expect(s.dirty).toBe(false);
    }
  });
});

describe("fermeture et affichage", () => {
  it("fermeture et affichage", async () => {
    const resetBeforeTest = async () => {
      calls.length = 0;
      existingPaths = [];
      saveImpl = (a) => Promise.resolve({ path: a.path, overwritten: a.overwrite });
      files = { "C:\\cache\\42.srt": bytes(SRT) };
      downloadImpl = () => Promise.resolve({ path: "C:\\cache\\42.srt", remaining: null, reset_at: null, file_name: "42.srt", from_cache: true });
      thumbImpl = (a) => Promise.resolve(`img-${a.timestamp}`);
      vi.resetModules();
      mod = await import("../syncStore.svelte");
      s = mod.createSyncStore();
    };
    // close annule les requêtes en vol
    {
      await resetBeforeTest();
      await openOk();
      let resolve!: (v: string) => void;
      thumbImpl = () => new Promise((r) => { resolve = r; });
      s.setTimeMs(40000);
      s.close();
      resolve("img-tard");
      await flush();
      expect(s.thumb.state).toBe("loading"); // jamais mis à jour après la fermeture
    }
    // réglages d'affichage : valeurs par défaut puis modifiables
    {
      await resetBeforeTest();
      expect(s.display).toMatchObject({ size: "md", color: "white", background: "soft", position: "bottom", outline: true });
      s.setDisplay({ size: "xl", outline: false });
      expect(s.display).toMatchObject({ size: "xl", outline: false });
    }
  });
});

describe("enregistrement disque (Phase 7)", () => {
  const opts = { language: "fr", title: "Français", forced: false, sdh: false, outputPath: "next-to-video" as const, overwrite: false };

  it("enregistrement disque (Phase 7)", async () => {
    const resetBeforeTest = async () => {
      calls.length = 0;
      existingPaths = [];
      saveImpl = (a) => Promise.resolve({ path: a.path, overwritten: a.overwrite });
      files = { "C:\\cache\\42.srt": bytes(SRT) };
      downloadImpl = () => Promise.resolve({ path: "C:\\cache\\42.srt", remaining: null, reset_at: null, file_name: "42.srt", from_cache: true });
      thumbImpl = (a) => Promise.resolve(`img-${a.timestamp}`);
      vi.resetModules();
      mod = await import("../syncStore.svelte");
      s = mod.createSyncStore();
    };
    // appelle save_synced_subtitle avec le bon chemin et le SRT calé
    {
      await resetBeforeTest();
      await openOk();
      s.setOffset(1000);
      const r = await s.saveToDisk(opts);
      const call = calls.find((c) => c.cmd === "save_synced_subtitle")!;
      expect(call.args.path).toBe("C:\\v\\film.fre.srt");
      expect(call.args.videoPath).toBe("C:\\v\\film.mkv");
      expect(call.args.overwrite).toBe(false);
      expect(call.args.content).toContain("00:00:02,000 --> 00:00:03,000\nUn");
      expect(r).toEqual({ ok: true, path: "C:\\v\\film.fre.srt", overwritten: false });
    }
    // succès : la modale reste utilisable (statut et calage inchangés)
    {
      await resetBeforeTest();
      await openOk();
      s.setOffset(500);
      await s.saveToDisk(opts);
      expect(s.saveState).toMatchObject({ state: "saved", path: "C:\\v\\film.fre.srt" });
      expect(s.status).toBe("ready");
      expect(s.offsetMs).toBe(500);
    }
    // collision sans confirmation → numérotation automatique
    {
      await resetBeforeTest();
      await openOk();
      existingPaths = ["C:\\v\\film.fre.srt"];
      await s.saveToDisk(opts);
      expect(calls.find((c) => c.cmd === "save_synced_subtitle")!.args.path).toBe("C:\\v\\film.fre.2.srt");
    }
    // collision + « Remplacer » → écrase le nom voulu
    {
      await resetBeforeTest();
      await openOk();
      existingPaths = ["C:\\v\\film.fre.srt"];
      const r = await s.saveToDisk(opts, { confirmReplace: async () => true });
      const a = calls.find((c) => c.cmd === "save_synced_subtitle")!.args;
      expect(a.path).toBe("C:\\v\\film.fre.srt");
      expect(a.overwrite).toBe(true);
      expect(r).toMatchObject({ ok: true, overwritten: true });
    }
    // collision + « Garder les deux » → numérotation
    {
      await resetBeforeTest();
      await openOk();
      existingPaths = ["C:\\v\\film.fre.srt"];
      await s.saveToDisk(opts, { confirmReplace: async () => false });
      expect(calls.find((c) => c.cmd === "save_synced_subtitle")!.args.path).toBe("C:\\v\\film.fre.2.srt");
    }
    // erreur du backend → état error avec message, statut inchangé
    {
      await resetBeforeTest();
      await openOk();
      saveImpl = () => Promise.reject("Disque plein");
      const r = await s.saveToDisk(opts);
      expect(r).toEqual({ ok: false, error: "Disque plein" });
      expect(s.saveState).toEqual({ state: "error", message: "Disque plein" });
      expect(s.status).toBe("ready");
    }
    // rien à enregistrer avant le chargement
    {
      await resetBeforeTest();
      const r = await s.saveToDisk(opts);
      expect(r.ok).toBe(false);
      expect(calls.some((c) => c.cmd === "save_synced_subtitle")).toBe(false);
    }
  });
});

describe("édition des répliques", () => {
  it("édition des répliques", async () => {
    const resetBeforeTest = async () => {
      calls.length = 0;
      existingPaths = [];
      saveImpl = (a) => Promise.resolve({ path: a.path, overwritten: a.overwrite });
      files = { "C:\\cache\\42.srt": bytes(SRT) };
      downloadImpl = () => Promise.resolve({ path: "C:\\cache\\42.srt", remaining: null, reset_at: null, file_name: "42.srt", from_cache: true });
      thumbImpl = (a) => Promise.resolve(`img-${a.timestamp}`);
      vi.resetModules();
      mod = await import("../syncStore.svelte");
      s = mod.createSyncStore();
    };
    // modifie, annule, rétablit ; « modifié » suit l'historique
    {
      await resetBeforeTest();
      await openOk();
      expect(s.edited).toBe(false);
      expect(s.editCueText(1, "Deux bis")).toBeNull();
      expect(s.edited).toBe(true);
      expect(s.dirty).toBe(true);
      expect(s.canAdd).toBe(false);
      expect(s.currentTrack.cues[1].text).toBe("Deux bis");
      s.undo();
      expect(s.edited).toBe(false);
      expect(s.currentTrack.cues[1].text).toBe("Deux");
      s.redo();
      expect(s.currentTrack.cues[1].text).toBe("Deux bis");
    }
    // regroupe les frappes successives d'une même réplique en une étape
    {
      await resetBeforeTest();
      await openOk();
      s.editCueText(0, "U");
      s.editCueText(0, "Un.");
      s.undo();
      expect(s.canUndo).toBe(false);
      expect(s.originalTrack.cues[0].text).toBe("Un");
    }
    // les temps reçus sont calés : convertis vers la piste d'origine
    {
      await resetBeforeTest();
      await openOk();
      s.setOffset(1000);
      expect(s.setCueTimes(0, 3000, 4000)).toBeNull();
      expect(s.originalTrack.cues[0]).toMatchObject({ startMs: 2000, endMs: 3000 });
      expect(s.currentTrack.cues[0]).toMatchObject({ startMs: 3000, endMs: 4000 });
    }
    // coupe, insère, fusionne et supprime à la position de lecture
    {
      await resetBeforeTest();
      await openOk();
      s.selectCue(1);
      s.setTimeMs(6000);
      expect(s.splitSelectedAtPlayhead()).toBeNull();
      expect(s.originalTrack.cues).toHaveLength(6);
      expect(s.selectedCueIndex).toBe(2);
      expect(s.mergeSelectedWithNext()).toBeNull();
      expect(s.deleteSelected()).toBeNull();
      s.setTimeMs(40_000);
      expect(s.insertCueAtPlayhead("Fin")).toBeNull();
      expect(s.originalTrack.cues.at(-1)).toMatchObject({ startMs: 40_000, text: "Fin" });
    }
    // nettoyage : nombre de répliques modifiées, rien si rien à faire
    {
      await resetBeforeTest();
      await openOk();
      expect(s.replaceAll("deux", "2")).toBe(1);
      expect(s.removeSdh()).toBe(0);
      expect(s.canUndo).toBe(true);
    }
    // brouillon : restauré sur le même fichier
    {
      await resetBeforeTest();
      await openOk();
      s.editCueText(0, "Changé");
      const snap = s.editSnapshot();
      const other = mod.createSyncStore();
      await other.open({ videoPath: "C:\v\film.mkv", fileId: 42 });
      expect(other.restoreEdits(snap)).toBe(true);
      expect(other.currentTrack.cues[0].text).toBe("Changé");
      expect(other.canUndo).toBe(true);
    }
    // l'enregistrement écrit les répliques modifiées
    {
      await resetBeforeTest();
      await openOk();
      s.editCueText(0, "Modifié");
      await s.saveToDisk({ language: "fr", forced: false, sdh: false, outputPath: "next-to-video", customDir: "", overwrite: false } as never);
      const save = calls.find((c) => c.cmd === "save_synced_subtitle");
      expect(save?.args.content).toContain("Modifié");
    }
  });
});

describe("styles", () => {
  it("styles", async () => {
    const resetBeforeTest = async () => {
      calls.length = 0;
      existingPaths = [];
      saveImpl = (a) => Promise.resolve({ path: a.path, overwritten: a.overwrite });
      files = { "C:\\cache\\42.srt": bytes(SRT) };
      downloadImpl = () => Promise.resolve({ path: "C:\\cache\\42.srt", remaining: null, reset_at: null, file_name: "42.srt", from_cache: true });
      thumbImpl = (a) => Promise.resolve(`img-${a.timestamp}`);
      vi.resetModules();
      mod = await import("../syncStore.svelte");
      s = mod.createSyncStore();
    };
    // convertit un SRT en ASS, modifie le style et enregistre un .ass
    {
      await resetBeforeTest();
      await openOk();
      expect(s.styled).toBe(false);
      expect(s.convertToAss("yellow")).toBeNull();
      expect(s.styled).toBe(true);
      expect(s.edited).toBe(true);
      expect(s.originalTrack.ass?.styles[0].primaryColour).toBe("&H0000FFFF");
      s.updateStyle("Default", { fontsize: 60 });
      s.updateStyle("Default", { fontsize: 64 }); // même style, frappes rapprochées → une seule étape
      s.undo();
      expect(s.originalTrack.ass?.styles[0].fontsize).toBe(72);
      s.redo();
      const added = s.addStyle("Default");
      expect(added).toEqual({ name: "Default copie" });
      expect(s.setCueStyle(1, "Default copie")).toBeNull();
      const r = await s.saveToDisk({ language: "fr", title: "", forced: false, sdh: false, outputPath: "next-to-video", overwrite: false });
      expect(r.ok).toBe(true);
      const call = calls.find((c) => c.cmd === "save_synced_subtitle")!;
      expect(call.args.path).toBe("C:\\v\\film.fre.ass");
      expect(call.args.content).toContain("[V4+ Styles]");
      expect(call.args.content).toContain("Dialogue: 0,0:00:05.00,0:00:07.00,Default copie,,0,0,0,,Deux");
    }
    // annuler la conversion revient au SRT
    {
      await resetBeforeTest();
      await openOk();
      s.convertToAss();
      s.undo();
      expect(s.styled).toBe(false);
      expect(s.edited).toBe(false);
    }
  });
});
