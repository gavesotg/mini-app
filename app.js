/* ============================================================
   MelodyTube — app.js
   YouTube Data API v3 + IFrame Player API
   ============================================================ */

/* ⚠️  Замените ключ на свой — текущий виден всем посетителям страницы */
const API_KEY = 'AIzaSyAN63NcLfvsTFUnZ8n-5Oi7G2l01sBMrDw';

/* ---------------- ХРАНИЛИЩЕ ---------------- */
const LS = {
  profile:   'mt_profile_v1',
  saved:     'mt_saved_v1',
  playlists: 'mt_playlists_v1',
  queue:     'mt_queue_v1',
  queueIdx:  'mt_queue_idx_v1',
  volume:    'mt_volume_v1',
};

function load(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
  catch { return fallback; }
}
function save(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
}

/* ---------------- СОСТОЯНИЕ ---------------- */
let profile   = load(LS.profile,   { name: 'Слушатель', emoji: '🎧', color: '#1db954' });
let saved     = load(LS.saved,     []);
let playlists = load(LS.playlists, []);
let queue     = load(LS.queue,     []);
let queueIdx  = load(LS.queueIdx,  -1);
let volume    = load(LS.volume,    70);

let view            = 'search';   // search | saved | playlists | playlist
let activePlaylistId = null;
let currentList     = [];         // список, отрисованный сейчас (для кликов по строкам)
let searchState     = { loading: false, error: null, results: [], query: '' };
let isPlaying       = false;

/* ---------------- DOM ---------------- */
const $ = s => document.querySelector(s);

const content       = $('#content');
const searchInput   = $('#searchInput');
const searchBtn     = $('#searchBtn');
const queueToggle   = $('#queueToggle');
const queuePanel    = $('#queuePanel');
const queueClose    = $('#queueClose');
const queueListEl   = $('#queueList');
const miniPlaylists = $('#miniPlaylists');

const npThumb  = $('#npThumb');
const npTitle  = $('#npTitle');
const npArtist = $('#npArtist');
const likeBtn  = $('#likeBtn');
const playBtn  = $('#playBtn');
const prevBtn  = $('#prevBtn');
const nextBtn  = $('#nextBtn');
const seek     = $('#seek');
const curTime  = $('#curTime');
const durTime  = $('#durTime');
const volumeEl = $('#volume');

const profileBtn   = $('#profileBtn');
const profileAvatar= $('#profileAvatar');
const profileName  = $('#profileName');
const profileModal = $('#profileModal');
const pfName       = $('#pfName');
const emojiGrid    = $('#emojiGrid');
const colorGrid    = $('#colorGrid');
const pfCancel     = $('#pfCancel');
const pfSave       = $('#pfSave');

/* ---------------- УТИЛИТЫ ---------------- */
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function decodeEntities(s) {
  const t = document.createElement('textarea');
  t.innerHTML = s;
  return t.value;
}

