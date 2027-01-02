<script lang="ts">
	import { LIST_COLUMNS } from '#lib/columns.ts';
	import Field from '#lib/components/Field.svelte';
	import MasterScreen from '#lib/components/MasterScreen.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const blank = () => ({ id: null as number | null, version: 1, unit: '', factor: '', base_unit: null as string | null, remark: '' });
</script>

<MasterScreen
	id="unit-conversions"
	noun="단위환산"
	rows={data.rows}
	columns={LIST_COLUMNS['unit-conversions']}
	writable={data.writable}
	{blank}
	search={['unit', 'base_unit', 'remark']}
	copyable={(row) => ({ ...row, unit: '', factor: '' })}
>
	{#snippet cards(form, locked)}
		{const row = $derived(form.value)}
		<section class="card flex max-w-2xl flex-col gap-3">
			<h2 class="text-base font-semibold">단위환산 정보</h2>
			<p class="note">재고 단위가 같은 모든 품목에 적용합니다. 같은 단위가 품목별 단위환산에 있으면 품목별 단위환산을 씁니다.</p>
			<Field label="단위" required placeholder="예: DOZEN" hint="발주나 수주에 쓰는 단위" disabled={locked} bind:value={row.unit} error={form.errors.unit} />
			<Field label="환산값" type="number" required placeholder="예: 12" disabled={locked} bind:value={row.factor} error={form.errors.factor} />
			<Field
				label="재고 단위"
				type="select"
				required
				choices={[...new Set([...data.bases, ...(row.base_unit ? [row.base_unit] : [])])].map((u) => ({ value: u, label: u }))}
				hint="품목에 등록된 재고 단위에서 고릅니다."
				disabled={locked}
				bind:value={row.base_unit}
				error={form.errors.base_unit}
			/>
			<Field label="비고" disabled={locked} bind:value={row.remark} />
			{#if row.unit && row.factor && row.base_unit}<p class="rounded-lg bg-field px-3.5 py-2 font-medium">1 {row.unit} = {row.factor} {row.base_unit}</p>{/if}
			<p class="note">적은 방향으로만 씁니다. 재고 단위가 {row.unit || 'KG'}인 품목에도 쓰려면 거꾸로 된 환산을 따로 등록하세요.</p>
		</section>
	{/snippet}
</MasterScreen>
