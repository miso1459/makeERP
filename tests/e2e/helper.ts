import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';

export const login = async (page: Page) => {
	await page.goto('/login');
	await page.getByRole('button', { name: '테스트 로그인' }).click();
	await expect(page).toHaveURL('/');
};
/** 기준정보 단순참고자의 쿠키 */
export const limited = () => [{ name: 'erp_session', value: readFileSync('tests/e2e/.session', 'utf8'), url: 'http://localhost:3000' }];
