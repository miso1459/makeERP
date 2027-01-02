<script lang="ts">
	/** BOM의 전체 구조. 생산이나 외주 품목을 누르면 오른쪽에서 고친다. */
	import type { Snippet } from 'svelte';

	type Node = { path: string; level: number; item_id: number; code: string; name: string; unit: string; qty: string | null; procurement: string };
	let {
		tree,
		current,
		onpick,
		tagOf,
		children
	}: {
		tree: readonly Node[];
		current: number;
		onpick: (itemId: number) => void;
		/** 수량 대신 보일 글 */
		tagOf?: (node: Node) => string;
		children: Snippet;
	} = $props();
</script>

<section class="card flex flex-col gap-2 self-start">
	<h2 class="font-semibold">전체 구조</h2>
	<ul class="flex flex-col">
		{#each tree as node (node.path)}
			{const tag = $derived(tagOf ? tagOf(node) : node.qty ? `${node.qty} ${node.unit}` : '')}
			<li style:padding-left="{node.level * 16}px">
				<button
					type="button"
					class={[
						'flex min-h-7 w-full items-center gap-2 rounded-md px-2 text-left enabled:hover:bg-field',
						node.item_id === current && 'bg-selected font-semibold',
						tagOf && node.procurement === 'buy' && 'text-muted'
					]}
					aria-current={node.item_id === current || undefined}
					disabled={node.procurement === 'buy'}
					onclick={() => onpick(node.item_id)}
				>
					<span class="min-w-0 flex-1 truncate" title="{node.code} {node.name}">{node.name}</span>
					{#if tag}<span class="note max-w-1/2 shrink-0 truncate" title={tag}>{tag}</span>{/if}
				</button>
			</li>
		{/each}
	</ul>
	<p class="note">{@render children()}</p>
</section>
