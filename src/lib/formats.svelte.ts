import { page } from '$app/state';
import { DEFAULT_FORMATS, showNumber, type Formats, type NumberKind } from './formats.ts';

/** 시스템설정의 숫자 포맷. 로그인한 화면의 레이아웃이 준다. */
export const formats = (): Formats => page.data.formats ?? DEFAULT_FORMATS;
export const show = (value: unknown, kind: NumberKind) => showNumber(value, formats()[kind]);
