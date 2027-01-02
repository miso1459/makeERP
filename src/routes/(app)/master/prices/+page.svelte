<script lang="ts">
	import { DIRECTION, LIST_COLUMNS } from '#lib/columns.ts';
	import Field from '#lib/components/Field.svelte';
	import LookupField from '#lib/components/LookupField.svelte';
	import MasterScreen from '#lib/components/MasterScreen.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const blank = () => ({
		id: null as number | null,
		version: 1,
		direction: 'purchase',
		partner_id: null as number | null,
		partner_code: '',
		partner_name: '',
		item_id: null as number | null,
		item_code: '',
		item_name: '',
		unit: '',
		start_date: data.today,
		price: '',
		remark: ''
	});
</script>

<MasterScreen
	id="prices"
	noun="단가"
	rows={data.rows}
	columns={LIST_COLUMNS.prices}
	writable={data.writable}
	{blank}
	search={['partner_code', 'partner_name', 'item_code', 'item_name']}
	filters={[{ field: 'direction', label: '거래구분', choices: DIRECTION }]}
	copyable={(row) => ({ ...row, start_date: data.today, price: '' })}
>
	{#snippet cards(form, locked)}
		{const row = $derived(form.value)}
		{const fixed = $derived(locked || row.id !== null)}
		<section class="card flex max-w-2xl flex-col gap-3">
			<h2 class="text-base font-semibold">{row.id ? '단가 이력' : '단가 등록'}</h2>
			{#if row.id}<p class="note">등록한 단가는 고칠 수 없습니다. 금액을 고치려면 지우고 다시 등록하세요.</p>{/if}
			<Field
				label="거래구분"
				type="segment"
				choices={DIRECTION}
				disabled={fixed}
				bind:value={
					() => row.direction,
					(v) => Object.assign(row, { direction: v, partner_id: null, partner_code: '', partner_name: '' })
				}
			/>
			<LookupField
				label="거래처"
				kind="partners"
				filter={row.direction === 'sale' ? 'customer,subcontractor' : 'supplier,subcontractor'}
				required
				disabled={fixed}
				text={row.partner_id ? `${row.partner_code} ${row.partner_name}` : ''}
				error={form.errors.partner_id}
				onpick={(p) => Object.assign(row, { partner_id: p.id, partner_code: p.code, partner_name: p.name })}
			/>
			<LookupField
				label="품목"
				kind="items"
				required
				disabled={fixed}
				text={row.item_id ? `${row.item_code} ${row.item_name}` : ''}
				error={form.errors.item_id}
				onpick={(i) => Object.assign(row, { item_id: i.id, item_code: i.code, item_name: i.name, unit: i.unit })}
			/>
			<Field label="단위" required disabled={fixed} bind:value={row.unit} error={form.errors.unit} hint="재고 단위, 단위환산이나 품목별 단위환산에 있는 단위" />
			<Field label="적용시작일" type="date" required disabled={fixed} bind:value={row.start_date} error={form.errors.start_date} />
			<Field label="단가" type="number" as="price" required disabled={fixed} bind:value={row.price} error={form.errors.price} />
			<Field label="비고" disabled={fixed} bind:value={row.remark} />
		</section>
	{/snippet}
</MasterScreen>
