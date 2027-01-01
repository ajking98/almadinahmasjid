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
test('January 2027 schedule replaces Isha only from its effective date and preserves Friday prayers', () => {
  const base = [370, 390, 460, 760, 810, 920, 975, 1040, 1047, 1120, 1160];
  const old = model.schedule(base, initial, 2026, 12, 31);
  assert.equal(old.t[10], 1155);
  assert.equal(old.t[8], base[8]);
  const friday = model.schedule(base, initial, 2027, 1, 1);
  assert.deepEqual([friday.t[1], friday.t[4], friday.t[6], friday.t[8], friday.t[10]], [400, 850, 990, 1069, 1170]);
  assert.equal(friday.t[3], 810);
  const saturday = model.schedule(base, initial, 2027, 1, 2);
  assert.deepEqual([saturday.t[1], saturday.t[4], saturday.t[6], saturday.t[8], saturday.t[10]], [400, 810, 990, 1069, 1170]);
  for (const index of [0, 2, 3, 5, 7, 9]) assert.equal(saturday.t[index], base[index]);
  const spring = model.schedule(base, initial, 2027, 3, 9);
  assert.equal(spring.off, -60);
  assert.equal(spring.t[8], 1069);
  assert.equal(spring.confirmed.has(8), true);
  assert.equal(spring.t[10], 1170);
});
test('After sunset is accepted only for Maghrib iqamah', () => {
  const data = copy(); data.overrides = [{ start: '2027-01-01', end: '2027-01-02', times: { maghrib_iqamah: 'after_sunset' } }];
  assert.equal(model.validate(data), data);
  for (const field of ['maghrib', 'isha_iqamah', 'fajr_iqamah']) {
    const wrong = copy(); wrong.overrides = [{ start: '2027-01-01', end: '2027-01-02', times: { [field]: 'after_sunset' } }];
    assert.throws(() => model.validate(wrong), /valid prayer times/);
  }
});

test('announcement placement is optional and boolean, with reserved carousel IDs', () => {
  const data = copy(); delete data.sections[0].announcement; model.validate(data);
  data.sections[0].announcement = false; model.validate(data);
  data.sections[0].announcement = 'yes'; assert.throws(() => model.validate(data), /placement/);
  data.sections[0].announcement = true;
  for (const id of ['announcements', 'announcements-heading', 'announcements-slides']) {
    data.sections[0].id = id; assert.throws(() => model.validate(data), /unique/);
  }
});
