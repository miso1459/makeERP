import { defineParams } from '@sveltejs/kit/params';
import { docKindOf } from '#lib/doc-kinds.ts';
import { VIEWS } from '#lib/views.ts';
import { CLOSING_SCREENS, PROVISIONAL_SCREENS } from '#lib/doc-columns.ts';

/** 한 화면을 여러 경로가 나누어 쓴다. 모듈과 화면이 맞는지는 hooks.server.ts가 검사한다. */
export const params = defineParams({
	doc: (id) => (docKindOf(id) ? id : undefined),
	view: (id) => (id in VIEWS ? id : undefined),
	closing: (id) => (id in CLOSING_SCREENS ? id : undefined),
	provisional: (id) => (id in PROVISIONAL_SCREENS ? id : undefined)
});
