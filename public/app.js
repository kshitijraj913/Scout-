function showView(view) {
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('main-view').classList.add('hidden');
  document.getElementById(view).classList.remove('hidden');
}

function login() {
  window.location.href = '/login';
}

async function logout() {
  await fetch('/logout', { method: 'POST' });
  showView('login-view');
}

async function sync() {
  await fetch('/api/sync', { method: 'POST' });
  loadMessages();
}

async function loadMessages() {
  const res = await fetch('/api/messages');
  if (res.status === 401) {
    showView('login-view');
    return;
  }
  const data = await res.json();
  renderMessages(data.messages || []);
}

function renderMessages(messages) {
  const container = document.getElementById('message-list');
  container.innerHTML = '';

  for (const msg of messages) {
    const el = document.createElement('div');
    el.className = `message-row importance-${msg.importance}`;
    el.onclick = () => openMessage(msg.id);
    el.innerHTML = `
      <span class="badge">${msg.importance}</span>
      <div class="info">
        <div class="from">${escapeHtml(msg.from)}</div>
        <div class="to">${escapeHtml(msg.to || '')}</div>
        <div class="subject">${escapeHtml(msg.subject)}</div>
        <div class="meta">${msg.date} · ${msg.reason}</div>
      </div>
    `;
    container.appendChild(el);
  }
}

async function openMessage(id) {
  const res = await fetch(`/api/messages/${id}`);
  const msg = await res.json();
  document.getElementById('detail-content').innerHTML = `
    <h2>${escapeHtml(msg.subject)}</h2>
    <div class="from">${escapeHtml(msg.from)}</div>
    <div class="date">${msg.date}</div>
    <div class="body">${escapeHtml(msg.body).replace(/\n/g, '<br>')}</div>
  `;
  document.getElementById('message-list').classList.add('hidden');
  document.getElementById('message-detail').classList.remove('hidden');
}

function backToList() {
  document.getElementById('message-detail').classList.add('hidden');
  document.getElementById('message-list').classList.remove('hidden');
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text || '';
  return div.innerHTML;
}

async function checkAuth() {
  try {
    const res = await fetch('/api/messages?maxResults=1');
    if (res.ok) {
      showView('main-view');
      loadMessages();
    } else {
      showView('login-view');
    }
  } catch {
    showView('login-view');
  }
}

checkAuth();
