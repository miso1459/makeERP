<script lang="ts">
	import LoginCard from '#lib/components/LoginCard.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<LoginCard title="권한을 기다리고 있습니다" desc="로그인은 되었지만 아직 사용할 수 있는 모듈이 없습니다.">
	<p class="rounded-lg bg-warn-bg px-3.5 py-2.5 font-medium text-warn">
		시스템 관리자가 권한을 주면 바로 사용할 수 있습니다.
	</p>
	<p class="note">로그인한 계정: {data.email}</p>
	<div class="flex gap-2">
		<a href="/" data-sveltekit-reload class="btn">다시 확인</a>
		<form method="POST" action="/logout"><button class="btn">다른 계정으로 로그인</button></form>
	</div>
</LoginCard>