function fmt(s) {
  s = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

function parseDuration(iso) {
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso || '');
  if (!m) return 0;
  return (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
}

const curTrack = () => queue[queueIdx] || null;

function isSaved(videoId) {
  return saved.some(t => t.videoId === videoId);
}

/* ---------------- YOUTUBE IFRAME API ---------------- */
let player = null;
let playerReady = false;
let ytResolve;
const ytReady = new Promise(r => (ytResolve = r));

window.onYouTubeIframeAPIReady = function () {
  player = new YT.Player('ytplayer', {
    height: '135',
    width: '240',
    playerVars: {
      autoplay: 0,
      controls: 0,
      disablekb: 1,
      modestbranding: 1,
      rel: 0,
      playsinline: 1,
    },
    events: {
      onReady: () => {
        playerReady = true;
        player.setVolume(volume);
        ytResolve();
      },
      onStateChange: onPlayerStateChange,
    },
  });
};

function onPlayerStateChange(e) {
  if (e.data === YT.PlayerState.PLAYING) {
    isPlaying = true;
    playBtn.textContent = '⏸';
    renderContent();
  } else if (e.data === YT.PlayerState.PAUSED) {
    isPlaying = false;
    playBtn.textContent = '▶';
    renderContent();
  } else if (e.data === YT.PlayerState.ENDED) {
    isPlaying = false;
    playBtn.textContent = '▶';
    nextTrack();
  }
}

/* ---------------- ПОИСК ---------------- */
async function searchMusic(query) {
  if (!query.trim()) return;

  searchState = { loading: true, error: null, results: [], query };
  view = 'search';
  renderContent();

  try {
    const searchUrl =
      'https://www.googleapis.com/youtube/v3/search' +
      `?part=snippet&type=video&videoCategoryId=10&maxResults=25` +
      `&q=${encodeURIComponent(query)}&key=${API_KEY}`;

    const res = await fetch(searchUrl);
    if (!res.ok) {
      let msg = `Ошибка ${res.status}`;
      try { const j = await res.json(); msg = j.error?.message || msg; } catch {}
      throw new Error(msg);
    }
    const data = await res.json();
    const items = data.items || [];

    if (!items.length) {
      searchState = { loading: false, error: null, results: [], query };
      renderContent();
      return;
    }

    const ids = items.map(i => i.id.videoId).filter(Boolean).join(',');

    // Длительности одним запросом
    const durMap = {};
    try {
      const durUrl =
        'https://www.googleapis.com/youtube/v3/videos' +
        `?part=contentDetails&id=${ids}&key=${API_KEY}`;
      const durRes = await fetch(durUrl);
      if (durRes.ok) {
        const durData = await durRes.json();
        (durData.items || []).forEach(it => {
          durMap[it.id] = parseDuration(it.contentDetails?.duration);
        });
      }
    } catch { /* длительности не критичны */ }

    const results = items.map(it => ({
      videoId: it.id.videoId,
      title:   decodeEntities(it.snippet.title),
      artist:  decodeEntities(it.snippet.channelTitle),
      thumb:   it.snippet.thumbnails?.medium?.url
               || it.snippet.thumbnails?.default?.url || '',
      duration: durMap[it.id.videoId] || 0,
    }));

    searchState = { loading: false, error: null, results, query };
    renderContent();
  } catch (err) {
    searchState = {
      loading: false,
      error: err.message || 'Не удалось выполнить поиск',
      results: [],
      query,
    };
    renderContent();
  }
}

/* ---------------- ВОСПРОИЗВЕДЕНИЕ ---------------- */
function setQueueAndPlay(list, idx) {
  queue = list.map(t => ({ ...t }));
  queueIdx = idx;
  saveQueue();
  playCurrent();
  renderQueue();
}

function playCurrent() {
  const t = curTrack();
  if (!t) return;

  updateNowPlaying();
  renderContent();
  renderQueue();

  ytReady.then(() => {
    if (!playerReady) return;
    player.loadVideoById(t.videoId);
  });
}

function playFromCurrentList(idx) {
  if (idx < 0 || idx >= currentList.length) return;
  setQueueAndPlay(currentList, idx);
}

function togglePlay() {
  if (!playerReady) return;
  if (!queue.length) return;
  if (queueIdx < 0) { setQueueAndPlay(queue, 0); return; }

  if (isPlaying) player.pauseVideo();
  else player.playVideo();
}

function nextTrack() {
  if (queueIdx < queue.length - 1) {
    queueIdx++;
    saveQueue();
    playCurrent();
  }
}

function prevTrack() {
  if (queueIdx > 0) {
    queueIdx--;
    saveQueue();
    playCurrent();
  } else if (playerReady) {
    player.seekTo(0, true);
  }
}

function saveQueue() {
  save(LS.queue, queue);
  save(LS.queueIdx, queueIdx);
}

/* ---------------- ОЧЕРЕДЬ ---------------- */
function addToQueue(track) {
  queue.push({ ...track });
  if (queueIdx < 0) queueIdx = 0;
  saveQueue();
  renderQueue();
  updateNowPlaying();
}

function removeFromQueue(index) {
  queue.splice(index, 1);
  if (queueIdx >= queue.length) queueIdx = queue.length - 1;
  if (queueIdx < 0 && queue.length) queueIdx = 0;
  saveQueue();
  renderQueue();
  updateNowPlaying();
  renderContent();
}

/* ---------------- СОХРАНЁННЫЕ ---------------- */
function toggleSaved(track) {
  if (isSaved(track.videoId)) {
    saved = saved.filter(t => t.videoId !== track.videoId);
  } else {
    saved = [{ ...track }, ...saved];
  }
  save(LS.saved, saved);
  updateNowPlaying();
  renderContent();
  renderQueue();
}

/* ---------------- ПЛЕЙЛИСТЫ ---------------- */
function createPlaylist(name) {
  const pl = { id: uid(), name: name.trim(), tracks: [] };
  playlists.push(pl);
  save(LS.playlists, playlists);
  renderMiniPlaylists();
  renderContent();
  return pl;
}

function removePlaylist(id) {
  playlists = playlists.filter(p => p.id !== id);
  save(LS.playlists, playlists);
  if (activePlaylistId === id) { view = 'playlists'; activePlaylistId = null; }
  renderMiniPlaylists();
  renderContent();
}

function removeFromPlaylist(track) {
  const pl = playlists.find(p => p.id === activePlaylistId);
  if (!pl) return;
  pl.tracks = pl.tracks.filter(t => t.videoId !== track.videoId);
  save(LS.playlists, playlists);
  renderContent();
  renderMiniPlaylists();
}

/* ---------------- ДИАЛОГ ВВОДА ТЕКСТА ---------------- */
function askText(title, placeholder = '', value = '') {
  return new Promise(resolve => {
    const back = document.createElement('div');
    back.className = 'modal-backdrop open';
    back.innerHTML = `
      <div class="modal small">
        <h3>${escapeHtml(title)}</h3>
        <label class="field">
          <span>Название</span>
          <input class="ask-input" type="text" maxlength="40"
                 placeholder="${escapeHtml(placeholder)}" value="${escapeHtml(value)}">
        </label>
        <div class="modal-actions">
          <button class="btn ghost" data-cancel>Отмена</button>
          <button class="btn primary" data-ok>Готово</button>
        </div>
      </div>`;
    document.body.appendChild(back);

    const input = back.querySelector('.ask-input');
    input.focus();
    input.select();

    const done = v => { back.remove(); resolve(v); };
    back.querySelector('[data-ok]').onclick = () => done(input.value.trim() || null);
    back.querySelector('[data-cancel]').onclick = () => done(null);
    back.addEventListener('click', e => { if (e.target === back) done(null); });
    input.addEventListener('keydown', e => {
      if (e.key === 'Enter') done(input.value.trim() || null);
      if (e.key === 'Escape') done(null);
    });
  });
}

/* ---------------- ПОПАП «В ПЛЕЙЛИСТ» ---------------- */
let openMenuEl = null;
function closeMenus() {
  if (openMenuEl) { openMenuEl.remove(); openMenuEl = null; }
}

function openPlaylistMenu(anchor, track) {
  closeMenus();

  const menu = document.createElement('div');
  menu.className = 'popup-menu';

  let html = '<div class="popup-title">Добавить в плейлист</div>';
  if (!playlists.length) {
    html += '<div class="popup-empty">Пока нет плейлистов</div>';
  }
  playlists.forEach(p => {
    const has = p.tracks.some(t => t.videoId === track.videoId);
    html += `<button class="popup-item" data-pid="${p.id}">
               ${has ? '✓' : '📁'} ${escapeHtml(p.name)}
             </button>`;
  });
  html += '<button class="popup-item new" data-new="1">＋ Новый плейлист…</button>';
  menu.innerHTML = html;

  document.body.appendChild(menu);

  const r = anchor.getBoundingClientRect();
  const mw = 230;
  let left = Math.min(r.left, window.innerWidth - mw - 12);
  let top = r.bottom + 6;

  const mh = menu.offsetHeight;
  if (top + mh > window.innerHeight - 12) top = r.top - mh - 6;

  menu.style.left = Math.max(8, left) + 'px';
  menu.style.top  = Math.max(8, top) + 'px';

  openMenuEl = menu;

  menu.addEventListener('click', async e => {
    const item = e.target.closest('.popup-item');
    if (!item) return;

    if (item.dataset.new) {
      closeMenus();
      const name = await askText('Новый плейлист', 'Например: Для тренировки');
      if (!name) return;
      const pl = createPlaylist(name);
      pl.tracks.push({ ...track });
      save(LS.playlists, playlists);
      renderContent();
      renderMiniPlaylists();
      return;
    }

    const pl = playlists.find(p => p.id === item.dataset.pid);
    if (pl && !pl.tracks.some(t => t.videoId === track.videoId)) {
      pl.tracks.push({ ...track });
      save(LS.playlists, playlists);
      renderContent();
      renderMiniPlaylists();
    }
    closeMenus();
  });
}

/* ---------------- ПРОФИЛЬ ---------------- */
const EMOJIS = ['🎧','🎵','🎸','🎹','🎤','🎷','🥁','🎺','🦄','🐱','🐼','🦊','🌙','⭐','🔥','💜','🍀','🌈'];
const COLORS = ['#1db954','#e91e63','#2196f3','#ff9800','#9c27b0','#00bcd4','#f44336','#8bc34a','#ffc107','#607d8b'];

let selectedEmoji = profile.emoji;
let selectedColor = profile.color;

function renderEmojiGrid() {
  emojiGrid.innerHTML = EMOJIS.map(e =>
    `<button class="${e === selectedEmoji ? 'active' : ''}" data-emoji="${e}">${e}</button>`
  ).join('');
}

function renderColorGrid() {
  colorGrid.innerHTML = COLORS.map(c =>
    `<button class="${c === selectedColor ? 'active' : ''}" data-color="${c}" style="background:${c}"></button>`
  ).join('');
}

function applyProfile() {
  profileName.textContent = profile.name || 'Слушатель';
  profileAvatar.textContent = profile.emoji || '🎧';
  profileAvatar.style.background = profile.color || '#1db954';
  profileAvatar.style.color = '#fff';
}

profileBtn.addEventListener('click', () => {
  pfName.value = profile.name;
  selectedEmoji = profile.emoji;
  selectedColor = profile.color;
  renderEmojiGrid();
  renderColorGrid();
  profileModal.classList.add('open');
});

emojiGrid.addEventListener('click', e => {
  const b = e.target.closest('[data-emoji]');
  if (!b) return;
  selectedEmoji = b.dataset.emoji;
  renderEmojiGrid();
});

colorGrid.addEventListener('click', e => {
  const b = e.target.closest('[data-color]');
  if (!b) return;
  selectedColor = b.dataset.color;
  renderColorGrid();
});

pfCancel.addEventListener('click', () => profileModal.classList.remove('open'));
profileModal.addEventListener('click', e => {
  if (e.target === profileModal) profileModal.classList.remove('open');
});

pfSave.addEventListener('click', () => {
  profile = {
    name:  pfName.value.trim() || 'Слушатель',
    emoji: selectedEmoji,
    color: selectedColor,
  };
  save(LS.profile, profile);
  applyProfile();
  profileModal.classList.remove('open');
});

/* ---------------- ОТРИСОВКА: ТРЕК ---------------- */
function trackRow(t, i, opts = {}) {
  const cur = curTrack();
  const isCur = cur && cur.videoId === t.videoId;
  const liked = isSaved(t.videoId);

  const actions = opts.removeAction
    ? `<button class="icon-btn" data-action="${opts.removeAction}" title="Удалить">✕</button>`
    : `<button class="icon-btn" data-action="queue" title="В очередь">＋</button>
       <button class="icon-btn ${liked ? 'liked' : ''}" data-action="like" title="Сохранить">${liked ? '♥' : '♡'}</button>
       <button class="icon-btn" data-action="menu" title="В плейлист">⋯</button>`;

  return `
    <div class="track ${isCur ? 'playing' : ''}" data-index="${i}" data-vid="${t.videoId}">
      <div class="track-idx">${isCur && isPlaying ? '<span class="eq">▮▮▮</span>' : '▶'}</div>
      <img class="track-thumb" src="${t.thumb}" alt="" loading="lazy">
      <div class="track-info">
        <div class="track-title">${escapeHtml(t.title)}</div>
        <div class="track-artist">${escapeHtml(t.artist)}</div>
      </div>
      <div class="track-dur">${t.duration ? fmt(t.duration) : '—'}</div>
      <div class="track-actions">${actions}</div>
    </div>`;
}

function trackListHtml(list, opts) {
  return `<div class="track-list">${list.map((t, i) => trackRow(t, i, opts)).join('')}</div>`;
}

/* ---------------- ОТРИСОВКА: КОНТЕНТ ---------------- */
function renderContent() {
  if (view === 'search')      renderSearchView();
  else if (view === 'saved')  renderSavedView();
  else if (view === 'playlists') renderPlaylistsView();
  else if (view === 'playlist')  renderPlaylistDetail();
}

function renderSearchView() {
  const s = searchState;

  if (s.loading) {
    currentList = [];
    content.innerHTML = `<div class="loader"><div class="spinner"></div></div>`;
    return;
  }

  if (s.error) {
    currentList = [];
    content.innerHTML = `
      <div class="section-head"><h2>Поиск</h2></div>
      <div class="error-box">
        <strong>Не удалось загрузить результаты.</strong><br>
        ${escapeHtml(s.error)}<br><br>
        Проверьте, что ключ YouTube Data API v3 активен и у него не исчерпана квота.
      </div>`;
    return;
  }

  if (!s.results.length) {
    currentList = [];
    content.innerHTML = `
      <div class="hint">
        <h2>Что послушаем сегодня?</h2>
        <p>Введите название трека, исполнителя или жанр в строку поиска — и MelodyTube найдёт это на YouTube.
           Понравившиеся треки можно сохранять и собирать в плейлисты.</p>
        <div class="chips">
          <button class="chip" data-chip="lofi hip hop">Lo-Fi</button>
          <button class="chip" data-chip="rock hits">Рок-хиты</button>
          <button class="chip" data-chip="pop 2024">Поп 2024</button>
          <button class="chip" data-chip="jazz relaxing">Jazz</button>
          <button class="chip" data-chip="electronic dance">Electronic</button>
          <button class="chip" data-chip="classical piano">Классика</button>
        </div>
      </div>`;
    return;
  }

  currentList = s.results;

  content.innerHTML = `
    <div class="section-head">
      <div>
        <h2>Результаты поиска</h2>
        <div class="sub">«${escapeHtml(s.query)}» — найдено ${s.results.length}</div>
      </div>
      <div class="head-actions">
        <button class="btn primary" data-action-global="play-all">▶ Играть всё</button>
      </div>
    </div>
    ${trackListHtml(s.results)}`;
}

function renderSavedView() {
  currentList = saved;

  if (!saved.length) {
    content.innerHTML = `
      <div class="section-head"><h2>Сохранённые треки</h2></div>
      <div class="empty">
        <div class="big">❤️</div>
        <h3>Пока пусто</h3>
        <p>Нажмите ♡ рядом с треком в поиске,<br>чтобы сохранить его сюда.</p>
      </div>`;
    return;
  }

  content.innerHTML = `
    <div class="section-head">
      <div>
        <h2>Сохранённые треки</h2>
        <div class="sub">${saved.length} ${plural(saved.length, 'трек', 'трека', 'треков')}</div>
      </div>
      <div class="head-actions">
        <button class="btn primary" data-action-global="play-all">▶ Играть всё</button>
      </div>
    </div>
    ${trackListHtml(saved)}`;
}

function renderPlaylistsView() {
  currentList = [];

  const cards = playlists.map(p => `
    <div class="pl-card" data-pid="${p.id}">
      <button class="pl-del" data-action="del-pl" data-pid="${p.id}" title="Удалить плейлист">✕</button>
      <div class="pl-cover">📁</div>
      <div class="pl-name">${escapeHtml(p.name)}</div>
      <div class="pl-count">${p.tracks.length} ${plural(p.tracks.length, 'трек', 'трека', 'треков')}</div>
    </div>`).join('');

  content.innerHTML = `
    <div class="section-head">
      <div>
        <h2>Плейлисты</h2>
        <div class="sub">${playlists.length ? 'Ваши подборки' : 'Создайте свою первую подборку'}</div>
      </div>
    </div>
    <div class="pl-grid">
      <div class="pl-card new" data-action="new-pl">
        <div class="plus">＋</div>
        <div>Новый плейлист</div>
      </div>
      ${cards}
    </div>`;
}

function renderPlaylistDetail() {
  const pl = playlists.find(p => p.id === activePlaylistId);
  if (!pl) { view = 'playlists'; renderContent(); return; }

  currentList = pl.tracks;

  content.innerHTML = `
    <div class="section-head">
      <div>
        <div class="sub" style="margin-bottom:4px">
          <button class="chip" data-action-global="back" style="padding:5px 12px">← Назад</button>
        </div>
        <h2>${escapeHtml(pl.name)}</h2>
        <div class="sub">${pl.tracks.length} ${plural(pl.tracks.length, 'трек', 'трека', 'треков')}</div>
      </div>
      <div class="head-actions">
        ${pl.tracks.length ? '<button class="btn primary" data-action-global="play-all">▶ Играть всё</button>' : ''}
        <button class="btn ghost" data-action-global="rename-pl">Переименовать</button>
        <button class="btn danger" data-action-global="delete-pl">Удалить</button>
      </div>
    </div>
    ${pl.tracks.length
      ? trackListHtml(pl.tracks, { removeAction: 'remove-pl' })
      : `<div class="empty">
           <div class="big">📁</div>
           <h3>Плейлист пуст</h3>
           <p>Добавляйте треки через кнопку «⋯» в результатах поиска<br>или в разделе «Сохранённые».</p>
         </div>`}`;
}

/* ---------------- ОТРИСОВКА: САЙДБАР ---------------- */
function renderMiniPlaylists() {
  if (!playlists.length) {
    miniPlaylists.innerHTML = `<div class="mini-title">Плейлисты</div>
      <div class="mini-item" style="cursor:default;opacity:.5">Нет плейлистов</div>`;
    return;
  }
  miniPlaylists.innerHTML =
    `<div class="mini-title">Плейлисты</div>` +
    playlists.slice(0, 12).map(p => `
      <button class="mini-item" data-mini-pid="${p.id}">
        <span class="ico">📁</span>
        <span style="overflow:hidden;text-overflow:ellipsis">${escapeHtml(p.name)}</span>
      </button>`).join('');
}

/* ---------------- ОТРИСОВКА: ОЧЕРЕДЬ ---------------- */
function renderQueue() {
  if (!queue.length) {
    queueListEl.innerHTML = `<div class="queue-empty">
      Очередь пуста.<br>Запустите любой трек, чтобы начать.
    </div>`;
    return;
  }

  queueListEl.innerHTML = queue.map((t, i) => {
    const isCur = i === queueIdx;
    return `
      <div class="track ${isCur ? 'playing' : ''}" data-qidx="${i}">
        <img class="track-thumb" src="${t.thumb}" alt="" loading="lazy">
        <div class="track-info">
          <div class="track-title">${escapeHtml(t.title)}</div>
          <div class="track-artist">${escapeHtml(t.artist)}</div>
        </div>
        <div class="track-actions">
          <button class="icon-btn" data-qremove="${i}" title="Убрать">✕</button>
        </div>
      </div>`;
  }).join('');
}

/* ---------------- ОТРИСОВКА: СЕЙЧАС ИГРАЕТ ---------------- */
function updateNowPlaying() {
  const t = curTrack();

  if (!t) {
    npTitle.textContent  = 'Ничего не играет';
    npArtist.textContent = 'Выберите трек';
    npThumb.style.backgroundImage = '';
    likeBtn.textContent = '♡';
    likeBtn.classList.remove('liked');
    return;
  }

  npTitle.textContent  = t.title;
  npArtist.textContent = t.artist;
  npThumb.style.backgroundImage = `url("${t.thumb}")`;

  const liked = isSaved(t.videoId);
  likeBtn.textContent = liked ? '♥' : '♡';
  likeBtn.classList.toggle('liked', liked);
}

/* ---------------- ПРОГРЕСС ---------------- */
function setRangeFill(el, pct) {
  el.style.setProperty('--p', pct + '%');
}

setInterval(() => {
  if (!playerReady || typeof player.getCurrentTime !== 'function') return;

  const d = player.getDuration() || 0;
  const c = player.getCurrentTime() || 0;

  if (d > 0) {
    const pct = c / d * 100;
    seek.value = Math.round(pct * 10);
    setRangeFill(seek, pct);
    curTime.textContent = fmt(c);
    durTime.textContent = fmt(d);
  }
}, 400);

/* ---------------- СОБЫТИЯ ПЛЕЕРА ---------------- */
playBtn.addEventListener('click', togglePlay);
prevBtn.addEventListener('click', prevTrack);
nextBtn.addEventListener('click', nextTrack);

seek.addEventListener('input', () => {
  if (!playerReady || typeof player.getDuration !== 'function') return;
  const d = player.getDuration() || 0;
  const pct = seek.value / 1000;
  setRangeFill(seek, pct * 100);
  curTime.textContent = fmt(pct * d);
  if (d) player.seekTo(pct * d, true);
});

volumeEl.addEventListener('input', () => {
  volume = +volumeEl.value;
  setRangeFill(volumeEl, volume);
  save(LS.volume, volume);
  if (playerReady) player.setVolume(volume);
});

likeBtn.addEventListener('click', () => {
  const t = curTrack();
  if (t) toggleSaved(t);
});

/* ---------------- СОБЫТИЯ ПОИСКА ---------------- */
searchBtn.addEventListener('click', () => searchMusic(searchInput.value));
searchInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') searchMusic(searchInput.value);
});

