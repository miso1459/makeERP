import { expect, test, type Page } from '@playwright/test';
import { SCREENS, screenPath } from '../../src/lib/screens.ts';
import { limited, login } from './helper.ts';

test('모든 화면이 오류 없이 열리고 목록을 엑셀로 받는다', async ({ page }) => {
	test.setTimeout(180_000);
	const problems: string[] = [];
	page.on('pageerror', (e) => problems.push(`${page.url()} ${e}`));
	page.on('console', (m) => m.type() === 'error' && problems.push(`${page.url()} ${m.text()}`));
	await login(page);
	for (const screen of SCREENS) {
		const answer = await page.goto(screenPath(screen));
		expect(answer!.status(), screen.id).toBe(200);
		await expect(page.getByRole('heading', { name: screen.name, exact: true, level: 1 })).toBeVisible();
		const excel = page.getByRole('link', { name: 'Excel' });
		if (await excel.count()) expect((await page.request.get((await excel.getAttribute('href'))!)).status(), screen.id).toBe(200);
	}
	expect(problems).toEqual([]);
});

test('주소를 바꿔 써도 권한 없는 화면이 열리지 않는다', async ({ page }) => {
	await page.context().addCookies(limited());
	const status = async (path: string) => (await page.request.get(path)).status();
	expect(await status('/master/%70rices')).toBe(403);
	expect(await status('/purchase/%70urchase-orders')).toBe(403);
	expect(await status('/purchase/purchase-orders')).toBe(403);
	expect(await status('/master/purchase-orders')).toBe(404);
	expect(await status('/purchase/purchase-orders/1/print')).toBe(403);
	expect(await status('/purchase/purchase-orders/export')).toBe(403);
});

const toolbar = (page: Page, name: string) => page.getByRole('toolbar').getByRole('button', { name, exact: true });
const notice = (page: Page) => page.getByRole('status');
/** 그리드의 칸을 두 번 눌러 고친다. */
async function edit(page: Page, grid: string, header: string, value: string) {
	const table = page.getByRole('grid', { name: grid });
	const headers = await table.getByRole('columnheader').allInnerTexts();
	const at = headers.findIndex((h) => h.replace(/\*|\s/g, '').startsWith(header.replace(/\s/g, '')));
	await table.locator('tbody tr').first().locator('td').nth(at).dblclick();
	await page.keyboard.press('ControlOrMeta+a');
	await page.keyboard.type(value);
	await page.keyboard.press('Enter');
}

test('발주를 승인하고 입고해 재고를 늘린다', async ({ page }) => {
	await login(page);
	page.on('dialog', (d) => d.accept());
	await page.goto('/purchase/purchase-orders');
	await page.getByRole('button', { name: '공급처 *', exact: true }).click();
	await page.getByRole('dialog', { name: '공급처 찾기' }).getByText('연습 철물').click();
	await toolbar(page, '행추가').click();
	const items = page.getByRole('dialog', { name: '품목 찾기' });
	await items.getByText('서랍 레일').click();
	await items.getByRole('button', { name: /넣기/ }).click();
	await edit(page, '자재 발주 품목', '수량', '70');
	await expect(page.getByText('금액 합계 315,000원')).toBeVisible();
	await toolbar(page, '저장').click();
	await expect(notice(page)).toContainText('저장했습니다.');
	const no = (await notice(page).innerText()).split(' ')[0];
	await toolbar(page, '승인').click();
	await expect(notice(page)).toContainText('승인했습니다.');

	await page.goto('/purchase/receipts');
	await page.getByRole('button', { name: '발주 불러오기' }).click();
	const picker = page.getByRole('dialog', { name: '발주 불러오기' });
	await picker.getByLabel('찾기').fill(no);
	await picker.getByText(no).click();
	await picker.getByRole('button', { name: '1건 넣기' }).click();
	await page.getByRole('combobox', { name: '입고 창고 *' }).selectOption({ label: '원자재 창고' });
	await edit(page, '입고 품목', '수량', '71');
	await toolbar(page, '저장').click();
	await expect(notice(page)).toContainText('1 SET 많습니다');
	await edit(page, '입고 품목', '수량', '70');
	await toolbar(page, '저장').click();
	await expect(notice(page)).toContainText('저장하고 확정했습니다.');
	await page.goto('/purchase/open-orders');
	await expect(page.getByText(no)).toHaveCount(0);

	// 발주서
	await page.goto('/purchase/purchase-orders');
	await page.getByRole('grid', { name: '자재 발주 목록' }).getByText(no).click();
	await expect(page.getByRole('heading', { name: no })).toBeVisible();
	const href = await page.getByRole('link', { name: '발주서' }).getAttribute('href');
	await page.goto(href!);
	await expect(page.getByRole('heading', { name: '발주서' })).toBeVisible();
	await expect(page.getByText('315,000').first()).toBeVisible();
});

test('공정 실적을 넣으면 차감할 자재를 보여 주고 바로 확정한다', async ({ page }) => {
	await login(page);
	page.on('dialog', (d) => d.accept());
	await page.goto('/production/results');
	await page.getByRole('button', { name: '공정 불러오기' }).click();
	const picker = page.getByRole('dialog', { name: '공정 불러오기' });
	await picker.getByText('포장').first().click();
	await picker.getByRole('button', { name: '1건 넣기' }).click();
	await expect(page.getByRole('heading', { name: /차감할 자재/ })).toBeVisible();
	await edit(page, '공정 실적 품목', '양품', '2');
	await expect(page.getByText('2.02')).toBeVisible();
	await toolbar(page, '저장').click();
	await expect(notice(page)).toContainText('확정했습니다.');
});
