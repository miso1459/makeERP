<script lang="ts">
	import type { Tone } from '#lib/columns.ts';

	let { label, tone = 'plain' }: { label: string; tone?: Tone } = $props();
</script>

{#if label}<span class="badge badge-{tone}">{label}</span>{/if}
