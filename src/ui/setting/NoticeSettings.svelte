<!-- NoticeSettings.svelte — Paramètres › Notifications › Messages dans l'application.
     Les messages flottants de l'app (« Chemin copié », « 3 fichiers retirés · Annuler », voir NoticeBar) : catégories,
     durées, position, largeur, éléments affichés, et un bouton « Tester ». Même mécanique que CodecAlertSettings :
     appearance.setNotice() assainit, persiste et suit l'export / import « Thème & apparence ». -->
<script lang="ts">
  import { RotateCcw, Megaphone } from "@lucide/svelte";
  import { Button, SettingGroup, SettingRow, Switch, Select, Segmented } from "#components/base";
  import { fromSegments } from "#lib/ui/selectModel";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import {
    DEFAULT_NOTICE_PREFS, NOTICE_POSITIONS, NOTICE_WIDTHS,
  } from "#lib/stores/appearance/noticePrefsModel";

  /** `wide` : carte sur toute la largeur de la grille (page Notifications). */
  let { boxed = false, wide = false }: { boxed?: boolean; wide?: boolean } = $props();
  const prefs = $derived(appearance.notice);
  const changed = $derived(JSON.stringify(prefs) !== JSON.stringify(DEFAULT_NOTICE_PREFS));

  const sec = (ms: number) => `${(ms / 1000).toLocaleString("fr-FR")} s`;
  const INFO_MS = [2000, 3000, 4000, 6000, 8000, 10000, 15000].map((v) => ({ id: v, label: sec(v) }));
  const ACTION_MS = [5000, 8000, 10000, 15000, 20000, 30000].map((v) => ({ id: v, label: sec(v) }));
  /** Valeur importée hors de la liste : ajoutée pour rester visible. */
  const withCurrent = (opts: { id: number; label: string }[], v: number) => (opts.some((o) => o.id === v) ? opts : [...opts, { id: v, label: sec(v) }].sort((a, b) => a.id - b.id));

  function test(action: boolean) {
    if (action) notice.show("Exemple : 3 fichiers retirés", { action: { label: "Annuler", run: () => notice.show("Exemple annulé") } });
    else notice.show("Exemple : chemin copié");
  }
</script>

<SettingGroup
  {boxed}
  {wide}
  title="Messages dans l'application"
  description="Messages flottants de confirmation (« Chemin copié », « 3 fichiers retirés · Annuler »). Les alertes et erreurs restent dans le journal."
>
  <SettingRow title="Messages d'information" description="Confirmations sans action : copie, renommage, dossier créé…">
    <Switch checked={prefs.info} label="Messages d'information" onchange={(v) => appearance.setNotice({ info: v })} />
  </SettingRow>

  <SettingRow title="Messages avec « Annuler »" description="Après une suppression ou un renommage. Coupés, l'annulation n'est plus proposée (Ctrl+Z reste disponible là où il existe)." descriptionTone={prefs.withAction ? "default" : "warn"}>
    <Switch checked={prefs.withAction} label="Messages avec action d'annulation" onchange={(v) => appearance.setNotice({ withAction: v })} />
  </SettingRow>

  <SettingRow title="Rester affiché jusqu'à fermeture" description="Ignore les durées ci-dessous : le message part avec la croix ou au message suivant.">
    <Switch checked={prefs.sticky} label="Rester affiché jusqu'à fermeture" onchange={(v) => appearance.setNotice({ sticky: v })} />
  </SettingRow>

  <SettingRow title="Durée d'un message simple" disabled={prefs.sticky}>
    <Select size="sm" class="w-48" aria-label="Durée d'un message simple" disabled={prefs.sticky}
      options={fromSegments(withCurrent(INFO_MS, prefs.ms))} value={prefs.ms} onchange={(v) => appearance.setNotice({ ms: v })} />
  </SettingRow>

  <SettingRow title="Durée d'un message avec « Annuler »" disabled={prefs.sticky}>
    <Select size="sm" class="w-48" aria-label="Durée d'un message avec action" disabled={prefs.sticky}
      options={fromSegments(withCurrent(ACTION_MS, prefs.actionMs))} value={prefs.actionMs} onchange={(v) => appearance.setNotice({ actionMs: v })} />
  </SettingRow>

  <SettingRow title="Pause au survol" description="Le décompte s'arrête tant que le pointeur ou le focus clavier est sur le message.">
    <Switch checked={prefs.pauseOnHover} label="Pause au survol" onchange={(v) => appearance.setNotice({ pauseOnHover: v })} />
  </SettingRow>

  <SettingRow title="Position">
    <Select size="sm" class="w-48" aria-label="Position des messages" options={fromSegments(NOTICE_POSITIONS)} value={prefs.position} onchange={(v) => appearance.setNotice({ position: v })} />
  </SettingRow>

  <SettingRow title="Largeur">
    <Segmented label="Largeur des messages" options={NOTICE_WIDTHS.map((w) => ({ id: w.id, label: w.label }))} value={prefs.width} onchange={(v) => appearance.setNotice({ width: v })} />
  </SettingRow>

  <SettingRow title="Coche devant un message annulable">
    <Switch checked={prefs.showIcon} label="Coche devant un message annulable" onchange={(v) => appearance.setNotice({ showIcon: v })} />
  </SettingRow>

  <SettingRow title="Bouton de fermeture" description={prefs.sticky ? "Toujours affiché quand le message reste jusqu'à fermeture." : undefined}>
    <Switch checked={prefs.showClose || prefs.sticky} disabled={prefs.sticky} label="Bouton de fermeture" onchange={(v) => appearance.setNotice({ showClose: v })} />
  </SettingRow>

  <SettingRow title="Essayer" description="Affiche un message d'exemple avec les réglages actuels.">
    <div class="test">
      <Button onclick={() => test(false)} disabled={!prefs.info}><Megaphone class="ico" /> Simple</Button>
      <Button onclick={() => test(true)} disabled={!prefs.withAction}><Megaphone class="ico" /> Avec « Annuler »</Button>
    </div>
  </SettingRow>

  {#if changed}
    <SettingRow title="Valeurs par défaut">
      <Button onclick={() => appearance.resetNotice()}><RotateCcw class="ico" /> Rétablir les valeurs par défaut</Button>
    </SettingRow>
  {/if}
</SettingGroup>

<style>
  .test { display: flex; gap: var(--sp-3); }
</style>
