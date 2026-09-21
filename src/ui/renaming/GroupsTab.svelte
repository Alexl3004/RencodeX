<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { toasts } from "$lib/stores/toasts.svelte";
  import { Plus, X, Search, Lock } from "@lucide/svelte";
  import { onMount } from "svelte";

  // ── État ────────────────────────────────────────────────────────────────────

  type KnownGroups = { builtin: string[]; custom: string[] };
  type TechTags = { builtin: string[]; custom: string[]; disabled: string[] };
  type Providers = { builtin: string[]; custom: string[]; disabled: string[] };
  type Mode = "groups" | "tags" | "providers";

  let mode = $state<Mode>("groups");

  let builtin = $state<string[]>([]);
  let custom = $state<string[]>([]);
  let loading = $state(true);
  let loadError = $state("");

  let input = $state("");
  let error = $state("");
  let busy = $state(false);
  let filter = $state("");

  const MAX_LEN = 40; // miroir de MAX_CUSTOM_GROUP_LEN / MAX_CUSTOM_TECH_TAG_LEN côté Rust

  // ── État : tags techniques ──────────────────────────────────────────────────

  let tBuiltin = $state<string[]>([]);
  let tCustom = $state<string[]>([]);
  let tDisabled = $state<string[]>([]); // clés en minuscules
  let tInput = $state("");
  let tError = $state("");
  let tBusy = $state(false);
  let tFilter = $state("");

  let tDisabledSet = $derived(new Set(tDisabled));

  // Même logique de dédoublonnage que pour les groupes : la liste intégrée
  // contient des variantes de casse (« MULTI » / « MULTi »…). Elles partagent
  // la même clé (minuscules) côté Rust et s'activent / se désactivent ensemble.
  let displayTechBuiltin = $derived.by(() => {
    const q = tFilter.trim().toLowerCase();
    const seen = new Set<string>();
    return tBuiltin.filter((t) => {
      const k = t.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return !q || k.includes(q);
    });
  });

  let uniqueTechBuiltinCount = $derived(
    new Set(tBuiltin.map((t) => t.toLowerCase())).size,
  );
  let activeTechBuiltinCount = $derived(
    uniqueTechBuiltinCount - tDisabledSet.size,
  );

  // ── État : providers ─────────────────────────────────────────────────────

  const MAX_PROVIDER_LEN = 15; // miroir de MAX_CUSTOM_PROVIDER_LEN côté Rust

  let pBuiltin = $state<string[]>([]);
  let pCustom = $state<string[]>([]);
  let pDisabled = $state<string[]>([]); // clés en minuscules
  let pInput = $state("");
  let pError = $state("");
  let pBusy = $state(false);
  let pFilter = $state("");

  let pDisabledSet = $derived(new Set(pDisabled));

  let displayProviderBuiltin = $derived.by(() => {
    const q = pFilter.trim().toLowerCase();
    const seen = new Set<string>();
    return pBuiltin.filter((t) => {
      const k = t.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return !q || k.includes(q);
    });
  });

  let uniqueProviderBuiltinCount = $derived(
    new Set(pBuiltin.map((t) => t.toLowerCase())).size,
  );
  let activeProviderBuiltinCount = $derived(
    uniqueProviderBuiltinCount - pDisabledSet.size,
  );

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
      const [groups, tags, providers] = await Promise.all([
        invoke<KnownGroups>("get_known_groups"),
        invoke<TechTags>("get_tech_tags"),
        invoke<Providers>("get_providers"),
      ]);
      builtin = groups.builtin;
      custom = groups.custom;
      tBuiltin = tags.builtin;
      tCustom = tags.custom;
      tDisabled = tags.disabled;
      pBuiltin = providers.builtin;
      pCustom = providers.custom;
      pDisabled = providers.disabled;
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

  // ── Actions : tags techniques ───────────────────────────────────────────────

  async function addTechTag() {
    if (tBusy) return;
    const name = tInput.trim();
    if (!name) {
      tError = "Saisissez un tag.";
      return;
    }
    tBusy = true;
    tError = "";
    try {
      tCustom = await invoke<string[]>("add_custom_tech_tag", { name });
      tInput = "";
      toasts.success(`Tag « ${name} » ajouté`);
    } catch (e) {
      tError = String(e);
    } finally {
      tBusy = false;
    }
  }

  async function removeTechTag(name: string) {
    if (tBusy) return;
    tBusy = true;
    try {
      tCustom = await invoke<string[]>("remove_custom_tech_tag", { name });
    } catch (e) {
      toasts.error(String(e));
    } finally {
      tBusy = false;
    }
  }

  async function toggleTechBuiltin(name: string) {
    if (tBusy) return;
    tBusy = true;
    try {
      const enabled = tDisabledSet.has(name.toLowerCase());
      tDisabled = await invoke<string[]>("set_tech_tag_enabled", {
        name,
        enabled,
      });
    } catch (e) {
      toasts.error(String(e));
    } finally {
      tBusy = false;
    }
  }

  function onTechKeydown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      addTechTag();
    }
  }

  // ── Actions : providers ──────────────────────────────────────────────────

  async function addProvider() {
    if (pBusy) return;
    const name = pInput.trim();
    if (!name) {
      pError = "Saisissez un sigle de provider.";
      return;
    }
    pBusy = true;
    pError = "";
    try {
      pCustom = await invoke<string[]>("add_custom_provider", { name });
      pInput = "";
      toasts.success(`Provider « ${name} » ajouté`);
    } catch (e) {
      pError = String(e);
    } finally {
      pBusy = false;
    }
  }

  async function removeProvider(name: string) {
    if (pBusy) return;
    pBusy = true;
    try {
      pCustom = await invoke<string[]>("remove_custom_provider", { name });
    } catch (e) {
      toasts.error(String(e));
    } finally {
      pBusy = false;
    }
  }

  async function toggleProviderBuiltin(name: string) {
    if (pBusy) return;
    pBusy = true;
    try {
      const enabled = pDisabledSet.has(name.toLowerCase());
      pDisabled = await invoke<string[]>("set_provider_enabled", {
        name,
        enabled,
      });
    } catch (e) {
      toasts.error(String(e));
    } finally {
      pBusy = false;
    }
  }

  function onProviderKeydown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      addProvider();
    }
  }
