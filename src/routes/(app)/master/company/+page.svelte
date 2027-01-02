<script lang="ts">
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import Field from '#lib/components/Field.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import { EditForm } from '#lib/form.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const current = () =>
		data.company ?? { id: null, version: 1, name: '', biz_no: '', ceo: '', address: '', phone: '', remark: '' };
	const form = new EditForm<ReturnType<typeof current>>(untrack(current));
	const locked = $derived(!data.writable);

	async function save() {
		if ((await form.run('save', form.value, '회사 정보를 저장했습니다.')) !== null) form.load(current());
	}
	async function query() {
		if (!form.canLeave()) return;
		await invalidateAll();
		form.load(current());
	}
</script>

<Screen id="company" notice={form.notice} busy={form.busy} {query} save={!locked && form.dirty && save} cancel={form.dirty && (() => form.reset())}>
	<section class="card flex max-w-2xl flex-col gap-3">
		<h2 class="text-base font-semibold">회사 정보</h2>
		<Field label="회사명" required disabled={locked} bind:value={form.value.name} error={form.errors.name} />
		<Field label="사업자번호" disabled={locked} bind:value={form.value.biz_no} error={form.errors.biz_no} />
		<Field label="대표자" disabled={locked} bind:value={form.value.ceo} error={form.errors.ceo} />
		<Field label="주소" disabled={locked} bind:value={form.value.address} error={form.errors.address} />
		<Field label="연락처" disabled={locked} bind:value={form.value.phone} error={form.errors.phone} />
		<Field label="비고" disabled={locked} bind:value={form.value.remark} error={form.errors.remark} />
	</section>
</Screen>
