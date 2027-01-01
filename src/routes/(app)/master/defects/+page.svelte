<script lang="ts">
	import CodeScreen from '#lib/components/CodeScreen.svelte';
	import { LIST_COLUMNS } from '#lib/columns.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<CodeScreen id="defects" noun="불량" rows={data.rows} columns={LIST_COLUMNS.defects} writable={data.writable} />
