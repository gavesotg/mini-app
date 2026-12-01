const tg = window.Telegram?.WebApp;

if (tg) {
    tg.ready();
    tg.expand();
    if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
    tg.setHeaderColor('secondary_bg_color');
}

// ---------- Константы ----------
const SYMBOLS = ['7️⃣', '💎', '🔔', '🍒', '🍋', '🍇'];
// Веса вероятности (больше — чаще выпадает)
const WEIGHTS = { '7️⃣': 2, '💎': 4, '🔔': 8, '🍒': 15, '🍋': 20, '🍇': 25 };
const WEIGHTED_POOL = SYMBOLS.flatMap(s => Array(WEIGHTS[s]).fill(s));

const PAYOUTS = {
    '7️⃣': 50,
    '💎': 20,
    '🔔': 10,
    '🍒': 5,
    '🍋': 4,
    '🍇': 3,
};

const START_BALANCE = 1000;
const MIN_BET = 10;
const MAX_BET = 500;
const BET_STEP = 10;

// Символы для анимации (случайные подмешиваются во время вращения)
const ANIM_SYMBOLS = SYMBOLS;

// ---------- Состояние ----------
let balance = START_BALANCE;
let bet = MIN_BET;
let spinning = false;
let reelResults = [0, 0, 0];

// ---------- DOM ----------
const balanceEl = document.getElementById('balance');
const betEl = document.getElementById('bet');
const spinBtn = document.getElementById('spinBtn');
const spinText = document.getElementById('spinText');
const betMinus = document.getElementById('betMinus');
const betPlus = document.getElementById('betPlus');
const messageEl = document.getElementById('message');
const brokeModal = document.getElementById('brokeModal');
const refillBtn = document.getElementById('refillBtn');

const reels = [
    document.getElementById('reel0'),
    document.getElementById('reel1'),
    document.getElementById('reel2'),
];
const strips = reels.map(r => r.querySelector('.reel-strip'));

// ---------- Хаптика ----------
function haptic(type = 'light') {
    if (!tg?.HapticFeedback) return;
    if (type === 'success') tg.HapticFeedback.notificationOccurred('success');
    else if (type === 'error') tg.HapticFeedback.notificationOccurred('error');
    else tg.HapticFeedback.impactOccurred(type);
}

// ---------- Сохранение баланса (CloudStorage + localStorage) ----------
function saveBalance() {
    const data = String(balance);
    if (tg?.CloudStorage) {
        tg.CloudStorage.setItem('slots_balance', data, () => {});
    }
    try { localStorage.setItem('slots_balance', data); } catch (e) {}
}

function loadBalance() {
    return new Promise(resolve => {
        if (tg?.CloudStorage) {
            tg.CloudStorage.getItem('slots_balance', (err, value) => {
                if (!err && value && !isNaN(+value)) return resolve(+value);
                const local = localStorage.getItem('slots_balance');
                resolve(local && !isNaN(+local) ? +local : START_BALANCE);
            });
        } else {
            const local = localStorage.getItem('slots_balance');
            resolve(local && !isNaN(+local) ? +local : START_BALANCE);
        }
    });
}

// ---------- Взвешенный случайный символ ----------
function randomSymbol() {
    return WEIGHTED_POOL[Math.floor(Math.random() * WEIGHTED_POOL.length)];
}

// ---------- Рендер баланса и ставки ----------
function updateUI() {
    balanceEl.textContent = balance.toLocaleString('ru-RU');
    betEl.textContent = bet;
    betMinus.disabled = spinning || bet <= MIN_BET;
    betPlus.disabled = spinning || bet >= MAX_BET || bet >= balance;
    spinBtn.disabled = spinning || balance < bet;
}

