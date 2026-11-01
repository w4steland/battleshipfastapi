// Клиентская логика игры "Морской бой"
const LETTERS = ['А', 'Б', 'В', 'Г', 'Д', 'Е', 'Ж', 'З', 'И', 'К'];
const SIZE = 10;

class Game {
    constructor() {
        // Данные игрока и соединение
        this.user = null;
        this.token = null;
        this.ws = null;
        this.screen = 'auth';

        // Состояние расстановки флота
        this.curSize = 4;        // Размер выбранного корабля (1-4)
        this.vert = false;       // Поворот (false = горизонт, true = вертикаль)
        this.ships = [];         // Список установленных кораблей
        this.board = Array(SIZE).fill(null).map(() => Array(SIZE).fill(null));
        this.hover = null;       // Текущая клетка под курсором {x, y}

        // Состав флота
        this.fleet = {
            4: { total: 1, placed: 0, name: 'Линкор' },
            3: { total: 2, placed: 0, name: 'Крейсер' },
            2: { total: 3, placed: 0, name: 'Эсминец' },
            1: { total: 4, placed: 0, name: 'Катер' }
        };

        // Состояние текущего боя
        this.room = null;
        this.mode = 'bot';       // 'bot' или 'pvp'
        this.opp = null;         // Данные соперника
        this.myTurn = false;     // Чей сейчас ход
        this.shots = 0;          // Количество сделанных залпов
        this.hits = 0;           // Количество попаданий по врагу
        this.enemyHits = 0;      // Попадания врага по мне
        this.sunkEnemy = 0;      // Сколько кораблей врага потоплено
        this.sunkMine = 0;       // Сколько моих кораблей потоплено
        this.timer = null;       // Таймер поиска соперника
        this.timerSec = 0;

        this.initElements();
        this.bindEvents();
        this.restoreSession();
    }

    // --- Поиск элементов интерфейса ---

    initElements() {
        // Навигация
        this.navbar = document.getElementById('top-navbar');
        this.nameEl = document.getElementById('player-name');
        this.rankEl = document.getElementById('player-rank');
        this.eloEl = document.getElementById('player-elo');
        this.winsEl = document.getElementById('player-wins');
        this.lossesEl = document.getElementById('player-losses');
        this.winrateEl = document.getElementById('player-winrate');
        this.logoutBtn = document.getElementById('logout-btn');
        this.leadersBtn = document.getElementById('leaderboard-btn');

        // Экраны
        this.screens = {
            auth: document.getElementById('auth-screen'),
            lobby: document.getElementById('lobby-screen'),
            placement: document.getElementById('placement-screen'),
            battle: document.getElementById('battle-screen')
        };

        // Авторизация
        this.tabLogin = document.getElementById('tab-login');
        this.tabReg = document.getElementById('tab-register');
        this.authForm = document.getElementById('auth-form');
        this.authLogin = document.getElementById('auth-username');
        this.authPass = document.getElementById('auth-password');
        this.authSubmit = document.getElementById('auth-submit-btn');
        this.authErr = document.getElementById('auth-error');
        this.authOk = document.getElementById('auth-success');
        this.isReg = false;

        // Лобби
        this.btnBot = document.getElementById('start-bot-game-btn');
        this.btnPvp = document.getElementById('start-pvp-game-btn');
        this.matchBox = document.getElementById('matchmaking-status-box');
        this.btnCancelMatch = document.getElementById('cancel-search-btn');
        this.timerEl = document.getElementById('search-timer');

        // Расстановка
        this.dockEl = document.getElementById('shipyard-dock');
        this.counterEl = document.getElementById('dock-counter');
        this.btnRotate = document.getElementById('rotate-ship-btn');
        this.btnAuto = document.getElementById('auto-place-btn');
        this.btnClear = document.getElementById('clear-fleet-btn');
        this.btnReady = document.getElementById('ready-combat-btn');
        this.placeBoardEl = document.getElementById('placement-board');
        this.placeStatusEl = document.getElementById('placement-status');

        // Бой
        this.myBattleName = document.getElementById('battle-player-name');
        this.oppBattleName = document.getElementById('battle-enemy-name');
        this.myFleetStatus = document.getElementById('battle-player-status');
        this.oppFleetStatus = document.getElementById('battle-enemy-status');
        this.turnBanner = document.getElementById('hud-turn-banner');
        this.turnText = document.getElementById('hud-turn-text');
        this.myBoardEl = document.getElementById('combat-player-board');
        this.enemyBoardEl = document.getElementById('combat-enemy-board');
        this.myHitsEl = document.getElementById('combat-player-hits');
        this.enemyHitsEl = document.getElementById('combat-enemy-hits');
        this.logEl = document.getElementById('battle-log');
        this.chatFeed = document.getElementById('chat-messages');
        this.chatInput = document.getElementById('chat-input');
        this.chatSend = document.getElementById('chat-send-btn');
        this.btnSurrender = document.getElementById('surrender-btn');

        // Модальные окна
        this.leadersModal = document.getElementById('leaderboard-modal');
        this.leadersClose = document.getElementById('close-leaderboard-btn');
        this.leadersBody = document.getElementById('leaderboard-body');

        this.modalEnd = document.getElementById('game-over-modal');
        this.endIcon = document.getElementById('game-over-icon');
        this.endTitle = document.getElementById('game-over-title');
        this.endSub = document.getElementById('game-over-subtitle');
        this.endElo = document.getElementById('result-elo-change');
        this.endAcc = document.getElementById('result-accuracy');
        this.endShots = document.getElementById('result-shots');
        this.btnRematch = document.getElementById('game-over-rematch-btn');
        this.btnToLobby = document.getElementById('game-over-lobby-btn');

        this.toastBox = document.getElementById('toast-container');
    }

