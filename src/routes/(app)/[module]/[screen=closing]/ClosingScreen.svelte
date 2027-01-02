<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { Lock, LockOpen } from '@lucide/svelte';
	import { PRICE_KIND, type Col } from '#lib/columns.ts';
	import Grid from '#lib/components/Grid.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import { CLOSING_SCREENS, closingColumns } from '#lib/doc-columns.ts';
	import { DOC_KINDS } from '#lib/doc-kinds.ts';
	import { show as showNumber } from '#lib/formats.svelte.ts';
	import { EditForm } from '#lib/form.svelte.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	const info = $derived(CLOSING_SCREENS[data.screen]);
	const form = new EditForm({ remark: '' });
	/** 이번 마감에서 뺀 줄 */
	let skipped = $state.raw(new Set<number>());

	const rows = $derived(data.lines.map((l) => ({ ...l, checked: !skipped.has(l.id) })));
	const taken = $derived(rows.filter((r) => r.checked));
	const sum = (kinds: string[]) => taken.filter((l) => kinds.includes(l.kind)).reduce((t, l) => t + Number(l.amount), 0);
	const net = $derived(taken.reduce((t, l) => t + Number(l.amount), 0) - Number(data.closing ? data.closing.carry_in : data.carry_in));
	const carry = $derived(data.screen === 'sub-closing' && net < 0);
	const won = (value: number) => `${showNumber((value || 0).toFixed(2), 'amount')}원`; // -0을 0으로

	const LINES = $derived.by((): Col[] => [
		...(data.partner && data.writable ? [{ field: 'checked', header: '넣기', width: 60, align: 'center', type: 'check' } as Col] : []),
		{ field: 'kind', header: '전표', width: 105, align: 'center', choices: DOC_KINDS.map((k) => ({ value: k.id, label: k.name })) },
		{ field: 'no', header: '전표번호', width: 135 },
		{ field: 'doc_date', header: '전표일', width: 115, type: 'date', align: 'center' },
		{ field: 'item_code', header: '품목코드', width: 120 },
		{ field: 'item_name', header: '품목명', width: 190 },
		{ field: 'unit', header: '단위', width: 75, align: 'center' },
		{ field: 'qty', header: '수량', width: 100, type: 'number', as: 'qty' },
		{ field: 'price', header: '단가', width: 105, type: 'number', as: 'price' },
		{ field: 'price_kind', header: '단가구분', width: 105, align: 'center', choices: PRICE_KIND },
		{ field: 'amount', header: '금액', width: 120, type: 'number', as: 'amount', sum: true }
	]);
	const PARTNERS: Col[] = $derived([
		{ field: 'code', header: `${info.partner}코드`, width: 110 },
		{ field: 'name', header: info.partner, width: 180 },
		{ field: 'line_count', header: '줄 수', width: 80, type: 'number' },
		{ field: 'amount', header: '금액', width: 120, type: 'number', as: 'amount', sum: true }
	]);

	async function show(query: Record<string, unknown>) {
		skipped = new Set();
		form.load({ remark: '' });
		form.notice = null;
		await goto(`?${new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]))}`, { reset: false });
	}
	const check = (keys: unknown[], _: string, on: boolean) => {
		const next = new Set(skipped);
		for (const key of keys as number[]) if (on) next.delete(key);
		else next.add(key);
		skipped = next;
	};
	async function save() {
		const { partner, month } = data;
		const id = await form.run<number>(
			'save',
			{ partner_id: partner!.id, month, remark: form.value.remark, lines: taken.map((l) => l.id) },
			`${partner!.name}의 ${month} 마감을 했습니다.`
		);
		if (!id) return;
		const { notice } = form;
		await show({ month, id });
		form.notice = notice;
	}
	async function cancel() {
		const { closing } = data;
		if (!confirm(`${closing!.partner_name}의 ${closing!.month} 마감을 취소할까요?`)) return;
		if ((await form.run('cancel', { id: closing!.id, version: closing!.version }, '마감을 취소했습니다.')) === null) return;
		const { notice } = form;
		await show({ month: closing!.month, partner: closing!.partner_id });
		form.notice = notice;
	}
</script>

<Screen id={data.screen} notice={form.notice} busy={form.busy} query={() => invalidateAll()}>
	{#snippet extra()}
		<button type="button" class="btn btn-primary" disabled={!data.writable || !data.partner || taken.length === 0 || form.busy} onclick={save}><Lock size={15} />마감</button>
		<button type="button" class="btn btn-danger" disabled={!data.writable || !data.closing || form.busy} onclick={cancel}><LockOpen size={15} />마감 취소</button>
	{/snippet}
	<div class="grid gap-4 xl:grid-cols-[2fr_3fr]">
		<section class="flex min-w-0 flex-col gap-2">
			<div class="flex items-center gap-2">
				<h2 class="font-semibold">마감할 {info.partner}</h2>
				<input type="month" class="field ml-auto w-40!" aria-label="마감월" value={data.month} onchange={(e) => e.currentTarget.value && show({ month: e.currentTarget.value })} />
			</div>
			<Grid
				label="마감할 {info.partner}"
				rows={data.partners}
				columns={PARTNERS}
				height={220}
				filter={false}
				selected={data.partner?.id}
				onselect={(row) => show({ month: data.month, partner: row.id })}
				empty="{data.month} 말까지 마감하지 않은 전표가 없습니다."
			/>
		</section>
		<section class="flex min-w-0 flex-col gap-2">
			<h2 class="flex h-8 items-center font-semibold">마감한 내역</h2>
			<Grid
				label="마감한 내역"
				audit
				rows={data.closings}
				columns={closingColumns(data.screen)}
				height={220}
				filter={false}
				selected={data.closing?.id}
				onselect={(row) => show({ month: row.month, id: row.id })}
				empty="마감한 내역이 없습니다."
			/>
		</section>
	</div>
	{#if data.partner || data.closing}
		<section class="card flex flex-wrap items-center gap-x-8 gap-y-2">
			<h2 class="text-base font-semibold">{data.partner?.name ?? data.closing!.partner_name} {data.closing?.month ?? data.month}</h2>
			<span>{info.plus} {won(sum(['receipt', 'subcontract_receipt', 'shipment']))}</span>
			<span>{info.back} {won(-sum(['purchase_return', 'sales_return']))}</span>
			{#if data.screen === 'sub-closing'}
				<span>유상사급 {won(-sum(['supply_issue']))}</span>
				<span>전월 이월 {won(Number(data.closing?.carry_in ?? data.carry_in))}</span>
			{/if}
			<b>{data.screen === 'sales-closing' ? '매출' : '매입'} {won(carry ? 0 : net)}</b>
			{#if carry}<b class="text-warn">차월 이월 {won(-net)}</b>{/if}
			{#if data.partner}
				<label class="ml-auto flex items-center gap-2">비고<input class="field w-60!" disabled={!data.writable} bind:value={form.value.remark} /></label>
			{:else if data.closing!.remark}<span class="note">{data.closing!.remark}</span>{/if}
		</section>
		<Grid label="마감 내용" audit {rows} columns={LINES} counted={(r) => r.checked !== false} height="fill" filter={false} oncheck={data.partner && data.writable ? check : undefined}>
			{#snippet note()}{#if data.partner}체크를 뺀 줄은 다음 마감에 다시 나옵니다. 가단가인 줄은 진단가로 바꾼 뒤 넣을 수 있습니다.{/if}{/snippet}
		</Grid>
	{/if}
</Screen>
