import { existsSync } from 'node:fs';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

if (existsSync('.env.test')) process.loadEnvFile('.env.test');

export default defineConfig({
	// .svelte.ts의 $state를 시험에서도 쓴다.
	plugins: [svelte()],
	test: {
		include: ['src/**/*.test.ts', 'tests/integration/**/*.test.ts'],
		// 통합 시험은 DB 하나를 함께 쓰므로 파일을 차례로 실행한다.
		fileParallelism: false
	}
});
