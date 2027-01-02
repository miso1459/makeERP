<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { LIST_COLUMNS } from '#lib/columns.ts';
	import Field from '#lib/components/Field.svelte';
	import Grid from '#lib/components/Grid.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import SearchBar from '#lib/components/SearchBar.svelte';
	import { filterRows } from '#lib/filter.ts';
	import { EditForm } from '#lib/form.svelte.ts';
	import { FLAGS, flagsOf, type Flag, type ScreenRole } from '#lib/role-flags.ts';
	import { MODULES, needsPrice, SCREENS } from '#lib/screens.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	type Role = {
		id: number | null;
		version: number;
		name: string;
		module: string | null;
		grade: string | null;
		remark: string;
		screens: Record<string, ScreenRole>;
	};
	const blank = (): Role => ({
		id: null,
		version: 1,
		name: '',
		module: null,
		grade: null,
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
	function copy() {
		const from = $state.snapshot(form.value) as Role;
		// 시스템 모듈의 추가 권한은 조회만 줄 수 있다.
		if (from.module === 'system') for (const role of Object.values(from.screens)) role.scope = 'read';
		form.load({ ...from, id: null, version: 1, grade: null, name: `${from.name} 복사` });
	}
	/** 범위를 바꾼다. 전체를 고르면 다른 사람 전표도 고칠 수 있는 것이 처음 값이다. */
	function setScope(screen: (typeof SCREENS)[number], scope: string) {
		const old = form.value.screens[screen.id];
		if (!scope) {
			delete form.value.screens[screen.id];
			return;
		}
		const use = flagsOf(screen.id, scope);
		const on = (id: Flag, first: boolean) => use.includes(id) && (old ? old[id] || (first && !flagsOf(screen.id, old.scope).includes(id)) : first);
		form.value.screens[screen.id] = {
			scope: scope as ScreenRole['scope'],
			can_price: on('can_price', needsPrice(screen)),
			can_confirm: on('can_confirm', false),
			can_close: on('can_close', false),
			can_edit_others: on('can_edit_others', true)
		};
	}
	const SCOPES = [['', '없음'], ['read', '조회'], ['write', '전체']] as const;
	const canScope = (scope: string) => scope !== 'write' || form.value.module !== 'system';
	/** 그 항목이 뜻이 있는 프로그램 */
	const holders = (flag: Flag) => screens.filter((s) => flagsOf(s.id, form.value.screens[s.id]?.scope).includes(flag));
	const allOn = (flag: Flag) => holders(flag).length > 0 && holders(flag).every((s) => form.value.screens[s.id][flag]);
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
	<p class="note">기본 권한은 모듈의 모든 프로그램에 적용하며 고치거나 지울 수 없습니다. 공지사항등록은 관리자만 저장합니다. 추가 권한은 프로그램마다 따로 정합니다. 기본 권한을 복사해서 시작할 수 있습니다.</p>
	<Grid
		label="권한 목록"
		audit
		rows={shown}
		columns={LIST_COLUMNS.roles}
		selected={form.value.id}
		onselect={(row) => form.canLeave() && form.load(pick(row))}
	/>
	<div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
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
			<Field label="비고" disabled={locked} bind:value={form.value.remark} error={form.errors.remark} />
		</section>
		<section class="flex flex-col gap-2">
			<h2 class="font-semibold">프로그램별 권한 <span class="note font-normal">{form.value.grade ? '기본 권한은 이 모듈의 모든 프로그램에 똑같이 적용합니다.' : '전체는 등록, 수정, 삭제까지 할 수 있습니다.'}</span></h2>
			{#if !form.value.module}
				<p class="card text-muted">모듈을 먼저 고르세요.</p>
			{:else}
				<table class="w-full border-separate border-spacing-0 overflow-hidden rounded-lg border border-line text-center">
					<thead class="bg-panel text-muted">
						<tr class="h-8">
							<th class="px-3 text-left">프로그램</th>
							{#each SCOPES as [, name] (name)}<th>{name}</th>{/each}
							{#each FLAGS as flag (flag.id)}<th class="border-l border-line" title={flag.hint}>{flag.name}</th>{/each}
						</tr>
					</thead>
					<tbody>
						{#if !form.value.grade}
							<tr class="h-8 bg-panel *:border-t *:border-line">
								<th class="px-3 text-left">전체 선택</th>
								{#each SCOPES as [scope, name] (scope)}
									<td>
										<input
											type="radio"
											class="size-4 accent-primary"
											name="scope-all"
											aria-label="모든 프로그램 {name}"
											disabled={locked || !canScope(scope)}
											checked={screens.every((s) => (form.value.screens[s.id]?.scope ?? '') === scope)}
											onchange={() => screens.forEach((s) => setScope(s, scope))}
										/>
									</td>
								{/each}
								{#each FLAGS as flag (flag.id)}
									<td class="border-l">
										<input
											type="checkbox"
											class="size-4 accent-primary"
											aria-label="모든 프로그램 {flag.name}"
											disabled={locked || holders(flag.id).length === 0}
											checked={allOn(flag.id)}
											onchange={(e) => {
												const on = e.currentTarget.checked;
												for (const s of holders(flag.id)) form.value.screens[s.id][flag.id] = on || (flag.id === 'can_price' && needsPrice(s));
											}}
										/>
									</td>
								{/each}
							</tr>
						{/if}
						{#each screens as screen (screen.id)}
							{const role = $derived(form.value.screens[screen.id])}
							{const use = $derived(flagsOf(screen.id, role?.scope))}
							<tr class="h-8 *:border-t *:border-line">
								<th class="px-3 text-left font-normal">{screen.name}</th>
								{#each SCOPES as [scope, name] (scope)}
									<td>
										<input
											type="radio"
											class="size-4 accent-primary"
											name="scope-{screen.id}"
											aria-label="{screen.name} {name}"
											disabled={locked || !canScope(scope)}
											checked={(role?.scope ?? '') === scope}
											onchange={() => setScope(screen, scope)}
										/>
									</td>
								{/each}
								{#each FLAGS as flag (flag.id)}
									<td class="border-l">
										{#if use.includes(flag.id)}
											<input
												type="checkbox"
												class="size-4 accent-primary"
												aria-label="{screen.name} {flag.name}"
												disabled={locked || (flag.id === 'can_price' && needsPrice(screen))}
												bind:checked={form.value.screens[screen.id][flag.id]}
											/>
										{:else}<span class="text-muted" aria-hidden="true">-</span>{/if}
									</td>
								{/each}
							</tr>
						{/each}
					</tbody>
				</table>
				<ul class="note">
					{#each FLAGS as flag (flag.id)}<li>{flag.name}: {flag.hint}</li>{/each}
				</ul>
			{/if}
			{#if form.errors.screens}<p class="text-xs text-bad">{form.errors.screens}</p>{/if}
			<p class="note">한 사람이 권한을 여러 개 가지면 프로그램마다 더 넓은 권한을 적용합니다.</p>
		</section>
	</div>
</Screen>
