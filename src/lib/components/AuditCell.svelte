<script lang="ts" module>
	export type Audit = { created_name: string | null; created_at: string; modified_name: string | null; modified_at: string };
	export const AUDIT_NAME = '등록·수정 정보';
</script>

<script lang="ts">
	/** 줄 하나의 등록·수정 정보. 단추를 누르면 팝업으로 보인다. */
	import { History } from '@lucide/svelte';

	let { audit }: { audit: Audit } = $props();
	const id = $props.id();
	const WIDTH = 270;
	const HEIGHT = 150;
	let button: HTMLButtonElement;
	let popup: HTMLDivElement;
	let open = $state(false);
	let place = $state('');
	let at = '';

	const time = (value: string) =>
		new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', dateStyle: 'short', timeStyle: 'medium' }).format(new Date(value));

	/** 단추 아래에 두고, 자리가 모자라면 위에 둔다. 표 밖으로 나와도 잘리지 않는다. */
	function toggle(event: ToggleEvent) {
		open = event.newState === 'open';
		if (!open) return;
		const box = button.getBoundingClientRect();
		at = spot(box);
		const left = Math.max(8, Math.min(box.left, innerWidth - WIDTH - 8));
		place = `left:${left}px;${box.bottom + HEIGHT < innerHeight ? `top:${box.bottom + 4}px` : `bottom:${innerHeight - box.top + 4}px`}`;
	}
	const spot = (box: DOMRect) => `${box.left}/${box.top}`;
	const hide = () => open && popup.hidePopover();
	/** 스크롤해서 단추가 움직였으면 닫는다. 누르기 직전의 스크롤이 늦게 알려져도 닫지 않는다. */
	const scrolled = () => open && spot(button.getBoundingClientRect()) !== at && hide();
	/** 그리드가 줄이나 칸을 고르지 않게 한다. */
	const stop = (event: Event) => event.stopPropagation();
</script>

<svelte:window onscrollcapture={scrolled} onresize={hide} />
<button
	bind:this={button}
	type="button"
	class="inline-flex size-6 shrink-0 items-center justify-center rounded-md align-middle text-muted hover:bg-field hover:text-fg"
	aria-label={AUDIT_NAME}
	title={AUDIT_NAME}
	popovertarget="audit-{id}"
	onclick={stop}
	onpointerdown={stop}
	onmousedown={stop}
	onkeydown={stop}
>
	<History size={14} />
</button>
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
	bind:this={popup}
	id="audit-{id}"
	popover="auto"
	role="dialog"
	tabindex="-1"
	aria-label={AUDIT_NAME}
	class="m-0 rounded-lg border border-line bg-bg p-3 text-left text-sm font-normal whitespace-normal text-fg shadow-lg"
	style="inset:auto;width:{WIDTH}px;{place}"
	onbeforetoggle={toggle}
	onclick={stop}
	onpointerdown={stop}
	onmousedown={stop}
>
	{#if open}
		<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
			<dt class="text-muted">등록자</dt><dd>{audit.created_name ?? '시스템'}</dd>
			<dt class="text-muted">등록일시</dt><dd>{time(audit.created_at)}</dd>
			{#if audit.modified_at === audit.created_at}
				<dt class="text-muted">수정</dt><dd>수정한 적 없음</dd>
			{:else}
				<dt class="text-muted">수정자</dt><dd>{audit.modified_name ?? '시스템'}</dd>
				<dt class="text-muted">수정일시</dt><dd>{time(audit.modified_at)}</dd>
			{/if}
		</dl>
	{/if}
</div>
