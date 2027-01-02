<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { FileText, GitBranch, ListChecks } from '@lucide/svelte';
	import Grid, { type GridRow } from '#lib/components/Grid.svelte';
	import PeriodBar from '#lib/components/PeriodBar.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import SearchBar from '#lib/components/SearchBar.svelte';
	import { docHref, docKind, type DocKindId } from '#lib/doc-kinds.ts';
	import { show } from '#lib/formats.svelte.ts';
	import { filterRows } from '#lib/filter.ts';
	import { SCREENS, screenPath } from '#lib/screens.ts';
	import { VIEWS, viewColumns, type View } from '#lib/views.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const view: View = $derived(VIEWS[data.id]);
	const BATCH: Partial<Record<string, DocKindId[]>> = { 'open-orders': ['receipt', 'subcontract_receipt'], due: ['shipment'] };
	let keyword = $state('');
	let values = $state<Record<string, string>>({});
	let selected = $state.raw<GridRow | null>(null);
	const shown = $derived(filterRows(data.rows, keyword, view.search, values));
	const href = $derived(docHref(selected, page.data.screens));
	const total = $derived(shown.reduce((sum, r) => sum + Number(r.amount ?? 0), 0));
	$effect.pre(() => {
		void data.id;
		keyword = '';
		values = {};
		selected = null;
	});
</script>

<Screen id={data.id} query={() => invalidateAll()}>
	{#snippet extra()}
		{#each BATCH[data.id] ?? [] as kind (kind)}
			{const def = $derived(docKind(kind))}
			{#if page.data.screens.includes(def.screen)}
				<a class="btn" href="{screenPath(SCREENS.find((s) => s.id === def.screen)!)}/batch"><ListChecks size={15} />{def.batch}</a>
			{/if}
		{/each}
		{#if data.id === 'lots'}
			<a class="btn" aria-disabled={!selected?.lot_id} href={selected?.lot_id ? `/stock/trace?lot=${selected.lot_id}` : undefined}><GitBranch size={15} />로트 추적</a>
		{:else if view.columns.some((c) => c.field === 'no')}
			<a class="btn" aria-disabled={!href} {href}><FileText size={15} />전표 열기</a>
		{/if}
	{/snippet}
	<SearchBar bind:keyword bind:values filters={view.filters} placeholder="품목, 전표번호, 거래처로 찾기">
		{#if data.period}<PeriodBar period={data.period} unit={view.period} label={view.period === 'month' ? '마감월' : '기간'} />{/if}
	</SearchBar>
	<Grid
		label="조회 결과"
		audit={view.audit}
		rows={shown}
		columns={viewColumns(data.id, data.price)}
		paged
		height="fill"
		selected={selected?.id}
		onselect={(row) => (selected = row)}
		empty={view.empty}
	>
		{#snippet note()}
			{data.rows.length === shown.length ? '' : `${data.rows.length}건 중 `}{shown.length}건{view.period === 'month' ? `, 합계 ${show(total.toFixed(2), 'amount')}원` : ''}{view.note ? `. ${view.note}` : ''}
		{/snippet}
	</Grid>
</Screen>
