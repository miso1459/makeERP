<script lang="ts">
	import { LIST_COLUMNS, NOTICE_STATE } from '#lib/columns.ts';
	import Field from '#lib/components/Field.svelte';
	import MasterScreen from '#lib/components/MasterScreen.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const blank = () => ({
		id: null as number | null, version: 1, title: '', body: '', posted_on: data.today, until_on: null as string | null, is_pinned: false
	});
</script>

<MasterScreen
	id="notices"
	noun="공지사항"
	rows={data.rows}
	columns={LIST_COLUMNS.notices}
	writable={data.writable}
	{blank}
	search={['title', 'body']}
	copyable={(value) => ({ ...value, posted_on: data.today, until_on: null })}
	filters={[{ field: 'state', label: '상태', choices: NOTICE_STATE }]}
>
	{#snippet cards(form, locked)}
		<div class="grid gap-4 lg:grid-cols-[2fr_1fr]">
			<section class="card flex flex-col gap-3">
				<label class="flex flex-col gap-1.5 font-medium">
					<span class="text-required">제목 *</span>
					<input class="field" data-required aria-required="true" maxlength="100" disabled={locked} aria-invalid={!!form.errors.title} bind:value={form.value.title} />
					{#if form.errors.title}<span class="text-xs text-bad">{form.errors.title}</span>{/if}
				</label>
				<label class="flex flex-col gap-1.5 font-medium">
					내용
					<textarea class="field h-52! resize-y py-2!" maxlength="5000" disabled={locked} bind:value={form.value.body}></textarea>
					{#if form.errors.body}<span class="text-xs text-bad">{form.errors.body}</span>{/if}
				</label>
			</section>
			<section class="card flex flex-col gap-3">
				<Field label="게시일" type="date" required disabled={locked} bind:value={form.value.posted_on} error={form.errors.posted_on} />
				<Field label="종료일" type="date" disabled={locked} bind:value={form.value.until_on} error={form.errors.until_on} />
				<Field type="switch" label="위에 고정" hint="다른 공지보다 먼저 보입니다." disabled={locked} bind:value={form.value.is_pinned} />
				<p class="note">종료일을 비우면 지울 때까지 보입니다. 외부 사용자를 포함해 로그인한 모든 사람에게 보입니다.</p>
			</section>
		</div>
	{/snippet}
</MasterScreen>
