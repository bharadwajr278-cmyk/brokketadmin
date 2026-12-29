function cityRoleCounts(row, metric = 'logins') {
  const roles = ['BROKER', 'BUILDER', 'DEVELOPER'];
  const counts = roles.map(role => {
    const value = row?.byUserType?.find(entry => entry.userType === role)?.[metric];
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
  });
  const total = counts.some(count => count === null) ? null : counts.reduce((sum, count) => sum + count, 0);
  return { counts, total };
}

if (typeof module !== 'undefined') module.exports = cityRoleCounts;
