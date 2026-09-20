<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { toasts } from "$lib/stores/toasts.svelte";
  import { Plus, X, Search, Lock } from "@lucide/svelte";
  import { onMount } from "svelte";

  // ── État ────────────────────────────────────────────────────────────────────

  type KnownGroups = { builtin: string[]; custom: string[] };

  let builtin = $state<string[]>([]);
  let custom = $state<string[]>([]);
  let loading = $state(true);
  let loadError = $state("");

  let input = $state("");
  let error = $state("");
  let busy = $state(false);
  let filter = $state("");

  const MAX_LEN = 40; // miroir de MAX_CUSTOM_GROUP_LEN côté Rust

  // Filtre appliqué à la liste intégrée (insensible à la casse).
  let filteredBuiltin = $derived.by(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return builtin;
    return builtin.filter((g) => g.toLowerCase().includes(q));
  });

  // Dédoublonne l'affichage : la liste intégrée contient des variantes de
  // casse (ex. « KOGi » / « KOGI »). Elles restent toutes actives côté Rust,
  // mais un seul chip par nom (insensible à la casse) suffit à l'écran.
  let displayBuiltin = $derived.by(() => {
    const seen = new Set<string>();
    return filteredBuiltin.filter((g) => {
      const k = g.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  });

  let uniqueBuiltinCount = $derived(
    new Set(builtin.map((g) => g.toLowerCase())).size,
  );

  // ── Chargement ──────────────────────────────────────────────────────────────

  async function load() {
    loading = true;
    loadError = "";
    try {
      const res = await invoke<KnownGroups>("get_known_groups");
      builtin = res.builtin;
      custom = res.custom;
    } catch (e) {
      loadError = String(e);
    } finally {
      loading = false;
    }
  }

  onMount(load);

  // ── Actions ─────────────────────────────────────────────────────────────────

  async function addGroup() {
    if (busy) return;
    const name = input.trim();
    if (!name) {
      error = "Saisissez un nom de groupe.";
      return;
    }
    busy = true;
    error = "";
    try {
      custom = await invoke<string[]>("add_custom_group", { name });
      input = "";
      toasts.success(`Groupe « ${name.replace(/^[\[({]|[\])}]$/g, "").trim()} » ajouté`);
    } catch (e) {
      // Le backend renvoie un message lisible (doublon, nom invalide…)
      error = String(e);
    } finally {
      busy = false;
    }
  }

  async function removeGroup(name: string) {
    if (busy) return;
    busy = true;
    try {
      custom = await invoke<string[]>("remove_custom_group", { name });
    } catch (e) {
      toasts.error(String(e));
    } finally {
      busy = false;
    }
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      addGroup();
    }
  }
</script>

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Groupes de release exclus</h2>
      <p class="section-desc">
        Ces groupes (ex : <code>SubsPlease</code>, <code>YIFY</code>) sont
        retirés du titre lors de l'analyse d'un fichier. Ajoutez ici ceux qui
        ne sont pas reconnus automatiquement.
      </p>
    </div>
  </header>

  {#if loading}
    <div class="info-callout">Chargement…</div>
  {:else if loadError}
    <div class="info-callout info-callout--error">
      Impossible de charger la liste : {loadError}
      <button type="button" class="link-btn" onclick={load}>Réessayer</button>
    </div>
  {:else}
    <!-- ── Ajout ─────────────────────────────────────────────────────────── -->
    <div class="field-block">
      <div class="field-label">Ajouter un groupe</div>
      <div class="add-row">
        <input
          type="text"
          class="text-input"
          class:text-input--error={!!error}
          bind:value={input}
          oninput={() => (error = "")}
          onkeydown={onKeydown}
          maxlength={MAX_LEN + 2}
          placeholder="ex : MonGroupe, Kizuna…"
          aria-label="Nom du groupe à ajouter"
          aria-invalid={!!error}
          disabled={busy}
        />
        <button
          type="button"
          class="add-btn"
          onclick={addGroup}
          disabled={busy || !input.trim()}
        >
          <Plus class="w-3.5 h-3.5" />
          Ajouter
        </button>
      </div>
      {#if error}
        <p class="field-error" role="alert">{error}</p>
      {:else}
        <p class="field-hint">
          Insensible à la casse. Le groupe est repéré en <strong>fin de nom</strong>
          (ex : <code>…BluRay-MonGroupe</code> ou <code>… - MonGroupe</code>).
          S'applique aux fichiers ajoutés ensuite.
        </p>
      {/if}
    </div>

    <!-- ── Groupes perso ─────────────────────────────────────────────────── -->
    <div class="field-block">
      <div class="field-label">
        Vos groupes <span class="count">{custom.length}</span>
      </div>
      {#if custom.length === 0}
        <div class="info-callout">
          Aucun groupe personnalisé pour le moment.
        </div>
      {:else}
        <ul class="chip-list">
          {#each custom as g (g)}
            <li class="chip chip--custom">
              <span class="chip-text">{g}</span>
              <button
                type="button"
                class="chip-remove"
                onclick={() => removeGroup(g)}
                disabled={busy}
                aria-label={`Supprimer le groupe ${g}`}
                title="Supprimer"
              >
                <X class="w-3 h-3" />
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>

    <!-- ── Groupes intégrés ──────────────────────────────────────────────── -->
    <div class="field-block">
      <div class="field-label field-label--row">
        <span>
          <Lock class="w-3 h-3 inline-icon" />
          Groupes intégrés <span class="count">{uniqueBuiltinCount}</span>
        </span>
        <span class="field-note">lecture seule</span>
      </div>

      <div class="search-wrap">
        <Search class="w-3 h-3 search-icon" />
        <input
          type="text"
          class="text-input text-input--search"
          bind:value={filter}
          placeholder="Filtrer la liste…"
          aria-label="Filtrer les groupes intégrés"
        />
      </div>

      <div class="builtin-box">
        {#if displayBuiltin.length === 0}
          <div class="empty">Aucun résultat pour « {filter} ».</div>
        {:else}
          <ul class="chip-list">
            {#each displayBuiltin as g (g.toLowerCase())}
              <li class="chip">{g}</li>
            {/each}
          </ul>
        {/if}
      </div>
      {#if filter.trim()}
        <p class="field-hint">
          {displayBuiltin.length} résultat{displayBuiltin.length > 1 ? "s" : ""}
        </p>
      {/if}
    </div>
  {/if}
</section>

<style>
  .content-section {
    padding: 28px 24px;
  }
  .section-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 24px;
    padding-bottom: 20px;
    border-bottom: 1px solid var(--color-border);
  }
  .section-title {
    font-size: 16px;
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
    margin: 0 0 6px;
  }
  .section-desc {
    font-size: 12px;
    color: var(--color-subtext);
    line-height: 1.6;
    max-width: 420px;
    margin: 0;
  }
  code {
    font-family: "Geist Mono", monospace;
    font-size: 11px;
    color: var(--color-text);
  }

  .field-block {
    margin-bottom: 24px;
  }
  .field-label {
    font-family: "Geist Mono", monospace;
    font-size: 10px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--color-subtext);
    margin-bottom: 10px;
  }
  .field-label--row {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .field-note {
    font-size: 9px;
    color: var(--color-subtext2);
    text-transform: none;
    letter-spacing: 0;
  }
  :global(.inline-icon) {
    display: inline;
    vertical-align: -1px;
    margin-right: 2px;
  }
  .count {
    display: inline-block;
    margin-left: 4px;
    padding: 0 5px;
    border-radius: var(--radius-full);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    color: var(--color-subtext);
    font-size: 9px;
    line-height: 14px;
  }

  .add-row {
    display: flex;
    gap: 8px;
  }
  .text-input {
    flex: 1;
    min-width: 0;
    font-family: "Geist Mono", monospace;
    font-size: 12px;
    padding: 10px 12px;
    border-radius: var(--radius-sm);
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    color: var(--color-text);
    outline: none;
    transition: border-color 0.15s;
    box-sizing: border-box;
  }
  .text-input:focus {
    border-color: var(--color-accent);
  }
  .text-input::placeholder {
    color: var(--color-subtext2);
  }
  .text-input--error {
    border-color: var(--color-danger);
  }
  .text-input:disabled {
    opacity: 0.6;
  }

  .add-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0 14px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 12%, var(--color-panel));
    color: var(--color-text);
    font-family: "Geist Mono", monospace;
    font-size: 11px;
    cursor: pointer;
    white-space: nowrap;
    transition: background 0.12s, opacity 0.12s;
  }
  .add-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-accent) 22%, var(--color-panel));
  }
  .add-btn:disabled {
    opacity: 0.4;
    cursor: default;
    border-color: var(--color-border);
    background: var(--color-panel);
  }

  .field-error {
    margin: 8px 0 0;
    font-size: 11px;
    color: var(--color-danger);
  }
  .field-hint {
    margin: 8px 0 0;
    font-size: 11px;
    color: var(--color-subtext);
    line-height: 1.5;
  }

  .chip-list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 9px;
    border-radius: var(--radius-full);
    border: 1px solid var(--color-border);
    background: var(--color-panel);
    color: var(--color-subtext);
    font-family: "Geist Mono", monospace;
    font-size: 10px;
    user-select: text;
  }
  .chip--custom {
    padding: 4px 4px 4px 10px;
    color: var(--color-text);
    border-color: color-mix(in srgb, var(--color-accent) 35%, var(--color-border));
    background: color-mix(in srgb, var(--color-accent) 7%, var(--color-panel));
  }
  .chip-remove {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: none;
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition: background 0.1s, color 0.1s;
  }
  .chip-remove:hover:not(:disabled) {
    background: var(--color-danger);
    color: white;
  }
  .chip-remove:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .search-wrap {
    position: relative;
    margin-bottom: 10px;
  }
  :global(.search-icon) {
    position: absolute;
    left: 11px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--color-subtext2);
    pointer-events: none;
  }
  .text-input--search {
    width: 100%;
    padding-left: 30px;
  }

  .builtin-box {
    max-height: 280px;
    overflow-y: auto;
    padding: 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-panel2);
  }
  .empty {
    font-size: 12px;
    color: var(--color-subtext);
    text-align: center;
    padding: 12px 0;
  }

  .info-callout {
    padding: 12px 14px;
    border-radius: var(--radius-sm);
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    font-size: 12px;
    color: var(--color-subtext);
    line-height: 1.5;
  }
  .info-callout--error {
    border-color: var(--color-danger);
    color: var(--color-danger);
  }
  .link-btn {
    margin-left: 8px;
    background: none;
    border: none;
    padding: 0;
    color: var(--color-text);
    text-decoration: underline;
    cursor: pointer;
    font-size: inherit;
  }
</style>