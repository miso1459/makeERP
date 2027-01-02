import { existsSync } from 'node:fs';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
	plugins: [tailwindcss(), sveltekit({ adapter: adapter() })],
	// 주소 판정이 127.0.0.1을 기준으로 하므로 개발 서버도 여기에만 연다.
	server: { host: '127.0.0.1' }
});
