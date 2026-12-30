const test = require('node:test');
const assert = require('node:assert/strict');
const model = require('../cms-model.js');
const initial = require('../data/site.json');
const copy = () => structuredClone(initial);

test('initial content is valid', () => assert.equal(model.validate(copy()).version, 1));
test('date ranges apply inclusively and later filled fields win', () => {
  const data = copy();
  data.overrides = [
    { start: '2026-03-01', end: '2026-03-31', times: { fajr_iqamah: '06:15', isha_iqamah: '21:00' } },
    { start: '2026-03-10', end: '2026-03-10', times: { fajr_iqamah: '06:30' } }
  ];
  const base = Array(11).fill(100);
  assert.equal(model.applyRules(base, data, 2026, 3, 1).times[1], 375);
  const result = model.applyRules(base, data, 2026, 3, 10);
  assert.equal(result.times[1], 390); assert.equal(result.times[10], 1260);
  assert.equal(result.times[0], 100); assert.deepEqual([...result.confirmed], [1, 10]);
  assert.equal(model.applyRules(base, data, 2026, 3, 31).times[1], 375);
  assert.equal(model.applyRules(base, data, 2026, 4, 1).times[1], 100);
  assert.equal(model.applyRules(base, data, 2027, 3, 10).times[1], 100);
  assert.equal(base[1], 100);
});
test('invalid dates, times, fields and empty rules are rejected', () => {
  for (const rule of [
    { start: '2026-02-30', end: '2026-03-01', times: { fajr: '06:00' } },
    { start: '2026-04-02', end: '2026-04-01', times: { fajr: '06:00' } },
    { start: '2026-04-01', end: '2026-04-01', times: { fajr: '25:00' } },
    { start: '2026-04-01', end: '2026-04-01', times: { sunset: '19:00' } },
    { start: '2026-04-01', end: '2026-04-01', times: {} }
  ]) { const data = copy(); data.overrides = [rule]; assert.throws(() => model.validate(data)); }
});
test('Friday order and duplicate section IDs are validated', () => {
  const data = copy(); data.friday.iqamah = '12:00'; assert.throws(() => model.validate(data), /order/);
  const second = copy(); second.sections.push(second.sections[0]); assert.throws(() => model.validate(second), /unique/);
});
test('links accept ordinary URLs and reject script and protocol-relative URLs', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,test', '//example.com', 'https:\\example.com', 'https://example.com/\n']) assert.equal(model.safeUrl(url), false, url);
  for (const url of ['https://example.com', 'tel:+17706709006', 'mailto:office@example.com', 'quran-flyer.webp']) assert.equal(model.safeUrl(url), true, url);
  assert.equal(model.safeUrl('tel:123', true), false);
});
test('the shared current schedule includes DST corrections, overrides, and Friday priority', () => {
  const data = copy(), base = Array(11).fill(400);
  data.overrides = [{ start: '2027-03-01', end: '2027-03-31', times: { fajr_iqamah: '06:45', dhuhr: '12:00', dhuhr_iqamah: '12:30' } }];
  const weekday = model.schedule(base, data, 2027, 3, 9);
  assert.equal(weekday.off, -60);
  assert.equal(weekday.t[0], 340);
  assert.equal(weekday.t[1], 405);
  assert.equal(weekday.confirmed.has(1), true);
  const friday = model.schedule(base, data, 2027, 3, 12);
  assert.equal(friday.fri, true);
  assert.equal(friday.t[3], model.minutes(data.friday.khutbah));
  assert.equal(friday.t[4], model.minutes(data.friday.iqamah));
  assert.equal(model.schedule(base, data, 2027, 4, 1).t[1], 400);
});
