const tabs = [...document.querySelectorAll('.setup-tabs [role="tab"]')];
const prompt = document.getElementById('agent-prompt');
const copy = document.getElementById('copy-agent');
const status = document.getElementById('copy-status');

function selectTab(current) {
  for (const tab of tabs) {
    const active = tab === current;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !active;
  }
  status.textContent = '';
}

function fromHash() {
  selectTab(tabs[location.hash === '#agent' ? 1 : 0]);
}

for (const tab of tabs) {
  tab.addEventListener('click', () => {
    history.replaceState(null, '', tab === tabs[1] ? '#agent' : '#wallet');
    selectTab(tab);
  });
  tab.addEventListener('keydown', event => {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    event.preventDefault();
    const target = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[1] : tabs.find(t => t !== tab);
    target.focus();
    target.click();
  });
}

document.getElementById('get-key').addEventListener('click', event => {
  event.preventDefault();
  tabs[0].click();
  tabs[0].focus();
});

copy.addEventListener('click', async () => {
  try {
    // Only the public, static prompt belongs on the clipboard.
    await navigator.clipboard.writeText(prompt.defaultValue);
    status.textContent = 'Copied. Paste into your agent and add your question.';
  } catch {
    prompt.focus();
    prompt.select();
    status.textContent = 'Text selected. Choose Copy or press Ctrl+C or ⌘C.';
  }
});
window.addEventListener('hashchange', fromHash);
fromHash();
document.querySelector('.setup-tabs').hidden = false;
copy.hidden = false;
