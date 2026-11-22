<script lang="ts">
  interface Props {
    checked: boolean;
    onchange: (checked: boolean) => void;
    /** Nom accessible (reprendre le titre de la ligne). */
    label: string;
    disabled?: boolean;
  }

  let { checked, onchange, label, disabled = false }: Props = $props();
</script>

<!-- Styles : .toggle dans app.css. -->
<!-- style-allow : composant de base (interrupteur) --><button
  type="button"
  role="switch"
  aria-checked={checked}
  aria-label={label}
  {disabled}
  class="toggle"
  class:on={checked}
  onclick={() => onchange(!checked)}
></button>
