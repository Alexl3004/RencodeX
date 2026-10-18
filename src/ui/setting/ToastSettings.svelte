<!-- ToastSettings.svelte — Paramètres › Notifications.
     Position, durée, largeur, plafond et options. (Animations d'entrée / sortie, vitesse et
     « Suivre Windows » : Paramètres › Animations.)
     Même mécanique que AppearanceSection : appearance.setToast() assainit, applique et persiste
     (export/import de config « Thème & apparence » inclus). À rendre sous <AppearanceSection />. -->
<script lang="ts">
  import { RotateCcw, Play, BellRing } from "@lucide/svelte";
  import { Button, SettingGroup, SettingRow, Segmented, Switch } from "$components/base";
  import { appearance } from "$lib/stores/appearance/appearance.svelte";
  import { toasts } from "$lib/stores/app/toasts.svelte";
  import {
    TOAST_POSITIONS,
    type ToastPosition,
    type ToastDuration, type ToastWidth, type ToastMax,
  } from "$lib/stores/appearance/toastPrefsModel";

  const prefs = $derived(appearance.toast);

  const POS_LABEL: Record<ToastPosition, string> = {
    "top-left": "Haut gauche", "top-center": "Haut centre", "top-right": "Haut droite",
    "bottom-left": "Bas gauche", "bottom-center": "Bas centre", "bottom-right": "Bas droite",
  };
  const DURATIONS: { id: ToastDuration; label: string; hint: string }[] = [
    { id: "short", label: "Courte", hint: "≈ 2,5 s" }, { id: "normal", label: "Normale", hint: "≈ 4 s" }, { id: "long", label: "Longue", hint: "≈ 7 s" },
  ];
  const WIDTHS: { id: ToastWidth; label: string; hint: string }[] = [
    { id: "compact", label: "Compacte", hint: "320 px" }, { id: "normal", label: "Standard", hint: "380 px" }, { id: "large", label: "Large", hint: "460 px" },
  ];
  const MAXES: { id: ToastMax; label: string }[] = [3, 5, 8].map((n) => ({ id: n as ToastMax, label: String(n) }));

  // Les doublons (même type + message) sont fusionnés par le store : un compteur garantit
  // un NOUVEAU toast à chaque clic, donc une animation d'entrée rejouée.
  let n = 0;
  function preview() {
    toasts.info(`Aperçu de la notification (n° ${++n})`, { title: "Notification", duration: 3500 });
  }
  function testAll() {
    const k = ++n;
    toasts.success(`Opération réussie (n° ${k})`);
    toasts.info(`Information (n° ${k})`, { title: "Titre" });
    toasts.warn(`Attention, espace disque faible (n° ${k})`);
    toasts.error(`Échec de l'encodage (n° ${k})`, {
      duration: 8000,
      action: { label: "Réessayer", emphasis: "primary", onClick: () => {} },
    });
  }
</script>

