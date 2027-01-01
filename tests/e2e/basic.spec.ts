import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import writeXlsxFile from 'write-excel-file/node';

const login = async (page: Page) => {
	await page.goto('/login');
	await page.getByRole('button', { name: '테스트 로그인' }).click();
	await expect(page).toHaveURL('/');
};
const limited = () => [{ name: 'erp_session', value: readFileSync('tests/e2e/.session', 'utf8'), url: 'http://localhost:3000' }];

test('테스트 로그인은 서버에서 직접 접속할 때만 되고, 프록시를 거치면 세션이 끝난다', async ({ page }) => {
	await login(page);
	const forwarded = { 'x-forwarded-for': '203.0.113.5' };
	const answer = await page.request.get('/master/items', { headers: forwarded, maxRedirects: 0 });
	expect(answer.status()).toBe(303);
	await page.goto('/master/items');
	await expect(page).toHaveURL(/\/login/);
	expect(await (await page.request.get('/login', { headers: forwarded })).text()).not.toContain('<button');
});

test('다른 사이트에서 보낸 저장은 막는다', async ({ page }) => {
	await login(page);
	const answer = await page.request.post('/master/items?/save', {
		form: { json: '{}' },
		headers: { origin: 'https://evil.example' }
	});
	expect(answer.status()).toBe(403);
});

test('품목을 등록하고 BOM에 부품을 넣는다', async ({ page }) => {
	await login(page);
	await page.goto('/master/items');
	await page.getByRole('button', { name: '신규' }).click();
	await page.getByRole('textbox', { name: '품목코드' }).fill('T-100');
	await page.getByRole('textbox', { name: '품목명' }).fill('시험 제품');
	await page.getByRole('textbox', { name: '재고 단위' }).fill('EA');
	await page.getByRole('combobox', { name: '품목구분' }).selectOption('product');
	await page.getByRole('combobox', { name: '조달구분' }).selectOption('make');
	await page.getByRole('combobox', { name: '자재 사용 방식' }).selectOption('last');
	await page.getByRole('button', { name: '저장', exact: true }).click();
	await expect(page.getByRole('status')).toContainText('저장');

	await page.goto('/master/bom');
	await page.getByRole('button', { name: '생산품' }).click();
	await page.getByRole('dialog', { name: '생산품 찾기' }).getByLabel('코드나 이름').fill('T-100');
	await page.getByRole('dialog', { name: '생산품 찾기' }).getByText('시험 제품').click();
	await expect(page.getByRole('heading', { name: /T-100/ })).toBeVisible();
	await page.getByRole('button', { name: '행추가' }).click();
	const parts = page.getByRole('dialog', { name: '부품 찾기' });
	await parts.getByLabel('코드나 이름').fill('SM-306');
	await parts.getByText('높이조절 발').click();
	await parts.getByRole('button', { name: /넣기/ }).click();
	await page.getByRole('button', { name: '저장', exact: true }).click();
	await expect(page.getByRole('status')).toContainText('BOM을 저장했습니다.');
});

test('단순참고자는 조회만 하고 단가와 시스템 메뉴를 열 수 없다', async ({ page }) => {
	await page.context().addCookies(limited());
	await page.goto('/master/items');
	await expect(page.getByRole('button', { name: '저장', exact: true })).toBeDisabled();
	const status = async (path: string) => (await page.request.get(path)).status();
	expect(await status('/master/items/export')).toBe(200);
	expect(await status('/master/prices')).toBe(403);
	expect(await status('/master/prices/export')).toBe(403);
	expect(await status('/system/users')).toBe(403);
	const save = await page.request.post('/master/items?/save', { form: { json: '{}' }, headers: { origin: 'http://localhost:3000' } });
	expect(save.status()).toBe(403);
});

test('1MB가 넘는 엑셀을 올린다', async ({ page }) => {
	await login(page);
	const noise = () => Array.from({ length: 180 }, () => String.fromCharCode(0xac00 + Math.floor(Math.random() * 11000))).join('');
	const buffer = await writeXlsxFile(
		[
			{
				sheet: '거래처',
				data: [
					['거래처코드', '거래처명', '사업자번호', '고객', '공급처', '외주처', '무상 자재 되돌리지 않음', '비고'],
					...Array.from({ length: 3000 }, (_, i) => [`BIG-${i}`, '큰 파일', '', '예', '', '', '', noise()])
				]
			}
		],
		{}
	).toBuffer();
	expect(buffer.length).toBeGreaterThan(1024 * 1024);
	await page.goto('/master/import');
	await page.getByLabel('엑셀 파일').setInputFiles({ name: 'big.xlsx', mimeType: 'application/octet-stream', buffer });
	await page.getByRole('button', { name: '검사하고 저장' }).click();
	await expect(page.getByText('거래처 3000건을 저장했습니다.')).toBeVisible({ timeout: 30_000 });
});
