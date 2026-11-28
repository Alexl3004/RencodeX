<!-- AppearanceTab.svelte — Paramètres › Apparence (ex-Interface + ex-Animations). Direction Studio : UNE page qui
     défile, sans onglets internes (l'espace Paramètres a déjà sa navigation à gauche).
     Ordre des groupes : du plus visible au plus fin, puis le moins fréquent.
       Thème → Taille & densité → Navigation → Couleurs d'état → Animations → Réinitialisation.
     Le thème (palette, mode) donne l'identité ; la taille et la densité règlent la lisibilité ; la navigation et
     les couleurs d'état affinent la mise en page et les signaux ; les animations (niveau global visible, détail
     replié) viennent en dernier car on y revient rarement ; la remise à zéro clôt la page.
     Les titres de groupe et de ligne servent d'ancres à la recherche (settingsIndex.ts). -->
<script lang="ts">
  import { RotateCcw } from "@lucide/svelte";
  import { Button, Segmented, SettingGrid, SettingGroup, SettingPage, SettingRow, SettingStats } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
  import { THEME_MODES, theme } from "#lib/stores/appearance/theme.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import ThemePicker from "./ThemePicker.svelte";
  import AppearanceSizeGroup from "./AppearanceSizeGroup.svelte";
  import AppearanceStatusGroup from "./AppearanceStatusGroup.svelte";
  import AppearanceMotionGroup from "./AppearanceMotionGroup.svelte";
  import AppearanceQueueGroup from "./AppearanceQueueGroup.svelte";
  import ResetPanel from "./ResetPanel.svelte";

  let {
    confirmReset,
    resetting = false,
    onReset,
    onResetPartDone,
  }: {
    confirmReset: boolean;
    /** Remise à zéro totale en cours (redémarrage imminent). */
    resetting?: boolean;
    onReset: () => void;
    /** Une ou plusieurs parties viennent d'être remises à zéro : recharger l'écran. */
    onResetPartDone?: () => void;
  } = $props();

  // Direction B : chiffres clés en tête de page.
  const MOTION: Record<string, string> = { full: "Complètes", reduced: "Réduites", none: "Aucune" };
  const DENSITY: Record<string, string> = { compact: "Compacte", normal: "Normale", comfortable: "Confortable" };
  const stats = $derived.by((): StatItem[] => {
    const t = appearance.allThemes.find((x) =>
      theme.backgroundColor.toLowerCase() === x.bg && theme.accent.toLowerCase() === x.accent && theme.dark === x.dark);
    const mode = THEME_MODES.find((m) => m.id === theme.mode)?.label ?? theme.mode;
    const lvl = appearance.motion.level;
    return [
      { label: "Mode", value: mode, detail: theme.mode === "system" ? `Suit Windows : ${theme.lightActive ? "clair" : "sombre"}` : "Choisi à la main", tone: "ok" },
      { label: "Thème", value: t?.label ?? "Personnalisé", detail: t ? `Version ${theme.lightActive ? "claire" : "sombre"}` : "Non enregistré", tone: t ? "ok" : "warn" },
      { label: "Taille de l'interface", value: `${appearance.uiScale} %`, detail: `Densité ${(DENSITY[appearance.density] ?? appearance.density).toLowerCase()}`, tone: "ok" },
      { label: "Animations", value: MOTION[lvl] ?? lvl, detail: lvl === "full" ? "Toutes les transitions" : lvl === "reduced" ? "Transitions courtes" : "Aucune transition", tone: lvl === "none" ? "off" : "ok" },
    ];
  });
</script>

{#snippet tabMode()}
  <SettingGroup boxed title="Mode">
    <SettingRow title="Mode d'affichage" description="Sombre, clair, ou celui de Windows. Chaque thème a sa version claire.">
      <Segmented label="Mode d'affichage" options={THEME_MODES} value={theme.mode} onchange={(m) => theme.setMode(m)} />
    </SettingRow>
  </SettingGroup>
{/snippet}

{#snippet tabTheme()}
  <SettingGroup
    boxed
    wide
    title="Thème"
    description="Cliquez sur un thème pour l'appliquer. Le menu « ⋯ » de chaque carte permet de le modifier, le dupliquer ou le supprimer."
    padded
  >
    <ThemePicker />
  </SettingGroup>
{/snippet}

{#snippet tabInterface()}
  <AppearanceSizeGroup />
{/snippet}

{#snippet tabMotion()}
  <AppearanceMotionGroup />
{/snippet}

{#snippet tabReset()}
  <!-- Remise à zéro : par parties, ou totale (redémarre l'application) -->
  <SettingGroup boxed wide title="Réinitialisation" tone="danger">
    <SettingRow title="Réinitialiser l'apparence" description="Taille, densité, arrondi, polices, couleurs d'état…">
      <Button variant="secondary" onclick={() => appearance.reset()}>
        <RotateCcw class="ico" /> Réinitialiser
      </Button>
    </SettingRow>

    <ResetPanel onDone={onResetPartDone} />

    <SettingRow
      title="Tout réinitialiser"
      description="Remet toute l'application à zéro (réglages, presets, raccourcis, apparence, Discord y compris le token, listes de nommage, chemins) puis la redémarre. L'historique et les statistiques sont conservés."
    >
      <Button
        variant={confirmReset ? "danger" : "default"}
        onclick={onReset}
        disabled={encoder.encoding || encoder.extractingSubs || resetting}
        aria-label={confirmReset
          ? "Confirmer la remise à zéro complète"
          : "Remettre toute l'application à zéro"}
      >
        <RotateCcw class="ico shrink-0" />
        {#if resetting}
          Remise à zéro…
        {:else if confirmReset}
          Confirmer : tout remettre à zéro et redémarrer ?
        {:else}
          Tout réinitialiser
        {/if}
      </Button>
    </SettingRow>
  </SettingGroup>
{/snippet}

<!-- Page à navigation : une section à la fois (thème · taille et densité · couleurs d'état · animations · remise à zéro). -->
<SettingPage
  heading
  description="Le mode, le thème, la taille de l'interface et les animations."
  title="Apparence"
  nav
>
  <SettingStats items={stats} label="Apparence" />
  <!-- Direction B : Mode | Couleurs d'état (deux cartes courtes), Thème (pleine largeur), Taille & densité | Animations,
       Réinitialisation (pleine largeur). L'ordre du balisage fixe aussi celui du sommaire. -->
  <SettingGrid>
    {@render tabMode()}
    <AppearanceStatusGroup />
    {@render tabTheme()}
    {@render tabInterface()}
    {@render tabMotion()}
    <AppearanceQueueGroup />
    {@render tabReset()}
  </SettingGrid>
</SettingPage>