    // --- Обработчики кликов и клавиш ---

    bindEvents() {
        // Табы входа и регистрации
        this.tabLogin.onclick = () => this.setAuthMode(false);
        this.tabReg.onclick = () => this.setAuthMode(true);
        this.authSubmit.onclick = () => this.submitAuth();
        this.authPass.onkeydown = (e) => { if (e.key === 'Enter') this.submitAuth(); };

        // Выход и таблица лидеров
        this.logoutBtn.onclick = () => this.logout();
        this.leadersBtn.onclick = () => this.showLeaders();
        this.leadersClose.onclick = () => this.hideLeaders();

        // Выбор режима в лобби
        this.btnBot.onclick = () => {
            const diff = document.querySelector('input[name="bot-difficulty"]:checked')?.value || 'smart';
            this.startPlacement('bot', diff);
        };
        this.btnPvp.onclick = () => this.startPlacement('pvp');
        this.btnCancelMatch.onclick = () => this.cancelSearch();

        // Кнопки на экране расстановки
        this.btnRotate.onclick = () => this.toggleOrient();
        this.btnAuto.onclick = () => this.autoFleet();
        this.btnClear.onclick = () => this.clearFleet();
        this.btnReady.onclick = () => this.readyToBattle();

        // Горячие клавиши (R - поворот, A - случайно, Esc - отмена)
        document.onkeydown = (e) => {
            if (e.target.tagName === 'INPUT') return;
            const k = e.key.toLowerCase();
            if ((k === 'r' || k === 'к' || e.code === 'Space') && this.screen === 'placement') {
                e.preventDefault();
                this.toggleOrient();
            }
            if ((k === 'a' || k === 'ф') && this.screen === 'placement') {
                e.preventDefault();
                this.autoFleet();
            }
            if (e.key === 'Escape') {
                this.hideLeaders();
                if (this.screen === 'placement') {
                    this.curSize = null;
                    this.updateDock();
                }
            }
        };

        // Чат
        this.chatSend.onclick = () => this.sendChat();
        this.chatInput.onkeydown = (e) => { if (e.key === 'Enter') this.sendChat(); };

        // Быстрые фразы для чата
        document.querySelectorAll('.quick-phrase-btn').forEach(btn => {
            btn.onclick = () => {
                const phrase = btn.dataset.text;
                if (phrase && this.ws && this.room) {
                    this.ws.send(JSON.stringify({ type: 'chat', room: this.room, message: phrase }));
                    this.addChatMessage('Вы', phrase, true);
                }
            };
        });

        // Сдаться и итоги
        this.btnSurrender.onclick = () => {
            if (confirm('Признать поражение и выйти из боя?')) {
                if (this.ws && this.room) {
                    this.ws.send(JSON.stringify({ type: 'surrender', room: this.room }));
                }
                this.showEndModal({ won: false, elo_change: '-10' });
            }
        };

        this.btnToLobby.onclick = () => {
            this.modalEnd.classList.add('hidden');
            this.showScreen('lobby');
        };

        this.btnRematch.onclick = () => {
            this.modalEnd.classList.add('hidden');
            this.startPlacement(this.mode);
        };
    }

