'use strict';
const $ = id => document.getElementById(id);
const model = window.MasjidCMS;
let content, original, revision, token, apiUrl = '', busy = false, authenticated = false, previewWindow, noticeTimer;
let baseline = {};
const clone = value => JSON.parse(JSON.stringify(value));
const dirty = () => JSON.stringify(content) !== JSON.stringify(original);
function notify(message, error = false) {
  clearTimeout(noticeTimer); $('status').textContent = message; $('status').classList.toggle('error', error);
  noticeTimer = setTimeout(() => { $('status').textContent = ''; }, error ? 15000 : 7000);
}
function updateState() {
  $('change-state').textContent = dirty() ? 'You have unpublished changes' : 'No unpublished changes';
  $('publish').disabled = !authenticated || !dirty() || busy;
  $('discard').disabled = !dirty() || busy;
  $('mode').textContent = authenticated ? 'Editor unlocked. Your session expires after 30 minutes. Preview your updates before publishing.' : 'Preview mode. You can try the editor and download a backup. Enter the admin access code to publish changes.';
  $('logout').hidden = !authenticated;
}
function field(label, value, change, options = {}) {
  const wrap = document.createElement('div'); wrap.className = 'field' + (options.wide ? ' wide' : '');
  const input = document.createElement(options.textarea ? 'textarea' : 'input');
  input.id = 'field-' + (++field.counter); input.value = value || '';
  if (!options.textarea) input.type = options.type || 'text';
  if (options.required) input.required = true;
  if (options.maxLength) input.maxLength = options.maxLength;
  const title = document.createElement('label'); title.htmlFor = input.id; title.textContent = label;
  input.addEventListener('input', () => { change(input.value); updateState(); });
  wrap.append(title, input);
  if (options.hint) { const hint = document.createElement('p'); hint.className = 'hint'; hint.textContent = options.hint; wrap.append(hint); input.setAttribute('aria-describedby', input.id + '-hint'); hint.id = input.id + '-hint'; }
  return wrap;
}
field.counter = 0;
function button(label, action, style = 'secondary') {
  const element = document.createElement('button'); element.type = 'button'; element.className = style; element.textContent = label;
  element.addEventListener('click', action); return element;
}
function heading(level, text) { const element = document.createElement('h' + level); element.textContent = text; return element; }
function empty(target, text) { const element = document.createElement('p'); element.className = 'empty'; element.textContent = text; target.append(element); }
function localDay() { return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); }
const prayers = [['Fajr', 'fajr', 'fajr_iqamah'], ['Shuruq (sunrise)', 'shuruq'], ['Dhuhr', 'dhuhr', 'dhuhr_iqamah'], ['Asr', 'asr', 'asr_iqamah'], ['Maghrib', 'maghrib', 'maghrib_iqamah'], ['Isha', 'isha', 'isha_iqamah']];

