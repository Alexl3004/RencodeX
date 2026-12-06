// namingMenus.svelte.ts — état et actions des sous-menus Nommage ▸ Modèle, Format, Team, Tags de langue, Aperçu de la barre de menus
// (MenuBar.svelte). Le contenu des sous-menus vient de modèles purs (*MenuModel.ts) ; ici, leur lecture en direct et les
// actions des entrées. Instancié une fois par la barre de menus ; `ctx.close` referme le menu.

import { encoder } from "#lib/stores/encoder.svelte";
import { inspector } from "#lib/stores/app/inspector.store.svelte";
import { filesStore } from "#lib/stores/files/files.store.svelte";
import { isNameLocked } from "#lib/stores/files/outputName";
import { detectMediaKind, isAnimeFile } from "#lib/stores/naming";
import type { AppFile, CodecFormat, MediaKind, ProviderCase, ResolutionCase, SeasonEpisodeFormat, TagSeparator, TitleCaseMode, YearFormat } from "#lib/stores/types";
import { recentTeams } from "#lib/stores/app/recentTeams.svelte";
import { CUSTOM_TEMPLATE_ID, TEMPLATE_PRESETS, buildFormatMenu, buildLangTagsMenu, buildPreviewMenu, buildTeamMenu, buildTemplateMenu, matchTemplatePreset, namesToClipboard, templatesToClipboard, type FormatGroupId } from "#lib/stores/app/namingMenuModel";
import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
import { cloneMapping } from "#lib/stores/files/langTags";
import type { MenuBarCtx } from "./menuBarCtx";

export class NamingMenus {
  constructor(private readonly ctx: MenuBarCtx) {}

  /** Fichiers ciblés par l'inspecteur (sélection ∪ fichier focalisé), dans l'ordre de la file. */
  targetFiles = $derived.by((): AppFile[] => {
    const byPath = new Map(filesStore.files.map((f) => [f.path, f]));
    return inspector.targets.map((p) => byPath.get(p)).filter((f): f is AppFile => !!f);
  });

  /** Type de contenu du fichier ciblé (un seul) : détermine le gabarit actif ; `null` = tous les gabarits sont listés. */
  activeKind = $derived.by((): MediaKind | null => {
    if (this.targetFiles.length !== 1) return null;
    const f = this.targetFiles[0];
    return f.content_kind_override ?? detectMediaKind(f.cleaned, isAnimeFile(f));
  });
  // Nommage › Tags de langue ▸ : activer / désactiver une règle sans ouvrir l'éditeur (même écriture que la fenêtre).
  langTagsMenu = $derived(buildLangTagsMenu(prefs.langTagMapping.rules));
  toggleLangTagRule = (id: string) => {
    const m = cloneMapping(prefs.langTagMapping);
    const rule = m.rules.find((r) => r.id === id);
    if (!rule) return;
    rule.enabled = !rule.enabled;
    prefs.setLangTagMapping(m);
  };

  /** Gabarits personnalisés mis de côté quand on choisit un modèle prêt (session) : « Personnalisé » les rétablit. */
  savedCustomTemplates = $state<Record<MediaKind, string> | null>(null);
  templateMenu = $derived(
    buildTemplateMenu({ templates: encoder.namingTemplates, activeKind: this.activeKind, savedCustom: this.savedCustomTemplates }),
  );
  formatMenu = $derived(
    buildFormatMenu({
      titleCase: encoder.titleCase, seasonEpisodeFormat: encoder.seasonEpisodeFormat, resolutionCase: encoder.resolutionCase,
      codecFormat: encoder.codecFormat, providerCase: encoder.providerCase, tagSeparator: encoder.tagSeparator, yearFormat: encoder.yearFormat,
    }),
  );

  /** « Modèle › Modèles prêts » : applique les trois gabarits (le menu reste ouvert). */
  pickTemplatePreset = (id: string) => {
    const current = { ...encoder.namingTemplates };
    const target = id === CUSTOM_TEMPLATE_ID ? this.savedCustomTemplates : TEMPLATE_PRESETS.find((p) => p.id === id)?.templates;
    if (!target) return;
    // Quitter un gabarit personnalisé : on le garde de côté pour pouvoir y revenir (« Personnalisé »).
    if (matchTemplatePreset(current) === null) this.savedCustomTemplates = current;
    for (const kind of ["movie", "series", "anime"] as const) {
      if (current[kind] !== target[kind]) encoder.setNamingTemplate(kind, target[kind]);
    }
  };

  /** « Copier le gabarit » : celui du type du fichier sélectionné, sinon les trois. Ferme le menu. */
  copyTemplates = async () => {
    const text = templatesToClipboard(encoder.namingTemplates, this.activeKind);
    this.ctx.close(true);
    try {
      await navigator.clipboard.writeText(text);
      encoder.log("Gabarit copié dans le presse-papiers.", "info");
    } catch (e) {
      encoder.log(`Copie impossible : ${e}`, "error");
    }
  };
  teamMenu = $derived(buildTeamMenu(encoder.team, recentTeams.list));
  previewMenu = $derived(
    buildPreviewMenu({
      targetNames: this.targetFiles.map((f) => f.output_name + f.output_ext),
      regenerableCount: filesStore.files.filter((f) => !!f.cleaned && !isNameLocked(f)).length,
    }),
  );

  /** Radio de « Format ▸ » : applique la valeur (le menu reste ouvert) ; ignoré si elle est déjà active. */
  pickFormat = (group: FormatGroupId, id: string) => {
    if (this.formatMenu.groups.find((g) => g.id === group)?.radios.find((r) => r.id === id)?.checked) return;
    if (group === "title") encoder.setTitleCase(id as TitleCaseMode);
    else if (group === "se") encoder.setSeasonEpisodeFormat(id as SeasonEpisodeFormat);
    else if (group === "codec") encoder.setCodecFormat(id as CodecFormat);
    else if (group === "provider") encoder.setProviderCase(id as ProviderCase);
    else if (group === "resolution") encoder.setResolutionCase(id as ResolutionCase);
    else if (group === "separator") encoder.setTagSeparator(id as TagSeparator);
    else encoder.setYearFormat(id as YearFormat);
  };

  /** « Team ▸ » : choisit une team ('' = aucune) ; la team quittée reste proposée dans les dernières utilisées. */
  pickTeam = (name: string) => {
    if (name === encoder.team) return;
    recentTeams.remember(encoder.team);
    encoder.setTeam(name);
    recentTeams.remember(name);
  };

  /** « Copier le nom généré » : nom(s) complet(s) (extension comprise) du ou des fichiers ciblés, un par ligne. Ferme le menu. */
  copyGeneratedNames = async () => {
    if (this.previewMenu.copy.disabled) return;
    const names = this.targetFiles.map((f) => f.output_name + f.output_ext);
    this.ctx.close(true);
    try {
      await navigator.clipboard.writeText(namesToClipboard(names));
      encoder.log(names.length > 1 ? `${names.length} noms générés copiés.` : `Nom généré copié : ${names[0]}`, "info");
    } catch (e) {
      encoder.log(`Copie impossible : ${e}`, "error");
    }
  };

  /** « Régénérer les noms » : recalcule le nom de sortie des fichiers non verrouillés d'après le modèle courant (écrase les renommages manuels). */
  regenerateNames = () => {
    if (this.previewMenu.regenerate.disabled) return;
    filesStore.refreshOutputNames({ force: true });   // action explicite : écrase aussi les noms édités
    encoder.log("Noms de sortie régénérés d'après le modèle courant.", "info");
    this.ctx.close(true);
  };
}
