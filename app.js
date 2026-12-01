/* ========= Telegram WebApp ========= */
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
