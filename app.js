const tg = window.Telegram?.WebApp;

// Инициализация
if (tg) {
    tg.ready();
    tg.expand(); // развернуть на весь экран
    
    // Данные пользователя
    const user = tg.initDataUnsafe?.user;
    if (user) {
        document.getElementById('username').textContent = 
            user.first_name || user.username || 'друг';
    }
    
    // Установить цвет хедера под тему
    tg.setHeaderColor('secondary_bg_color');
    tg.setBackgroundColor('bg_color');
}

// Основная кнопка
document.getElementById('mainBtn').addEventListener('click', () => {
    const output = document.getElementById('output');
    output.textContent = `Нажато в ${new Date().toLocaleTimeString()}`;
    
    // Тактильный отклик
    if (tg) {
        tg.HapticFeedback.impactOccurred('medium');
        tg.showPopup({
            title: 'Успех!',
            message: 'Кнопка работает 🎉',
            buttons: [{ type: 'ok' }]
        });
    }
});

// Закрыть приложение
document.getElementById('closeBtn').addEventListener('click', () => {
    if (tg) tg.close();
});
