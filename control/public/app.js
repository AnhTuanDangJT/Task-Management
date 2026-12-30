const $ = (id) => document.getElementById(id);
let token = sessionStorage.getItem('control') || '';
let state = null;
let timer;

function say(text) {
  $('message').textContent = text;
  $('message').hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { $('message').hidden = true; }, 6000);
}

// The server ends the session after 30 minutes; this shows how long is left.
setInterval(() => {
  const left = Math.max(0, Number(sessionStorage.getItem("controlUntil")) - Date.now());
  if (!token) return;
  if (!left) close("The page closed. Enter a code to open it again.");
  else $("timeLeft").textContent = "Closes in " + Math.floor(left / 60000) + ":" + String(Math.floor(left / 1000) % 60).padStart(2, "0");
}, 1000);

function close(text) {
  token = '';
  sessionStorage.removeItem('control');
  $('panel').hidden = true;
  $('gate').hidden = false;
  if ($('confirm').open) $('confirm').close('cancel');
  if (text) say(text);
}

async function call(method, url, body) {
  const res = await fetch('/api' + url, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) close(data.message);
  if (!res.ok) throw new Error(data.message || 'Could not do that.');
  return data;
}

/** Runs an action, says what happened and reloads the page's figures. */
async function act(method, url, body) {
  try {
    const data = await call(method, url, body);
    say(data.message);
    await load();
    return true;
  } catch (error) {
    say(error.message);
    return false;
  }
}

/** Asks before doing something; with needCode it also asks for a new code. Gives null if cancelled. */
function ask(text, needCode) {
  $('confirmText').textContent = text;
  $('confirmCodeBox').hidden = !needCode;
  $('confirmCode').required = needCode;
  $('confirmCode').value = '';
  const dialog = $('confirm');
  dialog.returnValue = 'cancel';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok' ? { code: $('confirmCode').value } : null), { once: true });
  });
}

// Everything from the database is added as text, never as HTML.
function el(tag, text, props = {}) {
  const node = Object.assign(document.createElement(tag), props);
  if (text) node.textContent = text;
  return node;
}

function item(title, lines, buttons = []) {
  const li = el('li');
  const info = el('div');
  info.append(el('strong', title), ...lines.map((line) => el('small', line)));
  const actions = el('div', '', { className: 'buttons' });
  actions.style.marginTop = '0';
  actions.append(...buttons);
  li.append(info, actions);
  return li;
}

const button = (text, className, onclick) => el('button', text, { type: 'button', className, onclick });
const when = (value) => new Date(value).toLocaleString('en-GB');
const list = (id, rows, empty) => $(id).replaceChildren(...(rows.length ? rows : [el('li', empty)]));

async function load() {
  state = await call('GET', '/overview');
  $('gate').hidden = true;
  $('panel').hidden = false;

  $("adminState").textContent = state.frozen ? "Frozen" : "Working";
  $("adminHelp").textContent = state.frozen ? "Nobody can use the admin." : "Freeze it if someone else may have got in.";
  $("adminState").closest(".card").classList.toggle("alert", state.frozen);
  $("freeze").textContent = state.frozen ? "Unfreeze admin" : "Freeze admin";
  $("freeze").className = state.frozen ? "big" : "big danger";
  $("siteState").textContent = state.maintenance ? "Closed" : "Open";
  $("siteHelp").textContent = state.maintenance ? "Visitors see a maintenance message." : "Close it to stop everyone using the site.";
  $("siteState").closest(".card").classList.toggle("alert", state.maintenance);
  $("maintenance").textContent = state.maintenance ? "Open the site" : "Close the site";
  $("maintenance").className = state.maintenance ? "big" : "big danger";

  list('users', state.users.map((user) => item(
    user.name + (user.role === 'admin' ? ' (admin)' : ''),
    [user.email, 'Joined ' + when(user.createdAt)],
    [
      button(user.role === 'admin' ? 'Remove admin' : 'Make admin', 'quiet', async () => {
        const admin = user.role !== 'admin';
        const answer = await ask(admin ? `Make ${user.email} an admin?` : `Remove admin rights from ${user.email}?`, admin);
        if (answer) act('PUT', `/users/${user._id}/role`, { role: admin ? 'admin' : 'user', code: answer.code });
      }),
      button('Delete', 'danger', async () => {
        const answer = await ask(`Delete ${user.email} and all of their data? This cannot be undone.`, true);
        if (answer) act('DELETE', `/users/${user._id}`, { code: answer.code });
      }),
    ]
  )), 'No accounts.');

  list('announcements', state.announcements.map((a) => item(a.title, [a.body, when(a.createdAt)], [
    button('Delete', 'quiet', async () => {
      if (await ask(`Delete "${a.title}"?`, false)) act('DELETE', `/announcements/${a._id}`);
    }),
  ])), 'Nothing announced yet.');

  list('actions', state.actions.map((a) => item(
    a.action,
    [a.detail, `${when(a.createdAt)} · ${a.actorEmail} · from ${a.ip}`].filter(Boolean)
  )), 'Nothing recorded yet.');
}

$('login').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    token = (await call('POST', '/login', { code: $('code').value })).token;
    sessionStorage.setItem('control', token);
    sessionStorage.setItem('controlUntil', Date.now() + 30 * 60 * 1000);
    $('code').value = '';
    $('message').hidden = true;
    await load();
  } catch (error) {
    say(error.message);
    $('code').select();
  }
});

$('freeze').addEventListener('click', async () => {
  const unfreeze = state.frozen;
  const answer = await ask(unfreeze ? 'Unfreeze the admin?' : 'Freeze the admin and sign everyone out?', unfreeze);
  if (answer) act('POST', unfreeze ? '/unfreeze' : '/freeze', { code: answer.code });
});

$('maintenance').addEventListener('click', async () => {
  const on = !state.maintenance;
  if (await ask(on ? 'Close the site to everyone?' : 'Open the site again?', false)) act('POST', '/maintenance', { on });
});

$('signout').addEventListener('click', async () => {
  if (await ask('Sign everyone out?', false)) act('POST', '/signout-all');
});

$('announce').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (await act('POST', '/announcements', { title: $('title').value, body: $('body').value })) event.target.reset();
});

$('logout').addEventListener('click', async () => {
  await call('POST', '/logout').catch(() => {});
  close();
});

if (token) load().catch(() => {});
