<script lang="ts">
	import { untrack } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import type { Col } from '#lib/columns.ts';
	import Grid from '#lib/components/Grid.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import SearchBar from '#lib/components/SearchBar.svelte';
	import { filterRows } from '#lib/filter.ts';
	import { LineForm } from '#lib/line-form.svelte.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	/** 단가를 고치면 저절로 고른 줄이 된다. */
	const form = new LineForm(untrack(() => data.rows));
	beforeNavigate((nav) => form.guard(nav));
	let keyword = $state('');
	let from = $state('');
	let to = $state('');
	const sale = $derived(data.screen === 'sales-provisional');
	const shown = $derived(
		filterRows(form.lines.rows, keyword, ['no', 'partner_code', 'partner_name', 'item_code', 'item_name']).filter(
			(r) => (!from || String(r.doc_date) >= from) && (!to || String(r.doc_date) <= to)
		)
	);
	const chosen = $derived(form.lines.rows.filter((r) => r.checked));
	const all = $derived(shown.length > 0 && shown.every((r) => r.checked));

	function edit(key: unknown, field: string, value: unknown) {
		form.lines.edit(key, field, value);
		if (field === 'new_price') form.lines.edit(key, 'checked', true);
	}
	const COLUMNS = $derived.by((): Col[] => [
		{ field: 'checked', header: '선택', width: 60, align: 'center', type: 'check' },
		{ field: 'no', header: '전표번호', width: 135 },
		{ field: 'doc_date', header: sale ? '수주일' : '발주일', width: 115, type: 'date', align: 'center' },
		{ field: 'partner_name', header: sale ? '고객' : '업체', width: 160 },
		{ field: 'item_code', header: '품목코드', width: 120 },
		{ field: 'item_name', header: '품목명', width: 190 },
		{ field: 'unit', header: '단위', width: 75, align: 'center' },
		{ field: 'qty', header: '수량', width: 95, type: 'number' },
		{ field: 'done_qty', header: sale ? '출고 수량' : '입고 수량', width: 110, type: 'number' },
		{ field: 'price', header: '가단가', width: 105, type: 'number' },
		{ field: 'new_price', header: '확정 단가', width: 115, type: 'number', edit: data.writable, required: true },
		{ field: 'today_price', header: '오늘 적용 단가', width: 130, type: 'number' }
	]);
	async function save() {
		const count = chosen.length;
		if (!confirm(`${count}건을 진단가로 바꿀까요? 이어진 입고, 출고, 반품의 금액도 바뀝니다.`)) return;
		if ((await form.run('save', { rows: chosen }, `${count}건을 진단가로 바꿨습니다.`)) !== null) form.lines.load(data.rows);
	}
</script>

<Screen
	id={data.screen}
	notice={form.notice}
	busy={form.busy}
	query={() => form.query(() => data.rows)}
	save={data.writable && chosen.length > 0 && save}
	cancel={form.lines.dirty && (() => form.lines.reset())}
>
	<div class="flex items-center gap-2">
		<span class="note">{sale ? '수주일' : '발주일'}</span>
		<input type="date" class="field w-40!" aria-label="시작일" bind:value={from} /> ~
		<input type="date" class="field w-40!" aria-label="종료일" bind:value={to} />
		<button type="button" class="btn ml-auto" disabled={shown.length === 0 || !data.writable} onclick={() => shown.forEach((r) => form.lines.edit(r.key, 'checked', !all))}>
			{all ? '모두 빼기' : '모두 고르기'}
		</button>
	</div>
	<SearchBar bind:keyword placeholder="업체, 품목, 전표번호로 찾기" excel={false} />
	<Grid
		label="가단가 목록"
		rows={shown}
		columns={COLUMNS}
		rowKey="key"
		height="calc(100vh - 330px)"
		filter={false}
		onedit={data.writable ? edit : undefined}
		empty="가단가인 {sale ? '수주' : '발주'}가 없습니다."
	/>
	<p class="note">확정 단가는 원래 {sale ? '수주일' : '발주일'}부터 적용하는 단가 이력이 됩니다. 이미 마감한 전표가 이어져 있으면 바꿀 수 없습니다.</p>
</Screen>
