<script lang="ts">
	import type { Col } from '#lib/columns.ts';
	import { call } from '#lib/call.ts';
	import Grid, { type GridRow } from '#lib/components/Grid.svelte';
	import Lookup from '#lib/components/Lookup.svelte';
	import RowActions from '#lib/components/RowActions.svelte';
	import Screen, { type Notice } from '#lib/components/Screen.svelte';
	import { LineSet } from '#lib/lines.svelte.ts';
	import { REQUIREMENT_COLUMNS } from '#lib/views.ts';

	const lines = new LineSet();
	let lookup: Lookup;
	let result = $state.raw<GridRow[] | null>(null);
	let notice = $state<Notice>(null);
	let busy = $state(false);
	let onlyShort = $state(false);
	const shown = $derived((result ?? []).filter((r) => !onlyShort || Number(r.short) > 0));
	const WANTED: Col[] = [
		{ field: 'item_code', header: '생산품코드', width: 130 },
		{ field: 'item_name', header: '생산품명', width: 220 },
		{ field: 'unit', header: '단위', width: 80, align: 'center' },
		{ field: 'qty', header: '만들 수량', width: 120, type: 'number', as: 'qty', sum: true, edit: true, required: true }
	];
	async function query() {
		busy = true;
		const answer = await call<GridRow[]>('query', { rows: lines.rows }, { refresh: false });
		busy = false;
		notice = answer.ok ? null : { tone: 'bad', text: answer.message };
		if (answer.ok) result = answer.result;
	}
</script>

<Screen
	id="requirements"
	{notice}
	{busy}
	query={lines.rows.length > 0 && query}
	rowsOnGrid
>
	<div class="flex flex-wrap items-center justify-end gap-1.5">
		<h2 class="mr-auto font-semibold">만들 생산품</h2>
		<RowActions
			{busy}
			addRow={() => lookup.open()}
			removeRow={lines.targets.length && (() => lines.remove())}
			revertRow={lines.revertible && lines.revert}
		/>
	</div>
	<Grid
		label="만들 생산품"
		rows={lines.rows}
		columns={WANTED}
		rowKey="key"
		height={170}
		filter={false}
		selected={lines.selected}
		onselect={(row) => (lines.selected = String(row.key))}
		onedit={lines.edit}
		onrows={(keys) => (lines.picked = keys as string[])}
		empty="행추가로 생산품을 넣고 수량을 적은 뒤 조회를 누르세요."
	/>
	<div class="flex items-center gap-4">
		<h2 class="font-semibold">필요한 자재</h2>
		<label class="flex items-center gap-1.5"><input type="checkbox" class="size-4 accent-primary" bind:checked={onlyShort} />부족한 것만</label>
	</div>
	<Grid label="필요한 자재" rows={shown} columns={REQUIREMENT_COLUMNS} height="fill" empty={result ? '부족한 자재가 없습니다.' : '조회를 누르면 계산합니다.'}
	>
		{#snippet note()}
			오늘 쓰는 BOM으로 계산합니다. 반제품은 가용 재고를 뺀 부족분만 아래 단계로 펼칩니다. 다른 오더가 쓰려는 재고는 구분하지 못하니, 여러 생산품을 함께 만들면 한 번에 넣어 조회하세요.
		{/snippet}
	</Grid>
</Screen>
<Lookup bind:this={lookup} kind="items" filter="make,outsource" title="생산품 찾기" multiple onpick={(found) => lines.add(...found.map((f) => ({ item_id: f.id, item_code: f.code, item_name: f.name, unit: f.unit, qty: '1' })))} />
