'use strict';
const $ = id => document.getElementById(id);
const model = window.MasjidCMS;
let content, original, revision, token, apiUrl = '', busy = false, authenticated = false, previewWindow, noticeTimer;
let baseline = {}, openSection = null, refreshTimeTables = [];
const publishable = () => ({ ...content, overrides: content.overrides.filter(rule => Object.keys(rule.times).length) });
const clone = value => JSON.parse(JSON.stringify(value));
const dirty = () => content && JSON.stringify(publishable()) !== JSON.stringify(original);
function notify(message, error = false) {
  clearTimeout(noticeTimer); $('status').textContent = message; $('status').classList.toggle('error', error);
  noticeTimer = setTimeout(() => { $('status').textContent = ''; }, error ? 15000 : 7000);
}
function updateState() {
  $('change-state').textContent = dirty() ? 'You have unpublished changes' : 'No unpublished changes';
  $('publish').disabled = !authenticated || !dirty() || busy;
  $('discard').disabled = !dirty() || busy;
  const reason = !apiUrl ? 'Publishing has not been activated. Your edits stay in this tab; use More → Download backup to keep a copy.'
    : !authenticated ? 'Sign in with the admin access code to publish. Your edits stay in this tab.'
    : busy ? 'Saving your changes…'
    : !dirty() ? 'Make a change to enable Publish.' : 'Ready to publish. Preview your changes first.';
  $('publish-help').textContent = reason;
  $('publish').title = reason;
  $('mode').textContent = !apiUrl ? 'Preview only · Publishing has not been activated yet.'
    : authenticated ? 'Editor unlocked · Preview your changes before publishing.' : 'Preview mode · Sign in to publish changes.';
  $('logout').hidden = false;
  $('logout').textContent = authenticated ? 'Lock editor' : 'Sign in';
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

const clockValue = value => String(Math.floor((value + 1440) % 1440 / 60)).padStart(2, '0') + ':' + String((value + 1440) % 60).padStart(2, '0');
const friendlyTime = value => { if (value === 'after_sunset') return 'After sunset'; const [h, m] = value.split(':').map(Number); return (h % 12 || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' AM' : ' PM'); };
function daySchedule(day, data = content) {
  if (!model.date(day)) return null;
  const [year, month, date] = day.split('-').map(Number), base = baseline[month + '-' + date] || baseline['2-28'];
  return base ? model.schedule(base.map(value => model.minutes(value.padStart(5, '0'))), data, year, month, date) : null;
}
function shownTime(schedule, key) {
  const index = model.columns.indexOf(key);
  if (key === 'maghrib_iqamah' && schedule.t[index] === null) return 'after_sunset';
  if (key.endsWith('_iqamah') && schedule.off && !(schedule.fri && key === 'dhuhr_iqamah') && !schedule.confirmed.has(index)) return '';
  return clockValue(schedule.t[index]);
}
function tableHead(table) {
  const head = document.createElement('thead'), row = document.createElement('tr');
  ['Prayer', 'Adhan', 'Iqamah'].forEach(text => { const th = document.createElement('th'); th.scope = 'col'; th.textContent = text; row.append(th); });
  head.append(row); table.append(head);
}
function selectTab(name) {
  document.querySelectorAll('[data-tab]').forEach(item => { if (item.dataset.tab === name) item.setAttribute('aria-current', 'page'); else item.removeAttribute('aria-current'); });
  document.querySelectorAll('.panel').forEach(panel => { panel.hidden = panel.id !== 'panel-' + name; });
}
function renderRules() {
  const target = $('rules'); target.replaceChildren(); refreshTimeTables = [];
  content.overrides.forEach((rule, index) => {
    const card = document.createElement('article'); card.className = 'rule';
    const head = document.createElement('div'); head.className = 'rule-head';
    head.append(heading(3, rule.label || 'Edit prayer times'), button('Remove change', () => {
      if (Object.keys(rule.times).length && !confirm('Remove this time change? The previous schedule will apply instead.')) return;
      content.overrides.splice(index, 1); renderRules(); lookup(); updateState();
    }, 'danger'));
    const dates = document.createElement('div'); dates.className = 'date-grid';
    const tableWrap = document.createElement('div'); tableWrap.className = 'time-table-wrap';
    function drawTimes() {
      tableWrap.replaceChildren();
      const inherited = daySchedule(rule.start, { ...content, overrides: content.overrides.slice(0, index) });
      const published = daySchedule(rule.start, original);
      if (!inherited || !published) { empty(tableWrap, 'Choose a valid start date to see the current times.'); return; }
      const table = document.createElement('table'); table.className = 'time-editor'; tableHead(table);
      const body = document.createElement('tbody');
      prayers.forEach(([prayer, adhan, iqamah]) => {
        const row = document.createElement('tr'), label = document.createElement('th'); label.scope = 'row';
        label.textContent = inherited.fri && adhan === 'dhuhr' ? 'Jumuah' : prayer;
        if (adhan === 'shuruq') label.textContent = 'Sunrise';
        row.append(label);
        [adhan, iqamah].forEach(key => {
          const cell = document.createElement('td');
          if (!key) { cell.textContent = '—'; row.append(cell); return; }
          const base = shownTime(inherited, key), current = shownTime(published, key);
          const friday = inherited.fri && key.startsWith('dhuhr');
          const selected = friday ? base : (rule.times[key] || base);
          const input = document.createElement('input'); input.type = 'time'; input.value = selected === 'after_sunset' ? '' : selected;
          input.setAttribute('aria-label', prayer + (key.endsWith('_iqamah') ? ' Iqamah' : key === 'shuruq' ? ' time' : ' Adhan'));
          input.disabled = friday;
          const note = document.createElement('small'); note.className = 'current-time'; note.textContent = friday ? 'Set in Friday prayers' : current ? 'Current: ' + friendlyTime(current) : 'Please confirm with masjid';
          const undo = button('Undo', () => { delete rule.times[key]; drawTimes(); lookup(); updateState(); }, 'undo-time');
          undo.setAttribute('aria-label', 'Undo ' + prayer + ' ' + (key.endsWith('_iqamah') ? 'Iqamah' : 'Adhan'));
          function updateCell() { const changed = !friday && Object.hasOwn(rule.times, key); cell.classList.toggle('is-edited', changed); undo.hidden = !changed; }
          input.addEventListener('input', () => {
            if (input.value && input.value !== base) rule.times[key] = input.value; else delete rule.times[key];
            if (!input.value && base === 'after_sunset') { drawTimes(); lookup(); updateState(); return; }
            updateCell(); refreshTimeTables.forEach(refresh => { if (refresh !== drawTimes) refresh(); }); lookup(); updateState();
          });
          if (key === 'maghrib_iqamah') {
            const timing = document.createElement('select'); timing.setAttribute('aria-label', 'Maghrib iqamah timing');
            [['fixed', 'Set a time'], ['after_sunset', 'After sunset']].forEach(([value, text]) => { const option = document.createElement('option'); option.value = value; option.textContent = text; timing.append(option); });
            timing.value = selected === 'after_sunset' ? 'after_sunset' : 'fixed'; input.hidden = selected === 'after_sunset';
            timing.addEventListener('change', () => {
              if (timing.value === 'after_sunset') {
                if (base === 'after_sunset') delete rule.times[key]; else rule.times[key] = 'after_sunset';
              } else {
                const [, month, day] = rule.start.split('-').map(Number), raw = baseline[month + '-' + day] || baseline['2-28'];
                const value = base && base !== 'after_sunset' ? base : raw[model.columns.indexOf(key)].padStart(5, '0');
                if (value === base) delete rule.times[key]; else rule.times[key] = value;
              }
              drawTimes(); refreshTimeTables.forEach(refresh => { if (refresh !== drawTimes) refresh(); }); lookup(); updateState();
            });
            cell.append(timing);
          }
          cell.append(input, note, undo); updateCell(); row.append(cell);
        });
        body.append(row);
      });
      table.append(body); tableWrap.append(table);
      if (inherited.fri) tableWrap.append(button('Edit Friday prayers →', () => selectTab('friday'), 'text-button'));
    }
    dates.append(field('From', rule.start, value => { const single = rule.end === rule.start; rule.start = value; if (single) { rule.end = value; dates.querySelectorAll('input')[1].value = value; } if (model.date(value)) $('lookup-date').value = value; refreshTimeTables.forEach(refresh => refresh()); lookup(); }, { type: 'date', required: true }), field('Through', rule.end, value => { rule.end = value; refreshTimeTables.forEach(refresh => refresh()); lookup(); }, { type: 'date', required: true }));
    const help = document.createElement('p'); help.className = 'hint'; help.textContent = 'Times are filled in for the start date. Only cells you change apply to the full range.';
    const name = document.createElement('details'); name.className = 'optional-settings'; const summary = document.createElement('summary'); summary.textContent = 'Add a name (optional)'; name.append(summary, field('Name', rule.label, value => { rule.label = value; head.querySelector('h3').textContent = value || 'Edit prayer times'; }));
    card.append(head, dates, help, tableWrap, name); refreshTimeTables.push(drawTimes); drawTimes(); target.append(card);
  });
}

function renderFriday() {
  const target = $('friday-fields'); target.replaceChildren();
  target.append(field('Schedule description', content.friday.description, value => { content.friday.description = value; }, { wide: true }));
  [['English khutbah starts', 'khutbah'], ['Announcements start', 'announcements'], ['Iqamah', 'iqamah']].forEach(([label, key]) => target.append(field(label, content.friday[key], value => { content.friday[key] = value; renderRules(); lookup(); }, { type: 'time', required: true })));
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
  if (!content.sections.length) empty(target, 'Add your first announcement, event, or program.');
  content.sections.forEach((section, index) => {
    const card = document.createElement('article'); card.className = 'content-section' + (openSection === section.id ? ' editing' : '');
    const head = document.createElement('div'); head.className = 'content-overview';
    const number = document.createElement('span'); number.className = 'section-number'; number.textContent = String(index + 1).padStart(2, '0');
    const copy = document.createElement('div'); copy.className = 'section-copy';
    const title = heading(3, section.heading || 'Untitled section');
    const excerpt = document.createElement('p'); excerpt.textContent = section.body || 'Add text, a photo, or a button.'; copy.append(title, excerpt);
    const controls = document.createElement('div'); controls.className = 'content-quick-actions';
    const toggle = document.createElement('label'); toggle.className = 'toggle visibility-toggle';
    const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.checked = section.visible;
    const state = document.createElement('span'); state.textContent = section.visible ? 'Visible' : 'Hidden';
    checkbox.setAttribute('aria-label', 'Show ' + section.heading + ' on website');
    checkbox.addEventListener('change', () => { section.visible = checkbox.checked; state.textContent = section.visible ? 'Visible' : 'Hidden'; updateState(); });
    toggle.append(checkbox, state);
    const edit = button(openSection === section.id ? 'Done' : 'Edit', () => { openSection = openSection === section.id ? null : section.id; renderSections(); }, openSection === section.id ? '' : 'secondary');
    edit.setAttribute('aria-label', (openSection === section.id ? 'Done editing ' : 'Edit ') + section.heading);
    edit.setAttribute('aria-expanded', String(openSection === section.id));
    edit.setAttribute('aria-controls', 'edit-' + section.id);
    controls.append(toggle, edit); head.append(number, copy, controls); card.append(head);
    if (openSection === section.id) {
      const editor = document.createElement('div'); editor.className = 'content-editor'; editor.id = 'edit-' + section.id;
      const tip = document.createElement('p'); tip.className = 'editing-tip'; tip.textContent = 'Edit your text below. Use Preview website to see how it looks.'; editor.append(tip);
      const placement = document.createElement('label'); placement.className = 'toggle';
      const featured = document.createElement('input'); featured.type = 'checkbox';
      featured.checked = section.announcement === true || (section.announcement === undefined && section.id === 'qee-pledge-drive');
      featured.addEventListener('change', () => { section.announcement = featured.checked; updateState(); });
      placement.append(featured, document.createTextNode('Show in Announcements carousel'));
      editor.append(placement);
      editor.append(field('Section heading', section.heading, value => { section.heading = value; title.textContent = value || 'Untitled section'; }, { required: true }));
      editor.append(field('Text', section.body, value => { section.body = value; excerpt.textContent = value || 'Add text, a photo, or a button.'; }, { textarea: true, hint: 'Start a new paragraph with a blank line.' }));
      function options(title) {
        const details = document.createElement('details'); details.className = 'section-options';
        const summary = document.createElement('summary'); summary.textContent = title; details.append(summary); editor.append(details); return details;
      }
      const image = options(section.image ? 'Image · added' : 'Add an image');
      if (section.image && model.safeUrl(section.image, true)) {
        const preview = document.createElement('img'); preview.className = 'section-image-preview'; preview.src = new URL(section.image, new URL('../', location.href)).href; preview.alt = section.imageAlt || 'Section image'; image.append(preview);
      }
      image.append(field('Image address (optional)', section.image, value => { section.image = value; }, { hint: 'Paste an image link, or use an existing image such as quran-flyer.webp.' }));
      image.append(field('Image description', section.imageAlt, value => { section.imageAlt = value; }, { hint: 'Describe the image for visitors who cannot see it.' }));
      const links = options(section.links.length ? 'Buttons & links · ' + section.links.length : 'Add a button or link');
      const help = document.createElement('p'); help.className = 'hint'; help.textContent = 'Examples: https://example.com, tel:+17706709006, or mailto:office@example.com.'; links.append(help);
      renderPairs(links, section, 'links', ['Button text', 'Where should it go?']);
      const rows = options(section.rows.length ? 'Details · ' + section.rows.length : 'Add details (day, time, location)');
      renderPairs(rows, section, 'rows', ['Label, e.g. Day', 'Value, e.g. Saturdays']);
      const settings = options('Menu & section options');
      settings.append(field('Menu label (optional)', section.nav, value => { section.nav = value; }, { hint: 'Show this section in the website’s top menu. Leave blank to hide it from the menu.' }));
      const actions = document.createElement('div'); actions.className = 'section-controls';
      function move(offset) {
        const next = index + offset; if (next < 0 || next >= content.sections.length) return;
        [content.sections[index], content.sections[next]] = [content.sections[next], content.sections[index]]; renderSections(); updateState();
      }
      const up = button('↑ Move up', () => move(-1)), down = button('↓ Move down', () => move(1));
      up.disabled = index === 0; down.disabled = index === content.sections.length - 1;
      actions.append(up, down, button('Remove section', () => {
        if (!confirm('Remove “' + section.heading + '”? You can discard this change before publishing.')) return;
        content.sections.splice(index, 1); openSection = null; renderSections(); updateState();
      }, 'danger')); settings.append(actions);
      const done = button('Done editing', () => { openSection = null; renderSections(); }); done.classList.add('done-editing'); editor.append(done);
      card.append(editor);
    }
    target.append(card);
  });
}

function render() { renderRules(); renderFriday(); renderGeneral(); renderSections(); lookup(); updateState(); }
function showEditor() { $('login-panel').hidden = true; $('editor').hidden = false; $('explore').textContent = 'Editor is open below ↓'; render(); $('editor').scrollIntoView({ behavior: 'smooth' }); }
function valid() { try { model.validate({ ...content, overrides: content.overrides.filter(rule => Object.keys(rule.times).length) }); return true; } catch (error) { notify(error.message, true); return false; } }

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
document.querySelectorAll('[data-tab]').forEach(button => button.addEventListener('click', () => selectTab(button.dataset.tab)));
$('add-rule').addEventListener('click', () => { const day = model.date($('lookup-date').value) ? $('lookup-date').value : localDay(); content.overrides.push({ label: '', start: day, end: day, times: {} }); renderRules(); updateState(); $('rules').lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
$('add-section').addEventListener('click', () => {
  const id = 'section-' + crypto.randomUUID();
  content.sections.push({ id, heading: 'New announcement', body: '', nav: '', visible: true, image: '', imageAlt: '', rows: [], links: [] });
  openSection = id;
  renderSections(); updateState(); $('sections').lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('sections').lastElementChild?.querySelector('input[type=text]')?.focus({ preventScroll: true });
});
$('discard').addEventListener('click', () => { if (confirm('Discard all unpublished changes in this tab?')) { content = clone(original); render(); } });
$('backup').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(publishable(), null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = 'masjid-backup-' + localDay() + '.json'; a.click(); URL.revokeObjectURL(url);
});
$('preview').addEventListener('click', () => {
  if (!valid()) return;
  previewWindow = window.open('../?content-preview=1', 'masjid-preview');
  if (!previewWindow) notify('Allow pop-ups for this website to open the preview.', true);
});
window.addEventListener('message', event => {
  if (event.origin === location.origin && event.source === previewWindow && event.data?.type === 'masjid-preview-ready') previewWindow.postMessage({ type: 'masjid-preview', content: clone(content) }, location.origin);
});
$('publish').addEventListener('click', () => {
  if (!authenticated || !valid()) return;
  const target = $('review-list'); target.replaceChildren();
  const messages = [];
  if (JSON.stringify(content.overrides) !== JSON.stringify(original.overrides)) messages.push('Prayer-time changes: ' + publishable().overrides.length + ' date range(s) in the updated schedule.');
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
  snapshot.overrides = snapshot.overrides.filter(rule => Object.keys(rule.times).length);
  try {
    const result = await api('/content', { method: 'PUT', body: JSON.stringify({ content: snapshot, sha: revision }) });
    revision = result.sha; original = snapshot; $('review').close();
    $('save-detail').textContent = 'Saved to GitHub. Deployment usually takes a few minutes. If offline, visitors see their last saved copy.';
    notify('Changes saved to GitHub. The website will update after deployment.');
  } catch (error) { $('review').close(); notify(error.message, true); }
  finally { busy = false; $('confirm-publish').disabled = false; updateState(); }
});
function lookup() {
  const day = $('lookup-date').value, schedule = daySchedule(day);
  const target = $('lookup-result'); target.replaceChildren();
  if (!schedule) return;
  const table = document.createElement('table'); table.className = 'schedule-table'; tableHead(table);
  const body = document.createElement('tbody');
  prayers.forEach(([prayer, adhan, iqamah]) => {
    const row = document.createElement('tr'), label = document.createElement('th'); label.scope = 'row';
    label.textContent = schedule.fri && adhan === 'dhuhr' ? 'Jumuah (khutbah)' : adhan === 'shuruq' ? 'Sunrise' : prayer;
    row.append(label);
    [adhan, iqamah].forEach(key => { const cell = document.createElement('td'), time = key ? shownTime(schedule, key) : null; cell.textContent = time ? friendlyTime(time) : key ? 'Ask masjid' : '—'; row.append(cell); });
    body.append(row);
  });
  table.append(body); target.append(table);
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
