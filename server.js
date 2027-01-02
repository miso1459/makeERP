// 운영 시작 파일. 서버에서 직접 쓰는 3000번과 HTTPS 프록시가 쓰는 3001번을 연다.
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(dirname(fileURLToPath(import.meta.url)));
if (existsSync('.env')) process.loadEnvFile('.env');

// 처리기는 불러올 때 아래 값을 한 번만 읽으므로 반드시 먼저 정한다.
process.env.PROTOCOL_HEADER = 'x-erp-proto';
process.env.BODY_SIZE_LIMIT = '6M';
const { handler } = await import('./build/handler.js');

const HOST = '127.0.0.1';

const local = createServer((req, res) => {
	req.headers['x-erp-proto'] = 'http';
	handler(req, res);
});
local.listen(3000, HOST, () => console.log('서버에서 접속: http://localhost:3000'));

const servers = [local];
const origin = process.env.PUBLIC_ORIGIN?.trim();
if (origin) {
	const { host } = new URL(origin);
	const proxied = createServer((req, res) => {
		if (req.headers.host?.toLowerCase() !== host || req.headers['x-forwarded-proto'] !== 'https') {
			res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
			res.end('PUBLIC_ORIGIN의 HTTPS 주소로 접속하세요.');
			return;
		}
		req.headers['x-erp-proto'] = 'https';
		handler(req, res);
	});
	proxied.listen(3001, HOST, () => console.log(`프록시 연결 대기: 3001번 (${origin})`));
	servers.push(proxied);
}

for (const server of servers)
	server.on('error', (error) => {
		console.error(
			error.code === 'EADDRINUSE' ? `${error.port}번 포트를 다른 프로그램이 쓰고 있습니다.` : error
		);
		process.exit(1);
	});

for (const signal of ['SIGINT', 'SIGTERM'])
	process.once(signal, () => {
		for (const server of servers) server.close();
		setTimeout(() => process.exit(0), 5000).unref();
		for (const server of servers) server.closeIdleConnections();
		process.emit('sveltekit:shutdown', signal);
	});
