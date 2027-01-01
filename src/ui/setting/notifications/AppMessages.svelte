<!-- AppMessages.svelte — Paramètres › Notifications › Dans l'application : les messages flottants (« Chemin copié »,
     « 3 fichiers retirés · Annuler », voir NoticeBar). appearance.setNotice() assainit, persiste et suit l'export / import. -->
<script lang="ts">
  import { Check, X } from "@lucide/svelte";
  import { Button, Segmented, Select, Switch } from "#components/base";
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import { fromSegments } from "#lib/ui/selectModel";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { DEFAULT_NOTICE_PREFS, NOTICE_POSITIONS, NOTICE_WIDTHS } from "#lib/stores/appearance/noticePrefsModel";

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

<div class="am">
  <ServicePanel title="Quels messages" note="Les alertes et erreurs restent dans le journal">
    <ServiceRow label="Messages d'information" detail="Copie, renommage, dossier créé" wrap>
      <Switch checked={prefs.info} label="Messages d'information" onchange={(v) => appearance.setNotice({ info: v })} />
    </ServiceRow>
    <ServiceRow label="Messages avec « Annuler »" detail="Après une suppression ou un renommage. Désactivés, l'annulation n'est plus proposée (Ctrl+Z reste là où il existe)." tone={prefs.withAction ? undefined : "warn"} wrap>
      <Switch checked={prefs.withAction} label="Messages avec action d'annulation" onchange={(v) => appearance.setNotice({ withAction: v })} />
    </ServiceRow>
    <ServiceRow label="Coche devant un message annulable">
      <Switch checked={prefs.showIcon} label="Coche devant un message annulable" onchange={(v) => appearance.setNotice({ showIcon: v })} />
    </ServiceRow>
    <ServiceRow label="Bouton de fermeture" detail={prefs.sticky ? "Toujours affiché quand le message reste jusqu'à fermeture" : "La croix à droite du message"} wrap>
      <Switch checked={prefs.showClose || prefs.sticky} disabled={prefs.sticky} label="Bouton de fermeture" onchange={(v) => appearance.setNotice({ showClose: v })} />
    </ServiceRow>
  </ServicePanel>

  <ServicePanel title="Durée" note="Combien de temps un message reste affiché">
    <ServiceRow label="Message simple" disabled={prefs.sticky}>
      <Select class="w-24" aria-label="Durée d'un message simple" disabled={prefs.sticky}
        options={fromSegments(withCurrent(INFO_MS, prefs.ms))} value={prefs.ms} onchange={(v) => appearance.setNotice({ ms: v })} />
    </ServiceRow>
    <ServiceRow label="Message avec « Annuler »" disabled={prefs.sticky}>
      <Select class="w-24" aria-label="Durée d'un message avec action" disabled={prefs.sticky}
        options={fromSegments(withCurrent(ACTION_MS, prefs.actionMs))} value={prefs.actionMs} onchange={(v) => appearance.setNotice({ actionMs: v })} />
    </ServiceRow>
    <ServiceRow label="Pause au survol" detail="Le décompte s'arrête sous le pointeur ou le focus clavier" wrap>
      <Switch checked={prefs.pauseOnHover} label="Pause au survol" onchange={(v) => appearance.setNotice({ pauseOnHover: v })} />
    </ServiceRow>
    <ServiceRow label="Rester affiché jusqu'à fermeture" detail="Ignore les durées : le message part avec la croix ou au suivant" wrap>
      <Switch checked={prefs.sticky} label="Rester affiché jusqu'à fermeture" onchange={(v) => appearance.setNotice({ sticky: v })} />
    </ServiceRow>
  </ServicePanel>

  <ServicePanel title="Affichage" note="L'aperçu suit vos réglages">
    {#snippet actions()}<Button variant="ghost" disabled={!changed} aria-label="Rétablir les valeurs par défaut des messages" onclick={() => appearance.resetNotice()}>Valeurs par défaut</Button>{/snippet}
    <ServiceRow label="Position">
      <Select class="w-48" aria-label="Position des messages" options={fromSegments(NOTICE_POSITIONS)} value={prefs.position} onchange={(v) => appearance.setNotice({ position: v })} />
    </ServiceRow>
    <ServiceRow label="Largeur">
      <Segmented label="Largeur des messages" options={NOTICE_WIDTHS.map((w) => ({ id: w.id, label: w.label }))} value={prefs.width} onchange={(v) => appearance.setNotice({ width: v })} />
    </ServiceRow>
    <div class="screen" aria-hidden="true">
      <div class="msg msg--{prefs.position} msg--{prefs.width}">
        {#if prefs.showIcon}<Check class="ico-sm" />{/if}<span>3 fichiers retirés</span><b>Annuler</b>{#if prefs.showClose || prefs.sticky}<X class="ico-sm" />{/if}
      </div>
    </div>
    <div class="try">
      <Button variant="secondary" onclick={() => test(false)} disabled={!prefs.info} aria-label="Essayer un message simple">Essayer</Button>
      <Button variant="secondary" onclick={() => test(true)} disabled={!prefs.withAction}>Essayer avec « Annuler »</Button>
    </div>
  </ServicePanel>
</div>

<style>
  .am { flex: 1 0 auto; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-6); }
  /* Petit écran : position, largeur et contenu du message comme dans l'app. */
  .screen { position: relative; flex: 1 0 calc(var(--ctl-h-lg) * 4); overflow: hidden; margin-top: var(--sp-4); background: var(--color-layer-0); border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .msg {
    position: absolute; left: var(--sp-5); bottom: var(--sp-5); display: flex; align-items: center; gap: var(--sp-3); box-sizing: border-box; width: 72%; min-height: var(--ctl-h-md); padding: 0 var(--sp-4);
    background: var(--color-layer-3); border: 1px solid var(--color-border2); border-radius: var(--r-card); font-size: var(--fs-xs); color: var(--color-text);
  }
  .msg span { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .msg b { font-weight: 600; }
  .msg :global(svg) { flex: none; }
  .msg--compact { width: 58%; }
  .msg--wide { width: 88%; }
  .msg--bottom-center, .msg--top-center { left: 50%; translate: -50% 0; }
  .msg--bottom-right, .msg--top-right { left: auto; right: var(--sp-5); }
  .msg--top-center, .msg--top-right { bottom: auto; top: var(--sp-5); }
  .try { display: flex; flex-wrap: wrap; gap: var(--sp-3); margin-top: var(--sp-5); }
  @container win (max-width: 1000px) {
    .am { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .am > :global(:last-child) { grid-column: 1 / -1; }
  }
  @container win (max-width: 660px) { .am { grid-template-columns: minmax(0, 1fr); } }
</style>
