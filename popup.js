const toggle = document.getElementById('toggle');
const dot = document.getElementById('dot');
const statusText = document.getElementById('status-text');

chrome.storage.local.get(['enabled'], res => {
  const on = res.enabled !== false;
  toggle.checked = on;
  setStatus(on);
});

toggle.addEventListener('change', () => {
  const on = toggle.checked;
  chrome.storage.local.set({ enabled: on });
  setStatus(on);
});

function setStatus(on) {
  dot.className = 'dot' + (on ? ' active' : '');
  statusText.textContent = on ? 'Translating chat' : 'Paused';
}