</script>

<section class="content-section">
  <header class="section-header">
    <div>
      {#if mode === "groups"}
        <h2 class="section-title">Groupes de release exclus</h2>
        <p class="section-desc">
          Ces groupes (ex : <code>SubsPlease</code>, <code>YIFY</code>) sont
          retirés du titre lors de l'analyse d'un fichier. Ajoutez ici ceux qui
          ne sont pas reconnus automatiquement.
        </p>
      {:else if mode === "tags"}
        <h2 class="section-title">Tags techniques exclus</h2>
        <p class="section-desc">
          Ces tags (ex : <code>MULTI</code>, <code>VOSTFR</code>,
          <code>x264</code>, <code>REMUX</code>) sont retirés du titre lors de
          l'analyse d'un fichier. Ajoutez ceux qui manquent, ou désactivez
          ceux que vous voulez conserver.
        </p>
      {:else}
        <h2 class="section-title">Providers exclus</h2>
        <p class="section-desc">
          Ces sigles de plateformes (ex : <code>AMZN</code>, <code>NF</code>,
          <code>ATVP</code>, <code>HMAX</code>) sont retirés du titre lors de
          l'analyse d'un fichier. Ajoutez ceux qui ne sont pas reconnus
          automatiquement, ou désactivez ceux que vous voulez conserver.
        </p>
      {/if}
    </div>
  </header>

  <div class="segmented" role="tablist" aria-label="Type d'exclusion">
    <button
      type="button"
      role="tab"
      class="segmented-btn"
      class:segmented-btn--active={mode === "groups"}
      aria-selected={mode === "groups"}
      onclick={() => (mode = "groups")}
    >
      Groupes de release
    </button>
    <button
      type="button"
      role="tab"
      class="segmented-btn"
      class:segmented-btn--active={mode === "tags"}
      aria-selected={mode === "tags"}
      onclick={() => (mode = "tags")}
    >
      Tags techniques
    </button>
    <button
      type="button"
      role="tab"
      class="segmented-btn"
      class:segmented-btn--active={mode === "providers"}
      aria-selected={mode === "providers"}
      onclick={() => (mode = "providers")}
    >
      Providers
    </button>
  </div>

  {#if loading}
    <div class="info-callout">Chargement…</div>
  {:else if loadError}
    <div class="info-callout info-callout--error">
      Impossible de charger la liste : {loadError}
      <button type="button" class="link-btn" onclick={load}>Réessayer</button>
    </div>
  {:else if mode === "groups"}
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
  {:else if mode === "tags"}
    <!-- ══ Tags techniques ═════════════════════════════════════════════════ -->

    <!-- ── Ajout ─────────────────────────────────────────────────────────── -->
    <div class="field-block">
      <div class="field-label">Ajouter un tag</div>
      <div class="add-row">
        <input
          type="text"
          class="text-input"
          class:text-input--error={!!tError}
          bind:value={tInput}
          oninput={() => (tError = "")}
          onkeydown={onTechKeydown}
          maxlength={MAX_LEN + 2}
          placeholder="ex : DUAL, SUBBED, WEBRiP…"
          aria-label="Tag technique à ajouter"
          aria-invalid={!!tError}
          disabled={tBusy}
        />
        <button
          type="button"
          class="add-btn"
          onclick={addTechTag}
          disabled={tBusy || !tInput.trim()}
        >
          <Plus class="w-3.5 h-3.5" />
          Ajouter
        </button>
      </div>
      {#if tError}
        <p class="field-error" role="alert">{tError}</p>
      {:else}
        <p class="field-hint">
          Insensible à la casse. Le tag est retiré comme <strong>mot entier</strong>
          n'importe où dans le nom (ex : <code>DUAL</code> retire
          <code>Film.DUAL.1080p</code> mais pas <code>DUALITY</code>).
          S'applique aux fichiers ajoutés ensuite.
        </p>
      {/if}
    </div>

    <!-- ── Tags perso ────────────────────────────────────────────────────── -->
    <div class="field-block">
      <div class="field-label">
        Vos tags <span class="count">{tCustom.length}</span>
      </div>
      {#if tCustom.length === 0}
        <div class="info-callout">Aucun tag personnalisé pour le moment.</div>
      {:else}
        <ul class="chip-list">
          {#each tCustom as t (t)}
            <li class="chip chip--custom">
              <span class="chip-text">{t}</span>
              <button
                type="button"
                class="chip-remove"
                onclick={() => removeTechTag(t)}
                disabled={tBusy}
                aria-label={`Supprimer le tag ${t}`}
                title="Supprimer"
              >
                <X class="w-3 h-3" />
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>

    <!-- ── Tags intégrés (activables / désactivables) ────────────────────── -->
    <div class="field-block">
      <div class="field-label field-label--row">
        <span>
          Tags intégrés
          <span class="count">{activeTechBuiltinCount}/{uniqueTechBuiltinCount}</span>
        </span>
        <span class="field-note">cliquer pour activer / désactiver</span>
      </div>

      <div class="search-wrap">
        <Search class="w-3 h-3 search-icon" />
        <input
          type="text"
          class="text-input text-input--search"
          bind:value={tFilter}
          placeholder="Filtrer la liste…"
          aria-label="Filtrer les tags intégrés"
        />
      </div>

      <div class="builtin-box">
        {#if displayTechBuiltin.length === 0}
          <div class="empty">Aucun résultat pour « {tFilter} ».</div>
        {:else}
          <ul class="chip-list">
            {#each displayTechBuiltin as t (t.toLowerCase())}
              {@const off = tDisabledSet.has(t.toLowerCase())}
              <li>
                <button
                  type="button"
                  class="chip chip--toggle"
                  class:chip--off={off}
                  onclick={() => toggleTechBuiltin(t)}
                  disabled={tBusy}
                  aria-pressed={!off}
                  title={off
                    ? "Désactivé — sera conservé dans le titre"
                    : "Actif — sera retiré du titre"}
                >
                  {t}
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
      {#if tDisabled.length > 0}
        <p class="field-hint">
          {tDisabled.length} tag{tDisabled.length > 1 ? "s" : ""} intégré{tDisabled.length > 1 ? "s" : ""}
          désactivé{tDisabled.length > 1 ? "s" : ""} (barré{tDisabled.length > 1 ? "s" : ""}).
        </p>
      {/if}
    </div>
  {:else}
    <!-- ══ Providers ═══════════════════════════════════════════════════════ -->

    <!-- ── Ajout ─────────────────────────────────────────────────────────── -->
    <div class="field-block">
      <div class="field-label">Ajouter un provider</div>
      <div class="add-row">
        <input
          type="text"
          class="text-input"
          class:text-input--error={!!pError}
          bind:value={pInput}
          oninput={() => (pError = "")}
          onkeydown={onProviderKeydown}
          maxlength={MAX_PROVIDER_LEN + 2}
          placeholder="ex : ATVP, HMAX, CR…"
          aria-label="Sigle de provider à ajouter"
          aria-invalid={!!pError}
          disabled={pBusy}
        />
        <button
          type="button"
          class="add-btn"
          onclick={addProvider}
          disabled={pBusy || !pInput.trim()}
        >
          <Plus class="w-3.5 h-3.5" />
          Ajouter
        </button>
      </div>
      {#if pError}
        <p class="field-error" role="alert">{pError}</p>
      {:else}
        <p class="field-hint">
          Insensible à la casse. Le sigle est retiré comme <strong>mot entier</strong>
          n'importe où dans le nom (ex : <code>ATVP</code> retire
          <code>Show.S01E01.ATVP.WEB-DL</code> mais pas <code>ATVPX</code>).
          S'applique aux fichiers ajoutés ensuite.
        </p>
      {/if}
    </div>

    <!-- ── Providers perso ───────────────────────────────────────────────── -->
    <div class="field-block">
      <div class="field-label">
        Vos providers <span class="count">{pCustom.length}</span>
      </div>
      {#if pCustom.length === 0}
        <div class="info-callout">
          Aucun provider personnalisé pour le moment.
        </div>
      {:else}
        <ul class="chip-list">
          {#each pCustom as p (p)}
            <li class="chip chip--custom">
              <span class="chip-text">{p}</span>
              <button
                type="button"
                class="chip-remove"
                onclick={() => removeProvider(p)}
                disabled={pBusy}
                aria-label={`Supprimer le provider ${p}`}
                title="Supprimer"
              >
                <X class="w-3 h-3" />
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>

    <!-- ── Providers intégrés (activables / désactivables) ─────────────────── -->
    <div class="field-block">
      <div class="field-label field-label--row">
        <span>
          Providers intégrés
          <span class="count">{activeProviderBuiltinCount}/{uniqueProviderBuiltinCount}</span>
        </span>
        <span class="field-note">cliquer pour activer / désactiver</span>
      </div>

      <div class="search-wrap">
        <Search class="w-3 h-3 search-icon" />
        <input
          type="text"
          class="text-input text-input--search"
          bind:value={pFilter}
          placeholder="Filtrer la liste…"
          aria-label="Filtrer les providers intégrés"
        />
      </div>

      <div class="builtin-box">
        {#if displayProviderBuiltin.length === 0}
          <div class="empty">Aucun résultat pour « {pFilter} ».</div>
        {:else}
          <ul class="chip-list">
            {#each displayProviderBuiltin as p (p.toLowerCase())}
              {@const off = pDisabledSet.has(p.toLowerCase())}
              <li>
                <button
                  type="button"
                  class="chip chip--toggle"
                  class:chip--off={off}
                  onclick={() => toggleProviderBuiltin(p)}
                  disabled={pBusy}
                  aria-pressed={!off}
                  title={off
                    ? "Désactivé — sera conservé dans le titre"
                    : "Actif — sera retiré du titre"}
                >
                  {p}
                </button>
              </li>
            {/each}
          </ul>
        {/if}
      </div>
      {#if pDisabled.length > 0}
        <p class="field-hint">
          {pDisabled.length} provider{pDisabled.length > 1 ? "s" : ""} intégré{pDisabled.length > 1 ? "s" : ""}
          désactivé{pDisabled.length > 1 ? "s" : ""} (barré{pDisabled.length > 1 ? "s" : ""}).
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

  .segmented {
    display: inline-flex;
    gap: 2px;
    padding: 2px;
    margin-bottom: 24px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-panel);
  }
  .segmented-btn {
    padding: 5px 12px;
    border-radius: calc(var(--radius-sm) - 2px);
    border: none;
    background: transparent;
    color: var(--color-subtext);
    font-family: "Geist Mono", monospace;
    font-size: 10px;
    cursor: pointer;
    transition: background 0.12s, color 0.12s;
  }
  .segmented-btn:hover {
    color: var(--color-text);
  }
  .segmented-btn--active {
    background: color-mix(in srgb, var(--color-accent) 14%, var(--color-panel));
    color: var(--color-text);
  }

  .chip--toggle {
    cursor: pointer;
    transition: background 0.1s, border-color 0.1s, color 0.1s, opacity 0.1s;
  }
  .chip--toggle:hover:not(:disabled) {
    border-color: var(--color-subtext);
    color: var(--color-text);
  }
  .chip--toggle:disabled {
    cursor: default;
  }
  .chip--off {
    opacity: 0.5;
    text-decoration: line-through;
    border-style: dashed;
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