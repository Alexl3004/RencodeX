<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import { X } from "@lucide/svelte";

  let {
    team,
    previewSeries,
  }: {
    team: string;
    previewSeries: string;
  } = $props();
</script>

<div class="tab">
  <!-- ── En-tête ─────────────────────────────────────────────────────────── -->
  <header class="head">
    <div class="head-left">
      <div class="head-accent"></div>
      <div class="head-text">
        <h2>Team</h2>
        <p>
          Le nom de la team est inséré dans le nom de fichier à la position
          définie dans l'onglet « Ordre des tags ». Laissez vide pour l'exclure.
        </p>
      </div>
    </div>
  </header>

  <!-- ── Saisie ──────────────────────────────────────────────────────────── -->
  <section class="card">
    <label class="card-title" for="team-input">Nom de la team</label>
    <div class="input-wrap">
      <input
        id="team-input"
        type="text"
        value={team}
        oninput={(e: Event) =>
          encoder.setTeam((e.target as HTMLInputElement).value)}
        placeholder="ex : SubsPlease, Erai-raws…"
        class="sel"
        autocomplete="off"
        spellcheck="false"
      />
      {#if team}
        <button
          type="button"
          class="icon"
          aria-label="Effacer le nom de la team"
          title="Effacer"
          onclick={() => encoder.setTeam("")}
        >
          <X class="ico-sm" />
        </button>
      {/if}
    </div>
  </section>

  <!-- ── Aperçu ──────────────────────────────────────────────────────────── -->
  {#if team}
    <section class="card">
      <div class="card-title">Aperçu en direct</div>
      <div class="pv-result">
        <span class="pv-result-label">TAG INSÉRÉ</span>
        <span class="pv-tag">{team}</span>
      </div>
      <div class="pv-name">{previewSeries}</div>
    </section>
  {:else}
    <div class="callout" role="note">
      Aucune team définie — le tag sera ignoré même s'il est activé dans
      l'ordre.
    </div>
  {/if}
</div>

<style>
  .tab {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 20px 22px 28px;
    color: var(--color-text);
  }

  /* ── En-tête ───────────────────────────────────────────────────────────── */
  .head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
  }
  .head-left {
    display: flex;
    gap: 10px;
    min-width: 0;
  }
  .head-accent {
    width: 3px;
    border-radius: 2px;
    background: var(--color-accent);
    flex-shrink: 0;
  }
  h2 {
    margin: 0 0 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
  }
  .head-text p {
    margin: 0;
    font-size: var(--fs-xs);
    line-height: 1.55;
    color: var(--color-subtext);
    max-width: 64ch;
  }

  /* ── Cartes ────────────────────────────────────────────────────────────── */
  .card {
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .card-title {
    display: flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-subtext);
  }

  /* ── Champ ─────────────────────────────────────────────────────────────── */
  .input-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .sel {
    flex: 1 1 auto;
    min-width: 0;
    background: var(--color-surface);
    color: var(--color-text);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-xs);
    padding: 7px 10px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    transition:
      border-color calc(0.12s * var(--motion-scale, 1)),
      box-shadow calc(0.12s * var(--motion-scale, 1));
  }
  .sel::placeholder {
    color: var(--color-subtext2);
  }
  .sel:hover {
    border-color: var(--color-subtext);
  }
  .sel:focus-visible {
    outline: none;
    border-color: var(--color-accent);
    box-shadow: 0 0 0 2px
      color-mix(in srgb, var(--color-accent) 22%, transparent);
  }
  .icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--radius-xs);
    color: var(--color-subtext);
    cursor: pointer;
    transition: all calc(0.1s * var(--motion-scale, 1));
  }
  .icon:hover {
    background: var(--color-panel2);
    border-color: var(--color-border);
    color: var(--color-text);
  }
  :global(.ico-sm) {
    width: 12px;
    height: 12px;
    flex-shrink: 0;
  }

  /* ── Aperçu ────────────────────────────────────────────────────────────── */
  .pv-result {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 12px 18px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
  }
  .pv-result-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
  }
  .pv-tag {
    font-family: var(--font-mono), monospace;
    font-size: 22px;
    font-weight: 800;
    letter-spacing: 0.02em;
    color: var(--color-accent);
    line-height: 1.1;
    word-break: break-all;
  }
  .pv-name {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    line-height: 1.5;
    word-break: break-all;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
  }

  .callout {
    padding: 10px 12px;
    border-radius: var(--radius-sm);
    border: 1px dashed var(--color-border);
    background: var(--color-panel);
    font-size: var(--fs-xs);
    line-height: 1.55;
    color: var(--color-subtext);
  }
</style>
