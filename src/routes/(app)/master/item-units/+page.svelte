<script lang="ts">
	import { LIST_COLUMNS } from '#lib/columns.ts';
	import Field from '#lib/components/Field.svelte';
	import LookupField from '#lib/components/LookupField.svelte';
	import MasterScreen from '#lib/components/MasterScreen.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const blank = () => ({
		id: null as number | null,
		version: 1,
		item_id: null as number | null,
		item_code: '',
		item_name: '',
		unit: '',
		factor: '',
		per_base: false,
		base_unit: '',
		remark: ''
	});
</script>

<MasterScreen
	id="item-units"
	noun="품목별 단위환산"
	rows={data.rows}
	columns={LIST_COLUMNS['item-units']}
	writable={data.writable}
	{blank}
	search={['item_code', 'item_name', 'unit']}
	copyable={(row) => ({ ...row, unit: '', factor: '' })}
>
	{#snippet cards(form, locked)}
		{const row = $derived(form.value)}
		<section class="card flex max-w-2xl flex-col gap-3">
			<h2 class="text-base font-semibold">품목별 단위환산 정보</h2>
			<p class="note">이 품목에만 적용하고, 단위환산에 같은 단위가 있어도 이 값을 먼저 씁니다.</p>
			<LookupField
				label="품목"
				kind="items"
				required
				disabled={locked || row.id !== null}
				text={row.item_id ? `${row.item_code} ${row.item_name}` : ''}
				error={form.errors.item_id}
				onpick={(i) => Object.assign(row, { item_id: i.id, item_code: i.code, item_name: i.name, base_unit: i.unit })}
			/>
			<Field label="단위" required placeholder="예: BOX" hint="발주나 수주에 쓰는 단위" disabled={locked} bind:value={row.unit} error={form.errors.unit} />
			<Field label="환산값" type="number" required placeholder="예: 100" disabled={locked} bind:value={row.factor} error={form.errors.factor} />
			<Field type="switch" label="재고 단위 1을 기준으로" hint="재고 단위가 더 클 때 켭니다. 예: 재고는 BOX로 세고 낱개로도 팔면 1 BOX = 100 EA" disabled={locked} bind:value={row.per_base} />
			<Field label="재고 단위" disabled value={row.base_unit} />
			<Field label="비고" disabled={locked} bind:value={row.remark} />
			{#if row.unit && row.factor && row.base_unit}<p class="rounded-lg bg-field px-3.5 py-2 font-medium">{row.per_base ? `1 ${row.base_unit} = ${row.factor} ${row.unit}` : `1 ${row.unit} = ${row.factor} ${row.base_unit}`}</p>{/if}
		</section>
	{/snippet}
</MasterScreen>
