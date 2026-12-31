/* Render plain text and allowlisted links only; editors cannot insert scripts. */
(function () {
  const model = window.MasjidCMS;
  const art = document.querySelector('.grill');
  const qr = document.querySelector('#whatsapp figure');
  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  }
  function render(data) {
    model.validate(data);
    document.querySelector('h1').textContent = data.title;
    document.querySelector('header h1 + p').textContent = data.intro;
    document.querySelector('footer .w').firstChild.textContent = data.footer + ' ';
    const friday = document.querySelector('#jumuah');
    friday.querySelector('p').textContent = data.friday.description;
    const format = value => {
      const [hours, minutes] = value.split(':').map(Number);
      return (hours % 12 || 12) + ':' + String(minutes).padStart(2, '0') + (hours < 12 ? ' AM' : ' PM');
    };
    const cells = friday.querySelectorAll('td');
    cells[0].textContent = format(data.friday.khutbah) + ' to ' + format(data.friday.announcements);
    cells[1].textContent = format(data.friday.announcements) + ' to ' + format(data.friday.iqamah);
    cells[2].textContent = format(data.friday.iqamah);
    // Preserve the site's original artwork without exposing HTML in the editor.
    if (art) art.remove();
    if (qr) qr.remove();
    document.querySelectorAll('[data-managed-content], #quran, #whatsapp, #business, #donate, #visit').forEach(element => element.remove());
    const nav = document.querySelector('nav');
    nav.querySelectorAll('a[href^="#"]').forEach(link => { if (!['#prayer', '#jumuah'].includes(link.getAttribute('href'))) link.remove(); });
    for (const item of data.sections) {
      if (!item.visible) continue;
      const section = node('section');
      section.id = item.id;
      section.dataset.managedContent = '';
      const wrap = node('div', undefined, 'w');
      const copy = node('div');
      copy.append(node(item.id === 'qee-pledge-drive' ? 'h3' : 'h2', item.heading));
      item.body.split(/\n\s*\n/).filter(Boolean).forEach(text => {
        const paragraph = node('p', text);
        paragraph.style.whiteSpace = 'pre-line';
        copy.append(paragraph);
      });
      if (item.rows.length) {
        const table = node('table'), body = node('tbody');
        for (const detail of item.rows) {
          const tr = node('tr'), th = node('th', detail.label);
          th.scope = 'row'; tr.append(th, node('td', detail.value)); body.append(tr);
        }
        table.append(body); copy.append(table);
      }
      item.links.forEach((link, index) => {
        const a = node('a', link.label, index ? 'btn alt' : 'btn');
        a.href = link.url; copy.append(a);
      });
      if (item.image) {
        const image = node('img'); image.src = item.image; image.alt = item.imageAlt || '';
        image.loading = 'lazy'; image.style.cssText = 'max-width:100%;height:auto;border-radius:12px';
        const a = node('a'); a.href = item.image; a.append(image);
        wrap.classList.add('qp'); wrap.append(a);
      } else if (item.id === 'business' && art) {
        wrap.classList.add('biz'); wrap.append(art);
      } else if (item.id === 'whatsapp') {
        section.classList.add('wa');
      }
      if (item.id === 'qee-pledge-drive') {
        section.classList.add('pledge-feature');
        const heading = node('h2', undefined, 'announcements-heading');
        heading.id = 'announcements-heading';
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        icon.setAttribute('viewBox', '0 0 24 24');
        icon.setAttribute('aria-hidden', 'true');
        icon.setAttribute('focusable', 'false');
        const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        shape.setAttribute('d', 'M3 10v4h4l10 5V5L7 10H3Z M7 14l2 7h3l-2-6 M21 9v6');
        icon.append(shape);
        heading.append(icon, document.createTextNode('Announcements'));
        section.setAttribute('aria-labelledby', heading.id);
        wrap.append(heading);
        copy.prepend(node('p', 'Control Your Taxes', 'pledge-brand'));
        const deadline = copy.querySelector('h3 + p');
        if (deadline) deadline.classList.add('pledge-deadline');
        const details = node('aside', undefined, 'pledge-details');
        details.setAttribute('aria-label', 'Pledge drive event details');
        details.append(node('p', 'You bring 5 minutes. We’ll help with the rest.', 'pledge-invite'));
        const table = copy.querySelector('table');
        if (table) details.append(table);
        copy.querySelectorAll('.btn').forEach(link => details.append(link));
        wrap.append(copy, details);
      } else {
        wrap.append(copy);
      }
      section.append(wrap);
      if (item.id === 'whatsapp' && qr && item.links.some(link => link.url === 'https://chat.whatsapp.com/Ky9WvjLVIHH30q418q5y1P')) wrap.append(qr);
      document.querySelector('main').insertBefore(section, item.id === 'qee-pledge-drive' ? document.getElementById('prayer') : document.getElementById('app'));
      if (item.nav) {
        const a = node('a', item.nav); a.href = '#' + item.id; nav.append(a);
      }
    }
    // Do not leave the header's Donate button pointing to a removed section.
    document.querySelector('header .btn.alt').hidden = !data.sections.some(item => item.id === 'donate' && item.visible);
    window.siteData = data;
    window.dispatchEvent(new Event('sitecontentloaded'));
  }
  window.renderSiteContent = render;
  window.siteContentReady = fetch('data/site.json', { cache: 'no-cache' }).then(response => {
    if (!response.ok) throw Error('Content unavailable');
    return response.json();
  }).then(render).catch(error => {
    console.warn('Using the original page content:', error.message);
  });
  // Preview data is sent only by this site's admin window, never through a URL.
  if (new URLSearchParams(location.search).has('admin-preview')) {
    window.addEventListener('message', async event => {
      if (event.origin !== location.origin || event.source !== window.opener || event.data?.type !== 'masjid-preview') return;
      await window.siteContentReady;
      try { render(event.data.content); } catch (error) { console.warn(error.message); }
    });
    window.addEventListener('load', () => window.opener?.postMessage({ type: 'masjid-preview-ready' }, location.origin));
  }
})();
