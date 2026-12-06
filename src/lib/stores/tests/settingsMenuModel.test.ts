import { describe, it, expect } from "vitest";
import {
  BACKUPS_CREATE_LABEL, BACKUPS_MANAGE_LABEL, CUSTOM_THEME_LABEL, MAX_MENU_THEMES,
  buildBackupsMenu, buildDisplayMenu, buildNotificationsMenu, lastBackupAt, relativeAgo, type ThemeLite,
} from "../app/settingsMenuModel";

const NOW = new Date(2026, 9, 25, 12, 0, 0).getTime();
const MIN = 60_000, H = 3_600_000, D = 86_400_000;

describe("relativeAgo", () => {
  it("relativeAgo", () => {
    // échelonne minutes, heures, jours puis date
    {
      expect(relativeAgo(NOW - 20_000, NOW)).toBe("à l'instant");
      expect(relativeAgo(NOW - 5 * MIN, NOW)).toBe("il y a 5 min");
      expect(relativeAgo(NOW - 3 * H - 10 * MIN, NOW)).toBe("il y a 3 h");
      expect(relativeAgo(NOW - 2 * D, NOW)).toBe("il y a 2 j");
      expect(relativeAgo(new Date(2026, 8, 3, 9, 0).getTime(), NOW)).toBe("le 03/09/2026");
    }
    // horloge en avance : « à l'instant »
    {
      expect(relativeAgo(NOW + 5 * MIN, NOW)).toBe("à l'instant");
    }
  });
});

describe("lastBackupAt", () => {
  it("lastBackupAt", () => {
    // prend la plus récente, toutes raisons confondues
    {
      expect(lastBackupAt([{ createdAt: 5 }, { createdAt: 90 }, { createdAt: 7 }])).toBe(90);
    }
    // aucune sauvegarde : null
    {
      expect(lastBackupAt([])).toBeNull();
    }
  });
});

describe("buildBackupsMenu", () => {
  it("buildBackupsMenu", () => {
    // liste lue : dernière sauvegarde et valeur à droite
    {
      const m = buildBackupsMenu("ready", [{ createdAt: NOW - 3 * H }, { createdAt: NOW - 2 * D }], NOW, false);
      expect(m.create).toEqual({ label: BACKUPS_CREATE_LABEL, disabled: false });
      expect(m.lastLine).toBe("Dernière sauvegarde : il y a 3 h");
      expect(m.value).toBe("il y a 3 h");
      expect(m.manageLabel).toBe(BACKUPS_MANAGE_LABEL);
    }
    // aucune sauvegarde
    {
      const m = buildBackupsMenu("ready", [], NOW, false);
      expect(m.lastLine).toBe("Aucune sauvegarde");
      expect(m.value).toBe("Aucune");
    }
    // lecture en cours ou impossible : pas de valeur
    {
      const loading = buildBackupsMenu("loading", [], NOW, false);
      expect(loading.lastLine).toBe("Dernière sauvegarde : lecture…");
      expect(loading.value).toBeUndefined();
      const error = buildBackupsMenu("error", [], NOW, false);
      expect(error.lastLine).toBe("Liste des sauvegardes illisible");
      expect(error.value).toBeUndefined();
    }
    // sauvegarde en cours : entrée inactive
    {
      expect(buildBackupsMenu("ready", [], NOW, true).create).toEqual({ label: "Sauvegarde en cours…", disabled: true });
    }
    // export et import : trois entrées actives au repos
    {
      const m = buildBackupsMenu("ready", [], NOW, false);
      expect(m.exportConfig).toEqual({ label: "Exporter la configuration…", disabled: false });
      expect(m.exportWithPaths).toEqual({ label: "Exporter avec les chemins locaux…", disabled: false });
      expect(m.importConfig).toEqual({ label: "Importer une configuration…", disabled: false });
    }
    // transfert en cours : export, import ET sauvegarde n'agissent plus
    {
      const m = buildBackupsMenu("ready", [], NOW, false, true);
      expect([m.create, m.exportConfig, m.exportWithPaths, m.importConfig].map((e) => e.disabled)).toEqual([true, true, true, true]);
    }
    // sauvegarde en cours : le transfert attend aussi
    {
      const m = buildBackupsMenu("ready", [], NOW, true);
      expect([m.exportConfig, m.exportWithPaths, m.importConfig].map((e) => e.disabled)).toEqual([true, true, true]);
    }
  });
});

