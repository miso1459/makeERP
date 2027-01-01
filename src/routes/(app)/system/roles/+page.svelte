<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { LIST_COLUMNS } from '#lib/columns.ts';
	import Field from '#lib/components/Field.svelte';
	import Grid from '#lib/components/Grid.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import SearchBar from '#lib/components/SearchBar.svelte';
	import { filterRows } from '#lib/filter.ts';
	import { EditForm } from '#lib/form.svelte.ts';
	import { MODULES, SCREENS } from '#lib/screens.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	type Role = {
		id: number | null;
		version: number;
		name: string;
		module: string | null;
		grade: string | null;
		can_price: boolean;
		can_confirm: boolean;
		can_approve: boolean;
		can_edit_others: boolean;
		remark: string;
		screens: Record<string, string>;
	};
	const blank = (): Role => ({
		id: null,
		version: 1,
		name: '',
		module: null,
		grade: null,
		can_price: false,
		can_confirm: false,
		can_approve: false,
		can_edit_others: false,
		remark: '',
		screens: {}
	});
	const pick = (row: Record<string, unknown>) =>
		Object.fromEntries(Object.keys(blank()).map((key) => [key, row[key]])) as Role;

	const form = new EditForm<Role>(blank());
	let keyword = $state('');
	let values = $state<Record<string, string>>({});
	const shown = $derived(filterRows(data.rows, keyword, ['name', 'module_name'], values));
	const locked = $derived(!data.writable || !!form.value.grade);
	const screens = $derived(SCREENS.filter((s) => s.module === form.value.module));

	async function save() {
		const id = await form.run<number>('save', form.value, '권한을 저장했습니다.');
		const row = data.rows.find((r) => r.id === id);
		if (row) form.load(pick(row));
	}
	async function remove() {
		if (!confirm(`"${form.value.name}" 권한을 지울까요?`)) return;
		if ((await form.run('remove', form.value, '권한을 지웠습니다.')) !== null) form.load(blank());
	}
	const copy = () =>
		form.load({ ...$state.snapshot(form.value), id: null, version: 1, grade: null, name: `${form.value.name} 복사` });
</script>

<Screen
	id="roles"
	notice={form.notice}
	busy={form.busy}
	query={() => form.canLeave() && invalidateAll()}
	create={data.writable && (() => form.canLeave() && form.load(blank()))}
	save={!locked && form.dirty && save}
	remove={!locked && form.value.id && remove}
	copy={data.writable && form.value.id && copy}
	cancel={form.dirty && (() => form.reset())}
>
	<SearchBar
		bind:keyword
		bind:values
		placeholder="권한명으로 찾기"
		filters={[
			{ field: 'module', label: '모듈', choices: MODULES.map((m) => ({ value: m.id, label: m.name })) },
			{ field: 'kind', label: '구분', choices: [{ value: 'basic', label: '기본' }, { value: 'extra', label: '추가' }] }
		]}
	/>
	<p class="note">기본 권한은 고치거나 지울 수 없습니다. 복사해서 새 권한을 만들 수 있습니다.</p>
	<Grid
		label="권한 목록"
		rows={shown}
		columns={LIST_COLUMNS.roles}
		selected={form.value.id}
		onselect={(row) => form.canLeave() && form.load(pick(row))}
	/>
	<div class="grid gap-4 lg:grid-cols-2">
		<section class="card flex flex-col gap-3">
			<h2 class="text-base font-semibold">권한 정보</h2>
			<Field label="권한명" required disabled={locked} bind:value={form.value.name} error={form.errors.name} />
			<Field
				label="모듈"
				type="select"
				required
				disabled={locked}
				choices={MODULES.map((m) => ({ value: m.id, label: m.name }))}
				bind:value={
					() => form.value.module,
					(module) => {
						form.value.module = module;
						form.value.screens = {};
					}
				}
				error={form.errors.module}
			/>
			<Field type="switch" label="단가와 금액 표시" hint="끄면 조회할 때부터 단가와 금액을 제외합니다." disabled={locked} bind:value={form.value.can_price} />
			<Field type="switch" label="확정" hint="입고, 출고처럼 사용자가 처리하는 전표를 확정할 수 있습니다." disabled={locked} bind:value={form.value.can_confirm} />
			<Field type="switch" label="승인과 마감" hint="수주, 발주, 재고조정을 승인하고 마감할 수 있습니다." disabled={locked} bind:value={form.value.can_approve} />
			<Field type="switch" label="다른 사람 전표 수정" hint="다른 사람이 만든 전표를 고칠 수 있습니다." disabled={locked} bind:value={form.value.can_edit_others} />
			<Field label="비고" disabled={locked} bind:value={form.value.remark} error={form.errors.remark} />
		</section>
		<section class="flex flex-col gap-2">
			<h2 class="font-semibold">화면별 범위 <span class="note font-normal">전체는 등록, 수정, 삭제까지 할 수 있습니다.</span></h2>
			{#if form.value.grade}
				<p class="card text-muted">기본 권한은 이 모듈의 모든 화면에 같은 범위를 줍니다.</p>
			{:else if !form.value.module}
				<p class="card text-muted">모듈을 먼저 고르세요.</p>
			{:else}
				<table class="w-full border-separate border-spacing-0 overflow-hidden rounded-lg border border-line text-center">
					<thead class="bg-panel text-muted">
						<tr class="h-8"><th class="px-3 text-left">화면</th><th>없음</th><th>조회</th><th>전체</th></tr>
					</thead>
					<tbody>
						{#each screens as screen (screen.id)}
							<tr class="h-8 *:border-t *:border-line">
								<th class="px-3 text-left font-normal">{screen.name}</th>
								{#each ['', 'read', 'write'] as scope (scope)}
									<td>
										<input
											type="radio"
											class="size-4 accent-primary"
											name="scope-{screen.id}"
											aria-label="{screen.name} {scope === '' ? '없음' : scope === 'read' ? '조회' : '전체'}"
											disabled={locked || (scope === 'write' && screen.module === 'system')}
											checked={(form.value.screens[screen.id] ?? '') === scope}
											onchange={() => {
												if (scope) form.value.screens[screen.id] = scope;
												else delete form.value.screens[screen.id];
											}}
										/>
									</td>
								{/each}
							</tr>
						{:else}
							<tr><td colspan="4" class="p-3 text-muted">이 모듈에는 아직 화면이 없습니다.</td></tr>
						{/each}
					</tbody>
				</table>
			{/if}
			{#if form.errors.screens}<p class="text-xs text-bad">{form.errors.screens}</p>{/if}
			<p class="note">한 사람이 권한을 여러 개 가지면 화면마다 더 넓은 권한을 적용합니다.</p>
		</section>
	</div>
</Screen>
