<script lang="ts">
	/** 코드와 이름만 있는 기준정보 화면 */
	import { ACTIVE, type Col } from '#lib/columns.ts';
	import type { ScreenId } from '#lib/screens.ts';
	import Field from './Field.svelte';
	import MasterScreen from './MasterScreen.svelte';

	let { id, noun, rows, columns, writable }: {
		id: ScreenId;
		noun: string;
		rows: Record<string, unknown>[];
		columns: readonly Col[];
		writable: boolean;
	} = $props();
	const blank = () => ({ id: null as number | null, version: 1, code: '', name: '', is_active: true, remark: '' });
</script>

<MasterScreen {id} {noun} {rows} {columns} {writable} {blank} filters={[{ field: 'is_active', label: '사용여부', choices: ACTIVE }]}>
	{#snippet cards(form, locked)}
		<section class="card flex max-w-xl flex-col gap-3">
			<h2 class="text-base font-semibold">{noun} 정보</h2>
			<Field label="{noun}코드" required disabled={locked || form.value.id !== null} bind:value={form.value.code} error={form.errors.code} />
			<Field label="{noun}명" required disabled={locked} bind:value={form.value.name} error={form.errors.name} />
			<Field type="switch" label="사용" hint="끄면 찾기 창에 나오지 않습니다." disabled={locked} bind:value={form.value.is_active} />
			<Field label="비고" disabled={locked} bind:value={form.value.remark} error={form.errors.remark} />
		</section>
	{/snippet}
</MasterScreen>
