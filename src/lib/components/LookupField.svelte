<script lang="ts">
	import { Search } from '@lucide/svelte';
	import Lookup, { type Found } from './Lookup.svelte';

	let {
		label,
		kind,
		filter = '',
		text,
		required = false,
		disabled = false,
		error,
		headers,
		onpick
	}: {
		label: string;
		kind: string;
		filter?: string;
		/** 고른 자료의 코드와 이름 */
		text: string;
		required?: boolean;
		disabled?: boolean;
		error?: string;
		headers?: string[];
		onpick: (row: Found) => void;
	} = $props();
	let lookup: Lookup;
	const id = $props.id();
</script>

<div class="grid grid-cols-[minmax(90px,1fr)_2fr] items-center gap-x-3 gap-y-1">
	<label for={id} class={['font-medium', required && 'text-required']}>{label}{required ? ' *' : ''}</label>
	<button
		{id}
		type="button"
		class="field flex items-center text-left disabled:cursor-default"
		{disabled}
		data-required={required || undefined}
		onclick={() => lookup.open()}
	>
		<span class={['truncate', !text && 'text-muted']}>{text || '눌러서 찾기'}</span>
		<Search size={15} class="ml-auto shrink-0 text-muted" />
	</button>
	{#if error}<p class="col-start-2 text-xs text-bad">{error}</p>{/if}
</div>
<Lookup bind:this={lookup} {kind} {filter} {headers} title="{label} 찾기" onpick={([row]) => onpick(row)} />
