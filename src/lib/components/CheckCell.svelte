<script lang="ts">
	let { label, checked, disabled = false, onchange }: { label: string; checked: boolean; disabled?: boolean; onchange: (value: boolean) => void } = $props();
</script>

<input
	type="checkbox"
	class="size-4 accent-primary align-middle"
	aria-label={label}
	{checked}
	{disabled}
	onclick={(event) => event.stopPropagation()}
	onchange={(event) => onchange(event.currentTarget.checked)}
/>
