<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { LIST_COLUMNS, USER_KIND, USER_STATUS } from '#lib/columns.ts';
	import Field from '#lib/components/Field.svelte';
	import Grid from '#lib/components/Grid.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import SearchBar from '#lib/components/SearchBar.svelte';
	import { filterRows } from '#lib/filter.ts';
	import { EditForm } from '#lib/form.svelte.ts';
	import { GRADES, MODULES } from '#lib/screens.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	type User = {
		id: number | null;
		version: number;
		name: string;
		email: string;
		kind: string;
		partner_id: number | null;
		status: string;
		is_test: boolean;
		mfa: boolean;
		remark: string;
		role_ids: number[];
	};
	const blank = (): User => ({
		id: null,
		version: 1,
		name: '',
		email: '',
		kind: 'internal',
		partner_id: null,
		status: 'pending',
		is_test: false,
		mfa: false,
		remark: '',
		role_ids: []
	});
	const pick = (row: Record<string, unknown>) =>
		Object.fromEntries(Object.keys(blank()).map((key) => [key, row[key]])) as User;

	const form = new EditForm<User>(blank());
	let keyword = $state('');
	let values = $state<Record<string, string>>({});
	const shown = $derived(filterRows(data.rows, keyword, ['name', 'email'], values));
	const locked = $derived(!data.writable || !form.value.id || form.value.is_test);

	const basic = (module: string, grade: string) =>
		data.roles.find((r) => r.module === module && r.grade === grade)!.id;
	const gradeOf = (module: string) =>
		data.roles.find((r) => r.module === module && r.grade && form.value.role_ids.includes(r.id))?.grade ?? '';
	function setGrade(module: string, grade: string) {
		const others = data.roles.filter((r) => r.module === module && r.grade).map((r) => r.id);
		form.value.role_ids = [
			...form.value.role_ids.filter((id) => !others.includes(id)),
			...(grade ? [basic(module, grade)] : [])
		];
		if (grade && form.value.status === 'pending') form.value.status = 'active';
	}
	const extras = $derived(data.roles.filter((r) => !r.grade));
	function toggleExtra(id: number, on: boolean) {
		form.value.role_ids = on ? [...form.value.role_ids, id] : form.value.role_ids.filter((r) => r !== id);
	}

	async function refresh(id: number | null) {
		const row = data.rows.find((r) => r.id === id);
		form.load(row ? pick(row) : blank());
	}
	async function save() {
		const id = await form.run<number>('save', form.value, '사용자를 저장했습니다. 바로 적용됩니다.');
		if (id) refresh(id);
	}
	async function remove() {
		if (!confirm(`"${form.value.name}" 사용자를 지울까요?`)) return;
		if ((await form.run('remove', form.value, '사용자를 지웠습니다.')) !== null) form.load(blank());
	}
	async function resetMfa() {
		if (!confirm('2단계 인증 등록을 지우고 이 사용자를 로그아웃시킬까요?')) return;
		const id = form.value.id;
		if ((await form.run('resetMfa', form.value, '다음 로그인 때 2단계 인증을 새로 등록합니다.')) !== null) refresh(id);
	}
</script>

<Screen
	id="users"
	notice={form.notice}
	busy={form.busy}
	query={() => form.canLeave() && invalidateAll()}
	save={!locked && form.dirty && save}
	remove={!locked && form.value.status === 'pending' && remove}
	cancel={form.dirty && (() => form.reset())}
