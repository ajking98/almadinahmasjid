/* Shared validation and prayer-time rules. No credentials belong in site data. */
(function (root) {
  const columns = ['fajr', 'fajr_iqamah', 'shuruq', 'dhuhr', 'dhuhr_iqamah', 'asr', 'asr_iqamah', 'maghrib', 'maghrib_iqamah', 'isha', 'isha_iqamah'];
  const clock = value => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
  const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  const minutes = value => Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
  const relativeTime = (field, value) => field === 'maghrib_iqamah' && value === 'after_sunset';
  function safeUrl(value, image = false) {
    if (typeof value !== 'string' || /[\u0000-\u0020\\]/.test(value)) return false;
    if (/^(?!\/\/)[\w./-]+(?:[?#][^\s]*)?$/.test(value) && !value.startsWith('/')) return true;
    try { return (image ? ['https:', 'http:'] : ['https:', 'http:', 'tel:', 'mailto:']).includes(new URL(value).protocol); } catch { return false; }
  }
  function validate(data) {
    if (!data || data.version !== 1) throw Error('Unsupported content file.');
    for (const field of ['title', 'intro', 'footer']) if (typeof data[field] !== 'string' || !data[field].trim()) throw Error('Please fill in ' + field + '.');
    if (!data.friday || typeof data.friday.description !== 'string' || !['khutbah', 'announcements', 'iqamah'].every(key => clock(data.friday[key]))) throw Error('Enter valid Friday times and a schedule description.');
    if (!(minutes(data.friday.khutbah) < minutes(data.friday.announcements) && minutes(data.friday.announcements) < minutes(data.friday.iqamah))) throw Error('Friday times must be in order: khutbah, announcements, then iqamah.');
    if (!Array.isArray(data.overrides) || !Array.isArray(data.sections)) throw Error('Invalid content lists.');
    const ids = new Set(['announcements', 'announcements-heading', 'announcements-slides', 'prayer', 'jumuah', 'app', 'next', 'date', 'times', 'note', 'hij', 'hd', 'hn', 'rd', 'rn', 'how', 'inst']);
    for (const section of data.sections) {
      if (!/^[a-z][a-z0-9-]*$/.test(section.id) || ids.has(section.id)) throw Error('Each section needs a unique ID.');
      ids.add(section.id);
      if (section.announcement !== undefined && typeof section.announcement !== 'boolean') throw Error('Invalid announcement placement.');
      if (typeof section.heading !== 'string' || !section.heading.trim()) throw Error('Each section needs a heading.');
      if (typeof section.body !== 'string' || typeof section.nav !== 'string' || typeof section.visible !== 'boolean') throw Error('Invalid section text or visibility.');
      if (section.image && !safeUrl(section.image, true)) throw Error('Use a valid image address.');
      if (!Array.isArray(section.rows) || !Array.isArray(section.links)) throw Error('Invalid section details.');
      for (const row of section.rows) if (typeof row.label !== 'string' || typeof row.value !== 'string') throw Error('Invalid section detail.');
      for (const link of section.links) if (!link.label || !safeUrl(link.url)) throw Error('Each button needs a label and a valid website, phone or email address.');
    }
    for (const rule of data.overrides) {
      if (!date(rule.start) || !date(rule.end) || rule.end < rule.start) throw Error('Choose a valid start and end date for each prayer-time change.');
      if (!rule.times || !Object.keys(rule.times).length) throw Error('Set at least one time for each date range.');
      for (const [key, value] of Object.entries(rule.times)) if (!columns.includes(key) || !(clock(value) || relativeTime(key, value))) throw Error('Enter valid prayer times.');
    }
    return data;
  }
  function applyRules(times, data, year, month, day) {
    const result = times.slice(), confirmed = new Set();
    const key = [year, String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-');
    for (const rule of data.overrides) if (key >= rule.start && key <= rule.end) {
      for (const [field, value] of Object.entries(rule.times)) {
        const index = columns.indexOf(field);
        if (index !== -1 && (clock(value) || relativeTime(field, value))) { result[index] = relativeTime(field, value) ? null : minutes(value); confirmed.add(index); }
      }
    }
    return { times: result, confirmed };
  }
  function schedule(base, data, year, month, day) {
    const sheet = month * 100 + day >= 308 && month * 100 + day < 1101;
    const summer = new Date(Date.UTC(year, month - 1, day, 17)).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour12: false, hour: '2-digit' }).startsWith('13');
    const off = (Number(summer) - Number(sheet)) * 60;
    const result = applyRules(base.map(value => value + off), data, year, month, day);
    const fri = new Date(Date.UTC(year, month - 1, day)).getUTCDay() === 5;
    if (fri) { result.times[3] = minutes(data.friday.khutbah); result.times[4] = minutes(data.friday.iqamah); }
    return { t: result.times, off, fri, confirmed: result.confirmed };
  }
  const api = { columns, clock, date, minutes, relativeTime, safeUrl, validate, applyRules, schedule };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MasjidCMS = api;
})(typeof window === 'undefined' ? globalThis : window);
