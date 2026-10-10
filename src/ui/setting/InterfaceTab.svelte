<!-- InterfaceTab.svelte — Paramètres › Apparence.
     Thème et personnalisation avancée. (Navigation, animations et notifications ont leur propre onglet.) -->
<script lang="ts">
  import AppearanceSection from "./AppearanceSection.svelte";
  import ThemePicker from "./ThemePicker.svelte";
</script>

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Apparence</h2>
      <p class="section-desc">Thème, couleurs, polices et densité de l'interface.</p>
    </div>
  </header>

  <!-- Thème -->
  <div class="group">
    <h3 class="group-title">Thème</h3>
    <p class="group-desc">Cliquez sur un thème pour l'appliquer. Le menu « ⋯ » de chaque carte permet de le modifier, le dupliquer ou le supprimer.</p>
    <ThemePicker />
  </div>

  <!-- Personnalisation avancée -->
  <AppearanceSection />
</section>

<style>
  .content-section {
    padding: 28px 32px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .section-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 4px;
    padding-bottom: 20px;
    border-bottom: 1px solid var(--color-border);
  }
  .section-title {
    font-size: var(--fs-lg);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
    margin: 0 0 6px;
  }
  .section-desc {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    line-height: 1.6;
    max-width: 380px;
    margin: 0;
  }

  .group { display: flex; flex-direction: column; gap: 10px; }
  .group-title { margin: 0; font-size: var(--fs-md); font-weight: 600; color: var(--color-text); }
  .group-desc { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
</style>