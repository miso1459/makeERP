import { defineConfig } from '@playwright/test';

process.loadEnvFile('.env.test');

/** 빌드한 server.js를 시험한다. 먼저 npm run build를 실행하고 3000, 3001번 포트를 비워 둔다. */
export default defineConfig({
	testDir: 'tests/e2e',
	workers: 1,
	use: { baseURL: 'http://localhost:3000', locale: 'ko-KR', timezoneId: 'Asia/Seoul' },
	globalSetup: './tests/e2e/setup.ts',
	webServer: {
		command: 'node server.js',
		url: 'http://localhost:3000/login',
		env: process.env as Record<string, string>
	}
});
