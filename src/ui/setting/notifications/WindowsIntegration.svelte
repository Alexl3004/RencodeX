<!-- WindowsIntegration.svelte — Paramètres › Notifications et Windows › Windows : notifications du système (envoyées par le
     backend, qui relit ces réglages sur disque) et entrées du clic droit de l'Explorateur. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { Switch } from "#components/base";
  import ServiceFoot from "#components/setting/service/ServiceFoot.svelte";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { explorerMenu } from "#lib/stores/app/explorerMenu.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";

  onMount(() => void explorerMenu.load());
</script>

<ServiceGrid>
  <ServicePanel title="Notifications Windows" note="Visibles même quand la fenêtre est réduite">
    <ServiceRow label="À la fin d'un lot" detail="Fichiers, réduction, espace économisé et durée, même si la file est annulée. Un lot d'un seul fichier n'envoie que la notification du fichier." wrap>
      <Switch checked={encoder.nativeNotifyBatch} label="Notification Windows à la fin d'un lot" onchange={(v) => encoder.setNativeNotifyBatch(v)} />
    </ServiceRow>
    <ServiceRow label="Pour chaque fichier" detail="Terminé, en échec, ignoré ou annulé. À désactiver pour les gros lots." wrap>
      <Switch checked={encoder.nativeNotifyFile} label="Notification Windows pour chaque fichier" onchange={(v) => encoder.setNativeNotifyFile(v)} />
    </ServiceRow>
    <div class="screen" aria-hidden="true">
      {#if encoder.nativeNotifyBatch}<div class="toast"><b>Lot terminé</b><span>12 fichiers, 38 % plus légers</span><span>21,4 Go économisés en 1 h 12</span></div>
      {:else if encoder.nativeNotifyFile}<div class="toast"><b>Fichier terminé</b><span>Mon film (2024).mkv</span><span>38 % plus léger</span></div>
      {:else}<p class="none">Windows n'affichera rien.</p>{/if}
    </div>
  </ServicePanel>

  <ServicePanel title="Explorateur de fichiers">
    <ServiceRow label="Clic droit de l'Explorateur" wrap detail="« Ouvrir avec RenCodeX » sur une vidéo, « Ajouter à RenCodeX » sur un dossier">
      <Switch checked={explorerMenu.enabled} disabled={explorerMenu.busy} label="Ajouter RenCodeX au clic droit de l'Explorateur" onchange={(v) => void explorerMenu.set(v)} />
    </ServiceRow>
    <ServiceFoot note="Sous Windows 11, dans « Afficher plus d'options »." />
  </ServicePanel>
</ServiceGrid>

<style>
  .screen { position: relative; flex: 1 0 calc(var(--ctl-h-lg) * 3); overflow: hidden; margin-top: var(--sp-4); background: var(--color-layer-0); border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .toast { position: absolute; right: var(--sp-5); bottom: var(--sp-5); display: grid; gap: var(--sp-1); box-sizing: border-box; width: 60%; padding: var(--sp-4) var(--sp-5); background: var(--color-layer-3); border: 1px solid var(--color-border2); border-radius: var(--r-card); font-size: var(--fs-xs); color: var(--color-subtext); }
  .toast b { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .none { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; font-size: var(--fs-sm); color: var(--color-subtext); }
</style>