<div class="ts">
  <p class="ts-desc">Les animations des bulles (entrée, sortie, vitesse) se règlent dans Paramètres › Animations.</p>

  <SettingGroup title="Emplacement">
    <SettingRow
      title="Position"
      description="{POS_LABEL[prefs.position]}. En haut, les notifications s'affichent sous la barre de titre ; en bas, au-dessus du bandeau de progression."
    >
      <div class="pos-frame">
        <div class="pos-chrome" aria-hidden="true"><i></i><i></i><i></i></div>
        <div class="pos-screen" role="radiogroup" aria-label="Position des notifications">
          {#each TOAST_POSITIONS as p}
            <button type="button" role="radio" aria-checked={prefs.position === p} aria-label={POS_LABEL[p]} title={POS_LABEL[p]}
              class="pos-cell pos-cell--{p}" class:pos-cell--on={prefs.position === p}
              onclick={() => appearance.setToast({ position: p })}>
              <span class="pos-bar"></span>
            </button>
          {/each}
        </div>
      </div>
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Affichage">
    <SettingRow
      title="Durée d'affichage"
      description="Les erreurs et les notifications avec une action à confirmer (mise à jour) restent affichées jusqu'à fermeture."
    >
      <Segmented label="Durée d'affichage" options={DURATIONS} value={prefs.duration} onchange={(id) => appearance.setToast({ duration: id })} />
    </SettingRow>
    <SettingRow title="Largeur">
      <Segmented label="Largeur" options={WIDTHS} value={prefs.width} onchange={(id) => appearance.setToast({ width: id })} />
    </SettingRow>
    <SettingRow
      title="Notifications visibles en même temps"
      description="Au-delà, la plus ancienne notification temporaire est retirée (jamais une erreur persistante tant qu'une autre peut l'être)."
    >
      <Segmented label="Nombre maximum de notifications" options={MAXES} value={prefs.max} onchange={(id) => appearance.setToast({ max: id })} />
    </SettingRow>
  </SettingGroup>

  <SettingGroup title="Options">
    <SettingRow title="Afficher la barre de compte à rebours">
      <Switch checked={prefs.showProgress} label="Afficher la barre de compte à rebours" onchange={(v) => appearance.setToast({ showProgress: v })} />
    </SettingRow>
    <SettingRow title="Suspendre le compte à rebours au survol de la souris">
      <Switch checked={prefs.pauseOnHover} label="Suspendre le compte à rebours au survol de la souris" onchange={(v) => appearance.setToast({ pauseOnHover: v })} />
    </SettingRow>
    <SettingRow title="Filet coloré indiquant le type (succès, erreur…)">
      <Switch checked={prefs.accentBar} label="Filet coloré indiquant le type" onchange={(v) => appearance.setToast({ accentBar: v })} />
    </SettingRow>
  </SettingGroup>

  <div class="ts-actions">
    <Button variant="primary" onclick={preview}><Play size={12} /> Aperçu</Button>
    <Button onclick={testAll}><BellRing size={12} /> Tester les 4 types</Button>
    <Button variant="ghost" class="ts-end" onclick={() => appearance.resetToast()}><RotateCcw size={12} /> Réinitialiser</Button>
  </div>
</div>

<style>
  .ts { display: flex; flex-direction: column; gap: 24px; }
  .ts-desc { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }

  /* Mini-fenêtre : 3 colonnes × 2 lignes, la barre figure la notification. */
  .pos-frame { width: 240px; overflow: hidden; background: var(--color-field); border: 1px solid var(--color-border2); border-radius: var(--r-ctl); }
  .pos-chrome { display: flex; gap: 4px; padding: 6px 8px; border-bottom: 1px solid var(--color-border); background: var(--color-panel); }
  .pos-chrome i { width: 6px; height: 6px; border-radius: 50%; background: var(--color-muted); }
  .pos-screen { display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: repeat(2, 1fr); height: 108px; padding: 6px; gap: 4px; }
  .pos-cell {
    display: flex; padding: 4px; background: transparent; border: 1px dashed var(--color-border2);
    border-radius: var(--r-ctl); cursor: pointer;
    transition: border-color calc(0.1s * var(--motion-scale, 1)), background calc(0.1s * var(--motion-scale, 1));
  }
  .pos-cell:hover { border-color: var(--color-subtext2); }
  .pos-cell--on, .pos-cell--on:hover { border-style: solid; border-color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 10%, transparent); }
  .pos-bar { width: 72%; height: 9px; border-radius: 2px; background: var(--color-muted); }
  .pos-cell--on .pos-bar { background: var(--color-accent); }
  .pos-cell--top-left, .pos-cell--top-center, .pos-cell--top-right { align-items: flex-start; }
  .pos-cell--bottom-left, .pos-cell--bottom-center, .pos-cell--bottom-right { align-items: flex-end; }
  .pos-cell--top-left, .pos-cell--bottom-left { justify-content: flex-start; }
  .pos-cell--top-center, .pos-cell--bottom-center { justify-content: center; }
  .pos-cell--top-right, .pos-cell--bottom-right { justify-content: flex-end; }

  .ts-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  /* Classe passée à un composant : styles scopés non appliqués → :global. */
  .ts-actions :global(.ts-end) { margin-left: auto; }
</style>