    // --- Переключение экранов ---

    showScreen(name) {
        this.screen = name;
        Object.keys(this.screens).forEach(key => {
            this.screens[key].classList.toggle('hidden', key !== name);
        });

        if (name === 'auth') {
            this.navbar.classList.add('hidden');
        } else {
            this.navbar.classList.remove('hidden');
            this.updateHud();
        }
    }

    updateHud() {
        if (!this.user) return;
        this.nameEl.textContent = this.user.username;
        this.eloEl.textContent = this.user.elo;
        this.winsEl.textContent = this.user.wins;
        this.lossesEl.textContent = this.user.losses;

        // Звание в зависимости от рейтинга ELO
        const elo = this.user.elo;
        let rank = 'Юнга';
        if (elo >= 1400) rank = 'Адмирал';
        else if (elo >= 1200) rank = 'Капитан';
        else if (elo >= 1050) rank = 'Лейтенант';
        else if (elo >= 950) rank = 'Матрос';
        this.rankEl.textContent = rank;

        const total = this.user.wins + this.user.losses;
        const wr = total > 0 ? Math.round((this.user.wins / total) * 100) : 0;
        this.winrateEl.textContent = `${wr}%`;
    }

    // --- Авторизация ---

    setAuthMode(isReg) {
        this.isReg = isReg;
        this.tabLogin.classList.toggle('active', !isReg);
        this.tabReg.classList.toggle('active', isReg);
        this.authSubmit.textContent = isReg ? 'Зарегистрироваться' : 'Войти в штаб';
        this.authErr.classList.add('hidden');
        this.authOk.classList.add('hidden');
    }

    async submitAuth() {
        const username = this.authLogin.value.trim();
        const password = this.authPass.value.trim();

        this.authErr.classList.add('hidden');
        this.authOk.classList.add('hidden');

        if (!username || !password) {
            this.showAuthErr('Заполните позывной и пароль');
            return;
        }

        if (username.length < 3) {
            this.showAuthErr('Позывной должен быть от 3 символов');
            return;
        }

        if (password.length < 4) {
            this.showAuthErr('Пароль должен быть от 4 символов');
            return;
        }

        const url = this.isReg ? '/api/register' : '/api/login';
        try {
            const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });
            const data = await res.json();

            if (!res.ok || !data.success) {
                this.showAuthErr(data.error || 'Ошибка входа');
                return;
            }

            this.user = data.user;
            this.token = data.token;
            localStorage.setItem('bs_token', this.token);
            localStorage.setItem('bs_user', JSON.stringify(this.user));

