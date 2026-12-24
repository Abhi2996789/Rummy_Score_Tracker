'use strict';

// 1) Replace the placeholder values with your Firebase project's web app config.
const firebaseConfig = {
  apiKey: 'AIzaSyCHsmpXlnMkW0qY_EL5tEa__0olAMIkepU',
  authDomain: 'rummy-score-tracker-ba3ec.firebaseapp.com',
  databaseURL: 'https://rummy-score-tracker-ba3ec-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'rummy-score-tracker-ba3ec',
  appId: '1:1040506726432:web:092281450260fe71b9f445'
};

const $ = id => document.getElementById(id);
const hasConfig = Object.values(firebaseConfig).every(v => v && !v.includes('PASTE_'));
let auth, db, currentUser, currentCode, currentGame, isHost = false, gameRef, unsubscribe = null;

function notify(message, error = false) {
  $('notice').textContent = message;
  $('notice').classList.toggle('error', error);
}
function safeCode(value) { return String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); }
function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, b => chars[b % chars.length]).join('');
}
function escapeText(value) { return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function totals(game) {
  const sums = game.players.map((name, i) => ({name, i, score: (game.rounds || []).reduce((sum, row) => sum + Number(row[i] || 0), 0)}));
  return sums.sort((a,b) => a.score - b.score || a.i - b.i);
}
function tableHtml(players, rounds) {
  if (!rounds || !rounds.length) return '<p class="muted">No rounds recorded yet.</p>';
  let html = '<table><thead><tr><th>Round</th>' + players.map(p => `<th>${escapeText(p)}</th>`).join('') + '</tr></thead><tbody>';
  rounds.forEach((row, i) => { html += `<tr><td>${i + 1}</td>${row.map(v => `<td>${Number(v)}</td>`).join('')}</tr>`; });
  return html + '</tbody></table>';
}
function render() {
  if (!currentGame) return;
  $('homePanel').hidden = true;
  $('gamePanel').hidden = false;
  $('gameTitle').textContent = currentGame.name || 'Rummy game';
  $('displayCode').textContent = currentCode;
  $('rolePill').textContent = isHost ? 'Host · can edit' : 'Viewer · live';
  $('gameStatus').textContent = currentGame.active ? 'Game in progress' : 'No active game · completed history below';
  const players = currentGame.players || [];
  const rounds = currentGame.rounds || [];
  $('roundCount').textContent = `${rounds.length} round${rounds.length === 1 ? '' : 's'}`;
  const ranked = totals({players, rounds});
  $('leaderboard').innerHTML = ranked.map((p, i) => `<div class="scoreline ${i === 0 ? 'leader' : ''}"><span class="rank-name">${i === 0 ? '🏆 ' : `${i + 1}. `}${escapeText(p.name)}</span><strong class="rank-points">${p.score} pts</strong></div>`).join('');
  $('roundHistory').innerHTML = tableHtml(players, rounds);
  $('hostScoring').hidden = !isHost || !currentGame.active;
  $('viewerMessage').hidden = isHost || !currentGame.active;
  $('newGameButton').hidden = !isHost || !!currentGame.active;
  $('scoreInputs').innerHTML = players.map((p, i) => `<div><label for="score${i}">${escapeText(p)}</label><input id="score${i}" type="number" min="0" max="1000000" step="1" value="0" required inputmode="numeric"></div>`).join('');
  const history = currentGame.history || [];
  $('completedHistory').innerHTML = history.length ? history.slice().reverse().map((g, i) => {
    const date = g.finishedAt ? new Date(g.finishedAt).toLocaleString() : 'Date unavailable';
    const winners = (g.winners || []).map(escapeText).join(', ');
    return `<details class="history-item"><summary>Game ${history.length - i} · ${date}</summary><p>Winner${(g.winners || []).length === 1 ? '' : 's'}: ${winners || 'Not recorded'}</p><div class="table-wrap">${tableHtml(g.players || players, g.rounds || [])}</div></details>`;
  }).join('') : '';
  $('shareHint').textContent = isHost ? 'Share the link or code. Friends can watch scores update live.' : 'You are connected. Scores will refresh automatically when the host saves a round.';
}
function listenToGame(code, host) {
  if (unsubscribe) unsubscribe();
  currentCode = code; isHost = host; gameRef = db.ref(`games/${code}`);
  unsubscribe = gameRef.on('value', snapshot => {
    if (!snapshot.exists()) { notify('This game code was not found. Check the code and try again.', true); return; }
    currentGame = snapshot.val();
    render();
    notify('Connected · live scores are on.');
  }, error => notify(`Could not read this game: ${error.message}`, true));
  const url = new URL(location.href); url.searchParams.set('game', code); history.replaceState({}, '', url);
}
async function createGame(players) {
  const code = makeCode();
  const game = {name: 'Rummy game', hostUid: currentUser.uid, players, rounds: [], history: [], active: true, createdAt: Date.now()};
  await db.ref(`games/${code}`).set(game);
  listenToGame(code, true);
  notify(`Game created. Share code ${code} with your friends.`);
}
async function joinGame(code) {
  code = safeCode(code);
  if (code.length !== 8) throw new Error('Enter the complete 8-character game code.');
  const snap = await db.ref(`games/${code}`).once('value');
  if (!snap.exists()) throw new Error('Game not found. Check the code with the host.');
  listenToGame(code, snap.val().hostUid === currentUser.uid);
}

function buildNameInputs() {
  const count = Math.max(2, Math.min(12, Number($('playerCount').value) || 4));
  const old = [...$('playerNames').querySelectorAll('input')].map(x => x.value);
  $('playerNames').innerHTML = Array.from({length: count}, (_, i) => `<div><label for="player${i}">Player ${i + 1}</label><input id="player${i}" maxlength="32" placeholder="Player ${i + 1}" value="${escapeText(old[i] || '')}" required></div>`).join('');
}

$('playerCount').addEventListener('input', buildNameInputs);
$('createForm').addEventListener('submit', async e => {
  e.preventDefault();
  const players = [...$('playerNames').querySelectorAll('input')].map(x => x.value.trim());
  if (players.some(x => !x)) return notify('Enter a name for every player.', true);
  if (new Set(players.map(x => x.toLowerCase())).size !== players.length) return notify('Player names must be unique.', true);
  try { notify('Creating game…'); await createGame(players); } catch (err) { notify(err.message, true); }
});
$('joinForm').addEventListener('submit', async e => {
  e.preventDefault();
  try { notify('Joining game…'); await joinGame($('joinCode').value); } catch (err) { notify(err.message, true); }
});
$('scoreForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (!isHost || !currentGame?.active) return;
  const scores = currentGame.players.map((_, i) => Number($(`score${i}`).value));
  if (scores.some(v => !Number.isSafeInteger(v) || v < 0 || v > 1000000)) return notify('Enter valid non-negative whole-number scores.', true);
  try {
    await gameRef.child('rounds').transaction(rounds => { rounds = rounds || []; rounds.push(scores); return rounds; });
    notify('Round saved. Everyone in the game can see the updated totals.');
  } catch (err) { notify(err.message, true); }
});
$('finishButton').addEventListener('click', async () => {
  if (!isHost || !currentGame?.active || !(currentGame.rounds || []).length) return notify('Enter at least one round before finishing.', true);
  if (!confirm('Finish this game and move it to completed history?')) return;
  const ranked = totals(currentGame); const winners = ranked.filter(p => p.score === ranked[0].score).map(p => p.name);
  const archived = {players: currentGame.players, rounds: currentGame.rounds, winners, finishedAt: Date.now()};
  try {
    await gameRef.transaction(g => { if (!g || g.hostUid !== currentUser.uid || !g.active) return; g.history = g.history || []; g.history.push(archived); g.rounds = []; g.active = false; return g; });
    notify(`Game completed. Winner: ${winners.join(', ')}.`);
  } catch (err) { notify(err.message, true); }
});
$('newGameButton').addEventListener('click', async () => {
  if (!isHost || !currentGame) return;
  try {
    await gameRef.update({rounds: [], active: true, createdAt: Date.now()});
    notify('A new game has started in this room.');
  } catch (err) { notify(err.message, true); }
});
$('leaveButton').addEventListener('click', () => {
  if (unsubscribe) { gameRef.off('value', unsubscribe); unsubscribe = null; }
  currentGame = null; currentCode = null; isHost = false;
  const url = new URL(location.href); url.searchParams.delete('game'); history.replaceState({}, '', url);
  $('gamePanel').hidden = true; $('homePanel').hidden = false; loadSavedHistory(); notify('Scoreboard closed.');
});
$('shareButton').addEventListener('click', async () => {
  const url = new URL(location.href); url.searchParams.set('game', currentCode);
  const shareData = {title: 'Join my Rummy game', text: `Follow the live Rummy scores. Game code: ${currentCode}`, url: url.toString()};
  try {
    if (navigator.share) await navigator.share(shareData);
    else { await navigator.clipboard.writeText(`${shareData.text}\n${shareData.url}`); notify('Game link and code copied.'); }
  } catch (err) { if (err.name !== 'AbortError') notify('Could not share automatically. Copy the game code and URL manually.', true); }
});

