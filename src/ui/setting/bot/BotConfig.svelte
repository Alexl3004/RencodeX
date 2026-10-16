<script lang="ts">
  import { Key, Eye, EyeOff, Plus, X, ToggleLeft, ToggleRight } from "@lucide/svelte";
  import { Save, RefreshCw } from "@lucide/svelte";
  import type { BotConfigForm } from "./botConfigForm.svelte";
  import type { BotDiagnostic } from "./botDiagnosticStore.svelte";

  let { form, diag, canRestart = false, onSaveRestart }: {
    form: BotConfigForm;
    diag: BotDiagnostic;
    /** Bot actif ou en connexion : « Sauvegarder et redémarrer » a un sens. */
    canRestart?: boolean;
    onSaveRestart?: () => void | Promise<void>;
  } = $props();

  let showToken = $state(false);
</script>

<div class="creds-section">
  <div class="creds-header">
    <Key class="w-3.5 h-3.5" style="color: var(--color-accent)" />
    <span class="creds-title">Configuration</span>
  </div>

  <div class="creds-body">
    <!-- Token -->
    <div class="cred-field">
      <label for="bot-token" class="cred-label">Token du bot</label>
      <div class="cred-input-wrap">
        <input
          id="bot-token"
          type={showToken ? "text" : "password"}
          bind:value={form.token}
          placeholder="MTEx…"
          class="cred-input"
          autocomplete="off"
          spellcheck="false"
        />
        <button
          type="button"
          onclick={() => (showToken = !showToken)}
          class="cred-eye"
          aria-label={showToken ? "Masquer le token" : "Afficher le token"}
        >
          {#if showToken}
            <EyeOff class="w-3.5 h-3.5" />
          {:else}
            <Eye class="w-3.5 h-3.5" />
          {/if}
        </button>
      </div>
    </div>

    <!-- Salons -->
    <div class="cred-grid">
      <div class="cred-field">
        <label for="bot-cmd-channel" class="cred-label">Salon de commandes</label>
        <input
          id="bot-cmd-channel"
          type="text"
          bind:value={form.cmd}
          placeholder="ID du salon"
          class="cred-input"
          autocomplete="off"
          inputmode="numeric"
        />
      </div>
      <div class="cred-field">
        <label for="bot-log-channel" class="cred-label">Salon de logs</label>
        <input
          id="bot-log-channel"
          type="text"
          bind:value={form.logCh}
          placeholder="ID du salon"
          class="cred-input"
          autocomplete="off"
          inputmode="numeric"
        />
      </div>
    </div>

    <!-- Accès -->
    <div class="cred-divider"></div>

    <div class="access-switch-row">
      <button
        type="button"
        role="switch"
        aria-checked={form.restrict}
        aria-label="Restreindre l'accès aux utilisateurs autorisés"
        class="access-switch"
        onclick={() => form.toggleRestrict()}
        disabled={form.ids.length === 0}
        title={form.ids.length === 0
          ? "Ajoutez au moins un ID pour activer la restriction"
          : form.restrict ? "Désactiver la restriction" : "Activer la restriction"}
      >
        {#if form.restrict}
          <ToggleRight class="w-4 h-4" style="color: var(--color-accent)" />
        {:else}
          <ToggleLeft class="w-4 h-4" style="color: var(--color-subtext); opacity: 0.5" />
        {/if}
      </button>
      <div class="access-switch-text">
        <span class="cred-label">Restreindre l'accès</span>
        <span class="cred-note access-note">
          {#if form.ids.length === 0}
            Ajoutez un ID pour activer la restriction.
          {:else if form.restrict}
            Seuls les IDs ci-dessous peuvent piloter le bot.
          {:else}
            Désactivé : tout le salon peut piloter le bot.
          {/if}
        </span>
      </div>
    </div>

    <div class="cred-field">
      <div class="access-add-row">
        <input
          id="bot-allowed-id"
          type="text"
          bind:value={form.newId}
          oninput={() => form.clearAccessError()}
          onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); form.addId(); } }}
          placeholder="Ajouter un ID utilisateur (17–20 chiffres)"
          class="cred-input"
          autocomplete="off"
          inputmode="numeric"
          maxlength="20"
          aria-label="ID utilisateur Discord à autoriser"
          title="Discord → Avancés → Mode développeur, puis clic droit sur l'utilisateur → Copier l'identifiant"
        />
        <button
          type="button"
          class="save-creds-btn"
          onclick={() => form.addId()}
          disabled={!form.newId.trim()}
        >
          <Plus class="w-3.5 h-3.5" />
          Ajouter
        </button>
      </div>
      {#if form.accessError}
        <span class="access-error" role="alert">{form.accessError}</span>
      {/if}
    </div>

    {#if form.ids.length > 0}
      <ul class="access-chips" aria-label="Utilisateurs autorisés">
        {#each form.ids as id (id)}
          <li class="access-chip">
            {#if form.userNames[id]}
              <span class="access-chip-name">{form.userNames[id]}</span>
            {/if}
            <button
              type="button"
              class="access-chip-test"
              onclick={() => diag.access(id)}
              disabled={diag.busy}
              title="Tester l'accès de cet ID (config sauvegardée)"
              aria-label={`Tester l'accès de ${id}`}
            >
              <code>{id}</code>
              {#if diag.busyKey === `access:${id}`}
                <l-ring size="10" stroke="1.5" color="currentColor"></l-ring>
              {:else if `access:${id}` in diag.results}
                <span class="test-pill {diag.results[`access:${id}`] ? 'test-pill--ok' : 'test-pill--ko'}"
                  role="img" aria-label={diag.results[`access:${id}`] ? "Test réussi" : "Test échoué"}
                >{diag.results[`access:${id}`] ? "✓" : "✗"}</span>
              {/if}
            </button>
            <button
              type="button"
              class="access-chip-x"
              onclick={() => form.removeId(id)}
              aria-label={`Retirer ${id}`}
              title="Retirer"
            >
              <X class="w-3 h-3" />
            </button>
          </li>
        {/each}
      </ul>
    {/if}

    <div class="creds-footer">
      <span class="cred-note">
        {#if !form.dirty}
          À jour
        {:else if canRestart}
          Modifications non sauvegardées · un redémarrage est nécessaire
        {:else}
          Modifications non sauvegardées
        {/if}
      </span>
      <div class="creds-actions">
        <button
          type="button"
          onclick={() => form.save()}
          disabled={form.saving || !form.dirty}
          class="save-creds-btn"
          title={form.dirty ? "Sauvegarder la configuration (sans redémarrer)" : "Aucune modification"}
        >
          <Save class="w-3.5 h-3.5" />
          {#if form.saving}
            <l-ring size="10" stroke="1.5" color="currentColor"></l-ring>
          {:else}
            Sauvegarder
          {/if}
        </button>
        {#if canRestart}
          <button
            type="button"
            onclick={() => onSaveRestart?.()}
            disabled={form.saving || !form.dirty || !form.token}
            class="save-creds-btn"
            title="Sauvegarder puis redémarrer le bot"
          >
            <RefreshCw class="w-3.5 h-3.5" />
            Sauvegarder et redémarrer
          </button>
        {/if}
      </div>
    </div>
  </div>
</div>
