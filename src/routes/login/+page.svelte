<script lang="ts">
	import LoginCard from '#lib/components/LoginCard.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const blocked = $derived(data.first && !data.localhost);
</script>

<LoginCard
	title={data.first ? '최초 관리자 등록' : '로그인'}
	desc={data.first
		? '아직 사용자가 없습니다. 지금 구글 계정으로 로그인하는 사람이 모든 모듈의 관리자가 됩니다.'
		: '회사에 등록된 구글 계정으로 로그인합니다.'}
>
	{#if data.message}
		<p role="alert" class="rounded-lg bg-bad-bg px-3.5 py-2.5 font-medium text-bad">{data.message}</p>
	{/if}
	{#if blocked}
		<p role="alert" class="rounded-lg bg-bad-bg px-3.5 py-2.5 font-medium text-bad">
			최초 관리자는 서버에서 localhost나 127.0.0.1로 접속해야 등록할 수 있습니다.
		</p>
	{:else if data.google}
		<a href="/login/google" data-sveltekit-reload class="btn btn-primary btn-lg">
			구글 계정으로 {data.first ? '등록' : '로그인'}
		</a>
		{#if !data.first}
			<p class="note">처음 로그인하면 관리자가 권한을 준 뒤에 사용할 수 있습니다.</p>
		{/if}
	{:else}
		<p class="rounded-lg bg-warn-bg px-3.5 py-2.5 font-medium text-warn">
			구글 로그인 값이 .env에 없어 지금은 테스트 로그인만 쓸 수 있습니다.
		</p>
	{/if}
	<p class="note">접속한 주소: {data.host}</p>
	{#if data.testLogin}
		<form method="POST" action="?/test" class="flex flex-col gap-2 border-t border-line pt-4">
			<button class="btn btn-lg">테스트 로그인</button>
			<p class="note">
				서버의 .env에서 켰을 때만 나오며 운영 서버에서는 켜지 않습니다. 모든 모듈의 관리자 권한으로
				들어갑니다.
			</p>
		</form>
	{/if}
</LoginCard>