/* ---------------- НАВИГАЦИЯ ---------------- */
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    view = btn.dataset.view;
    activePlaylistId = null;
    closeMenus();
    renderContent();
  });
});

queueToggle.addEventListener('click', () => {
  queuePanel.classList.toggle('open');
  renderQueue();
});
queueClose.addEventListener('click', () => queuePanel.classList.remove('open'));

/* ---------------- КЛИКИ ПО КОНТЕНТУ ---------------- */
content.addEventListener('click', e => {
  /* Глобальные кнопки шапки */
  const globalBtn = e.target.closest('[data-action-global]');
  if (globalBtn) {
    const a = globalBtn.dataset.actionGlobal;

    if (a === 'play-all' && currentList.length) {
      setQueueAndPlay(currentList, 0);
      return;
    }
    if (a === 'back') {
      view = 'playlists';
      activePlaylistId = null;
      renderContent();
      return;
    }
    if (a === 'new-pl') {
      askText('Новый плейлист', 'Например: Для тренировки').then(name => {
        if (name) createPlaylist(name);
      });
      return;
    }
    if (a === 'rename-pl') {
      const pl = playlists.find(p => p.id === activePlaylistId);
      if (!pl) return;
      askText('Переименовать плейлист', '', pl.name).then(name => {
        if (!name) return;
        pl.name = name;
        save(LS.playlists, playlists);
        renderContent();
        renderMiniPlaylists();
      });
      return;
    }
    if (a === 'delete-pl') {
      const pl = playlists.find(p => p.id === activePlaylistId);
      if (!pl) return;
      if (confirm(`Удалить плейлист «${pl.name}»?`)) removePlaylist(pl.id);
      return;
    }
    return;
  }

  /* Кнопка «новый плейлист» — карточка */
  const newCard = e.target.closest('.pl-card.new');
  if (newCard) {
    askText('Новый плейлист', 'Например: Для тренировки').then(name => {
      if (name) createPlaylist(name);
    });
    return;
  }

  /* Удаление плейлиста с карточки */
  const delPl = e.target.closest('[data-action="del-pl"]');
  if (delPl) {
    e.stopPropagation();
    const pl = playlists.find(p => p.id === delPl.dataset.pid);
    if (pl && confirm(`Удалить плейлист «${pl.name}»?`)) removePlaylist(pl.id);
    return;
  }

  /* Открытие карточки плейлиста */
  const card = e.target.closest('.pl-card[data-pid]');
  if (card) {
    view = 'playlist';
    activePlaylistId = card.dataset.pid;
    renderContent();
    return;
  }

  /* Чипы быстрого поиска */
  const chip = e.target.closest('[data-chip]');
  if (chip) {
    searchInput.value = chip.dataset.chip;
    searchMusic(chip.dataset.chip);
    return;
  }

  /* Строка трека */
  const row = e.target.closest('.track');
  if (!row) return;

  const actionBtn = e.target.closest('[data-action]');
  const idx = +row.dataset.index;
  const track = currentList[idx];

  if (actionBtn) {
    e.stopPropagation();
    if (!track) return;

    const a = actionBtn.dataset.action;
    if (a === 'like') toggleSaved(track);
    if (a === 'queue') addToQueue(track);
    if (a === 'menu') openPlaylistMenu(actionBtn, track);
    if (a === 'remove-pl') removeFromPlaylist(track);
    return;
  }

  playFromCurrentList(idx);
});

