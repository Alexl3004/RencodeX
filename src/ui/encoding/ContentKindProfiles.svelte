<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import { Button, Select, SettingGroup, SettingRow } from "#components/base";
  import { Clapperboard, Film, Sparkles, Tv } from "@lucide/svelte";
  import {
    PROFILE_KEYS, PROFILE_LABELS, PROFILE_FALLBACK, type ProfileKey,
  } from "#lib/stores/encoding/contentProfiles";

  let profiles = $derived(encoder.contentProfiles);
  let presets = $derived(encoder.allEncodePresets());
  let hasAny = $derived(Object.keys(profiles).length > 0);

  const presetExists = (id: string | undefined) => !!id && presets.some((p) => p.id === id);

  function onPick(kind: ProfileKey, value: string) {
    encoder.setContentProfile(kind, value || null);
  }
</script>

<SettingGroup
  title="Profils par type de contenu"
  description="Choisissez un préréglage par défaut pour chaque type. Le type est détecté automatiquement ; en cas d'erreur, corrigez-le par clic droit sur le fichier › Type de contenu. Les profils d'animation (hors animé japonais) se reconnaissent au nom du fichier ou à un dossier « Animation » ; sans profil d'animation, celui du film ou de la série s'applique."
>
  {#each PROFILE_KEYS as kind (kind)}
    {@const id = profiles[kind]}
    {@const missing = !!id && !presetExists(id)}
    {@const fallback = PROFILE_FALLBACK[kind]}
    <SettingRow
      title={PROFILE_LABELS[kind]}
      description={missing ? "Ce préréglage n'existe plus : profil ignoré." : undefined}
      descriptionTone="warn"
    >
      {#snippet icon()}
        {#if kind === "anime"}<Sparkles class="ico-sm" aria-hidden="true" />
        {:else if kind === "series" || kind === "animation_series"}<Tv class="ico-sm" aria-hidden="true" />
        {:else if kind === "animation_movie"}<Film class="ico-sm" aria-hidden="true" />
        {:else}<Clapperboard class="ico-sm" aria-hidden="true" />{/if}
      {/snippet}
      <Select
        class="min-w-50 max-w-70"
        value={id ?? ""}
        onchange={(v) => onPick(kind, v)}
        aria-label="Préréglage pour {PROFILE_LABELS[kind]}"
        invalid={missing}
        options={[
          { value: "", label: fallback ? `Comme « ${PROFILE_LABELS[fallback]} »` : "Aucun profil" },
          ...(missing && id ? [{ value: id, label: "⚠ Préréglage introuvable" }] : []),
          ...presets.map((p) => ({ value: p.id, label: p.label })),
        ]}
      />
    </SettingRow>
  {/each}

  {#if hasAny}
    <SettingRow title="Retirer tous les profils" description="Chaque type reprend le comportement par défaut.">
      <Button variant="secondary" onclick={() => encoder.resetContentProfiles()}>Retirer</Button>
    </SettingRow>
  {/if}
</SettingGroup>
