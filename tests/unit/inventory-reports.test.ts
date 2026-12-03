import { describe, expect, it } from 'vitest';
import { addDays, dayRange, daysBetween, isYmd, istDayStart, istYmd, MAX_RANGE_DAYS, parseDayRange } from '../../src/lib/ist';
import { parseStockCsv, rowChange, rowProblem, type StockCsvRow } from '../../src/lib/inventory/csv-rules';
import { changeProblem, reasonAllows } from '../../src/server/inventory/inventory';

describe('India days', () => {
  it('11:30 pm IST is still that day; 12:10 am IST is the next', () => {
    expect(istYmd(new Date('2026-03-10T18:00:00Z'))).toBe('2026-03-10'); // 23:30 IST
    expect(istYmd(new Date('2026-03-10T18:40:00Z'))).toBe('2026-03-11'); // 00:10 IST
    expect(istYmd(new Date('2026-03-10T18:29:59.999Z'))).toBe('2026-03-10');
    expect(istYmd(new Date('2026-03-10T18:30:00Z'))).toBe('2026-03-11');
  });
  it('a day starts at midnight IST (18:30 UTC the evening before)', () => {
    expect(istDayStart('2026-03-11').toISOString()).toBe('2026-03-10T18:30:00.000Z');
    const r = dayRange('2026-03-10', '2026-03-11');
    expect(r.start.toISOString()).toBe('2026-03-09T18:30:00.000Z');
    expect(r.end.toISOString()).toBe('2026-03-11T18:30:00.000Z');
    expect(r.days).toBe(2);
  });
  it('month and year ends', () => {
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(daysBetween('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });
  it('rejects impossible dates', () => {
    expect(isYmd('2026-02-30')).toBe(false);
    expect(isYmd('2026-13-01')).toBe(false);
    expect(isYmd('26-01-01')).toBe(false);
    expect(isYmd('2026-01-01')).toBe(true);
  });
  it('parses ranges: default 30 days to today (IST), swaps, caps at a year, ignores junk', () => {
    const now = new Date('2026-12-03T19:00:00Z'); // 4 Dec 00:30 IST
    expect(parseDayRange({}, 30, now)).toMatchObject({ from: '2026-11-05', to: '2026-12-04', days: 30 });
    expect(parseDayRange({ from: '2026-12-01', to: '2026-11-01' }, 30, now)).toMatchObject({ from: '2026-11-01', to: '2026-12-01' });
    expect(parseDayRange({ from: '2020-01-01', to: '2026-12-01' }, 30, now).days).toBe(MAX_RANGE_DAYS);
    expect(parseDayRange({ from: "2026-01-01' OR 1=1", to: 'x' }, 7, now)).toMatchObject({ from: '2026-11-28', to: '2026-12-04' });
  });
});

describe('stock adjustment rules', () => {
  it('restock only adds, damaged only removes, others both ways', () => {
    expect(reasonAllows('RESTOCK', 5)).toBe(true);
    expect(reasonAllows('RESTOCK', -5)).toBe(false);
    expect(reasonAllows('DAMAGED', -1)).toBe(true);
    expect(reasonAllows('DAMAGED', 1)).toBe(false);
    expect(reasonAllows('CORRECTION', -3)).toBe(true);
    expect(reasonAllows('TRANSFER', 3)).toBe(true);
    expect(reasonAllows('CORRECTION', 0)).toBe(false);
  });
  it('never removes units held for unpaid orders', () => {
    expect(changeProblem({ stock: 10, reservedStock: 4 }, -6)).toBeNull();
    expect(changeProblem({ stock: 10, reservedStock: 4 }, -7)).toMatch(/Only 6 can be removed \(4 held/);
    expect(changeProblem({ stock: 2, reservedStock: 0 }, -3)).toMatch(/Only 2 in stock/);
    expect(changeProblem({ stock: 0, reservedStock: 0 }, 50)).toBeNull();
  });
});

describe('stock CSV: reading the file', () => {
  it('reads quantity files with defaults, cost and reasons', () => {
    const r = parseStockCsv('﻿SKU,Quantity,Reason,Cost\r\nmc-a-1,12,,650.50\r\nMC-B-2,0,damaged,\r\n');
    expect(r.fileError).toBeUndefined();
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([
      { line: 2, sku: 'MC-A-1', mode: 'set', value: 12, reason: 'CORRECTION', cost: 65_050 },
      { line: 3, sku: 'MC-B-2', mode: 'set', value: 0, reason: 'DAMAGED', cost: undefined },
    ]);
  });
  it('reads change files: + defaults to restock, - to correction; "store transfer" works', () => {
    const r = parseStockCsv('sku,change,reason\nA,+5,\nB,-2,\nC,3,store transfer\n');
    expect(r.rows.map((x) => [x.value, x.reason])).toEqual([
      [5, 'RESTOCK'],
      [-2, 'CORRECTION'],
      [3, 'TRANSFER'],
    ]);
  });
  it('reports every bad row with its line number', () => {
    const r = parseStockCsv('sku,quantity,reason,cost\n,5\nA,-1\nB,1.5\nC,abc\nD,3,lost\nE,3,,12.345\nA2,4\nA2,6\n');
    expect(r.rows.map((x) => x.sku)).toEqual(['A2']);
    expect(r.errors.map((e) => [e.line, e.message.split(' ')[0]])).toEqual([
      [2, 'SKU'],
      [3, 'Quantity'],
      [4, 'Quantity'],
      [5, 'Quantity'],
      [6, 'Reason'],
      [7, 'Cost'],
      [9, 'SKU'],
    ]);
    expect(r.errors.at(-1)!.message).toMatch(/twice \(also on line 8\)/);
  });
  it('refuses bad files as a whole', () => {
    expect(parseStockCsv('').fileError).toMatch(/empty/);
    expect(parseStockCsv('sku,stock\nA,1').fileError).toMatch(/header/);
    expect(parseStockCsv('sku,quantity,change\nA,1,2').fileError).toMatch(/not both/);
    expect(parseStockCsv('sku,quantity\n').fileError).toMatch(/no rows/);
    expect(parseStockCsv(`sku,change\n${Array.from({ length: 2001 }, (_, i) => `S${i},1`).join('\n')}`).fileError).toMatch(/At most 2,000/);
    expect(parseStockCsv('x'.repeat(600 * 1024)).fileError).toMatch(/512 KB/);
    expect(parseStockCsv('sku,quantity\n"A,1').fileError).toBeDefined();
  });
});

describe('stock CSV: checking rows against live stock', () => {
  const row = (over: Partial<StockCsvRow>): StockCsvRow => ({ line: 2, sku: 'A', mode: 'set', value: 5, reason: 'CORRECTION', ...over });
  it('quantity sets, change adds', () => {
    expect(rowChange(row({ value: 5 }), 8)).toBe(-3);
    expect(rowChange(row({ mode: 'change', value: 5 }), 8)).toBe(5);
  });
  it('unknown SKU, negative, below held units, wrong reason direction', () => {
    expect(rowProblem(row({}), undefined)).toMatch(/No variant/);
    expect(rowProblem(row({ mode: 'change', value: -9 }), { stock: 8, reservedStock: 0 })).toMatch(/negative/);
    expect(rowProblem(row({ value: 2 }), { stock: 8, reservedStock: 3 })).toMatch(/3 are held/);
    expect(rowProblem(row({ value: 3 }), { stock: 8, reservedStock: 3 })).toBeNull();
    expect(rowProblem(row({ value: 10, reason: 'DAMAGED' }), { stock: 8, reservedStock: 0 })).toMatch(/Damaged only removes/);
    expect(rowProblem(row({ value: 1, reason: 'RESTOCK' }), { stock: 8, reservedStock: 0 })).toMatch(/Restock only adds/);
    expect(rowProblem(row({ value: 8, reason: 'RESTOCK' }), { stock: 8, reservedStock: 0 })).toBeNull(); // no change is fine
  });
});
