<script lang="ts">
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { Plus, X } from '@lucide/svelte';
	import AuditCell, { type Audit } from '#lib/components/AuditCell.svelte';
	import AuditHead from '#lib/components/AuditHead.svelte';
	import Field from '#lib/components/Field.svelte';
	import Screen from '#lib/components/Screen.svelte';
	import { EditForm } from '#lib/form.svelte.ts';
	import { fit, FORMAT_LIMITS, showNumber } from '#lib/formats.ts';
	import { AUTO_CONFIRM } from '#lib/doc-kinds.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	type Settings = Omit<PageProps['data']['settings'], 'networks'> & {
		networks: { id: number | null; name: string; cidr: string; audit: Audit | null }[];
	};
	const form = new EditForm<Settings>(untrack(() => data.settings));
	const SCALES = [
		{ field: 'qty_scale', label: '수량', kind: 'qty' },
		{ field: 'price_scale', label: '단가', kind: 'price' },
		{ field: 'amount_scale', label: '금액', kind: 'amount' }
	] as const;
	const locked = $derived(!data.writable);
	const allOn = $derived(AUTO_CONFIRM.every((a) => form.value.auto_confirm[a.id]));

	const addNetwork = (cidr = '') => form.value.networks.push({ id: null, name: '', cidr, audit: null });
	async function save() {
		if ((await form.run('save', form.value, '시스템 설정을 저장했습니다.')) !== null) form.load(data.settings);
	}
	async function query() {
		if (!form.canLeave()) return;
		await invalidateAll();
		form.load(data.settings);
	}
</script>

<Screen
	id="settings"
	notice={form.notice}
	busy={form.busy}
	{query}
	save={!locked && form.dirty && save}
	addRow={!locked && (() => addNetwork())}
	cancel={form.dirty && (() => form.reset())}
