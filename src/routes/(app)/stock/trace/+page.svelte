<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { FileText } from '@lucide/svelte';
	import { choices, type Col } from '#lib/columns.ts';
	import Grid, { type GridRow } from '#lib/components/Grid.svelte';
	import LookupField from '#lib/components/LookupField.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import { docHref } from '#lib/doc-kinds.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let picked = $state<{ id: number; code: string; name: string } | null>(null);
	const item = $derived(picked ?? (data.lot && { id: data.lot.item_id, code: data.lot.item_code, name: data.lot.item_name }));
	let selected = $state.raw<GridRow | null>(null);
	const href = $derived(docHref(selected, page.data.screens));

	/** 단계는 들여 써서 보인다. */
	const rows = (direction: string) =>
		data.rows.filter((r) => r.direction === direction).map((r) => ({ ...r, step: `${'　'.repeat(r.level - 1)}${r.level}` }));
	const columns = (kind: Col): Col[] => [
		{ field: 'step', header: '단계', width: 90 },
		kind,
		{ field: 'item_code', header: '품목코드', width: 120 },
		{ field: 'item_name', header: '품목명', width: 190 },
		{ field: 'lot_no', header: '로트번호', width: 135 },
		{ field: 'qty', header: '수량', width: 100, type: 'number', as: 'qty' },
		{ field: 'unit', header: '단위', width: 75, align: 'center' },
		{ field: 'no', header: '전표번호', width: 135 },
		{ field: 'doc_date', header: '전표일', width: 115, type: 'date', align: 'center' },
		{ field: 'partner_name', header: '거래처', width: 160 }
	];
	const BACK = columns({ field: 'kind', header: '구분', width: 110, align: 'center', choices: choices({ material: '들어간 자재', receipt: ['입고', 'info'] }) });
	const FORWARD = columns({ field: 'kind', header: '구분', width: 110, align: 'center', choices: choices({ product: '만든 제품', shipment: ['출고', 'ok'] }) });
</script>

<Screen id="trace" query={() => invalidateAll()}>
	{#snippet extra()}
		<a class="btn" aria-disabled={!href} {href}><FileText size={15} />전표 열기</a>
	{/snippet}
	<section class="card grid gap-x-8 gap-y-2 md:grid-cols-2">
		<LookupField label="품목" kind="items" required text={item ? `${item.code} ${item.name}` : ''} onpick={(i) => (picked = i)} />
		<LookupField
			label="로트번호"
			kind="lots"
			required
			disabled={!item}
			headers={['로트번호', '날짜', '가용', '불량']}
			filter={String(item?.id ?? '')}
			text={data.lot && data.lot.item_id === item?.id ? data.lot.lot_no : ''}
			onpick={async (lot) => {
				await goto(`?lot=${lot.id}`, { reset: false });
				picked = null;
				selected = null;
			}}
		/>
	</section>
	{#if data.lot}
		<h2 class="font-semibold">{data.lot.item_name} {data.lot.lot_no}에 들어간 자재</h2>
		<Grid label="들어간 자재" rows={rows('back')} columns={BACK} height={300} filter={false} onselect={(r) => (selected = r)} empty="이 로트에 들어간 자재나 입고 기록이 없습니다." />
		<h2 class="font-semibold">{data.lot.item_name} {data.lot.lot_no}이 들어간 제품과 고객</h2>
		<Grid label="들어간 제품과 고객" rows={rows('forward')} columns={FORWARD} height="fill" filter={false} onselect={(r) => (selected = r)} empty="이 로트를 쓴 제품이나 출고가 없습니다."
		>
			{#snippet note()}
				제조오더와 외주 발주 단위로 잇습니다. 한 오더에서 쓴 자재 로트와 만든 제품 로트는 모두 이어진 것으로 봅니다.
			{/snippet}
		</Grid>
	{:else}
		<p class="text-muted">품목과 로트번호를 고르세요. 로트재고조회에서 바로 넘어올 수도 있습니다.</p>
	{/if}
</Screen>