function renderRules() {
  const target = $('rules'); target.replaceChildren();
  if (!content.overrides.length) empty(target, 'No time changes yet. The original yearly timetable is being used.');
  content.overrides.forEach((rule, index) => {
    const card = document.createElement('article'); card.className = 'rule';
    const head = document.createElement('div'); head.className = 'rule-head';
    head.append(heading(3, 'Time change ' + (index + 1)), button('Remove', () => {
      if (!confirm('Remove this time change? The timetable or any other matching change will apply instead.')) return;
      content.overrides.splice(index, 1); renderRules(); updateState();
    }, 'danger'));
    const dates = document.createElement('div'); dates.className = 'date-grid';
    dates.append(field('Start date', rule.start, value => { rule.start = value; }, { type: 'date', required: true }), field('End date', rule.end, value => { rule.end = value; }, { type: 'date', required: true, hint: 'Use the same date for a one-day change.' }));
    card.append(head, field('A name to help you remember', rule.label, value => { rule.label = value; }, { hint: 'For example: Ramadan iqamah times. This name is only shown here.' }), dates);
    const help = document.createElement('p'); help.className = 'hint'; help.textContent = 'Fill in only the times you want to change. Blank fields keep the timetable or an earlier matching change. Friday prayer times take priority over Dhuhr.'; card.append(help);
    const grid = document.createElement('div'); grid.className = 'times-grid';
    prayers.forEach(([name, adhan, iqamah]) => {
      const group = document.createElement('div'); group.className = 'prayer-group'; group.append(heading(4, name));
      [adhan, iqamah].filter(Boolean).forEach(key => group.append(field(key === 'shuruq' ? 'Sunrise' : key.endsWith('_iqamah') ? 'Iqamah' : 'Adhan', rule.times[key], value => { if (value) rule.times[key] = value; else delete rule.times[key]; }, { type: 'time' })));
      grid.append(group);
    });
    card.append(grid); target.append(card);
  });
}
function renderFriday() {
  const target = $('friday-fields'); target.replaceChildren();
  target.append(field('Schedule description', content.friday.description, value => { content.friday.description = value; }, { wide: true }));
  [['English khutbah starts', 'khutbah'], ['Announcements start', 'announcements'], ['Iqamah', 'iqamah']].forEach(([label, key]) => target.append(field(label, content.friday[key], value => { content.friday[key] = value; }, { type: 'time', required: true })));
}
function renderGeneral() {
  const target = $('general-fields'); target.replaceChildren();
  [['Website heading', 'title'], ['Welcome message', 'intro'], ['Footer text', 'footer']].forEach(([label, key]) => target.append(field(label, content[key], value => { content[key] = value; }, { textarea: key === 'intro', required: true })));
}
function renderPairs(target, section, key, labels) {
  const list = document.createElement('div');
  function draw() {
    list.replaceChildren();
    section[key].forEach((item, index) => {
      const row = document.createElement('div'); row.className = 'pair';
      row.append(field(labels[0], item.label, value => { item.label = value; }), field(labels[1], item[key === 'links' ? 'url' : 'value'], value => { item[key === 'links' ? 'url' : 'value'] = value; }), button('Remove ' + (key === 'links' ? 'button' : 'detail'), () => { section[key].splice(index, 1); draw(); updateState(); }, 'danger'));
      list.append(row);
    });
  }
  draw(); target.append(list, button('+ Add ' + (key === 'links' ? 'a button' : 'a detail'), () => { section[key].push(key === 'links' ? { label: '', url: '' } : { label: '', value: '' }); draw(); updateState(); }));
}
function renderSections() {
  const target = $('sections'); target.replaceChildren();
  if (!content.sections.length) empty(target, 'No page sections. Add a section to share an announcement or program.');
  content.sections.forEach((section, index) => {
    const card = document.createElement('article'); card.className = 'card';
    const head = document.createElement('div'); head.className = 'section-head';
    const title = heading(3, section.heading || 'New section');
    const controls = document.createElement('div'); controls.className = 'section-controls';
    const toggle = document.createElement('label'); toggle.className = 'toggle';
    const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.checked = section.visible;
    checkbox.addEventListener('change', () => { section.visible = checkbox.checked; updateState(); }); toggle.append(checkbox, 'Show on website');
    function move(offset) { const next = index + offset; if (next < 0 || next >= content.sections.length) return; [content.sections[index], content.sections[next]] = [content.sections[next], content.sections[index]]; renderSections(); updateState(); }
    const up = button('↑ Up', () => move(-1)), down = button('↓ Down', () => move(1));
    up.disabled = index === 0; down.disabled = index === content.sections.length - 1;
    up.setAttribute('aria-label', 'Move ' + section.heading + ' up'); down.setAttribute('aria-label', 'Move ' + section.heading + ' down');
    controls.append(toggle, up, down, button('Remove section', () => {
      if (!confirm('Remove “' + section.heading + '”? It will disappear from the website after publishing. You can discard changes before publishing.')) return;
      content.sections.splice(index, 1); renderSections(); updateState();
    }, 'danger'));
    head.append(title, controls); card.append(head);
    card.append(field('Section heading', section.heading, value => { section.heading = value; title.textContent = value || 'New section'; }, { required: true }));
    card.append(field('Text', section.body, value => { section.body = value; }, { textarea: true, hint: 'Use a blank line between paragraphs. Website code is not needed.' }));
    card.append(field('Menu label (optional)', section.nav, value => { section.nav = value; }, { hint: 'For example: Events. Leave blank to keep this section out of the top menu.' }));
    card.append(field('Image address (optional)', section.image, value => { section.image = value; }, { hint: 'Use an existing filename, such as quran-flyer.webp, or a complete https:// image address. Uploading new files is not included.' }));
    card.append(field('Image description', section.imageAlt, value => { section.imageAlt = value; }, { hint: 'Briefly describe the image for visitors using screen readers.' }));
    const details = heading(4, 'Details'); details.className = 'subheading'; card.append(details);
    renderPairs(card, section, 'rows', ['Label, e.g. Day', 'Value, e.g. Saturdays']);
    const links = heading(4, 'Buttons & links'); links.className = 'subheading'; card.append(links);
    const hint = document.createElement('p'); hint.className = 'hint'; hint.textContent = 'Use https:// for websites, tel:+17706709006 for phone calls, or mailto: for email.'; card.append(hint);
    renderPairs(card, section, 'links', ['Button text', 'Destination']);
    target.append(card);
  });
}
function render() { renderRules(); renderFriday(); renderGeneral(); renderSections(); updateState(); }
function showEditor() { $('editor').hidden = false; $('explore').textContent = 'Editor is open below ↓'; render(); $('editor').scrollIntoView({ behavior: 'smooth' }); }
function valid() { try { model.validate(content); return true; } catch (error) { notify(error.message, true); return false; } }

