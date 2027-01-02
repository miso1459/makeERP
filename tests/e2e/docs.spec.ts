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
		// 등록·수정 정보는 합계나 계산한 결과만 보이는 화면에는 없다.
		const grids = page.locator('.erp-grid');
		const shown = (await grids.count()) > 0;
		if (shown) await expect(grids.getByRole('columnheader').first()).toBeVisible();
		const bare = ['on-hand', 'sub-stock', 'lots', 'trace', 'requirements', 'import'].includes(screen.id);
		const heads = grids.getByRole('img', { name: '등록·수정 정보' });
		if (bare) await expect(heads, screen.id).toHaveCount(0);
		else if (shown) await expect(heads.first(), screen.id).toBeVisible();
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

test('발주를 확정하고 입고해 재고를 늘린다', async ({ page }) => {
	await login(page);
	page.on('dialog', (d) => d.accept());
	await page.goto('/purchase/purchase-orders');
	await page.getByRole('button', { name: '공급처 *', exact: true }).click();
	await page.getByRole('dialog', { name: '공급처 찾기' }).getByText('연습 철물').click();
	await page.getByRole('button', { name: '행추가', exact: true }).click();
	const items = page.getByRole('dialog', { name: '품목 찾기' });
	await items.getByText('서랍 레일').click();
	await items.getByRole('button', { name: /넣기/ }).click();
	await edit(page, '자재 발주 품목', '수량', '70');
	await expect(page.getByRole('grid', { name: '자재 발주 품목' }).locator('tfoot')).toContainText('315,000');
	await toolbar(page, '저장').click();
	await expect(notice(page)).toContainText('저장하고 확정했습니다.');
	const no = (await notice(page).innerText()).split(' ')[0];

	// 등록·수정 정보. 열은 아이콘만 있는 가장 좁은 너비다.
	const grid = page.getByRole('grid', { name: '자재 발주 품목' });
	const stamp = grid.locator('tbody').getByRole('button', { name: '등록·수정 정보' });
	const popup = page.getByRole('dialog', { name: '등록·수정 정보' });
	expect((await grid.getByRole('columnheader').filter({ has: page.getByRole('img', { name: '등록·수정 정보' }) }).boundingBox())!.width).toBeLessThanOrEqual(41);
	await stamp.click();
	await expect(popup).toContainText('등록자테스트 관리자');
	await expect(popup).toContainText('수정한 적 없음');
	await stamp.click();
	await expect(popup).toBeHidden();
	await stamp.click();
	await page.keyboard.press('Escape');
	await expect(popup).toBeHidden();
	await stamp.click();
	await expect(popup).toBeVisible();
	// 화면은 세로로 넘치지 않으니 그리드를 가로로 밀어 단추를 옮긴다.
	await grid.hover();
	await page.mouse.wheel(400, 0);
	await expect(popup).toBeHidden();
	// 복사한 줄은 아직 저장하지 않아 정보가 없다.
	await toolbar(page, '복사').click();
	await expect(notice(page)).toContainText('복사했습니다');
	await expect(grid.getByText('서랍 레일')).toBeVisible();
	await expect(stamp).toHaveCount(0);
	await toolbar(page, '취소').click();

	await page.goto('/purchase/receipts');
	await page.getByRole('button', { name: '발주 불러오기' }).click();
	const picker = page.getByRole('dialog', { name: '발주 불러오기' });
	await picker.getByLabel('찾기').fill(no);
	// 창 안에서도 팝업이 뜨고, 줄은 체크되지 않는다. Esc는 팝업만 닫는다.
	await picker.locator('tbody').getByRole('button', { name: '등록·수정 정보' }).click();
	await expect(popup).toContainText('등록자테스트 관리자');
	await page.keyboard.press('Escape');
	await expect(popup).toBeHidden();
	await expect(picker.getByRole('button', { name: '0건 넣기' })).toBeDisabled();
	await picker.getByText(no).click();
	await picker.getByRole('button', { name: '1건 넣기' }).click();
	await expect(page.getByRole('grid', { name: '입고 품목' }).locator('tbody').getByRole('button', { name: '등록·수정 정보' })).toHaveCount(0);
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

test('발주 줄의 단위를 바꾸면 그 단위의 단가를 찾는다', async ({ page }) => {
	await login(page);
	page.on('dialog', (d) => d.accept());
	await page.goto('/purchase/purchase-orders');
	await page.getByRole('button', { name: '공급처 *', exact: true }).click();
	await page.getByRole('dialog', { name: '공급처 찾기' }).getByText('연습 철물').click();
	await page.getByRole('button', { name: '행추가', exact: true }).click();
	const items = page.getByRole('dialog', { name: '품목 찾기' });
	await items.getByText('높이조절 발').click();
	await items.getByRole('button', { name: /넣기/ }).click();
	await edit(page, '자재 발주 품목', '수량', '3');
	await edit(page, '자재 발주 품목', '단가', '999');
	await edit(page, '자재 발주 품목', '단위', 'BOX');
	await expect(page.getByRole('grid', { name: '자재 발주 품목' }).locator('tfoot')).toContainText('75,000');
	await edit(page, '자재 발주 품목', '단위', 'DOZEN');
	await expect(notice(page)).toContainText('DOZEN 단가가 없습니다');
	await edit(page, '자재 발주 품목', '단위', 'XX');
	await expect(notice(page)).toContainText('쓸 수 있는 단위: EA, BOX, DOZEN');
});

test('전체 구조에서 품목을 골라 표준공정을 품목별공정으로 바꾼다', async ({ page }) => {
	await login(page);
	page.on('dialog', (d) => d.accept());
	await page.goto('/master/standard-routings');
	await toolbar(page, '신규').click();
	await page.getByRole('textbox', { name: '별칭 *' }).fill('시험 공정');
	await toolbar(page, '저장').click();
	await expect(notice(page)).toContainText('한 줄 이상');
	await page.goto('/master/routing');
	await page.getByRole('button', { name: '생산품 *' }).click();
	await page.getByRole('dialog', { name: '생산품 찾기' }).getByText('연습용 책상').click();
	const tree = page.getByRole('list').filter({ hasText: '상판 반제품' });
	await expect(tree.getByText('표준: 재단·조립')).toBeVisible();
	await expect(tree.getByRole('button', { name: /^합판/ })).toBeDisabled();
	await tree.getByRole('button', { name: /서랍 반제품/ }).click();
	await expect(page.getByRole('heading', { name: /서랍 반제품의 공정/ })).toBeVisible();
	await expect(page.getByRole('grid', { name: '표준공정' }).getByText('P10 재단')).toBeVisible();
	await page.getByRole('button', { name: '표준공정 불러와서 고치기' }).click();
	await expect(page.getByRole('grid', { name: '공정 순서' }).getByText('P20 조립')).toBeVisible();
	await toolbar(page, '저장').click();
	await expect(notice(page)).toContainText('품목별공정을 저장했습니다.');
	await expect(tree.getByRole('button', { name: /서랍 반제품/ })).toContainText('품목별 2');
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

	// 메뉴를 다시 누르면 새 전표이고, 뒤로 가면 저장한 전표다.
	const rows = page.getByRole('grid', { name: '공정 실적 품목' }).locator('tbody').getByText('포장');
	await expect(rows).toHaveCount(1);
	await page.getByRole('link', { name: '공정실적등록', exact: true }).click();
	await expect(page.getByRole('heading', { name: '새 공정 실적' })).toBeVisible();
	await expect(rows).toHaveCount(0);
	await page.goBack();
	await expect(rows).toHaveCount(1);
});

test('미입고 발주를 전체선택해 공급처마다 입고한다', async ({ page }) => {
	await login(page);
	page.on('dialog', (d) => d.accept());
	// 홈의 할일에서 처리 화면으로 간다.
	await page.getByRole('link', { name: /미입고 자재/ }).click();
	await expect(page).toHaveURL('/purchase/receipts/batch');
	const grid = page.getByRole('grid');
	await expect(grid.locator('tbody input[type=checkbox]').first()).toBeVisible();
	const count = await grid.locator('tbody input[type=checkbox]').count();
	await page.getByRole('checkbox', { name: /전체선택/ }).click();
	await expect(grid.locator('tbody input[type=checkbox]:checked')).toHaveCount(count);
	await page.getByRole('combobox', { name: '입고 창고 *' }).selectOption({ label: '원자재 창고' });
	await toolbar(page, `${count}줄 일괄 입고`).click();
	await expect(notice(page)).toContainText('전표를 만들었습니다.');
	await expect(grid.locator('tbody input[type=checkbox]')).toHaveCount(0);
});

test('마이너스 재고 할일을 누르면 조정할 품목을 채운다', async ({ page }) => {
	await login(page);
	await page.getByRole('link', { name: /마이너스 재고/ }).click();
	await expect(notice(page)).toContainText('마이너스를 0으로 채웠습니다');
	await expect(page).toHaveURL('/stock/adjust');
	await expect(page.getByRole('grid', { name: '재고 조정 품목' }).getByText('SM-308')).toBeVisible();
});

test('공지사항을 등록하면 홈에 보이고, 전체보기를 해도 할일이 남는다', async ({ page }) => {
	await login(page);
	await page.goto('/master/notices');
	await toolbar(page, '신규').click();
	await page.getByRole('textbox', { name: '제목' }).fill('시험 공지');
	await page.getByRole('textbox', { name: '내용' }).fill('첫 줄\n둘째 줄');
	await toolbar(page, '저장').click();
	await expect(notice(page)).toContainText('저장했습니다.');
	// 등록 권한이 없는 사람도 홈에서 본다.
	await page.context().clearCookies();
	await page.context().addCookies(limited());
	await page.goto('/');
	const box = page.getByRole('region', { name: '공지사항' });
	await expect(box.getByRole('listitem')).toHaveCount(3);
	await box.getByRole('button', { name: '전체보기' }).click();
	await box.getByRole('button', { name: /시험 공지/ }).click();
	await expect(box.getByText('둘째 줄')).toBeVisible();
	await expect(page.getByRole('region', { name: '할일' })).toBeVisible();
	await expect(page.getByRole('link', { name: /품목등록/ })).toHaveCount(1);
	await box.getByRole('button', { name: '접기' }).click();
	await expect(page.getByRole('link', { name: /품목등록/ })).toHaveCount(2);
});
