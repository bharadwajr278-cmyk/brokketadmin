const assert = require('node:assert/strict');
const test = require('node:test');
const cityRoleCounts = require('../city-role-logins');

test('three-role total excludes customer logins and preserves source-confirmed zero', () => {
  const row = { logins: 50, byUserType: [
    { userType: 'CUSTOMER', logins: 10 },
    { userType: 'DEVELOPER', logins: 0 },
    { userType: 'BROKER', logins: 35 },
    { userType: 'BUILDER', logins: 5 },
  ] };
  assert.deepEqual(cityRoleCounts(row), { counts: [35, 5, 0], total: 40 });
  row.byUserType.pop();
  assert.deepEqual(cityRoleCounts(row), { counts: [35, null, 0], total: null });
});
