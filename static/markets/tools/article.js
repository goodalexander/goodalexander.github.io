(() => {
  const article = document.getElementById('article');
  const toc = document.getElementById('toc');
  article.querySelectorAll('a[href="https://app.hyperliquid.xyz/join/CORBANU"]').forEach(link => {
    link.target = '_blank';
    link.rel = 'sponsored noopener noreferrer';
  });
  const copyButton = document.querySelector('.llm-copy');
  const copyStatus = document.querySelector('.copy-status');
  const copyText = async value => {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value);
      return;
    }
    const field = document.createElement('textarea');
    field.value = value;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    if (!copied) throw new Error('clipboard unavailable');
  };
  if (copyButton) copyButton.addEventListener('click', async () => {
    const label = copyButton.querySelector('span');
    const original = label.textContent;
    copyButton.disabled = true;
    if (copyStatus) copyStatus.textContent = 'Preparing clean Markdown…';
    try {
      const response = await fetch(copyButton.dataset.copySource, {cache:'no-store'});
      if (!response.ok) throw new Error('source unavailable');
      await copyText(await response.text());
      copyButton.dataset.state = 'copied';
      label.textContent = 'Copied';
      if (copyStatus) copyStatus.textContent = 'Article copied as Markdown.';
      setTimeout(() => {
        copyButton.dataset.state = '';
        label.textContent = original;
        copyButton.disabled = false;
        if (copyStatus) copyStatus.textContent = '';
      }, 1800);
    } catch (_error) {
      label.textContent = 'Copy failed';
      if (copyStatus) copyStatus.textContent = 'Markdown source could not be copied.';
      copyButton.disabled = false;
      setTimeout(() => { label.textContent = original; }, 1800);
    }
  });
  const heads = [...article.querySelectorAll('h2,h3')];
  const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  heads.forEach((h,i) => {
    h.id = h.id || slug(h.textContent) || 'section-' + i;
    const a = document.createElement('a');
    a.href = '#' + h.id;
    a.textContent = h.textContent;
    if (h.tagName === 'H3') a.className = 'sub';
    toc.appendChild(a);
  });
  const links = [...toc.querySelectorAll('a')];
  const observer = new IntersectionObserver(entries => {
    entries.forEach(e => {
      if (!e.isIntersecting) return;
      links.forEach(a => a.classList.toggle('active', a.hash === '#' + e.target.id));
    });
  }, {rootMargin:'-20% 0px -70% 0px'});
  heads.forEach(h => observer.observe(h));
  const bar = document.querySelector('.read-progress');
  const update = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.width = (max > 0 ? scrollY / max * 100 : 0) + '%';
  };
  addEventListener('scroll', update, {passive:true});
  update();
})();