/* ---------------- КЛИКИ ПО ОЧЕРЕДИ ---------------- */
queueListEl.addEventListener('click', e => {
  const rm = e.target.closest('[data-qremove]');
  if (rm) {
    e.stopPropagation();
    removeFromQueue(+rm.dataset.qremove);
    return;
  }

  const row = e.target.closest('[data-qidx]');
  if (!row) return;
  const idx = +row.dataset.qidx;
  if (idx === queueIdx) { togglePlay(); return; }
  queueIdx = idx;
  saveQueue();
  playCurrent();
});

/* ---------------- КЛИКИ ПО МИНИ-ПЛЕЙЛИСТАМ ---------------- */
miniPlaylists.addEventListener('click', e => {
  const btn = e.target.closest('[data-mini-pid]');
  if (!btn) return;
  view = 'playlist';
  activePlaylistId = btn.dataset.miniPid;
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  renderContent();
});

/* ---------------- ЗАКРЫТИЕ ПОПАПОВ ---------------- */
document.addEventListener('click', e => {
  if (!openMenuEl) return;
  if (e.target.closest('.popup-menu')) return;
  if (e.target.closest('[data-action="menu"]')) return;
  closeMenus();
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    closeMenus();
    profileModal.classList.remove('open');
    queuePanel.classList.remove('open');
  }
  if (e.key === ' ' && !/input|textarea/i.test(document.activeElement.tagName)) {
    e.preventDefault();
    togglePlay();
  }
});

