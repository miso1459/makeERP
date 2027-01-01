<script lang="ts">
	let { label, checked, onchange }: { label: string; checked: boolean; onchange: (value: boolean) => void } = $props();
</script>

<input
	type="checkbox"
	class="size-4 accent-primary align-middle"
	aria-label={label}
	{checked}
	onclick={(event) => event.stopPropagation()}
	onchange={(event) => onchange(event.currentTarget.checked)}
/>