describe("buildNotificationsMenu", () => {
  const base = {
    startRecapAuto: true, batchRunAuto: false, batchSummaryAuto: true, autoOpenInfos: false,
    nativeBatch: true, nativeFile: false, hevc: true, av1: false, row: "badge" as const,
  };

  it("buildNotificationsMenu", () => {
    // trois groupes (Application, Windows, Alertes codec), une case par réglage existant, dans l'ordre
    {
      const m = buildNotificationsMenu(base);
      expect(m.groups.map((g) => g.id)).toEqual(["notif-app", "notif-windows", "notif-codec"]);
      expect(m.groups.flatMap((g) => g.toggles.map((t) => [t.id, t.checked]))).toEqual([
        ["startRecap", true], ["batchRun", false], ["batchSummary", true], ["autoOpenInfos", false],
        ["nativeBatch", true], ["nativeFile", false],
        ["hevc", true], ["av1", false],
      ]);
      expect(m.manageLabel).toBe("Notifications…");
    }
    // valeur d'un groupe : nombre de réglages actifs
    {
      expect(buildNotificationsMenu(base).groups.map((g) => g.value)).toEqual(["2/4", "1/2", "1/2"]);
    }
    // alerte dans le tableau : radios exclusifs, choix courant en valeur
    {
      const m = buildNotificationsMenu(base);
      expect(m.row.radios.map((r) => [r.id, r.checked])).toEqual([["tint", false], ["badge", true], ["off", false]]);
      expect(m.row.value).toBe("Badge seul");
      expect(buildNotificationsMenu({ ...base, row: "off" }).row.radios.filter((r) => r.checked).map((r) => r.label)).toEqual(["Aucune"]);
    }
  });
});

describe("buildDisplayMenu", () => {
  const mk = (n: number, dark = true): ThemeLite => ({ id: `${dark ? "d" : "l"}${n}`, label: `${dark ? "Sombre" : "Clair"} ${n}`, dark, bg: `#0000${String(n).padStart(2, "0")}`, accent: `#1111${String(n).padStart(2, "0")}` });
  const dark = Array.from({ length: 3 }, (_, i) => mk(i));
  const light = [mk(0, false)];
  const cur = (t: ThemeLite) => ({ bg: t.bg.toUpperCase(), accent: t.accent, dark: t.dark });

  it("buildDisplayMenu", () => {
    // ne liste que les thèmes du mode courant et coche le thème actif (casse des couleurs ignorée)
    {
      const m = buildDisplayMenu({ themes: [...dark, ...light], current: cur(dark[1]), density: "normal" });
      expect(m.themes.map((t) => [t.id, t.checked])).toEqual([["d0", false], ["d1", true], ["d2", false]]);
      expect(m.value).toBe("Sombre 1");
      expect(m.moreLabel).toBeNull();
    }
    // couleurs modifiées à la main : « Personnalisé », aucune coche
    {
      const m = buildDisplayMenu({ themes: dark, current: { bg: "#abcdef", accent: "#fedcba", dark: true }, density: "normal" });
      expect(m.value).toBe(CUSTOM_THEME_LABEL);
      expect(m.themes.some((t) => t.checked)).toBe(false);
    }
    // liste plafonnée, thème actif toujours présent
    {
      const many = Array.from({ length: 12 }, (_, i) => mk(i));
      const m = buildDisplayMenu({ themes: many, current: cur(many[10]), density: "normal" });
      expect(m.themes).toHaveLength(MAX_MENU_THEMES);
      expect(m.themes.at(-1)).toMatchObject({ id: "d10", checked: true });
      expect(m.moreLabel).toBe("+ 4 autres dans Apparence…");
      expect(buildDisplayMenu({ themes: many.slice(0, 9), current: cur(many[0]), density: "normal" }).moreLabel).toBe("+ 1 autre dans Apparence…");
    }
    // densité : radio exclusif
    {
      const m = buildDisplayMenu({ themes: dark, current: cur(dark[0]), density: "comfortable" });
      expect(m.densities.map((d) => [d.id, d.checked])).toEqual([["compact", false], ["normal", false], ["comfortable", true]]);
      expect(m.manageLabel).toBe("Apparence…");
    }
    // taille, texte, lignes : radios cochés sur la valeur courante
    {
      const m = buildDisplayMenu({ themes: dark, current: cur(dark[0]), density: "normal", uiScale: 125, fontScale: "large", listLines: "one" });
      expect(m.uiScales.map((r) => r.label)).toEqual(["90 %", "100 %", "110 %", "125 %", "150 %"]);
      expect(m.uiScales.find((r) => r.checked)?.id).toBe("125");
      expect(m.fontScales.find((r) => r.checked)?.label).toBe("Grand");
      expect(m.listLines.find((r) => r.checked)?.label).toBe("Une ligne");
    }
    // valeurs par défaut quand le réglage n'est pas fourni
    {
      const m = buildDisplayMenu({ themes: dark, current: cur(dark[0]), density: "normal" });
      expect(m.uiScales.find((r) => r.checked)?.label).toBe("100 %");
      expect(m.radiusValue).toBe("Standard");
      expect(m.motionLevels.find((r) => r.checked)?.label).toBe("Complet");
      expect(m.systemAccent.checked).toBe(false);
    }
    // arrondi hors préréglage : aucune coche, valeur en px
    {
      const m = buildDisplayMenu({ themes: dark, current: cur(dark[0]), density: "normal", radius: 8 });
      expect(m.radii.some((r) => r.checked)).toBe(false);
      expect(m.radiusValue).toBe("8 px");
    }
    // animations « Aucun » : la vitesse est grisée
    {
      const m = buildDisplayMenu({ themes: dark, current: cur(dark[0]), density: "normal", motionLevel: "none", motionSpeed: "slow" });
      expect(m.motionSpeedDisabled).toBe(true);
      expect(m.motionSpeeds.find((r) => r.checked)?.label).toBe("Lente");
    }
  });
});
