<script lang="ts">
	import { ACTIVE, LIST_COLUMNS, WAREHOUSE_KIND, labelOf } from '#lib/columns.ts';
	import Field from '#lib/components/Field.svelte';
	import MasterScreen from '#lib/components/MasterScreen.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const blank = () => ({
		id: null as number | null,
		version: 1,
		code: '',
		name: '',
		kind: 'own',
		partner_name: null as string | null,
		is_active: true,
		remark: ''
	});
</script>

<MasterScreen
	id="warehouses"
	noun="창고"
	rows={data.rows}
	columns={LIST_COLUMNS.warehouses}
	writable={data.writable}
	{blank}
	copyable={null}
	filters={[
		{ field: 'kind', label: '유형', choices: WAREHOUSE_KIND },
		{ field: 'is_active', label: '사용여부', choices: ACTIVE }
	]}
>
	{#snippet cards(form, locked)}
		{const outside = $derived(form.value.kind === 'subcontractor')}
		<section class="card flex max-w-xl flex-col gap-3">
			<h2 class="text-base font-semibold">창고 정보</h2>
			<Field label="창고코드" required disabled={locked || form.value.id !== null} bind:value={form.value.code} error={form.errors.code} />
			<Field label="창고명" required disabled={locked} bind:value={form.value.name} error={form.errors.name} />
			<Field label="유형" disabled value={labelOf(WAREHOUSE_KIND, form.value.kind)} hint="외주처 창고는 거래처등록에서 외주처를 켜면 자동으로 만들어집니다." />
			{#if outside}<Field label="외주처" disabled value={form.value.partner_name} />{/if}
			<Field type="switch" label="사용" hint={outside ? '거래처의 외주처 구분을 따릅니다.' : '끄면 전표에서 고를 수 없습니다.'} disabled={locked || outside} bind:value={form.value.is_active} />
			<Field label="비고" disabled={locked} bind:value={form.value.remark} error={form.errors.remark} />
		</section>
	{/snippet}
</MasterScreen>
