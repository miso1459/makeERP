import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { Secret, TOTP } from 'otpauth';

const db = (target: string) =>
	execFileSync(process.execPath, ['--import', 'tsx', 'tests/e2e/mfa.ts', target], { stdio: 'inherit' });
test.beforeEach(() => db('admin'));
test.afterEach(() => db('none'));

test('2단계 인증 대상이 등록하지 않았으면 로그인 직후 등록 화면이 열린다', async ({ page }) => {
	const login = async () => {
		await page.goto('/login');
		await page.getByRole('button', { name: '테스트 로그인' }).click();
		await expect(page).toHaveURL('/login/mfa');
	};
	await login();
	await expect(page.getByRole('heading', { name: '2단계 인증 등록' })).toBeVisible();
	// 등록하기 전에는 다른 화면으로 갈 수 없다.
	await page.goto('/master/items');
	await expect(page).toHaveURL('/login/mfa');
	const secret = Secret.fromBase32(await page.locator('code').innerText());
	await page.getByRole('textbox', { name: '인증번호' }).fill(new TOTP({ secret }).generate());
	await page.getByRole('button', { name: '확인' }).click();
	await expect(page).toHaveURL('/');
	// 등록한 뒤에는 번호만 묻는다.
	await page.context().clearCookies();
	await login();
	await expect(page.getByRole('heading', { name: '2단계 인증', exact: true })).toBeVisible();
});