// Global game list, loaded from Firebase for every signed-in visitor.
let historyRef = null, historyListener = null;
function loadSavedHistory() {
  const target = $('allHistory');
  if (!currentUser) return;
  if (historyListener) return;
  target.textContent = 'Loading all games…';
  historyRef = db.ref('games');
  historyListener = historyRef.on('value', snapshot => {
    const games = [];
    snapshot.forEach(roomSnap => {
      const room = roomSnap.val();
      if (!room) return;
      const code = roomSnap.key;
      (room.history || []).forEach((g, i) => games.push({ ...g, code, number: i + 1, completed: true, date: g.finishedAt || 0 }));
      if (room.active) games.push({ code, number: (room.history || []).length + 1, completed: false, date: room.createdAt || 0, players: room.players || [], rounds: room.rounds || [] });
    });
    games.sort((a, b) => b.date - a.date);
    target.innerHTML = games.length ? games.map(g => {
      const date = g.date ? new Date(g.date).toLocaleString() : 'Date unavailable';
      const players = g.players || [];
      const ranked = totals({players, rounds: g.rounds || []});
      const winners = (g.winners || []).join(', ');
      return `<article class="history-item"><h3>Game ${g.number} · ${escapeText(g.code)}</h3>
        <p class="muted">${g.completed ? 'Completed' : 'In progress'} · ${escapeText(date)}</p>
        ${g.completed ? `<p><strong>Winner:</strong> ${escapeText(winners || 'Not recorded')}</p>` : ''}
        <p>${ranked.map(p => `${escapeText(p.name)}: ${p.score} pts`).join(' · ')}</p>
        <details><summary>Round details</summary><div class="table-wrap">${tableHtml(players, g.rounds || [])}</div></details>
        <button class="secondary open-game" type="button" data-code="${escapeText(g.code)}">Open game room</button></article>`;
    }).join('') : 'No games created yet.';
  }, err => {
    historyListener = null;
    target.textContent = `Could not load all games: ${err.message}. Check Firebase read rules.`;
  });
}
$('allHistory').addEventListener('click', async e => {
  const button = e.target.closest('.open-game');
  if (!button) return;
  try { await joinGame(button.dataset.code); } catch (err) { notify(err.message, true); }
});

async function init() {
  buildNameInputs();
  if (!hasConfig) { $('configPanel').hidden = false; $('homePanel').hidden = true; notify('Firebase configuration is not filled in yet.', true); return; }
  try {
    firebase.initializeApp(firebaseConfig);
    auth = firebase.auth(); db = firebase.database();
    await auth.signInAnonymously();
    currentUser = auth.currentUser;
    $('homePanel').hidden = false;
    $('historyPanel').hidden = false;
    loadSavedHistory();
    const code = safeCode(new URLSearchParams(location.search).get('game'));
    if (code) { $('joinCode').value = code; await joinGame(code); }
  } catch (err) {
    $('homePanel').hidden = false;
    notify(`Firebase connection failed: ${err.message}. Check your config, Anonymous sign-in and database rules.`, true);
  }
}
init();