/* ---------------- УТИЛИТА: СКЛОНЕНИЕ ---------------- */
function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
  return many;
}

/* ---------------- ИНИЦИАЛИЗАЦИЯ ---------------- */
function init() {
  applyProfile();
  renderMiniPlaylists();
  renderContent();
  renderQueue();
  updateNowPlaying();

  volumeEl.value = volume;
  setRangeFill(volumeEl, volume);
  setRangeFill(seek, 0);

  searchInput.focus();
}

init();/* ========= Telegram WebApp ========= */
const tg = window.Telegram?.WebApp;
if (tg) {
  tg.ready();
  tg.expand();
  try {
    tg.setHeaderColor('#0f0f0f');
    tg.setBackgroundColor('#0f0f0f');
  } catch (e) {}
}

/* ========= API key ========= */
let API_KEY =
  window.MUSIC_CONFIG?.YOUTUBE_API_KEY ||
  localStorage.getItem('yt_api_key') ||
  '';

/* ========= Состояние ========= */
let player = null;
let playerReady = false;
let queue = [];
let currentIndex = -1;
let isPlaying = false;

/* ========= DOM ========= */
const $ = (id) => document.getElementById(id);
const searchInput = $('searchInput');
const searchBtn = $('searchBtn');
const resultsEl = $('results');
const nowPlaying = $('nowPlaying');
const playBtn = $('playBtn');
const prevBtn = $('prevBtn');
const nextBtn = $('nextBtn');
const progress = $('progress');
const currentTimeEl = $('currentTime');
const durationEl = $('duration');
const playerControls = $('playerControls');

