import { CLOSING_SCREENS } from './doc-columns.ts';
import { docKindOf } from './doc-kinds.ts';
import { needsPrice, SCREENS, type ScreenId } from './screens.ts';
import { VIEWS, type ViewId } from './views.ts';

/** 프로그램마다 정하는 권한. 추가 권한과 기본 권한이 같은 모양을 쓴다. */
export type ScreenRole = { scope: 'read' | 'write'; can_price: boolean; can_confirm: boolean; can_close: boolean; can_edit_others: boolean };
export type Flag = Exclude<keyof ScreenRole, 'scope'>;
export const FLAGS: { id: Flag; name: string; hint: string }[] = [
	{ id: 'can_price', name: '단가', hint: '단가와 금액을 볼 수 있습니다.' },
	{ id: 'can_confirm', name: '확정', hint: '자동확정을 끈 전표도 확정하고, 확정을 취소할 수 있습니다.' },
	{ id: 'can_close', name: '마감', hint: '마감하거나, 잔량이 남은 오더를 끝낼 수 있습니다.' },
	{ id: 'can_edit_others', name: '다른 사람 전표', hint: '다른 사람이 만든 전표를 고치고 지울 수 있습니다.' }
];

/** 이 프로그램에서 뜻이 있는 항목. 확정, 마감, 다른 사람 전표는 저장할 수 있을 때만 뜻이 있다. */
export function flagsOf(screen: ScreenId, scope: string | undefined): Flag[] {
	const doc = docKindOf(screen);
	const view = screen in VIEWS ? VIEWS[screen as ViewId] : undefined;
	const write = scope === 'write';
	const use: Record<Flag, boolean> = {
		can_price: !!scope && (needsPrice(SCREENS.find((s) => s.id === screen)!) || !!doc?.price || !!view?.columns.some((c) => /price|amount/.test(c.field))),
		can_confirm: write && !!doc?.auto,
		can_close: write && (!!doc?.order || screen in CLOSING_SCREENS || screen === 'stock-closing'),
		can_edit_others: write && !!doc
	};
	return FLAGS.map((f) => f.id).filter((id) => use[id]);
}
