const tg = window.Telegram?.WebApp;

// Инициализация Telegram
if (tg) {
    tg.ready();
    tg.expand();
    if (tg.disableVerticalSwipes) tg.disableVerticalSwipes();
    tg.setHeaderColor('secondary_bg_color');
}

// ---------- Константы ----------
const EMOJIS = ['🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼'];
const FLIP_DELAY = 700;      // мс — задержка до скрытия карт
const MISMATCH_DELAY = 900;  // мс — задержка при несовпадении

// ---------- Состояние игры ----------
let deck = [];          // массив объектов {emoji, id}
let flippedCards = [];  // открытые сейчас карты (максимум 2)
let matchedCount = 0;
let moves = 0;
let timerInterval = null;
let seconds = 0;
let started = false;
let lock = false;       // блокировка кликов во время анимации
let bestScore = null;

// ---------- DOM ----------
const board = document.getElementById('board');
const movesEl = document.getElementById('moves');
const timerEl = document.getElementById('timer');
const bestEl = document.getElementById('best');
const restartBtn = document.getElementById('restartBtn');
const winModal = document.getElementById('winModal');
const winStats = document.getElementById('winStats');
const playAgainBtn = document.getElementById('playAgainBtn');

// ---------- Хаптика ----------
function haptic(type = 'light') {
    if (!tg?.HapticFeedback) return;
    if (type === 'success') {
        tg.HapticFeedback.notificationOccurred('success');
    } else if (type === 'error') {
        tg.HapticFeedback.notificationOccurred('warning');
    } else {
        tg.HapticFeedback.impactOccurred(type);
    }
}

// ---------- Рекорд через CloudStorage ----------
function loadBest() {
    if (tg?.CloudStorage) {
        tg.CloudStorage.getItem('memory_best', (err, value) => {
            if (!err && value) {
                bestScore = JSON.parse(value);
                renderBest();
            } else {
                // fallback на localStorage
                const local = localStorage.getItem('memory_best');
                if (local) {
                    bestScore = JSON.parse(local);
                    renderBest();
                }
            }
        });
    } else {
        const local = localStorage.getItem('memory_best');
        if (local) {
            bestScore = JSON.parse(local);
            renderBest();
        }
    }
}

function saveBest(score) {
    const data = JSON.stringify(score);
    if (tg?.CloudStorage) {
        tg.CloudStorage.setItem('memory_best', data, () => {});
    }
    try { localStorage.setItem('memory_best', data); } catch (e) {}
}

function renderBest() {
    if (!bestScore) {
        bestEl.textContent = '—';
    } else {
        bestEl.textContent = `${bestScore.moves}х / ${formatTime(bestScore.time)}`;
    }
}

// ---------- Таймер ----------
function formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
}

function startTimer() {
    if (started) return;
    started = true;
    timerInterval = setInterval(() => {
        seconds++;
        timerEl.textContent = formatTime(seconds);
    }, 1000);
}

function stopTimer() {
    clearInterval(timerInterval);
    timerInterval = null;
}

// ---------- Создание колоды ----------
function createDeck() {
    const cards = [];
    EMOJIS.forEach((emoji, i) => {
        cards.push({ emoji, pairId: i });
        cards.push({ emoji, pairId: i });
    });
    // Тасование Фишера-Йетса
    for (let i = cards.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards;
}

// ---------- Рендер поля ----------
function renderBoard() {
    board.innerHTML = '';
    deck.forEach((card, index) => {
        const el = document.createElement('div');
        el.className = 'card';
        el.dataset.index = index;
        el.innerHTML = `
            <div class="card-inner">
                <div class="card-front"></div>
                <div class="card-back">${card.emoji}</div>
            </div>
        `;
        el.addEventListener('click', () => onCardClick(index, el));
        board.appendChild(el);
    });
}

// ---------- Логика клика ----------
function onCardClick(index, el) {
    if (lock) return;
    if (el.classList.contains('flipped') || el.classList.contains('matched')) return;

    startTimer();
    haptic('light');

    el.classList.add('flipped');
    flippedCards.push({ index, el });

    if (flippedCards.length === 2) {
        moves++;
        movesEl.textContent = moves;
        checkMatch();
    }
}

function checkMatch() {
    lock = true;
    const [a, b] = flippedCards;
    const cardA = deck[a.index];
    const cardB = deck[b.index];

    if (cardA.pairId === cardB.pairId) {
        // Совпадение
        setTimeout(() => {
            a.el.classList.add('matched');
            b.el.classList.add('matched');
            matchedCount++;
            haptic('success');
            flippedCards = [];
            lock = false;

            if (matchedCount === EMOJIS.length) {
                win();
            }
        }, FLIP_DELAY);
    } else {
        // Несовпадение
        haptic('error');
        setTimeout(() => {
            a.el.classList.remove('flipped');
            b.el.classList.remove('flipped');
            flippedCards = [];
            lock = false;
        }, MISMATCH_DELAY);
    }
}

// ---------- Победа ----------
function win() {
    stopTimer();
    haptic('success');

    const isNewRecord = !bestScore ||
        moves < bestScore.moves ||
        (moves === bestScore.moves && seconds < bestScore.time);

    if (isNewRecord) {
        bestScore = { moves, time: seconds };
        saveBest(bestScore);
        renderBest();
    }

    winStats.innerHTML = `
        Ходов: <b>${moves}</b><br>
        Время: <b>${formatTime(seconds)}</b>
        ${isNewRecord ? '<br>🏆 <b>Новый рекорд!</b>' : ''}
    `;

    setTimeout(() => {
        winModal.classList.add('show');
    }, 400);
}

// ---------- Новая игра ----------
function newGame() {
    stopTimer();
    seconds = 0;
    moves = 0;
    matchedCount = 0;
    flippedCards = [];
    started = false;
    lock = false;

    movesEl.textContent = '0';
    timerEl.textContent = '0:00';
    winModal.classList.remove('show');

    deck = createDeck();
    renderBoard();
}

// ---------- Обработчики ----------
restartBtn.addEventListener('click', () => {
    haptic('medium');
    newGame();
});

playAgainBtn.addEventListener('click', () => {
    haptic('medium');
    newGame();
});

// ---------- Старт ----------
loadBest();
newGame();
