import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDisplayDate } from '../src/lib/date-format.mjs';

test('formats complete ISO dates as DD.MM.YYYY', () => {
  assert.equal(formatDisplayDate('1798-08-01'), '01.08.1798');
  assert.equal(formatDisplayDate('1815-06-18'), '18.06.1815');
});

test('formats month-precision dates without inventing a day', () => {
  assert.equal(formatDisplayDate('1683-09'), '09.1683');
});

test('preserves year-only, decade, and descriptive historical labels', () => {
  assert.equal(formatDisplayDate('1799'), '1799');
  assert.equal(formatDisplayDate('1810s'), '1810s');
  assert.equal(formatDisplayDate('66 million years ago'), '66 million years ago');
});

test('does not normalize invalid calendar dates', () => {
  assert.equal(formatDisplayDate('2024-02-30'), '2024-02-30');
});

test('handles empty and non-string values safely', () => {
  assert.equal(formatDisplayDate(''), '');
  assert.equal(formatDisplayDate(null), '');
  assert.equal(formatDisplayDate(undefined), '');
});
