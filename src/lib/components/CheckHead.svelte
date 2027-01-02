<script lang="ts">
	/** 체크 열의 제목. 지금 보이는 줄을 모두 고르거나 뺀다. */
	let { label, count, onchange }: { label: string; count: () => { all: number; on: number }; onchange: (value: boolean) => void } = $props();
	const now = $derived(count());
	const all = $derived(now.all > 0 && now.on === now.all);
</script>

<input
	type="checkbox"
	class="size-4 accent-primary align-middle"
	aria-label="{label} 전체선택"
	title={all ? '모두 빼기' : '모두 고르기'}
	disabled={now.all === 0}
	checked={all}
	indeterminate={now.on > 0 && !all}
	onclick={(event) => event.stopPropagation()}
	onchange={(event) => {
		onchange(!all);
		// 고를 수 없는 줄이 있으면 상태가 그대로일 수 있어 보이는 값을 다시 맞춘다.
		event.currentTarget.checked = all;
	}}
/>
