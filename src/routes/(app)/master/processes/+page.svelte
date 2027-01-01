<script lang="ts">
	import CodeScreen from '#lib/components/CodeScreen.svelte';
	import { LIST_COLUMNS } from '#lib/columns.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<CodeScreen id="processes" noun="공정" rows={data.rows} columns={LIST_COLUMNS.processes} writable={data.writable} />
