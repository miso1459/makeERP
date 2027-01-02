<script lang="ts">
	import { ACTIVE, LIST_COLUMNS } from '#lib/columns.ts';
	import Field from '#lib/components/Field.svelte';
	import MasterScreen from '#lib/components/MasterScreen.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const blank = () => ({
		id: null as number | null,
		version: 1,
		code: '',
		name: '',
		biz_no: '',
		is_customer: false,
		is_supplier: false,
		is_subcontractor: false,
		no_return_free: false,
		is_active: true,
		remark: ''
	});
	const only = (label: string) => [{ value: 'true', label }];
</script>

<MasterScreen
	id="partners"
	noun="거래처"
	rows={data.rows}
	columns={LIST_COLUMNS.partners}
	writable={data.writable}
	{blank}
	search={['code', 'name', 'biz_no']}
	filters={[
		{ field: 'is_customer', label: '고객', choices: only('고객만') },
		{ field: 'is_supplier', label: '공급처', choices: only('공급처만') },
		{ field: 'is_subcontractor', label: '외주처', choices: only('외주처만') },
		{ field: 'is_active', label: '사용여부', choices: ACTIVE }
	]}
>
	{#snippet cards(form, locked)}
		<div class="grid gap-4 lg:grid-cols-2">
			<section class="card flex flex-col gap-3">
				<h2 class="text-base font-semibold">거래처 정보</h2>
				<Field label="거래처코드" required disabled={locked || form.value.id !== null} bind:value={form.value.code} error={form.errors.code} />
				<Field label="거래처명" required disabled={locked} bind:value={form.value.name} error={form.errors.name} />
				<Field label="사업자번호" disabled={locked} bind:value={form.value.biz_no} error={form.errors.biz_no} />
				<Field label="비고" disabled={locked} bind:value={form.value.remark} error={form.errors.remark} />
				<Field type="switch" label="사용" hint="끄면 찾기 창에 나오지 않습니다." disabled={locked} bind:value={form.value.is_active} />
			</section>
			<section class="card flex flex-col gap-3">
				<h2 class="text-base font-semibold text-required">거래처 구분 *</h2>
				<Field type="switch" label="고객" hint="수주와 출고에서 고릅니다." disabled={locked} bind:value={form.value.is_customer} error={form.errors.is_customer} />
				<Field type="switch" label="공급처" hint="자재 발주와 입고에서 고릅니다." disabled={locked} bind:value={form.value.is_supplier} />
				<Field type="switch" label="외주처" hint="외주 발주에서 고릅니다. 켜면 외주처 창고를 자동으로 만듭니다." disabled={locked} bind:value={form.value.is_subcontractor} error={form.errors.is_subcontractor} />
				<Field
					type="switch"
					label="반품할 때 무상 자재를 되돌리지 않음"
					hint="이 외주처의 모든 가공 품목에 적용합니다."
					disabled={locked || !form.value.is_subcontractor}
					bind:value={form.value.no_return_free}
				/>
			</section>
		</div>
	{/snippet}
</MasterScreen>
