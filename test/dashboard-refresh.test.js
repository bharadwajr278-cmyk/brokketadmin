const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

test('dashboard keeps valid KPI counts when CRM fails', async () => {
  const elements = new Map();
  const querySelector = selector => {
    if (!elements.has(selector)) {
      const classes = new Set();
      elements.set(selector, {
        value: selector === '#periodSelect' ? '30' : '',
        dataset: {}, style: {}, addEventListener() {},
        classList: { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name) },
      });
    }
    return elements.get(selector);
  };
  const document = {
    querySelector, querySelectorAll: () => [], addEventListener() {},
    body: { classList: { contains: () => true } },
  };
  const window = { addEventListener() {}, location: { hash: '' }, matchMedia: () => ({ matches: true }) };
  const context = vm.createContext({ document, window, URLSearchParams, AbortSignal, cityEngagementRows: require('../city-engagement'), clearTimeout() {}, setTimeout() {} });
  const source = fs.readFileSync(require.resolve('../app.js'), 'utf8');
  vm.runInContext(source.slice(0, source.lastIndexOf('\nstartDashboard().catch')), context);
  await vm.runInContext(`
    memberSummaryApi = async () => { throw new Error('CRM timeout'); };
    api = async route => {
      if (route === '/overview') return { totalUsers: 100, newUsersInRange: 99 };
      if (route === '/logins/overview') return { uniqueActiveUsers: 12, successfulLogins: 0 };
      if (route === '/listings/overview') return { totalActiveListings: 40, newListingsInRange: 0 };
      if (route === '/likes/overview') return { totalLikesInRange: 3 };
      return [];
    };
    chart = () => {};
    refreshAddendumData = async () => {};
    refresh();
  `, context);
  assert.equal(querySelector('#totalUsers').textContent, '100');
  assert.equal(querySelector('#newUsers').textContent, 'Unavailable');
  assert.equal(querySelector('#activeUsers').textContent, '12');
  assert.equal(querySelector('#activeListings').textContent, '40');
  assert.equal(querySelector('#newListings').textContent, '0');
  assert.equal(querySelector('#newLikes').textContent, '3');
  assert.equal(querySelector('#dataMode').textContent, 'PARTIAL DATA');
});
