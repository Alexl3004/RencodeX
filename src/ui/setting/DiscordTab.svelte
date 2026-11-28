<script lang="ts">
  import Loader from "#components/Loader.svelte";
  import { Check, X, Send, ChevronDown } from "@lucide/svelte";
  import { Button, Field, Note, SettingGroup, Switch } from "#components/base";
  import { invoke } from "@tauri-apps/api/core";
  import NotifRow from "./NotifRow.svelte";


  type FieldDef = { id: string; label: string; default?: boolean };

  type SavedConfig = {
    discord_bot_token: string;
    discord_log_channel_id: string;
    discord_cmd_channel_id: string;
    discord_enabled: boolean;
    discord_notify_start: boolean;
    discord_notify_file_done: boolean;
    discord_notify_summary: boolean;
    discord_notify_error: boolean;
    discord_notify_progress: boolean;
    discord_progress_interval: number;
    discord_fields: Record<string, string[]>;
    discord_custom_notes: Record<string, string>;
    discord_mention_user_id: string;
    discord_mention_role_id: string;
    discord_mention_on_error: boolean;
    discord_mention_on_summary: boolean;
  };

  type EffectiveConfig = {
    discord_token_set: boolean;
    discord_log_channel_id: string;
    discord_cmd_channel_id: string;
  };

  const NOTIF_ROWS: Array<{
    key: keyof SavedConfig;
    notifType: string;
    label: string;
    desc: string;
    embedTitle: string;
  }> = [
    { key: "discord_notify_start",     notifType: "start",     label: "Démarrage",   desc: "Au lancement", embedTitle: "Encodage démarré"  },
    { key: "discord_notify_file_done", notifType: "file_done", label: "Fichier",     desc: "Après chaque fichier", embedTitle: "Fichier encodé"    },
    { key: "discord_notify_progress",  notifType: "progress",  label: "Progression", desc: "Mise à jour périodique", embedTitle: "Encodage en cours" },
    { key: "discord_notify_summary",   notifType: "summary",   label: "Résumé",      desc: "Bilan de session", embedTitle: "Encodage terminé"  },
    { key: "discord_notify_error",     notifType: "error",     label: "Erreur",      desc: "En cas d'échec", embedTitle: "Erreur d'encodage" },
  ];

  let {
    form = $bindable(),
    effective,
    catalog,
    testing,
    testResult,
    testMessage = null,
    onTestDiscord,
    onToggleField,
    onToggleAllFields,
    onInsertVariable,
    textareaRefs = $bindable(),
  }: {
    form: SavedConfig;
    effective: EffectiveConfig | null;
    catalog: Record<string, FieldDef[]>;
    testing: boolean;
    testResult: "ok" | "error" | null;
    /** Détail du dernier test global (nombre d'exemples envoyés, ou erreur renvoyée par Discord). */
    testMessage?: string | null;
    onTestDiscord: () => void;
    onToggleField: (notifType: string, fieldId: string) => void;
    onToggleAllFields: (notifType: string, enable: boolean) => void;
    onInsertVariable: (notifType: string, variable: string) => void;
    textareaRefs: Record<string, HTMLTextAreaElement>;
  } = $props();

  let ready = $derived(effective !== null);

  let discordFromEnv = $derived(
    !!effective?.discord_token_set && !form.discord_bot_token.trim()
  );

  // L'envoi d'un exemple exige un token ET un salon de logs (saisis, ou fournis par l'environnement).
  let canTest = $derived(
    (!!form.discord_bot_token.trim() || !!effective?.discord_token_set) &&
      (!!form.discord_log_channel_id.trim() || !!effective?.discord_log_channel_id)
  );

  let activeCount = $derived(
    NOTIF_ROWS.filter(r => (form as any)[r.key] as boolean).length
  );

  /** Envoie dans le salon de logs un exemple du type demandé, avec la config affichée (même non sauvegardée). */
  async function sendExample(notifType: string): Promise<void> {
    await invoke("send_discord_test_notification", {
      botToken: form.discord_bot_token,
      logChannelId: form.discord_log_channel_id,
      notifType,
      fields:
        form.discord_fields[notifType] ??
        (catalog[notifType] ?? []).filter((f) => f.default !== false).map((f) => f.id),
      note: form.discord_custom_notes[notifType] ?? "",
    });
  }

  let openRow = $state<string | null>(null);

  /** Un ID Discord (snowflake) ne contient que des chiffres : on retire tout le reste à la saisie. */
  function digitsOnly(v: string): string {
    return v.replace(/\D/g, "").slice(0, 20);
  }

  let mentionHasTarget = $derived(
    !!form.discord_mention_user_id.trim() || !!form.discord_mention_role_id.trim()
  );

  function toggleRow(notifType: string) {
    openRow = openRow === notifType ? null : notifType;
  }
</script>

