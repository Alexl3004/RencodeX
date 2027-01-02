<!-- SettingsOpenSubtitlesWindow.svelte — Paramètres › OpenSubtitles : état et interrupteur en tête, puis une page de deux panneaux.
     Pied toujours affiché : état de l'enregistrement, « Annuler » et « Enregistrer ». Garde de fermeture : modifications non enregistrées → confirmation. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { ask } from "@tauri-apps/plugin-dialog";
  import { Captions } from "@lucide/svelte";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import ServiceSave from "#components/setting/service/ServiceSave.svelte";
  import { OS_FIELD_IDS, quotaLine } from "#lib/stores/prefs/opensubtitlesModel";
  import OpenSubtitlesTab from "#components/setting/OpenSubtitlesTab.svelte";
  import { Button, Segmented } from "#components/base";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { openSubtitlesSettings as os } from "#lib/stores/prefs/opensubtitlesSettings.svelte";

  /** `true` = on peut quitter (rien à perdre, ou confirmé). Même garde pour ×, Échap, menus et palette. */
  const canLeave = (): Promise<boolean> =>
    os.requestClose(() =>
      ask("Des modifications OpenSubtitles ne sont pas enregistrées. Quitter quand même ?", {
        title: "Modifications non enregistrées",
        kind: "warning",
        okLabel: "Quitter",
        cancelLabel: "Rester",
      }),
    );

  // Toujours affichée, boutons inactifs quand il n'y a rien à enregistrer : modifier un réglage ne déplace rien.
  let failed = $state(false);
  const note = $derived(!os.isDirty ? "Tout est enregistré" : failed ? "Non enregistré : le détail est dans le journal" : "Modifications non enregistrées");
  async function save() { failed = !(await os.save()); }
  function discard() { failed = false; os.discard(); }

  // L'en-tête dit l'état enregistré, pas la saisie en cours.
  const lacking = $derived(!os.hasApiKey ? { what: "la clé API", id: OS_FIELD_IDS.key } : os.username === "" ? { what: "l'identifiant", id: OS_FIELD_IDS.user } : !os.hasPassword ? { what: "le mot de passe", id: OS_FIELD_IDS.pass } : null);
  const missing = $derived(os.loaded && os.enabled ? lacking : null);
  const working = $derived(os.loaded && os.enabled && !lacking);
  const failure = $derived(os.testResult && !os.testResult.ok ? os.testResult.message : null);
  const title = $derived(!os.loaded ? "OpenSubtitles" : working ? "La recherche de sous-titres est active" : missing ? "La recherche attend vos identifiants" : "La recherche de sous-titres est coupée");
  const detail = $derived(
    !os.loaded ? ""
    : os.testResult?.ok ? os.testResult.message
    : working ? [`Compte ${os.username}`, os.quota?.remaining != null && `${quotaLine(os.quota)} restant${os.quota.remaining > 1 ? "s" : ""}`].filter(Boolean).join(", ")
    : missing ? "Aucune requête ne part" : "Rien n'est cherché en ligne",
  );

  const ON = [{ id: "on", label: "Activée" }, { id: "off", label: "Coupée" }] as const;

  onMount(() => {
    void os.load().then(() => { if (os.configured) void os.refreshQuota(); });
    windows.registerGuard("settings-opensubtitles", canLeave);
    return () => windows.unregisterGuard("settings-opensubtitles", canLeave);
  });
</script>

<ServicePage label="OpenSubtitles">
  {#snippet header()}
    <ServiceHeader {title} {detail} detailOk={!!os.testResult?.ok} color="var(--color-{working ? 'success' : missing ? 'warning' : 'subtext'})"
      alert={failure ? { title: "Le test a échoué.", text: failure, tone: "danger" }
        : missing ? { title: `Il manque ${missing.what}.`, text: "Le compte et la clé sont gratuits, sur opensubtitles.com.", tone: "warning" } : null}>
      {#snippet mark()}<Captions class="ico" />{/snippet}
      {#snippet actions()}<Segmented label="Recherche de sous-titres" options={ON} value={os.draft.enabled ? "on" : "off"} disabled={!os.loaded || os.saving} onchange={(v) => os.setEnabled(v === "on")} /><Button variant="secondary" busy={os.testing} disabled={!os.loaded || (!os.hasApiKey && os.draft.apiKey.trim() === "")} onclick={() => os.testConnection()}>Tester la connexion</Button>{/snippet}
      {#snippet alertActions()}<Button variant="secondary" size="sm" onclick={() => document.getElementById(missing?.id ?? OS_FIELD_IDS.key)?.focus()}>{missing ? "Compléter" : "Voir le compte"}</Button>{/snippet}
    </ServiceHeader>
  {/snippet}
  <OpenSubtitlesTab />
  {#snippet footer()}
    <ServiceSave {note} failed={failed && os.isDirty} dirty={os.isDirty} busy={os.saving} ondiscard={discard} onsave={save} />
  {/snippet}
</ServicePage>