>
	<SearchBar
		bind:keyword
		bind:values
		placeholder="이름이나 이메일로 찾기"
		filters={[
			{ field: 'status', label: '상태', choices: USER_STATUS },
			{ field: 'kind', label: '구분', choices: USER_KIND }
		]}
	/>
	<p class="note">새 직원이 구글 계정으로 한 번 로그인하면 "권한 대기"로 목록에 나옵니다.</p>
	<Grid
		label="사용자 목록"
		audit
		rows={shown}
		columns={LIST_COLUMNS.users}
		height={260}
		selected={form.value.id}
		onselect={(row) => form.canLeave() && form.load(pick(row))}
	/>
	{#if form.value.id}
		<div class="grid gap-4 lg:grid-cols-2">
			<div class="flex flex-col gap-4">
				<section class="card flex flex-col gap-3">
					<h2 class="text-base font-semibold">사용자 정보</h2>
					{#if form.value.is_test}<p class="note">테스트 관리자는 고칠 수 없습니다.</p>{/if}
					<Field label="이름" required disabled={locked} bind:value={form.value.name} error={form.errors.name} />
					<Field label="구글 계정" disabled value={form.value.email} />
					<Field label="구분" type="select" choices={USER_KIND} disabled={locked} bind:value={form.value.kind} />
					<Field
						label="거래처"
						type="select"
						blank={form.value.kind === 'external' ? '고르세요' : '외부 사용자만 선택'}
						choices={data.partners.map((p) => ({ value: p.id as never, label: p.name }))}
						disabled={locked || form.value.kind !== 'external'}
						bind:value={form.value.partner_id}
						error={form.errors.partner_id}
					/>
					<Field label="상태" type="select" choices={USER_STATUS} disabled={locked} bind:value={form.value.status} error={form.errors.status} />
					<Field label="비고" disabled={locked} bind:value={form.value.remark} />
				</section>
				<section class="card flex items-center gap-3">
					<h2 class="text-base font-semibold">2단계 인증</h2>
					<span class="badge {form.value.mfa ? 'badge-ok' : ''}">{form.value.mfa ? '등록함' : '등록 안 함'}</span>
					<button type="button" class="btn ml-auto" disabled={!data.writable || !form.value.mfa || form.busy} onclick={resetMfa}>등록 초기화</button>
				</section>
			</div>
			<div class="flex flex-col gap-4">
				<section class="flex flex-col gap-2">
					<h2 class="font-semibold">모듈별 기본 권한 <span class="note font-normal">단순참고자는 단가와 금액을 볼 수 없습니다.</span></h2>
					<table class="w-full border-separate border-spacing-0 overflow-hidden rounded-lg border border-line text-center">
						<thead class="bg-panel text-muted">
							<tr class="h-8">
								<th class="px-3 text-left">모듈</th><th>없음</th>
								{#each GRADES as grade (grade.id)}<th>{grade.name}</th>{/each}
							</tr>
						</thead>
						<tbody>
							<tr class="h-8 bg-panel *:border-t *:border-line">
								<th class="px-3 text-left">전체 선택</th>
								{#each ['', ...GRADES.map((g) => g.id)] as grade (grade)}
									<td>
										<input
											type="radio"
											class="size-4 accent-primary"
											name="grade-all"
											aria-label="모든 모듈 {GRADES.find((g) => g.id === grade)?.name ?? '없음'}"
											disabled={locked}
											checked={MODULES.every((m) => gradeOf(m.id) === grade)}
											onchange={() => MODULES.forEach((m) => setGrade(m.id, grade))}
										/>
									</td>
								{/each}
							</tr>
							{#each MODULES as module (module.id)}
								<tr class="h-8 *:border-t *:border-line">
									<th class="px-3 text-left font-normal">{module.name}</th>
									{#each ['', ...GRADES.map((g) => g.id)] as grade (grade)}
										<td>
											<input
												type="radio"
												class="size-4 accent-primary"
												name="grade-{module.id}"
												aria-label="{module.name} {GRADES.find((g) => g.id === grade)?.name ?? '없음'}"
												disabled={locked}
												checked={gradeOf(module.id) === grade}
												onchange={() => setGrade(module.id, grade)}
											/>
										</td>
									{/each}
								</tr>
							{/each}
						</tbody>
					</table>
				</section>
				<section class="card flex flex-col gap-2">
					<h2 class="font-semibold">추가 권한</h2>
					{#each extras as role (role.id)}
						<label class="flex items-center gap-2">
							<input
								type="checkbox"
								class="size-4 accent-primary"
								disabled={locked}
								checked={form.value.role_ids.includes(role.id)}
								onchange={(e) => toggleExtra(role.id, e.currentTarget.checked)}
							/>
							{role.name}
						</label>
					{:else}
						<p class="note">권한등록 화면에서 만든 추가 권한이 없습니다.</p>
					{/each}
				</section>
			</div>
		</div>
	{:else}
		<p class="text-muted">목록에서 사용자를 고르세요.</p>
	{/if}
</Screen>
