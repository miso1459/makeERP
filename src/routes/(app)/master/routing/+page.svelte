<script lang="ts">
	import { untrack } from 'svelte';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { labelOf, PROCUREMENT, TARGET, type Col } from '#lib/columns.ts';
	import Grid from '#lib/components/Grid.svelte';
	import LookupField from '#lib/components/LookupField.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import { LineForm, STATE_COLUMN } from '#lib/line-form.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const form = new LineForm(untrack(() => data.lines));
	beforeNavigate((nav) => form.guard(nav));
	// 메뉴나 뒤로 가기로 왔으면 앞에서 보던 품목의 줄을 남기지 않는다.
	afterNavigate((nav) => (nav.type === 'link' || nav.type === 'popstate') && form.open(data.lines));

	const columns: Col[] = $derived([
		STATE_COLUMN,
		{ field: 'seq', header: '순서', width: 80, type: 'number', edit: true, required: true },
		{
			field: 'process_id',
			header: '공정',
			width: 240,
			edit: true,
			required: true,
			choices: data.processes
				.filter((p) => p.is_active || data.lines.some((l) => l.process_id === p.id))
				.map((p) => ({ value: String(p.id), label: `${p.code} ${p.name}` }))
		},
		{ field: 'inspect', header: '공정검사', width: 105, align: 'center', choices: TARGET, edit: true },
		{ field: 'remark', header: '비고', width: 260, edit: true }
	]);
	const open = $derived(!!data.item && data.writable);

	async function move(id: number) {
		await goto(`?item=${id}`);
		form.open(data.lines);
	}
	async function save() {
		const done = await form.run('save', { item_id: data.item!.id, ...form.lines.changes() }, '공정 순서를 저장했습니다.');
		if (done !== null) form.lines.load(data.lines);
	}
	const nextSeq = () => Math.max(0, ...form.lines.rows.map((r) => Number(r.seq) || 0)) + 10;
</script>

<Screen
	id="routing"
	notice={form.notice}
	busy={form.busy}
	query={data.item && (() => form.query(() => data.lines))}
	save={open && form.lines.dirty && save}
	addRow={open && (() => form.lines.add({ seq: nextSeq(), process_id: '', inspect: 'false', remark: '' }))}
	removeRow={open && form.lines.selected && (() => form.lines.remove())}
	copyRow={open && form.lines.selected && form.lines.copy}
	cancel={form.lines.dirty && (() => form.lines.reset())}
>
	{#snippet extra()}<a class="btn" href="/master/routing/export" download>Excel</a>{/snippet}
	<div class="max-w-xl">
		<LookupField
			label="생산품"
			kind="items"
			filter="make,outsource"
			required
			text={data.item ? `${data.item.code} ${data.item.name}` : ''}
			onpick={(item) => move(item.id)}
		/>
	</div>
	{#if data.item}
		<p class="note">조달구분 {labelOf(PROCUREMENT, data.item.procurement)}. 공정이 없으면 생산할 때 "생성공정" 하나가 있는 것으로 봅니다.</p>
		<Grid
			label="공정 순서"
			audit
			rows={form.lines.rows}
			{columns}
			rowKey="key"
			height={420}
			filter={false}
			selected={form.lines.selected}
			onselect={(row) => (form.lines.selected = String(row.key))}
			onedit={open ? form.lines.edit : undefined}
			empty="공정이 없습니다. 행추가를 눌러 등록하세요."
		/>
	{:else}
		<p class="text-muted">생산품을 고르면 공정 순서를 등록할 수 있습니다.</p>
	{/if}
</Screen>