/* ========= YouTube IFrame API ========= */
function loadYouTubeAPI() {
  if (window.YT && window.YT.Player) {
    window.onYouTubeIframeAPIReady();
    return;
  }
  const tag = document.createElement('script');
  tag.src = 'https://www.youtube.com/iframe_api';
  document.head.appendChild(tag);
}

window.onYouTubeIframeAPIReady = function () {
  player = new YT.Player('ytPlayer', {
    height: '1',
    width: '1',
    playerVars: {
      autoplay: 0,
      controls: 0,
      disablekb: 1,
      fs: 0,
      modestbranding: 1,
      playsinline: 1,
      origin: window.location.origin,
    },
    events: {
      onReady: () => { playerReady = true; },
      onStateChange: onPlayerStateChange,
      onError: (e) => console.error('YT error', e.data),
    },
  });
};

function onPlayerStateChange(event) {
  if (event.data === YT.PlayerState.PLAYING) {
    isPlaying = true;
    playBtn.textContent = '⏸️';
    updateProgressLoop();
  } else if (event.data === YT.PlayerState.PAUSED) {
    isPlaying = false;
    playBtn.textContent = '▶️';
  } else if (event.data === YT.PlayerState.ENDED) {
    playNext();
  }
}

/* ========= Поиск ========= */
async function search(query) {
  if (!API_KEY) return promptForApiKey();
  if (!query.trim()) return;

  resultsEl.innerHTML = '<div class="loading">Поиск...</div>';

  try {
    const url =
      'https://www.googleapis.com/youtube/v3/search' +
      `?part=snippet&maxResults=25&type=video&q=${encodeURIComponent(query)}` +
      `&key=${encodeURIComponent(API_KEY)}`;
    const res = await fetch(url);
    const data = await res.json();

    if (data.error) {
      resultsEl.innerHTML = `<div class="error">Ошибка API: ${escapeHtml(data.error.message)}</div>`;
      return;
    }
    renderResults(data.items || []);
  } catch (e) {
    resultsEl.innerHTML = `<div class="error">Ошибка сети: ${escapeHtml(e.message)}</div>`;
  }
}

function renderResults(items) {
  resultsEl.innerHTML = '';
  if (!items.length) {
    resultsEl.innerHTML = '<div class="empty">Ничего не найдено</div>';
    return;
  }

  items.forEach((item, idx) => {
    const v = item.id.videoId;
    if (!v) return;
    const s = item.snippet;
    const thumb = s.thumbnails.medium?.url || s.thumbnails.default?.url;

    const el = document.createElement('div');
    el.className = 'result-item';
    el.innerHTML = `
      <img src="${thumb}" alt="" loading="lazy">
      <div class="info">
        <div class="title">${escapeHtml(s.title)}</div>
        <div class="channel">${escapeHtml(s.channelTitle)}</div>
      </div>`;
    el.onclick = () => {
      queue = items
        .filter((it) => it.id.videoId)
        .map((it) => ({
          videoId: it.id.videoId,
          title: it.snippet.title,
          channel: it.snippet.channelTitle,
        }));
      currentIndex = idx;
      playCurrent();
    };
    resultsEl.appendChild(el);
  });
}

