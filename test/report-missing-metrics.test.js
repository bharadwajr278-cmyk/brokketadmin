const test = require('node:test');
const assert = require('node:assert/strict');
const { number, money, queryCost, change, generateSummary, geographyRows } = require('../lib/report-pdf-v2');

test('report distinguishes unavailable values from source-confirmed zeros', () => {
  for (const missing of [undefined, null, '', ' ', false, NaN]) {
    assert.equal(number(missing), 'Unavailable');
    assert.equal(money(missing), 'Unavailable');
    assert.equal(queryCost(missing), 'Unavailable');
    assert.equal(change(missing, 10), 'Unavailable');
  }
  assert.equal(number(0), '0');
  assert.equal(number('0'), '0');
  assert.equal(queryCost(0), 'INR 0.00 Cr');
  assert.equal(change(0, 10), '-100.0%');
});

test('report summary and geography do not invent counts when a source fails', () => {
  const current = {
    errors: [{ section: 'overview' }],
    listingsByCity: [{ cityCode: 'gurugram', cityName: 'Gurugram', count: 0 }],
  };
  assert.deepEqual(generateSummary({ current, previous: {} }), [
    '1 current-day source section(s) were unavailable and are disclosed in Data quality.',
  ]);
  assert.deepEqual(geographyRows(current), [['Gurugram', null, null, 0, null]]);
});
