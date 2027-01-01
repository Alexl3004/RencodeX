<!-- AppearanceTab.svelte — Paramètres › Apparence : thème et mode en tête, puis quatre onglets.
       Thème (couleurs, mode, bibliothèque de thèmes) · Taille et textes · File d'attente (contenu et aperçu) · Réinitialisation.
     Les animations ont leur propre page : Paramètres › Animations (MotionTab.svelte).
     Les libellés servent d'ancres à la recherche (settingsIndex.ts, settingCells.ts). -->
<script lang="ts">
  import { untrack } from "svelte";
  import { Contrast } from "@lucide/svelte";
  import { theme } from "#lib/stores/appearance/theme.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { APPEARANCE_TABS, type AppearanceTabId } from "#lib/ui/windowTabs";
  import { appearanceTab } from "#lib/ui/settingCells";
  import ServiceHeader from "./service/ServiceHeader.svelte";
  import ServicePage from "./service/ServicePage.svelte";
  import ThemePicker from "./ThemePicker.svelte";
  import AppearanceSizeGroup from "./AppearanceSizeGroup.svelte";
  import AppearanceQueueGroup from "./AppearanceQueueGroup.svelte";
  import ResetPanel from "./ResetPanel.svelte";

  let { confirmReset, resetting = false, onReset, onResetPartDone }: {
    confirmReset: boolean;
    /** Remise à zéro totale en cours (redémarrage imminent). */
    resetting?: boolean;
    onReset: () => void;
    /** Une ou plusieurs parties viennent d'être remises à zéro : recharger l'écran. */
    onResetPartDone?: () => void;
  } = $props();

  let tab = $state<AppearanceTabId>("theme");
  // Réglage choisi dans la palette, la recherche ou un menu : ouvre l'onglet qui le contient.
  $effect(() => {
    const p = windows.pendingAnchor;
    const wanted = p?.id === "settings-appearance" ? appearanceTab(p.anchor) : null;
    if (wanted) untrack(() => (tab = wanted));
  });

  const DENSITY: Record<string, string> = { compact: "compacte", normal: "normale", comfortable: "confortable" };
  const active = $derived(appearance.allThemes.find((x) =>
    theme.backgroundColor.toLowerCase() === x.bg && theme.accent.toLowerCase() === x.accent && theme.dark === x.dark));
  const mode = $derived(`mode ${theme.lightActive ? "clair" : "sombre"}${theme.mode === "system" ? " (Windows)" : ""}`);
</script>

<ServicePage label="Apparence" tabs={APPEARANCE_TABS} {tab} ontab={(t) => (tab = t)} idPrefix="ap">
  {#snippet header()}
    <ServiceHeader title="{active?.label ?? 'Couleurs personnalisées'}, {mode}" color="var(--color-{active ? 'success' : 'warning'})"
      detail="Interface à {appearance.uiScale} %, densité {DENSITY[appearance.density] ?? appearance.density}{active ? '' : ', couleurs non enregistrées'}">
      {#snippet mark()}<Contrast class="ico" />{/snippet}
    </ServiceHeader>
  {/snippet}
  {#if tab === "theme"}<ThemePicker />
  {:else if tab === "size"}<AppearanceSizeGroup />
  {:else if tab === "queue"}<AppearanceQueueGroup />
  {:else}<ResetPanel {confirmReset} {resetting} {onReset} onDone={onResetPartDone} />{/if}
</ServicePage>
