<script lang="ts">
	/** 기간 조건. 바꾸면 주소를 바꿔 다시 조회한다. */
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	let { period, unit = 'date', label = '기간' }: { period: { from: string; to: string }; unit?: 'date' | 'month'; label?: string } = $props();
	function change(name: 'from' | 'to', value: string) {
		if (!value) return;
		const query = new URLSearchParams(page.url.search);
		for (const [key, now] of Object.entries(period)) query.set(key, now);
		query.set(name, value);
		goto(`?${query}`, { reset: false });
	}
</script>

<div class="flex items-center gap-2">
	<span class="note">{label}</span>
	<input type={unit} class="field w-40!" aria-label="{label} 시작" value={period.from} onchange={(e) => change('from', e.currentTarget.value)} />
	~
	<input type={unit} class="field w-40!" aria-label="{label} 끝" value={period.to} onchange={(e) => change('to', e.currentTarget.value)} />
</div>
