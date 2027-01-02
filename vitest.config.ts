import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

if (existsSync('.env.test')) process.loadEnvFile('.env.test');

export default defineConfig({
	test: {
		include: ['src/**/*.test.ts', 'tests/integration/**/*.test.ts'],
		// 통합 시험은 DB 하나를 함께 쓰므로 파일을 차례로 실행한다.
		fileParallelism: false
	}
});
