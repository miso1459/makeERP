<script lang="ts">
	import { enhance } from '$app/forms';
	import { Download, Upload } from '@lucide/svelte';
	import type { Col } from '#lib/columns.ts';
	import Grid from '#lib/components/Grid.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import { SHEETS } from '#lib/excel-sheets.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let busy = $state(false);

	const errors = $derived((form?.errors ?? []).map((e, id) => ({ id, ...e })));
	const notice = $derived.by(() => {
		if (!form) return null;
		if (form.message) return { tone: 'bad' as const, text: form.message };
		if (errors.length)
			return { tone: 'bad' as const, text: `오류가 ${errors.length}건 있어 아무것도 저장하지 않았습니다. 고쳐서 다시 올리세요.` };
		const counts = Object.entries(form.counts ?? {}).map(([name, n]) => `${name} ${n}건`);
		return { tone: 'ok' as const, text: `${counts.join(', ')}을 저장했습니다.` };
	});
	const COLUMNS: Col[] = [
		{ field: 'sheet', header: '시트', width: 100 },
		{ field: 'row', header: '행', width: 80, type: 'number' },
		{ field: 'column', header: '열', width: 180 },
		{ field: 'message', header: '이유', width: 560 }
	];
</script>

<Screen id="import" {notice} {busy}>
	<div class="grid gap-4 lg:grid-cols-2">
		<section class="card flex flex-col items-start gap-3">
			<h2 class="text-base font-semibold">1. 양식에 채우기</h2>
			<p>양식을 내려받아 필요한 시트만 채웁니다. 시트와 열 이름은 바꾸지 마세요.</p>
			<a class="btn" href="/master/import/template" download><Download size={15} />양식 내려받기</a>
			<ul class="note list-disc pl-5">
				{#each SHEETS as sheet (sheet.name)}
					<li><b>{sheet.name}</b>: {sheet.columns.map((c) => c.header + (c.required ? '*' : '')).join(', ')}</li>
				{/each}
			</ul>
		</section>
		<section class="card flex flex-col items-start gap-3">
			<h2 class="text-base font-semibold">2. 파일 올리기</h2>
			<ul class="list-disc pl-5">
				<li>품목과 거래처는 새로 등록만 합니다. 이미 있는 코드가 있으면 오류입니다.</li>
				<li>BOM과 품목별 단위환산에는 이미 등록된 품목도 쓸 수 있습니다.</li>
				<li>오류가 하나라도 있으면 아무것도 저장하지 않습니다.</li>
				<li>파일은 5MB, 시트마다 5,000행까지입니다.</li>
			</ul>
			<form
				method="POST"
				enctype="multipart/form-data"
				class="flex flex-wrap items-center gap-2"
				{@attach enhance(() => {
					busy = true;
					return async ({ update }) => {
						await update();
						busy = false;
					};
				})}
			>
				<input type="file" name="file" accept=".xlsx" required aria-label="엑셀 파일" class="file:mr-2 file:cursor-pointer file:rounded-full file:border file:border-line file:bg-bg file:px-3 file:py-1 file:font-medium" disabled={!data.writable} />
				<button class="btn btn-primary" disabled={busy || !data.writable}><Upload size={15} />{busy ? '검사하는 중...' : '검사하고 저장'}</button>
			</form>
		</section>
	</div>
	{#if errors.length}
		<h2 class="font-semibold">고칠 곳</h2>
		<Grid label="가져오기 오류" rows={errors} columns={COLUMNS} height={400} />
	{/if}
</Screen>
