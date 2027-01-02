<script lang="ts">
	import LoginCard from '#lib/components/LoginCard.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<LoginCard
	title={data.enroll ? '2단계 인증 등록' : '2단계 인증'}
	desc={data.enroll
		? 'Google Authenticator 같은 인증 앱으로 QR 코드를 찍고, 앱에 나온 6자리 숫자를 입력하세요.'
		: '인증 앱에 표시된 6자리 숫자를 입력하세요.'}
>
	{#if data.enroll}
		<div class="flex flex-col items-center gap-2">
			<img src={data.enroll.qr} alt="2단계 인증 등록용 QR 코드" width="200" height="200" />
			<p class="note">찍을 수 없으면 직접 입력: <code class="break-all select-all">{data.enroll.secret}</code></p>
		</div>
	{/if}
	<form method="POST" class="flex flex-col gap-4">
		<label class="flex flex-col gap-1.5 font-medium">
			인증번호
			<!-- svelte-ignore a11y_autofocus -->
			<input
				name="code"
				class="field h-11! text-center text-lg"
				data-required
				inputmode="numeric"
				autocomplete="one-time-code"
				maxlength="6"
				placeholder="000000"
				required
				autofocus
			/>
		</label>
		{#if form?.message}
			<p role="alert" class="rounded-lg bg-bad-bg px-3.5 py-2.5 font-medium text-bad">{form.message}</p>
		{/if}
		<button class="btn btn-primary btn-lg">확인</button>
	</form>
	<form method="POST" action="/logout"><button class="btn">다른 계정으로 로그인</button></form>
</LoginCard>
