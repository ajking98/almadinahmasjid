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
  const isAnnouncement = item => item.announcement === true || (item.announcement === undefined && item.id === 'qee-pledge-drive');
  let revealAnnouncement = () => {};
  window.addEventListener('hashchange', () => revealAnnouncement());
  function announcementHeading() {
    const heading = node('h2', undefined, 'announcements-heading');
    heading.id = 'announcements-heading';
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('focusable', 'false');
    const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    shape.setAttribute('d', 'M3 10v4h4l10 5V5L7 10H3Z M7 14l2 7h3l-2-6 M21 9v6');
    icon.append(shape); heading.append(icon, document.createTextNode('Announcements'));
    return heading;
  }
  function carousel() {
    const section = node('section', undefined, 'pledge-feature');
    section.id = 'announcements'; section.dataset.managedContent = '';
    section.setAttribute('aria-labelledby', 'announcements-heading');
    section.setAttribute('aria-roledescription', 'carousel');
    const wrap = node('div', undefined, 'w'), slides = node('div', undefined, 'announcement-slides');
    slides.id = 'announcements-slides';
    wrap.append(announcementHeading(), slides); section.append(wrap);
    document.querySelector('main').insertBefore(section, document.getElementById('prayer'));
    return { section, wrap, slides };
  }
  function activateCarousel({ section, wrap, slides }) {
    const items = Array.from(slides.children);
    let current = 0;
    const controls = node('div', undefined, 'announcement-controls');
    const dots = node('div', undefined, 'announcement-dots');
    dots.setAttribute('role', 'group'); dots.setAttribute('aria-label', 'Choose an announcement');
    const status = node('span', undefined, 'announcement-status');
    status.setAttribute('aria-live', 'polite'); status.setAttribute('aria-atomic', 'true');
    function show(index) {
      const restoreFocus = items[current].contains(document.activeElement);
      current = (index + items.length) % items.length;
      items.forEach((item, i) => { item.hidden = i !== current; });
      Array.from(dots.children).forEach((dot, i) => dot.setAttribute('aria-pressed', String(i === current)));
      if (restoreFocus) { const heading = items[current].querySelector('h3'); heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
      status.textContent = 'Announcement ' + (current + 1) + ' of ' + items.length;
    }
    function control(label, text, action) {
      const button = node('button', text); button.type = 'button';
      button.setAttribute('aria-label', label); button.setAttribute('aria-controls', slides.id);
      button.addEventListener('click', action); return button;
    }
    items.forEach((item, i) => {
      item.setAttribute('role', 'group'); item.setAttribute('aria-roledescription', 'slide');
      item.setAttribute('aria-label', (i + 1) + ' of ' + items.length);
      dots.append(control('Show announcement ' + (i + 1) + ': ' + item.querySelector('h3').textContent, '', () => show(i)));
    });
    // A single announcement stays still, without redundant controls or timers.
    if (items.length > 1) {
      controls.append(control('Previous announcement', '←', () => show(current - 1)), dots,
        control('Next announcement', '→', () => show(current + 1)), status);
      wrap.append(controls);
      section.addEventListener('keydown', event => {
        if (event.target.closest('input, textarea, select') || event.altKey || event.ctrlKey || event.metaKey) return;
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          event.preventDefault(); show(current + (event.key === 'ArrowRight' ? 1 : -1));
        }
      });
      let start;
      slides.addEventListener('touchstart', event => {
        start = event.touches.length === 1 && !event.target.closest('a, button, input, textarea, select')
          ? { x: event.touches[0].clientX, y: event.touches[0].clientY } : null;
      }, { passive: true });
      slides.addEventListener('touchend', event => {
        if (!start || !event.changedTouches.length) return;
        const dx = event.changedTouches[0].clientX - start.x, dy = event.changedTouches[0].clientY - start.y;
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) show(current + (dx < 0 ? 1 : -1));
        start = null;
      }, { passive: true });
      slides.addEventListener('touchcancel', () => { start = null; });
    }
    revealAnnouncement = () => {
      const index = items.findIndex(item => '#' + item.id === location.hash);
      if (index >= 0) show(index);
    };
    show(0); revealAnnouncement();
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
    revealAnnouncement = () => {};
    const featured = data.sections.some(item => item.visible && isAnnouncement(item)) ? carousel() : null;
    for (const item of data.sections) {
      if (!item.visible) continue;
      const announcement = isAnnouncement(item);
      const section = node(announcement ? 'article' : 'section');
      section.id = item.id;
      section.dataset.managedContent = '';
      const wrap = node('div', undefined, announcement ? 'announcement-slide' : 'w');
      const copy = node('div');
      copy.append(node(announcement ? 'h3' : 'h2', item.heading));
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
        if (announcement) copy.append(a);
        else { wrap.classList.add('qp'); wrap.append(a); }
      } else if (!announcement && item.id === 'business' && art) {
        wrap.classList.add('biz'); wrap.append(art);
      } else if (item.id === 'whatsapp') {
        section.classList.add('wa');
      }
      if (announcement) {
        if (item.id === 'qee-pledge-drive') {
          copy.prepend(node('p', 'Control Your Taxes', 'pledge-brand'));
          const deadline = copy.querySelector('h3 + p');
          if (deadline) deadline.classList.add('pledge-deadline');
        }
        const details = node('aside', undefined, 'pledge-details');
        details.setAttribute('aria-label', item.heading + ' details');
        if (item.id === 'qee-pledge-drive') details.append(node('p', 'You bring 5 minutes. We’ll help with the rest.', 'pledge-invite'));
        const table = copy.querySelector('table');
        if (table) details.append(table);
        copy.querySelectorAll('.btn').forEach(link => details.append(link));
        wrap.append(copy);
        if (details.childElementCount) wrap.append(details);
        else wrap.classList.add('announcement-no-details');
      } else {
        wrap.append(copy);
      }
      if (announcement) {
        section.className = wrap.className; section.append(...wrap.childNodes); featured.slides.append(section);
      } else section.append(wrap);
      if (item.id === 'whatsapp' && qr && item.links.some(link => link.url === 'https://chat.whatsapp.com/Ky9WvjLVIHH30q418q5y1P')) (announcement ? copy : wrap).append(qr);
      if (!announcement) document.querySelector('main').insertBefore(section, document.getElementById('app'));
      if (item.nav) {
        const a = node('a', item.nav); a.href = '#' + item.id;
        if (announcement) a.addEventListener('click', () => {
          const index = Array.from(featured.slides.children).findIndex(slide => slide.id === item.id);
          featured.wrap.querySelectorAll('.announcement-dots button')[index]?.click();
        });
        nav.append(a);
      }
    }
    if (featured) activateCarousel(featured);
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
  // Preview messages are accepted only from the same-origin opener.
  if (new URLSearchParams(location.search).has('content-preview')) {
    window.addEventListener('message', async event => {
      if (event.origin !== location.origin || event.source !== window.opener || event.data?.type !== 'masjid-preview') return;
      await window.siteContentReady;
      try { render(event.data.content); } catch (error) { console.warn(error.message); }
    });
    window.addEventListener('load', () => window.opener?.postMessage({ type: 'masjid-preview-ready' }, location.origin));
  }
})();
