<!-- BatchFlowTab.svelte — Encodage › Déroulement du lot : ce que l'application affiche avant, pendant et après un lot
     (revue avant le lot, synthèse de fin de lot, rapport de fin de fichier). Ces réglages vivaient dans
     Paramètres › Notifications, alors que ce ne sont pas des notifications : mêmes stores, mêmes setters. -->
<script lang="ts">
  import { Select, SettingGrid, SettingGroup, SettingPage, SettingRow, SettingStats, Switch } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { endAction } from "#lib/stores/encoding/endAction.svelte";
  import { endActionOptions, type EndActionId } from "#lib/stores/encoding/endActionModel";

  /* Maquette L4-06 : « À la fin du lot » — même store et même setter que « Et maintenant » du lot en cours (RunReview). */
  const endOptions = $derived(endActionOptions(endAction.hibernateAvailable).map((o) => ({ value: o.id, label: o.label })));
  // Direction B : chiffres clés en tête de page.
  const onOff = (v: boolean, on = "Activée", off = "Désactivée") => (v ? on : off);
  const stats = $derived.by((): StatItem[] => {
    const end = endOptions.find((o) => o.value === endAction.action)?.label ?? "Rien";
    return [
      { label: "Revue avant le lot", value: onOff(encoder.startRecapAuto), detail: encoder.startRecapAuto ? "Avant chaque lancement" : "Le lot démarre directement", tone: encoder.startRecapAuto ? "ok" : "off" },
      { label: "Lot en cours", value: onOff(encoder.batchRunAuto, "Automatique", "Sur demande"), detail: encoder.batchRunAuto ? "À la place de la file" : "Depuis la barre du bas", tone: encoder.batchRunAuto ? "ok" : "off" },
      { label: "Synthèse de fin", value: onOff(encoder.batchSummaryAuto, "Automatique", "Sur demande"), detail: "Lots de plusieurs fichiers", tone: encoder.batchSummaryAuto ? "ok" : "off" },
      { label: "Rapport de fichier", value: onOff(inspector.autoOpenInfos, "Automatique", "Sur demande"), detail: "Onglet Infos de l'inspecteur", tone: inspector.autoOpenInfos ? "ok" : "off" },
      { label: "À la fin du lot", value: end, detail: endAction.action === "none" ? "Le PC reste allumé" : "Compte à rebours de 60 s", tone: endAction.action === "none" ? "off" : "warn" },
    ];
  });
  function setEnd(v: EndActionId) {
    endAction.set(v).catch((e) => notice.show(`Action de fin de lot non programmée : ${e}`));
  }
</script>

<SettingPage title="Déroulement du lot" nav heading description="Ce qui s'affiche avant, pendant et après un lot, et ce que fait le PC à la fin.">
  <SettingStats items={stats} label="Déroulement du lot" />
  <SettingGrid>
    <SettingGroup boxed title="Avant et après l'encodage">
      <SettingRow
        title="Revue avant le lot"
        description="La file laisse place à la revue du lot : estimation, contrôles, réglages, notifications et sort des sources, fichier par fichier. Désactivé : le lot démarre directement."
      >
        <Switch
          checked={encoder.startRecapAuto}
          label="Afficher le récapitulatif au lancement d'un lot"
          onchange={(v) => encoder.setStartRecapAuto(v)}
        />
      </SettingRow>
      <SettingRow
        title="Lot en cours au lancement"
        description="La file laisse place au lot en cours : fichier en cours, bilan en direct et tableau du lot. Désactivé : la file reste affichée, le lot s'ouvre depuis la barre du bas."
      >
        <Switch
          checked={encoder.batchRunAuto}
          label="Afficher le lot en cours au lancement d'un lot"
          onchange={(v) => encoder.setBatchRunAuto(v)}
        />
      </SettingRow>
      <SettingRow
        title="Synthèse à la fin d'un lot"
        description="S'ouvre seule pour les lots de plusieurs fichiers, hors annulation (sinon : bouton « Synthèse » du bandeau)."
      >
        <Switch
          checked={encoder.batchSummaryAuto}
          label="Ouvrir automatiquement la synthèse à la fin d'un lot"
          onchange={(v) => encoder.setBatchSummaryAuto(v)}
        />
      </SettingRow>
      <SettingRow
        title="Rapport à la fin d'un fichier"
        description="Ramène l'inspecteur sur « Résumé » (taille obtenue, actions) dès que le fichier inspecté se termine, s'il est le seul inspecté et que l'inspecteur est sur « Pistes »."
      >
        <Switch
          checked={inspector.autoOpenInfos}
          label="Ouvrir le rapport quand le fichier inspecté se termine"
          onchange={(v) => inspector.setAutoOpenInfos(v)}
        />
      </SettingRow>
    </SettingGroup>
    <SettingGroup boxed title="À la fin du lot">
      <SettingRow
        title="Action à la fin du lot"
        description="Un compte à rebours de 60 s permet d'annuler. Vaut pour le lot en cours ou le prochain, puis revient à « Rien »."
      >
        <Select size="md" class="w-50" options={endOptions} value={endAction.action} onchange={setEnd} aria-label="Action à la fin du lot" />
      </SettingRow>
    </SettingGroup>
  </SettingGrid>
</SettingPage>
