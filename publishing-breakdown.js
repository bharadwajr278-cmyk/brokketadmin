function publishingBreakdown(data) {
  const rows = [];
  const complete = ['clipPosters', 'blinkPosters'].every(key => Array.isArray(data?.[key]));
  if (complete) {
    for (const [key, type] of [['clipPosters', 'Clips'], ['blinkPosters', 'Blinks']]) {
      for (const poster of data[key]) {
        if (!Array.isArray(poster.posts) || poster.posts.length !== poster.count) return null;
        const cities = new Map();
        for (const post of poster.posts) {
          const code = post.cityCode || 'unknown';
          const city = cities.get(code) || { name: post.cityName || 'Unknown', count: 0 };
          city.count++;
          cities.set(code, city);
        }
        for (const city of cities.values()) rows.push([type, city.name, poster.fullName || 'Unnamed user', city.count]);
      }
      if (rows.filter(row => row[0] === type).reduce((sum, row) => sum + row[3], 0) !==
          (type === 'Clips' ? data.clipsPosted : data.blinksPosted)) return null;
    }
    const totals = new Map();
    for (const [type, city, , count] of rows) {
      if (!totals.has(city)) totals.set(city, [city, 0, 0]);
      totals.get(city)[type === 'Clips' ? 1 : 2] += count;
    }
    return { authors: rows, cities: [...totals.values()] };
  }
  return null;
}

if (typeof module !== 'undefined') module.exports = publishingBreakdown;