/* ========= Управление воспроизведением ========= */
function playCurrent() {
  if (currentIndex < 0 || currentIndex >= queue.length) return;
  if (!playerReady) return setTimeout(playCurrent, 300);

  const track = queue[currentIndex];
  player.loadVideoById(track.videoId);
  nowPlaying.textContent = `${track.title} — ${track.channel}`;
  playerControls.classList.add('active');
  updateProgressLoop();
}

function playNext() {
  if (currentIndex < queue.length - 1) {
    currentIndex++;
    playCurrent();
  }
}

function playPrev() {
  if (currentIndex > 0) {
    currentIndex--;
    playCurrent();
  }
}

function togglePlay() {
  if (!playerReady) return;
  isPlaying ? player.pauseVideo() : player.playVideo();
}

/* ========= Прогресс ========= */
let progressInterval = null;
function updateProgressLoop() {
  if (progressInterval) clearInterval(progressInterval);
  progressInterval = setInterval(() => {
    if (!playerReady || !player) return;
    const cur = player.getCurrentTime() || 0;
    const dur = player.getDuration() || 0;
    if (dur > 0) {
      progress.value = (cur / dur) * 100;
      currentTimeEl.textContent = fmtTime(cur);
      durationEl.textContent = fmtTime(dur);
    }
  }, 500);
}

function fmtTime(sec) {
  sec = Math.floor(sec);
  return `${Math.floor(sec / 60)}:${(sec % 60).toString().padStart(2, '0')}`;
}

progress.addEventListener('input', () => {
  if (!playerReady) return;
  const dur = player.getDuration() || 0;
  player.seekTo((progress.value / 100) * dur, true);
});

/* ========= API key prompt ========= */
function promptForApiKey() {
  const key = prompt('Введите ваш YouTube Data API v3 ключ:');
  if (key && key.trim()) {
    API_KEY = key.trim();
    localStorage.setItem('yt_api_key', API_KEY);
    tg?.showAlert?.('Ключ сохранён');
  }
}

/* ========= Utils ========= */
function escapeHtml(s = '') {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ========= Listeners ========= */
searchBtn.onclick = () => search(searchInput.value);
searchInput.addEventListener('keydown', (e) => e.key === 'Enter' && search(searchInput.value));
playBtn.onclick = togglePlay;
nextBtn.onclick = playNext;
prevBtn.onclick = playPrev;

/* ========= Init ========= */
loadYouTubeAPI();
if (!API_KEY) setTimeout(promptForApiKey, 800);const tg = window.Telegram?.WebApp;

if (tg) {
    tg.ready();
    tg.expand();
    if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
    tg.setHeaderColor('secondary_bg_color');
}

// ==================== КОНСТАНТЫ ====================
const THEMES = {
    classic: {
        symbols: ['7️⃣', '💎', '🔔', '🍒', '🍋', '🍇'],
        weights: { '7️⃣': 2, '💎': 4, '🔔': 8, '🍒': 15, '🍋': 20, '🍇': 25 },
        payouts: { '7️⃣': 50, '💎': 20, '🔔': 10, '🍒': 5, '🍋': 4, '🍇': 3 },
        special: '🍒', // символ, дающий бонус за 2 штуки
    },
    egypt: {
        symbols: ['🏺', '🐫', '🦂', '👁️', '🌞', '⚱️'],
        weights: { '🏺': 2, '🐫': 4, '🦂': 8, '👁️': 15, '🌞': 20, '⚱️': 25 },
        payouts: { '🏺': 50, '🐫': 20, '🦂': 10, '👁️': 5, '🌞': 4, '⚱️': 3 },
        special: '👁️',
    },
    space: {
        symbols: ['🌌', '🚀', '👽', '⭐', '🪐', '☄️'],
        weights: { '🌌': 2, '🚀': 4, '👽': 8, '⭐': 15, '🪐': 20, '☄️': 25 },
        payouts: { '🌌': 50, '🚀': 20, '👽': 10, '⭐': 5, '🪐': 4, '☄️': 3 },
        special: '⭐',
    },
};

const START_BALANCE = 1000;
const MIN_BET = 10;
const MAX_BET = 500;
const BET_STEP = 10;
const JACKPOT_START = 10000;
const JACKPOT_CONTRIBUTION = 0.05; // 5% от ставки идёт в джекпот
const BONUS_AMOUNT = 500;
const BONUS_COOLDOWN = 24 * 60 * 60 * 1000; // 24 часа

// ==================== СОСТОЯНИЕ ====================
let balance = START_BALANCE;
let bet = MIN_BET;
let jackpot = JACKPOT_START;
let currentTheme = 'classic';
let spinning = false;
let autoSpinLeft = 0;
let history = [];
let lastBonusClaim = 0;

// ==================== DOM ====================
const $ = id => document.getElementById(id);
const balanceEl = $('balance');
const jackpotEl = $('jackpot');
const betEl = $('bet');
const spinBtn = $('spinBtn');
const spinText = $('spinText');
const betMinus = $('betMinus');
const betPlus = $('betPlus');
const messageEl = $('message');
const brokeModal = $('brokeModal');
const refillBtn = $('refillBtn');
const historyList = $('historyList');
const leadersList = $('leadersList');
const confettiCanvas = $('confetti');

const reels = document.querySelectorAll('.reel');
const strips = [...document.querySelectorAll('.reel-strip')];

// ==================== ЗВУК (Web Audio API) ====================
let audioCtx = null;

function initAudio() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
}

