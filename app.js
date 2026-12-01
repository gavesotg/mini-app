const tg = window.Telegram?.WebApp;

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
