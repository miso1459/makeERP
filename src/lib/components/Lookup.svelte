<script lang="ts" module>
	export type Found = {
		id: number;
		code: string;
		name: string;
		spec?: string;
		unit?: string;
		procurement?: string;
		lot_mode?: string;
	};
</script>

<script lang="ts">
	import { Search, X } from '@lucide/svelte';
	import type { Col } from '#lib/columns.ts';
	import Grid from './Grid.svelte';

	let {
		kind,
		title,
		filter = '',
		multiple = false,
		headers = ['코드', '이름', '규격', '단위'],
		onpick
	}: {
		kind: string;
		title: string;
		/** 고를 수 있는 대상을 좁히는 조건. 예: make,outsource */
		filter?: string;
		multiple?: boolean;
		headers?: string[];
		onpick: (rows: Found[]) => void;
	} = $props();

	let dialog: HTMLDialogElement;
	let keyword = $state('');
	let rows = $state.raw<Found[]>([]);
	let more = $state(false);
	let chosen = $state.raw<Found[]>([]);
	let failed = $state(false);
	let timer: ReturnType<typeof setTimeout>;
	let turn = 0;

	const columns = $derived<Col[]>([
		{ field: 'checked', header: '선택', width: 60, align: 'center', type: 'check' },
		...['code', 'name', 'spec', 'unit'].map((field, i) => ({ field, header: headers[i], width: [140, 230, 150, 80][i] }))
	]);
	const marked = $derived(new Set(chosen.map((c) => c.id)));
	/** 검색어를 바꿔도 앞에서 체크한 것은 남는다. */
	function check(ids: unknown[], on: boolean) {
		const set = new Set(ids);
		const kept = chosen.filter((c) => !set.has(c.id));
		chosen = on ? [...kept, ...rows.filter((r) => set.has(r.id)).map((r) => chosen.find((c) => c.id === r.id) ?? r)] : kept;
	}
	let opened = $state(false);

	export function open() {
		opened = true;
		keyword = '';
		chosen = [];
		rows = [];
		dialog.showModal();
		find();
	}
	async function find() {
		const mine = ++turn;
		const query = new URLSearchParams({ q: keyword, filter });
		try {
			const response = await fetch(`/lookup/${kind}?${query}`);
			if (!response.ok) throw new Error();
			const answer = await response.json();
			if (mine !== turn) return;
			({ rows, more } = answer);
			failed = false;
		} catch {
			failed = true;
		}
	}
	function typed() {
		clearTimeout(timer);
		timer = setTimeout(find, 200);
	}
	function finish(list: Found[]) {
		dialog.close();
		onpick(list);
	}
</script>

<dialog
	bind:this={dialog}
	aria-label={title}
	onclose={() => (opened = false)}
	class="m-auto w-[min(760px,92vw)] rounded-[14px] border border-line bg-bg p-4 text-fg backdrop:bg-black/40"
>
	<div class="flex flex-col gap-3">
		<div class="flex items-center">
			<h2 class="text-base font-semibold">{title}</h2>
			<button type="button" class="ml-auto" aria-label="닫기" onclick={() => dialog.close()}><X size={18} /></button>
		</div>
		<label class="relative">
			<Search size={16} class="absolute top-2 left-3 text-muted" />
			<input class="field pl-9!" aria-label="코드나 이름" placeholder="코드나 이름으로 찾기" bind:value={keyword} oninput={typed} />
		</label>
		{#if multiple}
			{#if opened}
				<Grid
					label={title}
					rows={rows.map((r) => ({ ...r, checked: marked.has(r.id) }))}
					{columns}
					height={320}
					filter={false}
					onselect={(row) => check([row.id], !row.checked)}
					oncheck={(ids, _, on) => check(ids, on)}
					empty={failed ? '목록을 읽지 못했습니다.' : '찾은 자료가 없습니다.'}
				/>
			{/if}
		{:else}
		<div class="h-80 overflow-y-auto rounded-lg border border-line">
			<table class="w-full border-separate border-spacing-0">
				<thead class="sticky top-0 bg-panel text-left text-muted">
					<tr class="h-8 *:px-3">{#each headers as header (header)}<th>{header}</th>{/each}</tr>
				</thead>
				<tbody>
					{#each rows as row (row.id)}
						<tr class="h-8 cursor-pointer *:border-t *:border-line *:px-3 hover:bg-panel" onclick={() => finish([row])}>
							<td><button type="button">{row.code}</button></td>
							<td>{row.name}</td>
							<td>{row.spec ?? ''}</td>
							<td>{row.unit ?? ''}</td>
						</tr>
					{:else}
						<tr><td colspan="4" class="p-4 text-center text-muted">{failed ? '목록을 읽지 못했습니다.' : '찾은 자료가 없습니다.'}</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
		{/if}
		<div class="flex items-center gap-2">
			{#if more}<p class="note">앞의 100건만 보입니다. 더 자세히 찾으세요.</p>{/if}
			{#if multiple}
				<button type="button" class="btn btn-primary ml-auto" disabled={chosen.length === 0} onclick={() => finish(chosen)}>
					{chosen.length}건 넣기
				</button>
			{/if}
		</div>
	</div>
</dialog>