>
	<div class="grid gap-4 lg:grid-cols-2">
		<section class="card flex flex-col gap-3">
			<h2 class="text-base font-semibold">로그인</h2>
			<Field label="로그인 방식" disabled value="구글 계정" />
			<Field
				label="2단계 인증"
				type="segment"
				disabled={locked}
				choices={[
					{ value: 'none', label: '사용안함' },
					{ value: 'admin', label: '관리자만' },
					{ value: 'all', label: '모두' }
				]}
				bind:value={form.value.mfa_target}
				hint="켜면 대상자가 다음 화면부터 인증 앱을 등록해야 합니다. 관리자는 어느 모듈이든 관리자 권한을 가진 사람입니다. 테스트 로그인에도 적용합니다."
			/>
		</section>
		<section class="card flex flex-col gap-3">
			<h2 class="text-base font-semibold">시스템 메뉴 외부접속</h2>
			<Field type="switch" label="외부접속 허용" hint="기본값은 불가입니다. 사용자, 권한, 시스템설정 화면에 적용합니다." disabled={locked} bind:value={form.value.system_external} />
			<Field type="switch" label="서버와 같은 IP 대역 허용" hint="서버의 네트워크 설정에서 대역을 읽습니다." disabled={locked} bind:value={form.value.allow_server_subnet} />
			<Field label="서버 IP 대역" disabled value={data.subnets.join(', ') || '없음'} />
			<Field label="지금 접속한 주소" disabled value={data.address} />
		</section>
	</div>
	<section class="card flex flex-col gap-3">
		<h2 class="text-base font-semibold">숫자 포맷</h2>
		<p class="note">수량, 단가, 금액의 소수 자릿수입니다. 화면에 보일 때, 입력할 때, 저장할 때와 소요량을 계산한 결과에 적용하고 반올림합니다. BOM과 외주 part list의 소요량, 환산값에는 적용하지 않습니다.</p>
		<div class="grid gap-x-8 gap-y-3 lg:grid-cols-3">
			{#each SCALES as { field, label, kind } (field)}
				<Field
					{label}
					type="select"
					disabled={locked}
					choices={Array.from({ length: FORMAT_LIMITS[kind] + 1 }, (_, n) => ({ value: String(n), label: n ? `소수점 ${n}자리` : '소수점 없음' }))}
					hint="예: {showNumber(fit('1234.567891', form.value[field]), form.value[field])}"
					error={form.errors[field]}
					bind:value={() => String(form.value[field]), (v) => (form.value[field] = Number(v))}
				/>
			{/each}
		</div>
		<p class="note">바꿔도 이미 저장한 값은 그대로입니다. 실제 값이 보이는 자릿수보다 자세하면 앞에 ≈를 붙입니다.</p>
	</section>
	<section class="flex flex-col gap-2">
		<div class="flex items-center gap-2">
			<h2 class="font-semibold">사내 주소</h2>
			<span class="note">서버와 대역이 다른 사내 장소를 추가로 허용합니다.</span>
			{#if data.addable}
				<button type="button" class="btn ml-auto" disabled={locked} onclick={() => addNetwork(data.addable!)}><Plus size={15} />지금 주소 추가</button>
			{/if}
		</div>
		<table class="w-full border-separate border-spacing-0 overflow-hidden rounded-lg border border-line">
			<thead class="bg-panel text-left text-muted"><tr class="h-8 *:px-3"><th class="w-10 text-center"><AuditHead /></th><th>이름</th><th>주소</th><th class="w-16"></th></tr></thead>
			<tbody>
				{#each form.value.networks as network, i (network)}
					<tr class="h-10 *:border-t *:border-line *:px-2">
						<td class="text-center">{#if network.audit}<AuditCell audit={network.audit} />{/if}</td>
						<td><input class="field" aria-label="이름" placeholder="공장" disabled={locked} bind:value={network.name} /></td>
						<td><input class="field" aria-label="주소" placeholder="192.168.10.0/24" disabled={locked} bind:value={network.cidr} /></td>
						<td><button type="button" class="btn" aria-label="주소 삭제" disabled={locked} onclick={() => form.value.networks.splice(i, 1)}><X size={14} /></button></td>
					</tr>
				{:else}
					<tr><td colspan="4" class="border-t border-line p-3 text-muted">추가로 허용한 주소가 없습니다. 행추가를 누르세요.</td></tr>
				{/each}
			</tbody>
		</table>
	</section>
	<section class="flex flex-col gap-2">
		<div class="flex items-center gap-2">
			<h2 class="font-semibold">자동확정</h2>
			<span class="note">켜면 사용자가 저장할 때 바로 확정합니다. 관리자가 따로 확정하지 않아도 됩니다. 끄면 확정 권한이 있는 사람이 확정합니다.</span>
			<button
				type="button"
				class="btn ml-auto"
				disabled={locked}
				onclick={() => (form.value.auto_confirm = Object.fromEntries(AUTO_CONFIRM.map((a) => [a.id, !allOn])))}
			>
				{allOn ? '모두 끄기' : '모두 켜기'}
			</button>
		</div>
		<table class="w-full border-separate border-spacing-0 overflow-hidden rounded-lg border border-line">
			<thead class="bg-panel text-left text-muted">
				<tr class="h-8 *:px-3"><th>모듈</th><th>전표</th><th>자동확정</th><th>저장하면</th><th>확정하면 바뀌는 것</th></tr>
			</thead>
			<tbody>
				{#each AUTO_CONFIRM as row (row.id)}
					<tr class="h-8 *:border-t *:border-line *:px-3">
						<td>{row.module}</td>
						<td>{row.name}</td>
						<td><input type="checkbox" class="size-4 accent-primary" aria-label="{row.name} 자동확정" disabled={locked} bind:checked={form.value.auto_confirm[row.id]} /></td>
						<td>{form.value.auto_confirm[row.id] ? '바로 확정' : '작성 상태로 저장, 관리자가 확정'}</td>
						<td>{row.effect}</td>
					</tr>
				{/each}
			</tbody>
		</table>
		<p class="note">확정 조건에 맞지 않으면 작성 상태로 저장하고 이유를 알려 줍니다. 설정을 바꿔도 이미 저장한 전표는 그대로입니다. 공정 실적과 검사는 늘 저장하면서 확정합니다. 확정 권한이 없는 사람은 자동확정된 전표만 확정을 취소할 수 있습니다.</p>
	</section>
</Screen>
