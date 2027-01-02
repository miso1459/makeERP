<script lang="ts" module>
	export type Handler = (() => unknown) | false | 0 | '' | null | undefined;
	export type RowHandlers = { addRow?: Handler; removeRow?: Handler; revertRow?: Handler; copyRow?: Handler };
</script>

<script lang="ts">
	/** 그리드의 줄을 다루는 단추. 그리드가 하나면 툴바에, 둘 이상이면 그 그리드 위 오른쪽에 둔다. */
	import { CopyPlus, ListMinus, ListPlus, Undo } from '@lucide/svelte';

	let { addRow, removeRow, revertRow, copyRow, busy = false }: RowHandlers & { busy?: boolean } = $props();
	const buttons = $derived([
		{ label: '행추가', Icon: ListPlus, handler: addRow },
		{ label: '행삭제', Icon: ListMinus, handler: removeRow },
		{ label: '행취소', Icon: Undo, handler: revertRow },
		{ label: '행복사', Icon: CopyPlus, handler: copyRow }
	]);
</script>

{#each buttons as { label, Icon, handler } (label)}
	<button type="button" class="btn" disabled={!handler || busy} onclick={() => handler && handler()}>
		<Icon size={15} />{label}
	</button>
{/each}
