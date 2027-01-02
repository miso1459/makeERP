<script lang="ts">
	import { untrack } from 'svelte';
	import { beforeNavigate, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { CheckCheck, FileText } from '@lucide/svelte';
	import { DOC_STATUS, labelOf } from '#lib/columns.ts';
	import Badge from '#lib/components/Badge.svelte';
	import Field from '#lib/components/Field.svelte';
	import Grid, { type GridRow } from '#lib/components/Grid.svelte';
	import PeriodBar from '#lib/components/PeriodBar.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import SearchBar from '#lib/components/SearchBar.svelte';
	import { BATCH_NOTE, batchColumns } from '#lib/doc-columns.ts';
	import { docKind } from '#lib/doc-kinds.ts';
	import { filterRows } from '#lib/filter.ts';
	import { EditForm } from '#lib/form.svelte.ts';
	import { fromQty, toQty } from '#lib/qty.ts';
	import type { ScreenId } from '#lib/screens.ts';
	import type { BatchResult } from '#lib/server/docs/batch.ts';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
	const kind = untrack(() => data.kind);
	const def = docKind(kind);
	const isReturn = kind.endsWith('_return');
	const form = new EditForm(
		untrack(() => ({ doc_date: data.today, warehouse_id: data.warehouses.length === 1 ? String(data.warehouses[0].id) : (null as string | null), remark: '' }))
	);
	const TYPED = ['qty', 'lot_no', 'vendor_lot', 'expiry', 'stock_state', 'remark', 'checked'] as const;

	/** 지금 처리할 수 있는 수량: 잔량에서 작성 중인 전표의 수량을 뺀다. */
	const fresh = (r: GridRow): GridRow => {
		const usable = toQty(r.left_qty) - toQty(r.draft_qty);
		const ready = usable > 0n ? fromQty(usable) : '0';
		return { lot_no: '', vendor_lot: '', expiry: '', remark: '', ...r, ready, qty: isReturn ? '' : ready, checked: false };
	};
	let rows = $state.raw<GridRow[]>([]);
	// 다시 조회해도 고른 줄에 입력한 값은 남긴다.
	$effect.pre(() => {
		const next = data.rows;
		untrack(() => {
			const typed = new Map(rows.filter((r) => r.checked).map((r) => [r.key, Object.fromEntries(TYPED.map((f) => [f, r[f]]))]));
			rows = next.map((r) => ({ ...fresh(r), ...typed.get(r.key) }));
		});
	});

	let keyword = $state('');
	let from = $state('');
	let to = $state(untrack(() => data.until));
	let results = $state.raw<BatchResult[]>([]);
	const shown = $derived(
		filterRows(rows, keyword, ['source_no', 'partner_code', 'partner_name', 'item_code', 'item_name'])
			.filter((r) => isReturn || ((!from || String(r.due_date ?? '') >= from) && (!to || (!!r.due_date && String(r.due_date) <= to))))
			.map((r) => ({ ...r, stock: (r.stocks as Record<string, string> | null)?.[form.value.warehouse_id ?? ''] ?? (form.value.warehouse_id ? '0' : null) }))
	);
	const chosen = $derived(rows.filter((r) => r.checked));
	const partners = $derived(new Set(chosen.map((r) => r.partner_id)).size);

	function edit(key: unknown, field: string, value: unknown) {
		rows = rows.map((r) => (r.key === key ? { ...r, [field]: value, checked: field === 'qty' ? Number(String(value).replaceAll(',', '')) !== 0 : true } : r));
	}
	function check(keys: unknown[], _: string, on: boolean) {
		const set = new Set(keys);
		rows = rows.map((r) => {
			if (!set.has(r.key)) return r;
			const empty = !Number(String(r.qty).replaceAll(',', ''));
			const qty = on && empty ? r.ready : r.qty;
			return { ...r, qty, checked: on && !(empty && r.ready === '0') };
		});
	}

	beforeNavigate((nav) => {
		if (nav.willUnload || nav.to?.url.pathname === nav.from?.url.pathname || chosen.length === 0) return;
		if (!confirm('고른 줄을 아직 처리하지 않았습니다. 버리고 나갈까요?')) nav.cancel();
	});
	async function save() {
		if (!confirm(`${partners}곳 ${chosen.length}줄을 ${def.batch} 처리할까요? 거래처마다 전표를 하나씩 만듭니다.`)) return;
		const sent = chosen.map(({ source_line_id, left_qty, draft_qty, qty, lot_no, vendor_lot, expiry, stock_state, remark }) => ({
			source_line_id, left_qty, draft_qty, qty, lot_no, vendor_lot, expiry, stock_state, remark
		}));
		const answer = await form.run<BatchResult[]>('save', { ...form.value, rows: sent }, '');
		if (!answer) return;
		results = answer;
		const done = new Set(answer.filter((r) => r.ok).map((r) => r.partner_id));
		const latest = new Map(data.rows.map((r) => [r.key, r]));
		rows = rows.map((r) => (done.has(r.partner_id as number) ? fresh(latest.get(r.key) ?? r) : r));
		form.notice =
			done.size === answer.length
				? { tone: 'ok', text: `${done.size}곳의 전표를 만들었습니다.` }
				: { tone: 'bad', text: `${answer.length}곳 중 ${answer.length - done.size}곳을 처리하지 못했습니다. 아래 결과를 보고 고쳐서 다시 처리하세요.` };
	}
	async function query() {
		await invalidateAll();
		form.notice = null;
		results = [];
	}
	const list = $derived(page.url.pathname.replace(/\/batch$/, ''));
</script>

<Screen
	id={page.params.screen as ScreenId}
	title={def.batch}
	desc={BATCH_NOTE[kind]}
	notice={form.notice}
	busy={form.busy}
	{query}
	cancel={chosen.length > 0 && (() => (rows = data.rows.map(fresh)))}
>
	{#snippet extra()}
		<a class="btn" href={list}><FileText size={15} />{def.name} 전표</a>
		<button type="button" class="btn btn-primary" disabled={!data.writable || chosen.length === 0 || !form.value.warehouse_id || form.busy} onclick={save}>
			<CheckCheck size={15} />{chosen.length}줄 {def.batch}
		</button>
	{/snippet}
	<section class="card grid gap-x-8 gap-y-2.5 md:grid-cols-3">
		<Field label={def.date} type="date" required disabled={!data.writable} bind:value={form.value.doc_date} error={form.errors.doc_date} />
		<Field
			label={def.warehouses![0]}
			type="select"
			required
			disabled={!data.writable}
			choices={data.warehouses.map((w) => ({ value: String(w.id), label: w.name }))}
			bind:value={form.value.warehouse_id}
			error={form.errors.warehouse_id}
		/>
		<Field label="비고" disabled={!data.writable} bind:value={form.value.remark} />
	</section>
	{#if results.length > 0}
		<section class="overflow-x-auto rounded-lg border border-line">
			<table class="w-full border-separate border-spacing-0 text-left" aria-label="처리 결과">
				<thead class="bg-panel text-muted"><tr class="h-8 *:px-3"><th>{def.partner!.label}</th><th>줄 수</th><th>결과</th><th>전표번호</th><th>알림</th></tr></thead>
				<tbody>
					{#each results as r (r.partner_id)}
						<tr class="*:border-t *:border-line *:px-3 *:py-1.5">
							<td>{r.partner_name}</td><td>{r.line_count}</td>
							<td>
								{#if r.ok}<Badge label={labelOf(DOC_STATUS, r.status)} tone={DOC_STATUS.find((s) => s.value === r.status)?.tone} />{:else}<Badge label="처리 안 됨" tone="bad" />{/if}
							</td>
							<td>{#if r.id}<a class="text-accent underline" href="{list}?id={r.id}">{r.no}</a>{/if}</td>
							<td class={r.ok ? '' : 'text-bad'}>{r.message || (r.status === 'draft' ? '자동확정이 꺼져 있어 작성 상태로 저장했습니다.' : '')}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>
	{/if}
	<SearchBar bind:keyword placeholder="{def.partner!.label}, 품목, 전표번호로 찾기" excel={false}>
		{#if data.period}<PeriodBar period={data.period} label="원전표일" />
		{:else}
			<div class="flex items-center gap-2">
				<span class="note">납기</span>
				<input type="date" class="field w-40!" aria-label="납기 시작" bind:value={from} /> ~
				<input type="date" class="field w-40!" aria-label="납기 끝" bind:value={to} />
			</div>
		{/if}
	</SearchBar>
	<Grid
		label="{def.batch} 대상"
		audit
		rows={shown}
		columns={batchColumns(kind)}
		rowKey="key"
		height="fill"
		filter={false}
		onedit={data.writable ? edit : undefined}
		oncheck={data.writable ? check : undefined}
		empty="처리할 내용이 없습니다."
	>
		{#snippet note()}
			{rows.length === shown.length ? '' : `${rows.length}건 중 `}{shown.length}건, 고른 줄 {chosen.length}건({partners}곳).
			{#if data.cut}<b class="text-warn">2,000건까지만 보입니다. {isReturn ? '기간을 좁히세요.' : '먼저 나온 것부터 처리하세요.'}</b>{/if}
			작성 중은 아직 확정하지 않은 전표에 들어 있는 수량이며, 그만큼 빼고 처리합니다.
		{/snippet}
	</Grid>
</Screen>
