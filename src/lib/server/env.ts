/** `.env` 값 검사. 빌드할 때는 값이 없으므로 서버를 시작할 때만 부른다. */
export type Env = {
	databaseUrl: string;
	appSecret: Buffer;
	googleClientId: string;
	googleClientSecret: string;
	publicOrigin: string | null;
	trustedProxies: string[];
	testLogin: boolean;
};

export function readEnv(source: Record<string, string | undefined> = process.env): Env {
	const problems: string[] = [];
	const get = (name: string) => source[name]?.trim() ?? '';

	const databaseUrl = get('DATABASE_URL');
	if (!databaseUrl) problems.push('DATABASE_URL: PostgreSQL 접속 주소가 없습니다.');

	const appSecret = Buffer.from(get('APP_SECRET'), 'base64');
	if (appSecret.length !== 32) problems.push('APP_SECRET: 32바이트를 base64로 적어야 합니다.');

	const testLoginText = get('TEST_LOGIN').toLowerCase();
	if (!['', 'true', 'false'].includes(testLoginText))
		problems.push('TEST_LOGIN: true나 false만 쓸 수 있습니다.');
	const testLogin = testLoginText === 'true';

	let publicOrigin: string | null = null;
	const originText = get('PUBLIC_ORIGIN');
	if (originText) {
		try {
			const url = new URL(originText);
			if (url.protocol !== 'https:' || url.pathname !== '/' || url.search) throw new Error();
			publicOrigin = url.origin;
		} catch {
			problems.push('PUBLIC_ORIGIN: https://erp.example.com 형식이어야 합니다.');
		}
	}
	if (testLogin && originText)
		problems.push('TEST_LOGIN: PUBLIC_ORIGIN을 쓰는 서버에서는 켤 수 없습니다.');

	const googleClientId = get('GOOGLE_CLIENT_ID');
	const googleClientSecret = get('GOOGLE_CLIENT_SECRET');
	if (!testLogin && (!googleClientId || !googleClientSecret))
		problems.push('GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET: 구글 로그인 값이 없습니다.');

	if (problems.length > 0)
		throw new Error(`.env 설정을 확인하세요.\n${problems.map((p) => `- ${p}`).join('\n')}`);

	return {
		databaseUrl,
		appSecret,
		googleClientId,
		googleClientSecret,
		publicOrigin,
		trustedProxies: (get('TRUSTED_PROXIES') || '127.0.0.1,::1').split(',').map((s) => s.trim()),
		testLogin
	};
}

let cached: Env | undefined;
export const env = (): Env => (cached ??= readEnv());
