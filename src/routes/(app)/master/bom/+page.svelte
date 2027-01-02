<script lang="ts">
	import { untrack } from 'svelte';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { ACTIVE, labelOf, PROCUREMENT, SUPPLY, type Col } from '#lib/columns.ts';
	import BomTree from '#lib/components/BomTree.svelte';
	import Grid from '#lib/components/Grid.svelte';
	import Lookup, { type Found } from '#lib/components/Lookup.svelte';
	import LookupField from '#lib/components/LookupField.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import { LineForm, STATE_COLUMN } from '#lib/line-form.svelte.ts';
	import { withLoss } from '#lib/lines.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const form = new LineForm(
		untrack(() => data.lines),
		(row) => ({ real_qty: withLoss(row.qty, row.loss_pct) })
	);
	beforeNavigate((nav) => form.guard(nav));
	// 메뉴나 뒤로 가기로 왔으면 앞에서 보던 품목의 줄을 남기지 않는다.
	afterNavigate((nav) => (nav.type === 'link' || nav.type === 'popstate') && form.open(data.lines));
	let lookup: Lookup;

	const outsource = $derived(data.item?.procurement === 'outsource');
	const byProcess = $derived(data.item?.issue_method === 'by_process');
	const open = $derived(!!data.item && data.item.procurement !== 'buy' && data.writable);

	const steps = $derived(data.routing.map((r) => ({ value: `${r.process_id}/${r.nth}`, label: `${r.seq} ${r.process_name}` })));
	/** 공정을 고쳐서 이제는 없는 사용 공정도 무엇이었는지 보인다. */
	const gone = $derived(
		[...new Map(data.lines.filter((l) => l.process_key && !steps.some((s) => s.value === l.process_key)).map((l) => [l.process_key!, l.process_name]))]
			.map(([value, name]) => ({ value, label: `(없는 공정) ${name}`, tone: 'bad' as const }))
	);
	const columns: Col[] = $derived([
		STATE_COLUMN,
		{ field: 'child_code', header: '부품코드', width: 120 },
		{ field: 'child_name', header: '부품명', width: 170 },
		{ field: 'qty', header: '소요량', width: 105, type: 'number', edit: true, required: true },
		{ field: 'loss_pct', header: '로스율(%)', width: 105, type: 'number', edit: true },
		{ field: 'real_qty', header: '실소요량', width: 105, type: 'number' },
		{ field: 'unit', header: '단위', width: 80, align: 'center' },
		...(outsource ? [{ field: 'supply', header: '사급구분', width: 105, align: 'center', choices: SUPPLY, edit: true } as Col] : []),
		...(byProcess
			? [
					{
						field: 'process_key',
						header: '사용 공정',
						width: 130,
						choices: [{ value: '', label: '(비움)' }, ...steps, ...gone],
						edit: true
					} as Col
				]
			: []),
		{ field: 'start_date', header: '사용시작일', width: 125, type: 'date', align: 'center', edit: true, required: true },
		{ field: 'end_date', header: '사용종료일', width: 125, type: 'date', align: 'center', edit: true },
		{ field: 'is_active', header: '사용여부', width: 105, align: 'center', choices: ACTIVE, edit: true },
		{ field: 'remark', header: '비고', width: 140, edit: true }
	]);
	const missing = $derived(
		byProcess ? form.lines.rows.filter((r) => String(r.is_active) === 'true' && !steps.some((s) => s.value === r.process_key)).length : 0
	);

	async function move(item: number, root: number, date = data.date) {
		await goto(`?${new URLSearchParams({ item: String(item), root: String(root), date })}`);
		form.open(data.lines);
	}
	const addParts = (found: Found[]) =>
		form.lines.add(
			...found.map((f) => ({
				child_id: f.id,
				child_code: f.code,
				child_name: f.name,
				unit: f.unit,
				qty: '1',
				loss_pct: '0',
				supply: outsource ? 'free' : '',
				process_key: '',
				start_date: data.today,
				end_date: '',
				is_active: 'true',
				remark: ''
			}))
		);
	async function save() {
		const done = await form.run('save', { item_id: data.item!.id, ...form.lines.changes() }, 'BOM을 저장했습니다.');
		if (done !== null) form.lines.load(data.lines);
	}
</script>

<Screen
	id="bom"
	notice={form.notice}
	busy={form.busy}
	query={data.item && (() => form.query(() => data.lines))}
	save={open && form.lines.dirty && save}
	addRow={open && (() => lookup.open())}
	removeRow={open && form.lines.targets.length && (() => form.lines.remove())}
	revertRow={open && form.lines.revertible && form.lines.revert}
	copyRow={open && form.lines.targets.length && form.lines.copy}
	cancel={form.lines.dirty && (() => form.lines.reset())}
>
	{#snippet extra()}<a class="btn" href="/master/bom/export" download>Excel</a>{/snippet}
	<div class="flex flex-wrap items-center gap-x-6 gap-y-2">
		<div class="w-full max-w-xl">
			<LookupField
				label="생산품"
				kind="items"
				filter="make,outsource"
				required
				text={data.root ? `${data.root.code} ${data.root.name}` : ''}
				onpick={(item) => move(item.id, item.id)}
			/>
		</div>
		{#if data.item}
			<label class="flex items-center gap-2 font-medium">
				트리 기준일
				<input
					type="date"
					class="field w-40!"
					value={data.date}
					onchange={(e) => e.currentTarget.value && move(data.item!.id, data.root!.id, e.currentTarget.value)}
				/>
			</label>
		{/if}
	</div>
	{#if data.item}
		<div class="grid flex-1 gap-4 xl:grid-cols-[300px_minmax(0,1fr)]">
			<BomTree tree={data.tree} current={data.item.id} onpick={(id) => move(id, data.root!.id)}>
				실소요량입니다. 생산이나 외주 품목을 누르면 그 아래 부품을 고칠 수 있습니다.
			</BomTree>
			<section class="flex min-w-0 flex-col gap-2">
				<h2 class="font-semibold">
					{data.item.code} {data.item.name}의 부품
					<span class="note font-normal">조달구분 {labelOf(PROCUREMENT, data.item.procurement)} · 실소요량 = 소요량 × (1 + 로스율)</span>
				</h2>
				{#if missing > 0}
					<p class="rounded-lg bg-warn-bg px-3.5 py-2 text-warn">
						사용 공정을 정하지 않았거나 공정 순서에 없는 부품이 {missing}개 있습니다. 저장은 되지만 생산을 시작하기 전에 정해야 합니다.
						{#if data.routing.length === 0}<a class="underline" href="/master/routing?item={data.item.id}">공정 순서 등록하기</a> 또는 품목등록에서 표준공정을 고르세요.{/if}
					</p>
				{/if}
				<Grid
					label="부품"
					audit
					rows={form.lines.rows}
					{columns}
					rowKey="key"
					height="fill"
					filter={false}
					selected={form.lines.selected}
					onselect={(row) => (form.lines.selected = String(row.key))}
					onedit={open ? form.lines.edit : undefined}
						onrows={(keys) => (form.lines.picked = keys as string[])}
					empty="부품이 없습니다. 행추가를 눌러 등록하세요."
				/>
			</section>
		</div>
	{:else}
		<p class="text-muted">생산품을 고르면 부품과 소요량을 등록할 수 있습니다.</p>
	{/if}
</Screen>
<Lookup bind:this={lookup} kind="items" title="부품 찾기" multiple onpick={addParts} />
