function cityEngagementRows(data, fromDate, toDate) {
  if (data?.fromDate !== fromDate || data?.toDate !== toDate || data.cityBasis !== 'user' ||
      !Array.isArray(data.cities)) {
    throw new Error('City engagement response does not match the reporting dates and city basis.');
  }
  const validCount = value => Number.isSafeInteger(value) && value >= 0;
  const rows = data.cities.map(city => {
    if (!validCount(city.likes) || !validCount(city.comments)) {
      throw new Error('City engagement response contains an unavailable count.');
    }
    return { ...city, total: city.likes + city.comments };
  });
  const totals = rows.reduce((sum, city) => ({
    likes: sum.likes + city.likes, comments: sum.comments + city.comments,
  }), { likes: 0, comments: 0 });
  if (totals.likes !== data.totalLikes || totals.comments !== data.totalComments ||
      totals.likes + totals.comments !== data.totalEngagement) {
    throw new Error('City engagement counts do not reconcile with the source totals.');
  }
  return rows;
}

if (typeof module !== 'undefined') module.exports = cityEngagementRows;