            this.connectWs();
            this.toast(`Добро пожаловать, ${this.user.username}!`, 'success');
            this.showScreen('lobby');
        } catch {
            this.showAuthErr('Не удалось связаться с сервером');
        }
    }

    showAuthErr(msg) {
        this.authErr.textContent = msg;
        this.authErr.classList.remove('hidden');
    }

    async restoreSession() {
        const token = localStorage.getItem('bs_token');
        if (!token) {
            this.showScreen('auth');
            return;
        }

        try {
            const res = await fetch('/api/me', {
                headers: { 'X-Auth-Token': token }
            });
            const data = await res.json();
            if (res.ok && data.success) {
                this.user = data.user;
                this.token = token;
                this.connectWs();
                this.showScreen('lobby');
            } else {
                this.logout();
            }
        } catch {
            this.showScreen('auth');
        }
    }

    logout() {
        if (this.token) {
            fetch('/api/logout', {
                method: 'POST',
                headers: { 'X-Auth-Token': this.token }
            }).catch(() => {});
        }
        if (this.ws) {
            this.ws.close();
            this.ws = null;
        }
        localStorage.removeItem('bs_token');
        localStorage.removeItem('bs_user');
        this.user = null;
        this.token = null;
        this.showScreen('auth');
    }

    // --- WebSocket соединение ---

    connectWs() {
        if (!this.token) return;
        if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
            return;
        }

        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const url = `${proto}//${window.location.host}/ws/${this.token}`;
        this.ws = new WebSocket(url);

        this.ws.onopen = () => {
            console.log('[WS] Соединение установлено');
        };

        this.ws.onmessage = (event) => {
            try {
                const msg = JSON.parse(event.data);
                this.onMessage(msg);
            } catch (err) {
                console.error('[WS] Ошибка разбора сообщения:', err);
            }
        };

        this.ws.onclose = () => {
            // Переподключаемся через 3 секунды, если еще авторизованы
            if (this.token && this.screen !== 'auth') {
                setTimeout(() => this.connectWs(), 3000);
            }
        };
    }

    onMessage(msg) {
        switch (msg.type) {
            case 'match_found':
                this.onMatchFound(msg);
                break;
            case 'waiting_for_match':
                this.toast(msg.message, 'info');
                break;
            case 'search_cancelled':
                this.stopTimer();
                this.matchBox.classList.add('hidden');
                this.btnPvp.classList.remove('hidden');
                this.toast('Поиск соперника отменен', 'info');
                break;
            case 'game_start':
                this.onGameStart(msg);
                break;
            case 'move_result':
                this.onMoveResult(msg);
                break;
            case 'game_over':
                this.onGameOver(msg);
                break;
            case 'chat_message':
                this.addChatMessage(msg.from, msg.message, false);
                break;
            case 'player_ready':
                this.toast(`${msg.username} готов к бою!`, 'info');
                break;
            case 'opponent_disconnected':
                this.toast(msg.message, 'error');
                this.showScreen('lobby');
                break;
            case 'error':
                this.toast(msg.message, 'error');
                break;
        }
    }

    // --- Расстановка флота (Верфь) ---

    startPlacement(mode, diff = 'smart') {
        this.mode = mode;
        this.botDiff = diff;
        this.clearFleet();
        this.renderDock();
        this.renderGrid(this.placeBoardEl, 'placement');
        this.showScreen('placement');
    }

    renderDock() {
        this.dockEl.innerHTML = '';
        [4, 3, 2, 1].forEach(sz => {
            const data = this.fleet[sz];
            const left = data.total - data.placed;

            const item = document.createElement('div');
            item.className = 'ship-item';
            if (left <= 0) item.classList.add('completed');
            if (this.curSize === sz && left > 0) item.classList.add('active');
            item.dataset.size = sz;

            // Рисуем палубы
            const visual = document.createElement('div');
            visual.className = 'ship-item-visual';
            for (let i = 0; i < sz; i++) {
                const d = document.createElement('div');
                d.className = 'deck-segment';
                visual.appendChild(d);
            }

            const meta = document.createElement('div');
            meta.className = 'ship-item-meta';
            meta.innerHTML = `
                <div class="ship-item-name">${data.name}</div>
                <div class="ship-item-qty">${left} шт.</div>
            `;

            item.appendChild(visual);
            item.appendChild(meta);

            item.onclick = () => {
                if (left > 0) {
                    this.curSize = sz;
                    this.updateDock();
                    this.toast(`Выбран ${data.name} (${sz}-палубный)`, 'info');
                    if (this.hover) this.showGhost(this.hover.x, this.hover.y);
                }
            };

            this.dockEl.appendChild(item);
        });

        const placed = this.ships.length;
        this.counterEl.textContent = `${placed} / 10`;
        this.btnReady.disabled = placed !== 10;
        this.placeStatusEl.textContent = placed === 10
            ? 'Все корабли расставлены. Нажмите «Приказ: В бой!»'
            : `Разместите еще ${10 - placed} кораблей`;
    }

    updateDock() {
        document.querySelectorAll('.ship-item').forEach(el => {
            const sz = parseInt(el.dataset.size);
            el.classList.toggle('active', sz === this.curSize);
        });
    }

    toggleOrient() {
        this.vert = !this.vert;
        this.btnRotate.textContent = `↻ Повернуть: ${this.vert ? 'Вертикально' : 'Горизонтально'} (R)`;

        // Мгновенно перерисовываем корабль под мышкой
        const hovered = this.placeBoardEl ? this.placeBoardEl.querySelector('.cell:hover') : null;
        let coord = null;
        if (hovered && hovered.dataset.x !== undefined && hovered.dataset.y !== undefined) {
            coord = { x: parseInt(hovered.dataset.x, 10), y: parseInt(hovered.dataset.y, 10) };
        } else if (this.hover) {
            coord = this.hover;
        }

        if (coord) {
            this.showGhost(coord.x, coord.y);
        }
    }

    clearFleet() {
        this.ships = [];
        this.board = Array(SIZE).fill(null).map(() => Array(SIZE).fill(null));
        Object.keys(this.fleet).forEach(sz => { this.fleet[sz].placed = 0; });
        this.curSize = 4;
        this.renderDock();
        if (this.placeBoardEl) this.renderGrid(this.placeBoardEl, 'placement');
    }

    async autoFleet() {
        try {
            const res = await fetch('/api/fleet/random');
            const data = await res.json();
            if (data.success && data.ships) {
                this.clearFleet();
                data.ships.forEach(s => this.addShip(s.x, s.y, s.size, s.vertical));
                this.curSize = null;
                this.renderDock();
                this.renderGrid(this.placeBoardEl, 'placement');
                this.toast('Флот расставлен автоматически!', 'success');
            }
        } catch {
            this.toast('Ошибка при расстановке', 'error');
        }
    }

    addShip(x, y, sz, vert) {
        const ship = { x, y, size: sz, vertical: vert };
        for (let i = 0; i < sz; i++) {
            const cx = vert ? x : x + i;
            const cy = vert ? y + i : y;
            this.board[cy][cx] = ship;
        }
        this.ships.push(ship);
        this.fleet[sz].placed++;
    }

    canPlace(x, y, sz, vert) {
        // Проверка границ поля
        if (vert) {
            if (y + sz > SIZE || x < 0 || x >= SIZE) return false;
        } else {
            if (x + sz > SIZE || y < 0 || y >= SIZE) return false;
        }

        // Проверка касаний и пересечений
        for (let i = 0; i < sz; i++) {
            const cx = vert ? x : x + i;
            const cy = vert ? y + i : y;

            if (this.board[cy][cx] !== null) return false;

            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const nx = cx + dx;
                    const ny = cy + dy;
                    if (nx >= 0 && nx < SIZE && ny >= 0 && ny < SIZE) {
                        if (this.board[ny][nx] !== null) return false;
                    }
                }
            }
        }
        return true;
    }

    renderGrid(container, type) {
        container.innerHTML = '';

        // Верхний левый угол
        const corner = document.createElement('div');
        corner.className = 'cell-coord';
        container.appendChild(corner);

        // Буквы А, Б, В...
        LETTERS.forEach(l => {
            const th = document.createElement('div');
            th.className = 'cell-coord';
            th.textContent = l;
            container.appendChild(th);
        });

        // Строки с цифрами 1..10
        for (let y = 0; y < SIZE; y++) {
            const rowHeader = document.createElement('div');
            rowHeader.className = 'cell-coord';
            rowHeader.textContent = y + 1;
            container.appendChild(rowHeader);

            for (let x = 0; x < SIZE; x++) {
                const cell = document.createElement('div');
                cell.className = 'cell';
                cell.dataset.x = x;
                cell.dataset.y = y;

                if (type === 'placement') {
                    if (this.board[y][x] !== null) cell.classList.add('ship');

                    cell.onmouseenter = () => this.showGhost(x, y);
                    cell.onclick = () => this.onPlaceClick(x, y);
                    cell.oncontextmenu = (e) => {
                        e.preventDefault();
                        if (this.board[y][x] !== null) {
                            this.removeShip(x, y);
                        } else {
                            this.toggleOrient();
                        }
                    };
                } else if (type === 'combat-enemy') {
                    cell.onclick = () => this.shoot(x, y);
                }

                container.appendChild(cell);
            }
        }

        // Колесико мыши над верфью меняет ориентацию
        if (type === 'placement') {
            container.onmouseleave = () => {
                this.hover = null;
                this.clearGhosts();
            };
            container.onwheel = (e) => {
                e.preventDefault();
                this.toggleOrient();
            };
        }
    }

    showGhost(x, y) {
        if (!this.curSize) return;
        this.hover = { x, y };
        this.clearGhosts();

        const ok = this.canPlace(x, y, this.curSize, this.vert);
        for (let i = 0; i < this.curSize; i++) {
            const cx = this.vert ? x : x + i;
            const cy = this.vert ? y + i : y;
            if (cx < SIZE && cy < SIZE) {
                const cell = this.placeBoardEl.querySelector(`.cell[data-x="${cx}"][data-y="${cy}"]`);
                if (cell) {
                    cell.classList.add('ghost');
                    if (!ok) cell.classList.add('invalid');
                }
            }
        }
    }

    clearGhosts() {
        this.placeBoardEl.querySelectorAll('.cell.ghost').forEach(c => {
            c.classList.remove('ghost', 'invalid');
        });
    }

    onPlaceClick(x, y) {
        // Если кликнули по уже стоящему — убираем его
        if (this.board[y][x] !== null) {
            this.removeShip(x, y);
            return;
        }

        if (!this.curSize) {
            this.toast('Выберите корабль в меню слева', 'info');
            return;
        }

        if (!this.canPlace(x, y, this.curSize, this.vert)) {
            this.toast('Нельзя ставить сюда: мешает другой корабль или граница', 'error');
            return;
        }

        this.addShip(x, y, this.curSize, this.vert);

        // Автоматически переключаем на следующий свободный размер
        let next = null;
        for (const sz of [4, 3, 2, 1]) {
            if (this.fleet[sz].placed < this.fleet[sz].total) {
                next = sz;
                break;
            }
        }
        this.curSize = next;

        this.renderDock();
        this.renderGrid(this.placeBoardEl, 'placement');

        // Сразу рисуем следующий корабль под мышкой
        if (this.curSize) this.showGhost(x, y);
    }

    removeShip(x, y) {
        const ship = this.board[y][x];
        if (!ship) return;

        for (let i = 0; i < ship.size; i++) {
            const cx = ship.vertical ? ship.x : ship.x + i;
            const cy = ship.vertical ? ship.y + i : ship.y;
            this.board[cy][cx] = null;
        }

        const idx = this.ships.indexOf(ship);
        if (idx !== -1) this.ships.splice(idx, 1);
        this.fleet[ship.size].placed--;
        this.curSize = ship.size;

        this.renderDock();
        this.renderGrid(this.placeBoardEl, 'placement');
        this.showGhost(x, y);
    }

    readyToBattle() {
        if (this.ships.length !== 10) {
            this.toast('Нужно расставить все 10 кораблей!', 'error');
            return;
        }

        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
            this.toast('Нет соединения с сервером', 'error');
            return;
        }

        if (this.mode === 'bot') {
            this.ws.send(JSON.stringify({
                type: 'start_bot',
                difficulty: this.botDiff || 'smart'
            }));
            this.toast('Выходим в море против ИИ...', 'info');
        } else {
            this.startTimer();
            this.matchBox.classList.remove('hidden');
            this.btnPvp.classList.add('hidden');
            this.ws.send(JSON.stringify({ type: 'find_match' }));
            this.showScreen('lobby');
        }
    }

    // --- Сетевой поиск соперника ---

    startTimer() {
        this.timerSec = 0;
        this.timerEl.textContent = '00:00';
        clearInterval(this.timer);
        this.timer = setInterval(() => {
            this.timerSec++;
            const m = String(Math.floor(this.timerSec / 60)).padStart(2, '0');
            const s = String(this.timerSec % 60).padStart(2, '0');
            this.timerEl.textContent = `${m}:${s}`;
        }, 1000);
    }

    stopTimer() {
        clearInterval(this.timer);
        this.timerSec = 0;
    }

    cancelSearch() {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type: 'cancel_search' }));
        }
    }

    onMatchFound(msg) {
        this.stopTimer();
        this.matchBox.classList.add('hidden');
        this.btnPvp.classList.remove('hidden');

        this.room = msg.room;
        this.opp = msg.opponent;
        this.mode = msg.mode;

        // Отправляем готовую расстановку на сервер
        this.ws.send(JSON.stringify({
            type: 'place_ships',
            room: this.room,
            ships: this.ships
        }));

        this.toast(`Соперник найден: ${this.opp.username}! Бой начинается...`, 'success');
    }

    onGameStart(msg) {
        this.room = msg.room;
        this.myTurn = msg.first_turn === this.user.id;
        this.shots = 0;
        this.hits = 0;
        this.enemyHits = 0;
        this.sunkEnemy = 0;
        this.sunkMine = 0;

        // Настраиваем имена и статус
        this.myBattleName.textContent = this.user.username;
        this.oppBattleName.textContent = this.opp.username;
        this.myHitsEl.textContent = '0';
        this.enemyHitsEl.textContent = '0';
        this.logEl.innerHTML = '';
        this.chatFeed.innerHTML = '';

        this.renderGrid(this.myBoardEl, 'combat-player');
        this.renderGrid(this.enemyBoardEl, 'combat-enemy');

        // Рисуем свои корабли на своем боевом поле
        this.ships.forEach(s => {
            for (let i = 0; i < s.size; i++) {
                const cx = s.vertical ? s.x : s.x + i;
                const cy = s.vertical ? s.y + i : s.y;
                const cell = this.myBoardEl.querySelector(`.cell[data-x="${cx}"][data-y="${cy}"]`);
                if (cell) cell.classList.add('ship');
            }
        });

        this.updateTurnBanner();
        this.showScreen('battle');
        this.addLog('Бой начался! Орудия к стрельбе готовы.', 'info');
    }

    updateTurnBanner() {
        if (this.myTurn) {
            this.turnBanner.className = 'hud-turn-banner my-turn';
            this.turnText.textContent = 'ВАШ ЗАЛП';
        } else {
            this.turnBanner.className = 'hud-turn-banner enemy-turn';
            this.turnText.textContent = 'ЗАЛП ПРОТИВНИКА';
        }
    }

    // --- Выстрелы и расчет боя ---

    shoot(x, y) {
        if (!this.myTurn) {
            this.toast('Сейчас ход противника. Ожидайте залпа.', 'info');
            return;
        }

        const cell = this.enemyBoardEl.querySelector(`.cell[data-x="${x}"][data-y="${y}"]`);
        if (!cell || cell.classList.contains('hit') || cell.classList.contains('miss') || cell.classList.contains('auto-miss')) {
            return;
        }

        if (this.ws && this.room) {
            this.shots++;
            this.ws.send(JSON.stringify({ type: 'move', room: this.room, x, y }));
        }
    }

    onMoveResult(data) {
        const isMine = data.player_id === this.user.id;
        const targetBoard = isMine ? this.enemyBoardEl : this.myBoardEl;
        const cell = targetBoard.querySelector(`.cell[data-x="${data.x}"][data-y="${data.y}"]`);
        const label = `${LETTERS[data.x]}${data.y + 1}`;

        if (data.result === 'hit') {
            if (cell) {
                cell.classList.remove('miss', 'auto-miss');
                cell.classList.add('hit');
            }

            if (isMine) {
                this.hits++;
                this.enemyHitsEl.textContent = this.hits;
                this.addLog(`Ваш залп по ${label} — Попадание!`, 'hit');
            } else {
                this.enemyHits++;
                this.myHitsEl.textContent = this.enemyHits;
                this.addLog(`Враг попал в ваш сектор ${label}!`, 'hit');
            }

            // Потопление корабля
            if (data.ship_destroyed) {
                if (isMine) {
                    this.sunkEnemy++;
                    this.oppFleetStatus.textContent = `Флот врага: ${10 - this.sunkEnemy}/10`;
                    this.addLog(`Вражеский ${data.ship_size}-палубник потоплен!`, 'sunk');
                    this.toast(`Потоплен ${data.ship_size}-палубный корабль врага!`, 'success');
                } else {
                    this.sunkMine++;
                    this.myFleetStatus.textContent = `Ваш флот: ${10 - this.sunkMine}/10`;
                    this.addLog(`Ваш ${data.ship_size}-палубник уничтожен!`, 'sunk');
                }

                // Выделяем все палубы потопленного
                if (data.destroyed_ship_cells) {
                    data.destroyed_ship_cells.forEach(c => {
                        const dc = targetBoard.querySelector(`.cell[data-x="${c.x}"][data-y="${c.y}"]`);
                        if (dc) dc.classList.add('destroyed');
                    });
                }

                // Автоматически ставим точки ореола вокруг потопленного корабля
                if (data.halo_cells) {
                    data.halo_cells.forEach(h => {
                        const hc = targetBoard.querySelector(`.cell[data-x="${h.x}"][data-y="${h.y}"]`);
                        if (hc && !hc.classList.contains('hit') && !hc.classList.contains('destroyed')) {
                            hc.classList.add('auto-miss');
                        }
                    });
                }
            }
        } else {
            // Промах
            if (cell) cell.classList.add('miss');
            if (isMine) {
                this.addLog(`Ваш залп по ${label} — Мимо.`, 'miss');
            } else {
                this.addLog(`Противник выстрелил в ${label} — Мимо.`, 'miss');
            }
        }

        // Передача хода
        this.myTurn = data.next_turn === this.user.id;
        this.updateTurnBanner();
    }

    addLog(text, type = 'info') {
        const row = document.createElement('div');
        row.className = `log-entry ${type}`;
        const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        row.textContent = `[${time}] ${text}`;
        this.logEl.appendChild(row);
        this.logEl.scrollTop = this.logEl.scrollHeight;
    }

    // --- Чат ---

    sendChat() {
        const text = this.chatInput.value.trim();
        if (!text || !this.ws || !this.room) return;

        this.ws.send(JSON.stringify({ type: 'chat', room: this.room, message: text }));
        this.addChatMessage('Вы', text, true);
        this.chatInput.value = '';
    }

    addChatMessage(author, text, isMine = false) {
        const item = document.createElement('div');
        item.className = 'chat-msg';
        item.innerHTML = `<strong>${author}:</strong> ${this.escape(text)}`;
        if (isMine) item.style.background = 'rgba(56, 189, 248, 0.08)';
        this.chatFeed.appendChild(item);
        this.chatFeed.scrollTop = this.chatFeed.scrollHeight;
    }

    escape(str) {
        return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    // --- Конец игры и статистика ---

    onGameOver(data) {
        if (data.user_stats) {
            this.user = data.user_stats;
            this.updateHud();
        }
        this.showEndModal(data);
    }

    showEndModal(data) {
        const win = data.won;
        this.endIcon.textContent = win ? '🏆' : '💀';
        this.endTitle.textContent = win ? 'ПОБЕДА!' : 'ПОРАЖЕНИЕ';
        this.endTitle.className = win ? 'text-success' : 'text-danger';
        this.endSub.textContent = win
            ? 'Все корабли врага уничтожены! Отличная тактическая победа!'
            : 'Ваш флот потоплен. Попробуйте взять реванш!';

        this.endElo.textContent = data.elo_change || (win ? '+15 ELO' : '-10 ELO');
        this.endElo.className = win ? 'metric-val text-success' : 'metric-val text-danger';

        const acc = this.shots > 0 ? Math.round((this.hits / this.shots) * 100) : 0;
        this.endAcc.textContent = `${acc}%`;
        this.endShots.textContent = this.shots;

        this.modalEnd.classList.remove('hidden');
    }

    async showLeaders() {
        try {
            const res = await fetch('/api/leaderboard');
            const data = await res.json();
            if (data.success && data.leaderboard) {
                this.leadersBody.innerHTML = '';
                data.leaderboard.forEach((p, idx) => {
                    const row = document.createElement('tr');
                    const medal = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `${idx + 1}`;
                    row.innerHTML = `
                        <td><strong>${medal}</strong></td>
                        <td>${p.username}</td>
                        <td class="text-cyan"><strong>${p.elo}</strong></td>
                        <td>${p.wins}</td>
                        <td>${p.winrate}%</td>
                    `;
                    this.leadersBody.appendChild(row);
                });
                this.leadersModal.classList.remove('hidden');
            }
        } catch {
            this.toast('Не удалось загрузить таблицу лидеров', 'error');
        }
    }

    hideLeaders() {
        this.leadersModal.classList.add('hidden');
    }

    toast(text, type = 'info') {
        const t = document.createElement('div');
        t.className = `toast toast-${type}`;
        t.textContent = text;
        this.toastBox.appendChild(t);
        setTimeout(() => t.remove(), 3500);
    }
}

// Запуск игры после загрузки страницы
document.addEventListener('DOMContentLoaded', () => {
    window.game = new Game();
});
