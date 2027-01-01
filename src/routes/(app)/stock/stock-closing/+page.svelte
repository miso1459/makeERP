<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { Lock, LockOpen } from '@lucide/svelte';
	import { choices, type Col } from '#lib/columns.ts';
	import Grid from '#lib/components/Grid.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import { EditForm } from '#lib/form.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const form = new EditForm({ remark: '' });
	const blocked = $derived(data.problems.filter((p) => p.kind !== 'inspect').length);
	const last = $derived(data.rows[0]);

	const PROBLEMS: Col[] = [
		{
			field: 'kind', header: '이유', width: 190, align: 'center',
			choices: choices({ negative: ['가용 재고 마이너스', 'bad'], unassigned: ['로트 미지정', 'bad'], waiting: ['검사중인 출고', 'bad'], inspect: ['검사대기(알림)', 'warn'] })
		},
		{ field: 'no', header: '전표번호', width: 135 },
		{ field: 'code', header: '품목코드', width: 125 },
		{ field: 'name', header: '품목명', width: 200 },
		{ field: 'warehouse_name', header: '창고', width: 150 },
		{ field: 'qty', header: '월말 수량', width: 110, type: 'number' }
	];
	const ROWS: Col[] = [
		{ field: 'month', header: '마감한 달', width: 110, align: 'center' },
		{ field: 'closed_by', header: '마감한 사람', width: 130 },
		{ field: 'closed_at', header: '마감 시각', width: 160, type: 'datetime', align: 'center' },
		{ field: 'remark', header: '비고', width: 250 }
	];
	async function save() {
		if (await form.run('save', { month: data.month, remark: form.value.remark }, `${data.month}을 마감했습니다.`)) form.load({ remark: '' });
	}
	async function cancel() {
		if (confirm(`${last.month} 마감을 취소할까요? 그달의 재고를 다시 바꿀 수 있게 됩니다.`))
			await form.run('cancel', last, `${last.month} 마감을 취소했습니다.`);
	}
</script>

<Screen id="stock-closing" notice={form.notice} busy={form.busy} query={() => invalidateAll()}>
	{#snippet extra()}
		<button type="button" class="btn btn-primary" disabled={!data.writable || blocked > 0 || form.busy} onclick={save}><Lock size={15} />{data.month} 마감</button>
		<button type="button" class="btn btn-danger" disabled={!data.writable || !last || form.busy} onclick={cancel}><LockOpen size={15} />{last ? `${last.month} ` : ''}마감 취소</button>
	{/snippet}
	<section class="card flex flex-wrap items-center gap-x-6 gap-y-3">
		<label class="flex items-center gap-2 font-medium">마감할 달
			<input type="month" class="field w-40!" disabled={data.fixed} value={data.month} onchange={(e) => e.currentTarget.value && goto(`?month=${e.currentTarget.value}`, { reset: false })} />
		</label>
		<label class="flex items-center gap-2 font-medium">비고<input class="field w-72!" disabled={!data.writable} bind:value={form.value.remark} /></label>
		<span class={blocked ? 'font-medium text-bad' : 'font-medium text-ok'}>{blocked ? `마감을 막는 항목이 ${blocked}건 있습니다.` : '마감할 수 있습니다.'}</span>
		<p class="note w-full">처음에는 어느 달이나 고를 수 있고, 그다음부터는 달 차례로 마감합니다. 처음 마감한 달보다 앞선 날짜의 재고도 바꿀 수 없게 됩니다.</p>
	</section>
	<h2 class="font-semibold">{data.month} 확인 결과</h2>
	<Grid label="확인 결과" rows={data.problems} columns={PROBLEMS} height={260} filter={false} empty="막는 항목이 없습니다." />
	<h2 class="font-semibold">마감한 달</h2>
	<Grid label="마감한 달" rows={data.rows} columns={ROWS} height={220} filter={false} empty="마감한 달이 없습니다." />
</Screen>
