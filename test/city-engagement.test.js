const assert = require('node:assert/strict');
const test = require('node:test');
const cityEngagementRows = require('../city-engagement');

test('city engagement uses validated likes and comments, including unknown cities', () => {
  const date = '2026-12-29';
  const data = {
    fromDate: date, toDate: date, cityBasis: 'user',
    totalLikes: 7, totalComments: 1, totalEngagement: 8,
    cities: [
      { cityCode: 'gurugram', likes: 4, comments: 1, total: 5 },
      { cityCode: 'unknown', likes: 3, comments: 0 },
    ],
  };
  assert.deepEqual(cityEngagementRows(data, date, date).map(row => row.total), [5, 3]);
  assert.throws(() => cityEngagementRows({ ...data, totalLikes: 8 }, date, date), /reconcile/);
  assert.throws(() => cityEngagementRows({ ...data, cityBasis: 'content' }, date, date), /city basis/);
  assert.throws(() => cityEngagementRows(data, '2026-12-28', date), /reporting dates/);
});
