<script lang="ts">
	import { page } from '$app/state';
</script>

<svelte:head><title>오류 · MakeERP</title></svelte:head>

<div class="flex flex-col items-start gap-4 p-10">
	<h1 class="text-2xl font-bold text-title">
		{page.status === 404 ? '없는 화면입니다.' : page.status === 403 ? '열 수 없는 화면입니다.' : '오류가 났습니다.'}
	</h1>
	<p>{page.status === 404 ? '주소를 확인하세요.' : page.error?.message}</p>
	<a class="btn" href="/">첫 화면으로</a>
</div>
