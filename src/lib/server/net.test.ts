import { describe, expect, it } from 'vitest';
import { clientAddress, inCidr, isLocalhost, normalizeCidr, systemMenuAllowed, type Connection } from './net.ts';

const direct: Connection = { port: 3000, peer: '::ffff:127.0.0.1', host: 'localhost:3000', forwardedFor: null, hasForwardHeader: false };

describe('localhost 판정', () => {
	it.each([
		['직접 접속', {}, true],
		['127.0.0.1', { host: '127.0.0.1:3000' }, true],
		['프록시 포트', { port: 3001 }, false],
		['전달 헤더가 있음', { hasForwardHeader: true }, false],
		['다른 이름', { host: 'erp.example.com' }, false],
		['다른 컴퓨터가 Host를 속임', { peer: '192.168.0.7' }, false],
		['소켓을 모름', { port: null, peer: null }, false]
	])('%s', (_, change, expected) => expect(isLocalhost({ ...direct, ...change })).toBe(expected));
});

describe('접속한 사람의 주소', () => {
	const proxied = { ...direct, port: 3001, hasForwardHeader: true };
	const trusted = ['127.0.0.1', '10.0.0.2'];
	it.each([
		['프록시 1개', '203.0.113.5', '203.0.113.5'],
		['프록시 2개', '203.0.113.5, 10.0.0.2', '203.0.113.5'],
		['앞에 가짜 주소를 붙임', '192.168.0.1, 203.0.113.5', '203.0.113.5'],
		['헤더 없음', null, null],
		['틀린 값', 'abc', null]
	])('%s', (_, forwardedFor, expected) => expect(clientAddress({ ...proxied, forwardedFor }, trusted)).toBe(expected));
	it('믿지 않는 프록시', () =>
		expect(clientAddress({ ...proxied, peer: '192.168.0.9', forwardedFor: '203.0.113.5' }, trusted)).toBeNull());
	it('직접 접속', () => expect(clientAddress({ ...direct, peer: '192.168.0.9' }, trusted)).toBe('192.168.0.9'));
});

it('주소 대역', () => {
	expect(normalizeCidr('192.168.10.7/24')).toBe('192.168.10.0/24');
	expect(normalizeCidr('192.168.10.7')).toBe('192.168.10.7/32');
	expect(normalizeCidr('사무실')).toBeNull();
	expect(inCidr('192.168.10.99', '192.168.10.0/24')).toBe(true);
	expect(inCidr('192.168.11.1', '192.168.10.0/24')).toBe(false);
});

it('시스템 메뉴', () => {
	const rule = { system_external: false, allow_server_subnet: true, networks: ['10.1.0.0/16'] };
	const from = (address: string | null, localhost = false) =>
		systemMenuAllowed(rule, { localhost, address }, ['192.168.10.0/24']);
	expect(from(null, true)).toBe(true);
	expect(from('10.1.2.3')).toBe(true);
	expect(from('192.168.10.3')).toBe(true);
	expect(from('203.0.113.5')).toBe(false);
	expect(from(null)).toBe(false);
	expect(systemMenuAllowed({ ...rule, system_external: true }, { localhost: false, address: '203.0.113.5' })).toBe(true);
});