function playTone(freq, duration = 0.1, type = 'sine', volume = 0.15) {
    try {
        initAudio();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        gain.gain.setValueAtTime(volume, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
        osc.start();
        osc.stop(audioCtx.currentTime + duration);
    } catch (e) {}
}

const sounds = {
    click: () => playTone(800, 0.05, 'square', 0.1),
    spinStart: () => playTone(400, 0.2, 'sawtooth', 0.1),
    reelStop: () => playTone(600, 0.08, 'sine', 0.15),
    win: () => {
        playTone(523, 0.15);
        setTimeout(() => playTone(659, 0.15), 100);
        setTimeout(() => playTone(784, 0.25), 200);
    },
    lose: () => playTone(200, 0.3, 'sine', 0.1),
    jackpot: () => {
        [523, 659, 784, 1047, 1319].forEach((f, i) => {
            setTimeout(() => playTone(f, 0.2, 'sine', 0.2), i * 80);
        });
    },
};

// ==================== ХАПТИКА ====================
function haptic(type = 'light') {
    if (!tg?.HapticFeedback) return;
    if (type === 'success') tg.HapticFeedback.notificationOccurred('success');
    else if (type === 'error') tg.HapticFeedback.notificationOccurred('error');
    else tg.HapticFeedback.impactOccurred(type);
}

// ==================== CLOUD STORAGE ====================
function cloudGet(key, fallback) {
    return new Promise(resolve => {
        if (tg?.CloudStorage) {
            tg.CloudStorage.getItem(key, (err, value) => {
                if (!err && value !== '' && value != null) {
                    try { resolve(JSON.parse(value)); return; } catch (e) {}
                }
                try {
                    const local = localStorage.getItem(key);
                    resolve(local ? JSON.parse(local) : fallback);
                } catch (e) {
                    resolve(fallback);
                }
            });
        } else {
            try {
                const local = localStorage.getItem(key);
                resolve(local ? JSON.parse(local) : fallback);
            } catch (e) {
                resolve(fallback);
            }
        }
    });
}

function cloudSet(key, value) {
    const str = JSON.stringify(value);
    if (tg?.CloudStorage) {
        tg.CloudStorage.setItem(key, str, () => {});
    }
    try { localStorage.setItem(key, str); } catch (e) {}
}

// ==================== СОХРАНЕНИЕ ====================
function saveGame() {
    cloudSet('slots_v2', {
        balance,
        jackpot,
        history,
        lastBonusClaim,
        theme: currentTheme,
    });
}

async function loadGame() {
    const data = await cloudGet('slots_v2', null);
    if (data) {
        balance = data.balance ?? START_BALANCE;
        jackpot = data.jackpot ?? JACKPOT_START;
        history = data.history ?? [];
        lastBonusClaim = data.lastBonusClaim ?? 0;
        currentTheme = data.theme ?? 'classic';
        applyTheme(currentTheme);
    }
}

// ==================== ТЕМА ====================
function applyTheme(theme) {
    currentTheme = theme;
    document.querySelectorAll('.theme-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.theme === theme);
    });
    renderPaytable();
    renderInitialReels();
}

function renderPaytable() {
    const t = THEMES[currentTheme];
    const list = $('paytableList');
    const sorted = Object.entries(t.payouts).sort((a, b) => b[1] - a[1]);
    list.innerHTML = sorted.map(([sym, mult]) => `
        <li><span>${sym}${sym}${sym}</span><b>×${mult}</b></li>
    `).join('') +
    `<li><span>2 × ${t.special}</span><b>×2</b></li>` +
    `<li><span>Любые 2 одинаковых</span><b>×1.5</b></li>`;
}

function renderInitialReels() {
    const t = THEMES[currentTheme];
    strips.forEach(strip => {
        const sym = t.symbols[Math.floor(Math.random() * t.symbols.length)];
        strip.innerHTML = `<div class="reel-symbol">${sym}</div>`;
        strip.style.transform = 'translateY(0)';
    });
}

// ==================== UI ====================
function updateUI() {
    balanceEl.innerHTML = `${balance.toLocaleString('ru-RU')} <span class="coin">🪙</span>`;
    jackpotEl.textContent = jackpot.toLocaleString('ru-RU');
    betEl.textContent = bet;
    betMinus.disabled = spinning || bet <= MIN_BET;
    betPlus.disabled = spinning || bet >= MAX_BET || bet >= balance;
    spinBtn.disabled = spinning || balance < bet || autoSpinLeft > 0;
    spinText.textContent = autoSpinLeft > 0 ? `АВТО (${autoSpinLeft})` : 'КРУТИТЬ';
}

// ==================== ВЗВЕШЕННЫЙ РАНДОМ ====================
function randomSymbol() {
    const t = THEMES[currentTheme];
    const pool = t.symbols.flatMap(s => Array(t.weights[s]).fill(s));
    return pool[Math.floor(Math.random() * pool.length)];
}

// ==================== АНИМАЦИЯ БАРАБАНА ====================
function spinReel(reelIndex, finalSymbol, duration) {
    return new Promise(resolve => {
        const strip = strips[reelIndex];
        const h = reels[reelIndex].clientHeight;
        const t = THEMES[currentTheme];
        const total = 20;
        const items = [];
        for (let i = 0; i < total; i++) {
            items.push(i === total - 1 ? finalSymbol : t.symbols[Math.floor(Math.random() * t.symbols.length)]);
        }
        strip.innerHTML = items.map(s => `<div class="reel-symbol">${s}</div>`).join('');
        strip.style.transition = 'none';
        strip.style.transform = 'translateY(0)';
        void strip.offsetHeight;
        strip.style.transition = `transform ${duration}ms cubic-bezier(0.15, 0.8, 0.3, 1)`;
        strip.style.transform = `translateY(-${h * (total - 1)}px)`;

        // Щелчок на каждой "остановке символа"
        const ticks = 5;
        for (let i = 1; i <= ticks; i++) {
            setTimeout(() => sounds.click(), (duration / ticks) * i);
        }

        setTimeout(() => {
            sounds.reelStop();
            resolve();
        }, duration);
    });
}

// ==================== ВЫИГРЫШ ====================
function calculateWin(symbols) {
    const t = THEMES[currentTheme];
    const [a, b, c] = symbols;

    if (a === b && b === c) {
        return { multiplier: t.payouts[a] || 0, type: 'three' };
    }
    const specialCount = symbols.filter(s => s === t.special).length;
    if (specialCount >= 2) {
        return { multiplier: 2, type: 'special' };
    }
    if (a === b || b === c || a === c) {
        return { multiplier: 1.5, type: 'two' };
    }
    return { multiplier: 0, type: 'none' };
}

// ==================== СПИН ====================
async function spin() {
