'use strict';

function fail(res, code, params, status) {
  return res.status(status || 400).json({ error: { code: code, params: params || {} } });
}

function str(value, max) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return max ? trimmed.slice(0, max) : trimmed;
}

function isEmail(value) {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
}

// Money arrives from the browser as a decimal string in the shop's currency and is stored in piastres.
function toPiastres(value) {
  if (value === null || value === undefined || value === '') return null;
  const text = String(value).replace(/[,\s]/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) return null;
  return Math.round(Number(text) * 100);
}

function fromPiastres(value) {
  if (value === null || value === undefined) return null;
  return Math.round(Number(value)) / 100;
}

function money(value, currency) {
  const amount = fromPiastres(value);
  if (amount === null) return '';
  return amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + (currency || 'EGP');
}

function median(numbers) {
  const list = numbers.filter(function (n) { return typeof n === 'number' && isFinite(n); }).sort(function (a, b) { return a - b; });
  if (!list.length) return null;
  const middle = Math.floor(list.length / 2);
  return list.length % 2 ? list[middle] : Math.round((list[middle - 1] + list[middle]) / 2);
}

function percent(part, whole) {
  if (!whole) return null;
  return Math.round((part / whole) * 1000) / 10;
}

module.exports = { fail, str, isEmail, toPiastres, fromPiastres, money, median, percent };
