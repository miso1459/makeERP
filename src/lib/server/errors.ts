/** 사용자에게 그대로 보이는 오류. fields는 입력 이름별 이유다. */
export class AppError extends Error {
	status: number;
	fields: Record<string, string>;
	constructor(message: string, fields: Record<string, string> = {}, status = 400) {
		super(message);
		this.status = status;
		this.fields = fields;
	}
}

export const conflict = () =>
	new AppError('다른 사용자가 먼저 고쳤습니다. 다시 조회하세요.', {}, 409);

/** 입력 하나가 틀렸을 때. 메시지에도 이유를 그대로 보인다. */
export const fieldError = (field: string, message: string) =>
	new AppError(message, { [field]: message });

const CONSTRAINTS: Record<string, [message: string, field?: string]> = {
	roles_name_unique: ['같은 이름의 권한이 이미 있습니다.', 'name'],
	allowed_networks_cidr_unique: ['같은 주소가 이미 있습니다.', 'cidr'],
	items_code_unique: ['이미 등록된 품목코드입니다.', 'code'],
	partners_code_unique: ['이미 등록된 거래처코드입니다.', 'code'],
	warehouses_code_unique: ['이미 등록된 창고코드입니다.', 'code'],
	processes_code_unique: ['이미 등록된 공정코드입니다.', 'code'],
	defect_types_code_unique: ['이미 등록된 불량코드입니다.', 'code'],
	item_units_item_unit_unique: ['같은 단위가 이미 있습니다.', 'unit'],
	unit_conversions_unit_base_unique: ['같은 단위환산이 이미 있습니다.', 'unit'],
	standard_routings_name_unique: ['같은 별칭이 이미 있습니다.', 'name'],
	standard_routing_lines_seq_unique: ['공정 순서가 겹칩니다.', 'seq'],
	item_processes_item_seq_unique: ['공정 순서가 겹칩니다.', 'seq'],
	bom_lines_period_exclude: ['같은 부품의 사용기간이 겹칩니다.', 'start_date'],
	part_list_lines_period_exclude: ['같은 자재의 사용기간이 겹칩니다.', 'start_date'],
	part_lists_partner_item_unique: ['이 외주처와 가공 품목의 part list가 이미 있습니다.', 'item_id'],
	stock_closings_month_unique: ['이미 마감한 달입니다.', 'month'],
	closings_key_unique: ['이 업체는 이미 그달을 마감했습니다.', 'month'],
	prices_key_unique: ['같은 적용시작일의 단가가 이미 있습니다.', 'start_date']
};

type PgError = { code?: string; message?: string; constraint_name?: string; cause?: unknown };

/** DB 제약 오류를 이유가 있는 AppError로 바꾼다. 알 수 없는 오류는 그대로 둔다. */
export function translateDbError(error: unknown): unknown {
	if (error instanceof AppError) return error;
	let pg = error as PgError | undefined;
	while (pg && !/^[0-9A-Z]{5}$/.test(pg.code ?? '')) pg = pg.cause as PgError | undefined;
	if (!pg) return error;

	const known = CONSTRAINTS[pg.constraint_name ?? ''];
	if (known) return new AppError(known[0], known[1] ? { [known[1]]: known[0] } : {});
	switch (pg.code) {
		case 'ME001': // check_stock_closed 트리거
			return new AppError(`${pg.message}은 월 재고 마감을 한 달이라 재고를 바꿀 수 없습니다.`);
		case '23505':
			return new AppError('이미 등록된 값입니다.');
		case '23503':
			return new AppError('다른 곳에서 쓰고 있어 지울 수 없습니다. "사용안함"으로 바꾸세요.');
		case '23514':
		case '23502':
			return new AppError('입력한 값이 규칙에 맞지 않습니다.');
		case '22003':
			return new AppError('숫자가 너무 큽니다.');
		case '40P01':
		case '40001':
			return new AppError('다른 저장과 겹쳤습니다. 다시 저장하세요.', {}, 409);
		default:
			return error;
	}
}