// ---------- Анимация одного барабана ----------
function spinReel(reelIndex, finalSymbol, duration) {
    return new Promise(resolve => {
        const strip = strips[reelIndex];
        const symbolHeight = reels[reelIndex].clientHeight;

        // Собираем ленту: 20 случайных + финальный символ
        const total = 20;
        const items = [];
        for (let i = 0; i < total; i++) {
            items.push(i === total - 1 ? finalSymbol : ANIM_SYMBOLS[Math.floor(Math.random() * ANIM_SYMBOLS.length)]);
        }

        strip.innerHTML = items.map(s => `<div class="reel-symbol">${s}</div>`).join('');
        strip.style.transition = 'none';
        strip.style.transform = 'translateY(0)';

        // Форсируем reflow
        void strip.offsetHeight;

        // Запускаем анимацию прокрутки
        strip.style.transition = `transform ${duration}ms cubic-bezier(0.15, 0.8, 0.3, 1)`;
        strip.style.transform = `translateY(-${symbolHeight * (total - 1)}px)`;

        setTimeout(() => {
            resolve();
        }, duration);
    });
}

// ---------- Определение выигрыша ----------
function calculateWin(symbols, currentBet) {
    const [a, b, c] = symbols;

    // Три одинаковых
    if (a === b && b === c) {
        return { multiplier: PAYOUTS[a] || 0, type: 'three' };
    }

    // Две вишни (классика)
    const cherries = symbols.filter(s => s === '🍒').length;
    if (cherries >= 2) {
        return { multiplier: 2, type: 'cherries' };
    }

    // Любые два одинаковых
    if (a === b || b === c || a === c) {
        return { multiplier: 1.5, type: 'two' };
    }

    return { multiplier: 0, type: 'none' };
}

// ---------- Основной спин ----------
async function spin() {
    if (spinning) return;
    if (balance < bet) {
        brokeModal.classList.add('show');
        return;
    }

    spinning = true;
    messageEl.textContent = 'Крутим...';
    messageEl.className = 'message';

    // Списываем ставку
    balance -= bet;
    updateUI();
    saveBalance();
    haptic('medium');

    // Генерируем результаты
    const results = [randomSymbol(), randomSymbol(), randomSymbol()];

    // Разная длительность для эффекта "остановки"
    const durations = [1200, 1600, 2000];

    // Крутим все барабаны параллельно
    await Promise.all(
        reels.map((_, i) => spinReel(i, results[i], durations[i]))
    );

    // Подсветка выигрышных барабанов
    const win = calculateWin(results, bet);

    if (win.multiplier > 0) {
        reels.forEach(r => r.classList.add('winning'));
        setTimeout(() => reels.forEach(r => r.classList.remove('winning')), 2000);
    }

    // Начисляем выигрыш
    const winAmount = Math.floor(bet * win.multiplier);
    if (winAmount > 0) {
        balance += winAmount;
        balanceEl.classList.add('bump');
        setTimeout(() => balanceEl.classList.remove('bump'), 400);
        haptic('success');

        messageEl.textContent = `🎉 Выигрыш ${winAmount} 🪙 (×${win.multiplier})`;
        messageEl.className = 'message win';
    } else {
        haptic('error');
        messageEl.textContent = 'Не повезло. Попробуйте ещё!';
        messageEl.className = 'message lose';
    }

    saveBalance();
    spinning = false;
    updateUI();

    // Проверка на банкротство
    if (balance < MIN_BET) {
        setTimeout(() => brokeModal.classList.add('show'), 800);
    }
}

// ---------- Обработчики ----------
spinBtn.addEventListener('click', spin);

betMinus.addEventListener('click', () => {
    if (spinning) return;
    bet = Math.max(MIN_BET, bet - BET_STEP);
    haptic('light');
    updateUI();
});

betPlus.addEventListener('click', () => {
    if (spinning) return;
    const next = Math.min(MAX_BET, bet + BET_STEP, balance);
    if (next > bet) {
        bet = next;
        haptic('light');
        updateUI();
    }
});

refillBtn.addEventListener('click', () => {
    balance = START_BALANCE;
    bet = MIN_BET;
    saveBalance();
    updateUI();
    brokeModal.classList.remove('show');
    messageEl.textContent = 'Крутите барабаны!';
    messageEl.className = 'message';
    haptic('success');
});

// ---------- Инициализация ----------
(async function init() {
    balance = await loadBalance();
    updateUI();

    // Первичный рендер символов
    strips.forEach(strip => {
        strip.innerHTML = `<div class="reel-symbol">${randomSymbol()}</div>`;
    });
})();
