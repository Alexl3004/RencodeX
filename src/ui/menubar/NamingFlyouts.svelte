<!--
  NamingFlyouts.svelte — contenu des sous-menus « Nommage » de la barre de menus (MenuBar) : Nom de sortie ▸ (modèles, mise
  en forme, team), Langues ▸, Banc d'essai ▸. `level` choisit le niveau rendu. Présentation seulement : l'état vit dans NamingMenus.
-->
<script lang="ts">
  import { MenuItem, MenuSeparator } from "#components/base";
  import { checkedLabel } from "#lib/stores/app/radioMenuModel";
  import type { WindowId } from "#lib/stores/app/windowsModel";
  import type { NamingMenus } from "./namingMenus.svelte";
  import SubEntry from "./SubEntry.svelte";

  let { level, sub, sub2, onsub2, pick, hintOf, N }: {
    /** 1 = sous-menu latéral, 2 = sous-sous-menu. */
    level: 1 | 2;
    /** Sous-menu et sous-sous-menu ouverts (état tenu par MenuBar). */
    sub: string | null;
    sub2: string | null;
    onsub2: (id: string) => void;
    /** Ouvre une section (et un ancrage), en fermant le menu. */
    pick: (id: WindowId, anchor?: string) => void;
    /** Raccourci affiché pour une section. */
    hintOf: (id: WindowId) => string | undefined;
    N: NamingMenus;
  } = $props();
</script>

{#if level === 1}
        {#if sub === "naming-langtags"}
          {#each N.langTagsMenu.toggles as t (t.id)}
            <MenuItem checked={t.checked} checkbox title={t.label} onclick={() => N.toggleLangTagRule(t.id)}>
              <span class="preset-label">{t.label}</span>
            </MenuItem>
          {/each}
          {#if N.langTagsMenu.emptyLine}<MenuItem readonly reserve="check"><span class="preset-label">{N.langTagsMenu.emptyLine}</span></MenuItem>{/if}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("renaming-langtags")} onclick={() => pick("renaming-langtags")}>
            <span class="preset-label">{N.langTagsMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "naming-template"}
          <MenuItem readonly reserve="check"><span class="preset-label">{N.templateMenu.presetsHeading}</span></MenuItem>
          {#each N.templateMenu.presets as r (r.id)}
            <MenuItem checked={r.checked} onclick={() => { if (!r.checked) N.pickTemplatePreset(r.id); }}><span class="preset-label">{r.label}</span></MenuItem>
          {/each}
          <!-- Mise en forme et team : en second niveau du même sous-menu (une seule entrée vers la page « Nom de sortie »). -->
          <MenuSeparator />
          <MenuItem readonly reserve="check"><span class="preset-label">Mise en forme</span></MenuItem>
          {#each N.formatMenu.groups as g (g.id)}
            <SubEntry id={`format-${g.id}`} label={g.heading} value={checkedLabel(g.radios)} {sub2} {onsub2} />
          {/each}
          <SubEntry id={"naming-team"} label={"Team"} value={N.teamMenu.value} {sub2} {onsub2} />
          <MenuSeparator />
          <MenuItem reserve="check" onclick={() => void N.copyTemplates()}><span class="preset-label">{N.templateMenu.copyLabel}</span></MenuItem>
          <MenuItem reserve="check" hint={hintOf("renaming-template")} onclick={() => pick("renaming-template")}>
            <span class="preset-label">{N.templateMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "naming-preview"}
          <MenuItem aria-disabled={N.previewMenu.copy.disabled} reserve="check" onclick={() => void N.copyGeneratedNames()}>
            <span class="preset-label">{N.previewMenu.copy.label}</span>
          </MenuItem>
          {#if N.previewMenu.nameLine}<MenuItem readonly reserve="check"><span class="preset-label">{N.previewMenu.nameLine}</span></MenuItem>{/if}
          <MenuItem aria-disabled={N.previewMenu.regenerate.disabled} reserve="check" onclick={N.regenerateNames}>
            <span class="preset-label">{N.previewMenu.regenerate.label}</span>
          </MenuItem>
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("renaming-preview")} onclick={() => pick("renaming-preview")}>
            <span class="preset-label">{N.previewMenu.manageLabel}</span>
          </MenuItem>
        {/if}
{:else}
        {#if sub === "naming-template"}
          {#each N.formatMenu.groups as g (g.id)}
            {#if sub2 === `format-${g.id}`}
              {#each g.radios as r (r.id)}
                <MenuItem checked={r.checked} onclick={() => N.pickFormat(g.id, r.id)}><span class="preset-label">{r.label}</span></MenuItem>
              {/each}
            {/if}
          {/each}
          {#if sub2 === "naming-team"}
            <MenuItem checked={N.teamMenu.none.checked} onclick={() => N.pickTeam(N.teamMenu.none.id)}><span class="preset-label">{N.teamMenu.none.label}</span></MenuItem>
            {#if N.teamMenu.recentHeading}
              <MenuItem readonly reserve="check"><span class="preset-label">{N.teamMenu.recentHeading}</span></MenuItem>
              {#each N.teamMenu.teams as t (t.id)}
                <MenuItem checked={t.checked} onclick={() => N.pickTeam(t.id)}><span class="preset-label">{t.label}</span></MenuItem>
              {/each}
            {/if}
            <MenuSeparator />
            <MenuItem reserve="check" onclick={() => pick("renaming-template", "Team")}>
              <span class="preset-label">{N.teamMenu.manageLabel}</span>
            </MenuItem>
          {/if}
        {/if}
{/if}
