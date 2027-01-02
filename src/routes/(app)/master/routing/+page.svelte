<script lang="ts">
	import { untrack } from 'svelte';
	import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
	import { Download } from '@lucide/svelte';
	import type { Noted } from '#lib/call.ts';
	import { labelOf, PROCUREMENT } from '#lib/columns.ts';
	import BomTree from '#lib/components/BomTree.svelte';
	import Grid from '#lib/components/Grid.svelte';
	import LookupField from '#lib/components/LookupField.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import { LineForm } from '#lib/line-form.svelte.ts';
	import { nextSeq, stepColumns } from '#lib/steps.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const form = new LineForm(untrack(() => data.lines));
	beforeNavigate((nav) => form.guard(nav));
	// 메뉴나 뒤로 가기로 왔으면 앞에서 보던 품목의 줄을 남기지 않는다.
	afterNavigate((nav) => (nav.type === 'link' || nav.type === 'popstate') && form.open(data.lines));

	const open = $derived(!!data.item && data.item.procurement !== 'buy' && data.writable);
	const routing = $derived(data.item && data.routings.get(data.item.id));
	/** 품목별공정이 없고 아직 더하지도 않아서 표준공정을 보이는지 */
	const standard = $derived(routing?.source === 'standard' && form.lines.rows.length === 0);
	const columns = $derived(stepColumns(data.processes, standard ? data.standard : data.lines));

	function tagOf({ item_id, procurement }: { item_id: number; procurement: string }) {
		const r = data.routings.get(item_id);
		if (!r || procurement === 'buy') return '';
		return r.source === 'own' ? `품목별 ${r.steps.length}` : r.source === 'standard' ? `표준: ${r.standard_name}` : '없음';
	}
	async function move(item: number, root: number) {
		await goto(`?${new URLSearchParams({ item: String(item), root: String(root) })}`);
		form.open(data.lines);
	}
	async function save() {
		const text = '품목별공정을 저장했습니다.';
		const saved = await form.run<Noted>('save', { item_id: data.item!.id, ...form.lines.changes() }, text);
		if (!saved) return;
		if (saved.note) form.notice = { tone: 'warn', text: `${text} ${saved.note}` };
		form.lines.load(data.lines);
	}
	function copyStandard() {
		form.lines.add(...data.standard.map(({ seq, process_id, inspect, remark }) => ({ seq, process_id: String(process_id), inspect: String(inspect), remark })));
		form.notice = { tone: 'warn', text: `표준공정 ${routing!.standard_name}을 불러왔습니다. 고치고 저장하면 이 품목은 품목별공정을 씁니다.` };
	}
</script>

<Screen
	id="routing"
	notice={form.notice}
	busy={form.busy}
	query={data.item && (() => form.query(() => data.lines))}
	save={open && form.lines.dirty && save}
	addRow={open && (() => form.lines.add({ seq: nextSeq(form.lines.rows), process_id: '', inspect: 'false', remark: '' }))}
	removeRow={open && form.lines.targets.length && (() => form.lines.remove())}
	revertRow={open && form.lines.revertible && form.lines.revert}
	copyRow={open && form.lines.targets.length && form.lines.copy}
	cancel={form.lines.dirty && (() => form.lines.reset())}
>
	{#snippet extra()}<a class="btn" href="/master/routing/export" download>Excel</a>{/snippet}
	<div class="max-w-xl">
		<LookupField
			label="생산품"
			kind="items"
			filter="make,outsource"
			required
			text={data.root ? `${data.root.code} ${data.root.name}` : ''}
			onpick={(item) => move(item.id, item.id)}
		/>
	</div>
	{#if data.item && routing}
		<div class="grid flex-1 gap-4 xl:grid-cols-[300px_minmax(0,1fr)]">
			<BomTree tree={data.tree} current={data.item.id} {tagOf} onpick={(id) => move(id, data.root!.id)}>
				오늘 쓰는 BOM입니다. 생산이나 외주 품목을 누르면 그 품목의 공정을 고칠 수 있습니다.
			</BomTree>
			<section class="flex min-w-0 flex-col gap-2">
				<div class="flex flex-wrap items-center gap-2">
					<h2 class="font-semibold">
						{data.item.code} {data.item.name}의 공정
						<span class="note font-normal">조달구분 {labelOf(PROCUREMENT, data.item.procurement)}{routing.standard_name ? ` · 표준공정 ${routing.standard_name}` : ''}</span>
					</h2>
					{#if standard && open}
						<button type="button" class="btn ml-auto" onclick={copyStandard}><Download size={15} />표준공정 불러와서 고치기</button>
					{/if}
				</div>
				<p class="note">
					{#if standard}
						품목별공정이 없어 표준공정 {routing.standard_name}을 씁니다. 이 품목만 다르게 하려면 불러와서 고치거나 행추가를 누르세요.
					{:else if routing.source === 'standard'}
						저장하면 표준공정 대신 이 공정을 씁니다.
					{:else if routing.source === 'own'}
						{routing.standard_name ? '표준공정보다 이 품목별공정이 우선합니다. 모두 지우면 표준공정을 씁니다.' : '제조오더를 확정할 때 이 공정을 씁니다.'}
					{:else}
						공정이 없으면 생산할 때 "생성공정" 하나가 있는 것으로 봅니다. 행추가를 누르거나 품목등록에서 표준공정을 고르세요.
					{/if}
				</p>
				{#if standard}
					<Grid label="표준공정" audit rows={data.standard} {columns} height="fill" filter={false} empty="공정이 없습니다." />
				{:else}
					<Grid
						label="공정 순서"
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
						empty="공정이 없습니다. 행추가를 눌러 등록하세요."
					/>
				{/if}
			</section>
		</div>
	{:else}
		<p class="text-muted">생산품을 고르면 전체 구조와 공정 순서가 나옵니다.</p>
	{/if}
</Screen>