async function api(path, options = {}) {
  const response = await fetch(apiUrl + path, { ...options, cache: 'no-store', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...options.headers } });
  let result;
  try { result = await response.json(); } catch { throw Error('The admin service returned an unexpected response. Try again later.'); }
  if (response.status === 401 && token) {
    lock(); throw Error('Your session expired. Download a backup if needed, then enter the access code again. Your edits are still in this tab.');
  }
  if (!response.ok) throw Error(result.error || 'The request could not be completed.');
  return result;
}
function lock() { token = undefined; authenticated = false; $('login-panel').hidden = false; updateState(); }

$('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!apiUrl || busy) return;
  busy = true; $('login').disabled = true;
  try {
    const result = await api('/login', { method: 'POST', body: JSON.stringify({ code: $('access-code').value }) });
    token = result.token; $('access-code').value = '';
    const latest = await api('/content'); model.validate(latest.content);
    if (dirty()) {
      // Keep edits only if the repository has not changed since this tab loaded.
      if (JSON.stringify(latest.content) !== JSON.stringify(original)) {
        token = undefined;
        throw Error('The published site changed while you were editing. Download your backup, then reload this page before signing in so you do not overwrite another admin’s updates.');
      }
    } else { content = clone(latest.content); original = clone(latest.content); }
    revision = latest.sha; authenticated = true; $('login-panel').hidden = true; showEditor();
    notify('Editor unlocked. Your changes will be saved only when you publish.');
  } catch (error) { token = undefined; authenticated = false; notify(error.message, true); }
  finally { busy = false; $('login').disabled = false; updateState(); }
});
$('show-code').addEventListener('click', () => {
  const show = $('access-code').type === 'password'; $('access-code').type = show ? 'text' : 'password';
  $('show-code').textContent = show ? 'Hide code' : 'Show code'; $('show-code').setAttribute('aria-pressed', String(show));
});
$('explore').addEventListener('click', showEditor);
$('logout').addEventListener('click', () => { lock(); $('login-panel').scrollIntoView({ behavior: 'smooth' }); notify('Editor locked. Your unpublished edits stay in this tab.'); });
document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('[data-tab]').forEach(item => item.removeAttribute('aria-current'));
  button.setAttribute('aria-current', 'page');
  document.querySelectorAll('.panel').forEach(panel => { panel.hidden = panel.id !== 'panel-' + button.dataset.tab; });
}));
$('add-rule').addEventListener('click', () => { content.overrides.push({ label: '', start: localDay(), end: localDay(), times: {} }); renderRules(); updateState(); $('rules').lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
$('add-section').addEventListener('click', () => {
  content.sections.push({ id: 'section-' + crypto.randomUUID(), heading: 'New announcement', body: '', nav: '', visible: true, image: '', imageAlt: '', rows: [], links: [] });
  renderSections(); updateState(); $('sections').lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
$('discard').addEventListener('click', () => { if (confirm('Discard all unpublished changes in this tab?')) { content = clone(original); render(); } });
$('backup').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(content, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = 'masjid-backup-' + localDay() + '.json'; a.click(); URL.revokeObjectURL(url);
});
$('preview').addEventListener('click', () => {
  if (!valid()) return;
  previewWindow = window.open('../?admin-preview=1', 'masjid-preview');
  if (!previewWindow) notify('Allow pop-ups for this website to open the preview.', true);
});
window.addEventListener('message', event => {
  if (event.origin === location.origin && event.source === previewWindow && event.data?.type === 'masjid-preview-ready') previewWindow.postMessage({ type: 'masjid-preview', content: clone(content) }, location.origin);
});
$('publish').addEventListener('click', () => {
  if (!authenticated || !valid()) return;
  const target = $('review-list'); target.replaceChildren();
  const messages = [];
  if (JSON.stringify(content.overrides) !== JSON.stringify(original.overrides)) messages.push('Prayer-time changes: ' + content.overrides.length + ' date range(s) in the updated schedule.');
  if (JSON.stringify(content.friday) !== JSON.stringify(original.friday)) messages.push('Updated Friday prayer schedule.');
  if (JSON.stringify(content.sections) !== JSON.stringify(original.sections)) messages.push('Updated page content: ' + content.sections.filter(section => section.visible).length + ' visible section(s).');
  if (['title', 'intro', 'footer'].some(key => content[key] !== original[key])) messages.push('Updated welcome message or footer.');
  messages.forEach(message => { const li = document.createElement('li'); li.textContent = message; target.append(li); });
  $('review').showModal();
});
$('confirm-publish').addEventListener('click', async () => {
  if (busy || !authenticated || !valid()) return;
  busy = true; updateState(); $('confirm-publish').disabled = true;
  // Freeze exactly the reviewed content while the request is in flight.
  const snapshot = clone(content);
  try {
    const result = await api('/content', { method: 'PUT', body: JSON.stringify({ content: snapshot, sha: revision }) });
    revision = result.sha; original = snapshot; $('review').close();
    $('save-detail').textContent = 'Saved to GitHub. Deployment usually takes a few minutes. If offline, visitors see their last saved copy.';
    notify('Changes saved to GitHub. The website will update after deployment.');
  } catch (error) { $('review').close(); notify(error.message, true); }
  finally { busy = false; $('confirm-publish').disabled = false; updateState(); }
});
function lookup() {
  const day = $('lookup-date').value; if (!model.date(day)) return;
  const [, month, date] = day.split('-').map(Number), times = baseline[month + '-' + date] || baseline['2-28'];
  const target = $('lookup-result'); target.replaceChildren();
  if (!times) return;
  const table = document.createElement('table'), caption = document.createElement('caption'); caption.textContent = 'Original CSV timetable (24-hour time). Does not include admin changes or annual daylight-saving corrections.'; table.append(caption);
  const head = document.createElement('thead'), tr = document.createElement('tr');
  ['Prayer', 'Adhan / sunrise', 'Iqamah'].forEach(label => { const th = document.createElement('th'); th.scope = 'col'; th.textContent = label; tr.append(th); }); head.append(tr); table.append(head);
  const body = document.createElement('tbody'); prayers.forEach(([label, adhan, iqamah]) => {
    const row = document.createElement('tr'); [label, times[model.columns.indexOf(adhan)], iqamah ? times[model.columns.indexOf(iqamah)] : '—'].forEach(value => { const td = document.createElement('td'); td.textContent = value; row.append(td); }); body.append(row);
  }); table.append(body); target.append(table);
}
$('lookup-date').addEventListener('change', lookup);
window.addEventListener('beforeunload', event => { if (content && dirty()) { event.preventDefault(); event.returnValue = ''; } });

async function init() {
  $('explore').disabled = true; $('login').disabled = true;
  try {
    const responses = await Promise.all([fetch('../data/site.json', { cache: 'no-store' }), fetch('config.json', { cache: 'no-store' }), fetch('../times.csv')]);
    if (responses.some(response => !response.ok)) throw Error('The editor could not load its files. Refresh to try again.');
    content = model.validate(await responses[0].json()); original = clone(content);
    const config = await responses[1].json();
    if (config.apiUrl) { const url = new URL(config.apiUrl); if (url.protocol !== 'https:' || url.username || url.password) throw Error('The admin service must use HTTPS.'); apiUrl = url.href.replace(/\/$/, ''); }
    $('setup-message').hidden = !!apiUrl; $('login').disabled = !apiUrl; $('access-code').disabled = !apiUrl;
    const csv = await responses[2].text(); csv.trim().split(/\r?\n/).slice(1).forEach(line => { const values = line.split(','); baseline[+values[0] + '-' + +values[1]] = values.slice(2); });
    $('lookup-date').value = localDay(); lookup(); render(); $('explore').disabled = false;
  } catch (error) { notify(error.message, true); }
}
init();
