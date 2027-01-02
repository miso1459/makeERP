<script lang="ts">
	import type { Choice } from '#lib/columns.ts';
	import { fitTyped, type NumberKind } from '#lib/formats.ts';
	import { formats } from '#lib/formats.svelte.ts';

	let {
		label,
		value = $bindable(),
		type = 'text',
		choices = [],
		required = false,
		disabled = false,
		blank,
		error,
		hint,
		placeholder = '',
		as
	}: {
		label: string;
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		value?: any;
		type?: 'text' | 'number' | 'date' | 'select' | 'segment' | 'switch';
		choices?: readonly Choice[];
		required?: boolean;
		disabled?: boolean;
		/** select에서 값이 없을 때 보일 글자 */
		blank?: string;
		error?: string;
		hint?: string;
		placeholder?: string;
		/** 칸을 떠날 때 시스템설정의 자릿수로 반올림한다. */
		as?: NumberKind;
	} = $props();

	const id = $props.id();
</script>

{#if type === 'switch'}
	<div class="flex items-center gap-4">
		<div class="min-w-0 flex-1">
			<label for={id} class="font-medium">{label}</label>
			{#if hint}<p class="note">{hint}</p>{/if}
			{#if error}<p class="text-xs text-bad">{error}</p>{/if}
		</div>
		<input
			{id}
			type="checkbox"
			role="switch"
			class="h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-line-strong/50 p-0.5 before:block before:size-5 before:rounded-full before:bg-bg before:transition-transform checked:bg-primary checked:before:translate-x-5 disabled:opacity-50"
			{disabled}
			bind:checked={value}
		/>
	</div>
{:else}
	<div class="grid grid-cols-[minmax(90px,1fr)_2fr] items-center gap-x-3 gap-y-1">
		{#if type === 'segment'}
			<span id="{id}-label" class={['font-medium', required && 'text-required']}>{label}{required ? ' *' : ''}</span>
			<div role="radiogroup" aria-labelledby="{id}-label" class="segment flex h-8 gap-0.5 rounded-full p-0.5" data-required={required || undefined} data-readonly={disabled || undefined}>
				{#each choices as choice (choice.value)}
					<label
						class="flex flex-1 cursor-pointer items-center justify-center rounded-full px-2 font-medium whitespace-nowrap has-checked:bg-primary has-checked:text-on-primary has-focus-visible:outline-2 has-disabled:cursor-default has-disabled:opacity-50"
					>
						<input type="radio" class="sr-only" name={id} value={choice.value} {disabled} bind:group={value} />
						{choice.label}
					</label>
				{/each}
			</div>
		{:else}
			<label for={id} class={['font-medium', required && 'text-required']}>{label}{required ? ' *' : ''}</label>
			{#if type === 'select'}
				<select {id} class="field" {disabled} data-required={required || undefined} aria-required={required} aria-invalid={!!error} bind:value>
					{#if blank !== undefined || !value}<option value={null}>{blank ?? '고르세요'}</option>{/if}
					{#each choices as choice (choice.value)}<option value={choice.value}>{choice.label}</option>{/each}
				</select>
			{:else if type === 'date'}
				<input {id} type="date" class="field" {disabled} data-required={required || undefined} aria-required={required} aria-invalid={!!error} bind:value />
			{:else}
				<input
					{id}
					type="text"
					class={['field', type === 'number' && 'text-right']}
					inputmode={type === 'number' ? 'decimal' : undefined}
					autocomplete="off"
					data-required={required || undefined}
					aria-required={required}
					{disabled}
					{placeholder}
					aria-invalid={!!error}
					bind:value
					onchange={() => as && value && (value = fitTyped(String(value), formats()[as]))}
				/>
			{/if}
		{/if}
		{#if error || hint}
			<p class={['col-start-2 text-xs', error ? 'text-bad' : 'text-muted']}>{error || hint}</p>
		{/if}
	</div>
{/if}