<section class="content-section">
  <!-- Notifications : compteur, une ligne dépliable par type, puis le test (une section de la navigation de la page). -->
  <SettingGroup boxed title="Notifications Discord" padded>
  <div class="notif-stack">
  <!-- ── En-tête : nombre de notifications activées ─────────────────────────── -->
  <header class="section-header">
    {#if !ready}
      <span class="skeleton skel-badge"></span>
    {:else}
      <span class="active-count">{activeCount}/{NOTIF_ROWS.length} activées</span>
      {#if discordFromEnv}
        <span class="env-note" title="Identifiants lus depuis les variables d'environnement">
          <Check class="ico-sm" aria-hidden="true" /> Variables d'environnement
        </span>
      {/if}
    {/if}
  </header>

  <!-- ── Types de notification : une liste groupée, une ligne dépliable par type ── -->
  <div class="rows-wrap">
    {#if !ready}
      {#each { length: 5 } as _}
        <div class="skel-row"><span class="skeleton skel-line"></span></div>
      {/each}
    {:else}
      {#each NOTIF_ROWS as row}
        {@const isOn    = (form as any)[row.key] as boolean}
        {@const isOpen  = openRow === row.notifType}
        <div class="collapsible" class:is-open={isOpen}>
          <div class="row-header">
            <Button variant="ghost" class="row-expand" onclick={() => toggleRow(row.notifType)} aria-expanded={isOpen}
              title={isOpen ? "Masquer le contenu du message" : "Choisir le contenu du message"}>
              <span class="row-text">
                <span class="row-label" class:label-on={isOn}>{row.label}</span>
                <span class="row-desc">{row.desc}</span>
              </span>
              <span class="row-more">Contenu <ChevronDown class="ico-sm row-chevron {isOpen ? 'chevron-open' : ''}" aria-hidden="true" /></span>
            </Button>
            <span class="row-switch">
              <Switch checked={isOn} onchange={() => { (form as any)[row.key] = !isOn; }} label={row.label} />
            </span>
          </div>

          {#if isOpen}
            <div class="row-body">
              <NotifRow
                {row}
                {isOn}
                {catalog}
                discordFields={form.discord_fields}
                discordCustomNotes={form.discord_custom_notes}
                discordProgressInterval={form.discord_progress_interval}
                onToggle={() => { (form as any)[row.key] = !isOn; }}
                {onToggleField}
                {onToggleAllFields}
                {onInsertVariable}
                onProgressIntervalChange={(val) => { form.discord_progress_interval = val; }}
                {canTest}
                onTest={sendExample}
                bind:textareaRef={textareaRefs[row.notifType]}
              />
            </div>
          {/if}
        </div>
      {/each}
    {/if}
  </div>

  <!-- ── Test ────────────────────────────────────────────────────────────── -->
  {#if !ready}
    <span class="skeleton skel-btn"></span>
  {:else}
    <div class="test-row">
      <span class="test-hint">Poste dans le salon de logs un exemple de chaque notification activée.</span>
      <Button
        variant="secondary"
        class={testResult === "ok" ? "test-btn test-btn--ok" : testResult === "error" ? "test-btn test-btn--err" : "test-btn"}
        onclick={onTestDiscord}
        disabled={testing || !canTest || activeCount === 0}
        title={activeCount === 0
          ? "Activez au moins un type de notification"
          : "Poste dans le salon de logs un exemple de chaque notification activée"}
      >
        {#if testing}
          <Loader variant="dots" size={18} speed={1.1} color="currentColor" />
          <span>Envoi en cours…</span>
        {:else if testResult === "ok"}
          <Check class="ico" aria-hidden="true" /><span>Test envoyé</span>
        {:else if testResult === "error"}
          <X class="ico" aria-hidden="true" /><span>Échec de l'envoi</span>
        {:else}
          <Send class="ico" aria-hidden="true" /><span>Tester les notifications activées</span>
        {/if}
      </Button>
      {#if testMessage}
        <p class="test-message" class:test-message--err={testResult === "error"} role="status">{testMessage}</p>
      {/if}
    </div>
  {/if}
  </div>
  </SettingGroup>

  <!-- ── Mentions ────────────────────────────────────────────────────────── -->
  {#if ready}
    <SettingGroup title="Mentions" description="Ping uniquement sur les erreurs et/ou le résumé." boxed padded>
      <div class="mention-body">
        <div class="mention-grid">
          <label class="mention-field">
            <span class="mention-label">ID utilisateur</span>
            <Field
              mono
              class="w-full"
              inputmode="numeric"
              placeholder="ex. 123456789012345678"
              value={form.discord_mention_user_id}
              oninput={(e) => {
                form.discord_mention_user_id = digitsOnly((e.currentTarget as HTMLInputElement).value);
              }}
            />
          </label>
          <label class="mention-field">
            <span class="mention-label">ID rôle</span>
            <Field
              mono
              class="w-full"
              inputmode="numeric"
              placeholder="ex. 987654321098765432"
              value={form.discord_mention_role_id}
              oninput={(e) => {
                form.discord_mention_role_id = digitsOnly((e.currentTarget as HTMLInputElement).value);
              }}
            />
          </label>
        </div>

        <div class="mention-toggles">
          <label class="mention-check">
            <input type="checkbox" bind:checked={form.discord_mention_on_error} />
            <span>Mentionner sur les erreurs</span>
          </label>
          <label class="mention-check">
            <input type="checkbox" bind:checked={form.discord_mention_on_summary} />
            <span>Mentionner sur le résumé</span>
          </label>
        </div>

        {#if (form.discord_mention_on_error || form.discord_mention_on_summary) && !mentionHasTarget}
          <Note tone="warn">Renseignez un ID utilisateur ou rôle, sinon aucune mention ne sera envoyée.</Note>
        {:else}
          <Note>
            Activez le mode développeur de Discord, clic droit sur l'utilisateur ou le rôle › « Copier l'identifiant ».
            Un rôle n'est notifié que s'il est mentionnable (ou si le bot a la permission de mentionner tous les rôles).
          </Note>
        {/if}
      </div>
    </SettingGroup>
  {/if}

</section>

<style>
  /* Sans boîte propre : ses groupes se rangent directement dans la colonne de la fenêtre (page en colonnes). */
  .content-section { display: contents; }

  /* En-tête : compteur en texte atténué, aligné à droite (pas de pastille). */
  .section-header { display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); }
  .active-count { font-variant-numeric: tabular-nums; }
  .env-note { display: inline-flex; align-items: center; gap: var(--sp-2); }

  /* Lignes de réglage, sans boîte : libellé + sous-texte à gauche, « Contenu » et interrupteur à droite ; filets fins. */
  .rows-wrap { display: flex; flex-direction: column; border-top: 1px solid var(--row-line); }
  .collapsible, .skel-row { border-bottom: 1px solid var(--row-line); }
  .row-header { display: flex; align-items: center; gap: var(--sp-4); }
  .row-switch { display: inline-flex; flex-shrink: 0; }
  /* Zone cliquable (déplie le contenu du message) : bouton ghost pleine largeur, sans arrondi. */
  .row-header :global(.btn.row-expand) {
    flex: 1; min-width: 0; min-height: var(--sr-min-h, 48px);
    justify-content: flex-start; gap: var(--sp-4); padding: 0 var(--sp-3) 0 0;
    border-radius: 0; font-weight: 400; text-align: left;
  }
  .row-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .row-label { font-size: var(--fs-sm); white-space: nowrap; color: var(--color-subtext); }
  .row-label.label-on { color: var(--color-text); }
  .row-desc { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .row-more { flex: none; display: inline-flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-xs); color: var(--color-subtext); }
  .row-header :global(.row-chevron) { color: var(--color-subtext); transform: rotate(-90deg); transition: transform calc(0.15s * var(--motion-scale, 1)) var(--ease); }
  .row-header :global(.row-chevron.chevron-open) { transform: rotate(0deg); }
  /* Corps déplié : sous la ligne, un cran de couche, sans teinte. */
  .row-body { padding: var(--sp-5) var(--sp-6); border-top: 1px solid var(--row-line); background: var(--color-layer-1); }

  /* Mentions */
  .mention-body { display: flex; flex-direction: column; gap: var(--sp-5); }
  .mention-grid { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-5); }
  .mention-field { display: flex; flex-direction: column; gap: var(--sp-2); min-width: 0; }
  .mention-label { font-size: var(--fs-xs); color: var(--color-subtext); }
  .mention-toggles { display: flex; flex-wrap: wrap; gap: var(--sp-3) var(--sp-7); }
  .mention-check { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-sm); color: var(--color-text); }
  @media (max-width: 560px) {
    .mention-grid { grid-template-columns: 1fr; }
  }

  /* Test : bouton secondaire ; le résultat ne colore que le texte. */
  .notif-stack { display: flex; flex-direction: column; gap: var(--sp-5); }
  .test-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-5); }
  .test-hint { flex: 1; min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .test-message { flex-basis: 100%; }
  .test-row :global(.btn.test-btn--ok) { color: var(--color-success); }
  .test-row :global(.btn.test-btn--err) { color: var(--color-danger); }
  .test-message { margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); word-break: break-word; }
  .test-message--err { color: var(--color-danger); }

  /* Chargement : blocs statiques (.skeleton, app.css), sans shimmer. */
  .skel-badge { display: block; width: 96px; height: 14px; }
  .skel-row { display: flex; align-items: center; height: var(--sr-min-h, 48px); }
  .skel-line { width: 60%; height: 12px; }
  .skel-btn { display: block; width: 240px; height: var(--ctl-h-md); }
</style>
