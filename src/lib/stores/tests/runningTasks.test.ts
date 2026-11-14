import { describe, it, expect } from "vitest";
import { runningTasks, tasksLabel, type TasksInput } from "../encoding/runningTasks";

const base: TasksInput = {
  files: [], encoding: false, encodePaused: false, encodeProgress: null,
  extracting: false, extractPaused: false, extractProgress: null,
};

describe("runningTasks", () => {
  it("runningTasks", () => {
    // ne renvoie rien au repos
    {
      expect(runningTasks({ ...base, files: [{ status: "ready" }, { status: "done" }] })).toEqual([]);
    }
    // compte les fichiers en analyse
    {
      const t = runningTasks({ ...base, files: [{ status: "analysing" }, { status: "analysing" }, { status: "ready" }] });
      expect(t).toHaveLength(1);
      expect(t[0]).toMatchObject({ kind: "analyse", detail: "2 fichiers restants", percent: null });
    }
    // calcule l'avancement global de l'encodage (index 0-based)
    {
      const t = runningTasks({
        ...base, encoding: true,
        encodeProgress: { file_index: 1, file_total: 4, file_name: "a.mkv", percent: 50 },
      });
      expect(t[0]).toMatchObject({ kind: "encode", detail: "2/4 · a.mkv", percent: 37.5, paused: false });
    }
    // encodage lancé sans progression : indéterminé
    {
      const t = runningTasks({ ...base, encoding: true });
      expect(t[0]).toMatchObject({ detail: "Démarrage…", percent: null });
    }
    // borne le compteur et le pourcentage
    {
      const t = runningTasks({
        ...base, extracting: true,
        extractProgress: { file_index: 9, file_total: 3, file_name: "", percent: 400 },
      });
      expect(t[0].detail).toBe("3/3");
      expect(t[0].percent).toBe(100);
    }
    // suit l'avancement d'un lot en cours d'analyse (fichiers pas encore dans la liste)
    {
      const t = runningTasks({ ...base, files: [], analysis: { done: 3, total: 10 } });
      expect(t).toHaveLength(1);
      expect(t[0]).toMatchObject({ kind: "analyse", detail: "7 fichiers restants", percent: 30 });
    }
    // empile analyse, encodage et extraction dans cet ordre
    {
      const t = runningTasks({
        ...base, files: [{ status: "analysing" }], encoding: true, extracting: true, extractPaused: true,
      });
      expect(t.map((x) => x.kind)).toEqual(["analyse", "encode", "extract"]);
      expect(t[2].paused).toBe(true);
    }
  });
});

describe("tasksLabel", () => {
  const mk = (paused: boolean) => ({ kind: "encode" as const, title: "", detail: "", percent: null, paused });
  it("tasksLabel", () => {
    // vide sans tâche
    { expect(tasksLabel([])).toBe(""); }
    // singulier / pluriel
    {
      expect(tasksLabel([mk(false)])).toBe("1 tâche en cours");
      expect(tasksLabel([mk(false), mk(false)])).toBe("2 tâches en cours");
    }
    // pause seulement si tout est suspendu
    {
      expect(tasksLabel([mk(true)])).toBe("Tâche en pause");
      expect(tasksLabel([mk(true), mk(true)])).toBe("2 tâches en pause");
      expect(tasksLabel([mk(true), mk(false)])).toBe("2 tâches en cours");
    }
  });
});
