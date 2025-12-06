class BattleshipGame {
    constructor() {
        console.log("Инициализация BattleshipGame...");
        this.initElements();
        this.initState();
        this.initEventListeners();
        this.createBoards();
        this.createShipyard();
        this.updateUI();
        console.log("BattleshipGame инициализирован");
    }

    initElements() {
        console.log("Инициализация элементов...");
        
        // Панели
        this.authPanel = document.getElementById('auth-panel');
        this.gameScreen = document.getElementById('game-screen');
        
        // Авторизация
        this.usernameInput = document.getElementById('username');
        this.passwordInput = document.getElementById('password');
        this.loginBtn = document.getElementById('login-btn');
        this.registerBtn = document.getElementById('register-btn');
        this.logoutBtn = document.getElementById('logout-btn');
        
        // Проверяем, что элементы найдены
        if (!this.loginBtn || !this.registerBtn) {
            console.error("Кнопки логина/регистрации не найдены!");
        } else {
            console.log("Кнопки логина/регистрации найдены");
        }
        
        // Игровая информация
        this.playerName = document.getElementById('player-name');
        this.playerRating = document.getElementById('player-rating');
        this.playerWins = document.getElementById('player-wins');
        this.playerLosses = document.getElementById('player-losses');
        
        // Верфь
        this.shipyard = document.getElementById('shipyard');
        this.placedCount = document.getElementById('placed-count');
        
        // Управление
        this.rotateBtn = document.getElementById('rotate-btn');
        this.findMatchBtn = document.getElementById('find-match-btn');
        this.readyBtn = document.getElementById('ready-btn');
        this.gameStatus = document.getElementById('game-status');
        
        // Доски
        this.playerBoard = document.getElementById('player-board');
        this.enemyBoard = document.getElementById('enemy-board');
        
        // Информация
        this.opponentInfo = document.getElementById('opponent-info');
        this.turnInfo = document.getElementById('turn-info');
        this.roomInfo = document.getElementById('room-info');
        
        // Чат
        this.chatMessages = document.getElementById('chat-messages');
        this.chatInput = document.getElementById('chat-input');
        this.sendChatBtn = document.getElementById('send-chat-btn');
        
        // Лог
        this.gameLog = document.getElementById('game-log');
        
        console.log("Инициализация элементов завершена");
    }

    initState() {
        console.log("Инициализация состояния...");
        // Игровое состояние
        this.user = null;
        this.token = null;
        this.room = null;
        this.opponent = null;
        this.gameState = 'setup'; // setup, waiting, playing, finished
        this.currentTurn = null;
        
        // Расстановка кораблей
        this.playerShips = [];
        this.enemyShips = [];
        this.playerBoardData = this.createEmptyBoard();
        this.enemyBoardData = this.createEmptyBoard();
        
        // Корабли для расстановки
        this.shipCounters = {
            1: { total: 4, placed: 0, name: "Катер" },
            2: { total: 3, placed: 0, name: "Эсминец" },
            3: { total: 2, placed: 0, name: "Крейсер" },
            4: { total: 1, placed: 0, name: "Линкор" }
        };
        
        // Перетаскивание
        this.draggingShip = null;
        this.dragSize = 0;
        this.dragVertical = false;
        this.ghostCells = [];
        
        // WebSocket
        this.ws = null;
        console.log("Инициализация состояния завершена");
    }

    createEmptyBoard() {
        return Array(10).fill().map(() => Array(10).fill(null));
    }

    createBoards() {
        console.log("Создание игровых полей...");
        // Создаем поле игрока
        this.createBoard(this.playerBoard, 'player');
        
        // Создаем поле противника
        this.createBoard(this.enemyBoard, 'enemy');
    }

    createBoard(boardElement, type) {
        if (!boardElement) {
            console.error(`Элемент доски ${type} не найден!`);
            return;
        }
        
        boardElement.innerHTML = '';
        
        for (let y = 0; y < 10; y++) {
            for (let x = 0; x < 10; x++) {
                const cell = document.createElement('div');
                cell.className = 'cell';
                cell.dataset.x = x;
                cell.dataset.y = y;
                cell.dataset.type = type;
                
                if (type === 'player') {
                    // Клетки игрока реагируют только на расстановку
                    cell.addEventListener('mouseover', (e) => this.handleCellMouseOver(e, type));
                    cell.addEventListener('mouseout', () => this.handleCellMouseOut());
                    cell.addEventListener('click', (e) => this.handleCellClick(e, type));
                } else {
                    // Клетки противника реагируют на выстрелы
                    cell.addEventListener('click', (e) => this.handleEnemyCellClick(e));
                }
                
                boardElement.appendChild(cell);
            }
        }
    }

    createShipyard() {
        if (!this.shipyard) {
            console.error("Элемент shipyard не найден!");
            return;
        }
        
        this.shipyard.innerHTML = '';
        
        Object.entries(this.shipCounters).forEach(([size, data]) => {
            const counter = document.createElement('div');
            counter.className = 'ship-counter';
            counter.dataset.size = size;
            counter.dataset.placed = data.placed;
            counter.dataset.total = data.total;
            
            const preview = document.createElement('div');
            preview.className = 'ship-preview horizontal';
            
            for (let i = 0; i < size; i++) {
                const cell = document.createElement('div');
                cell.className = `ship-cell-preview size-${size}`;
                preview.appendChild(cell);
            }
            
            const info = document.createElement('div');
            info.className = 'ship-info';
            
            const name = document.createElement('div');
            name.className = 'ship-name';
            name.textContent = data.name;
            
            const count = document.createElement('div');
            count.className = 'ship-count';
            count.textContent = `Осталось: ${data.total - data.placed}`;
            
            info.appendChild(name);
            info.appendChild(count);
            
            counter.appendChild(preview);
            counter.appendChild(info);
            
            counter.addEventListener('mousedown', (e) => this.startShipDrag(e, counter));
            
            this.shipyard.appendChild(counter);
        });
    }

    startShipDrag(e, counter) {
        e.preventDefault();
        
        const size = parseInt(counter.dataset.size);
        const placed = parseInt(counter.dataset.placed);
        const total = parseInt(counter.dataset.total);
        
        if (placed >= total) {
            this.addLog('Все корабли этого типа уже размещены!', 'error');
            return;
        }
        
        if (this.gameState !== 'setup') return;
        
        this.draggingShip = counter;
        this.dragSize = size;
        this.dragVertical = false;
        
        counter.classList.add('active');
        document.body.style.cursor = 'grabbing';
        
        this.addLog(`Взяли ${size}-палубный корабль`, 'system');
    }

    handleCellMouseOver(e, type) {
        if (!this.draggingShip || type !== 'player') return;
        
        const cell = e.target;
        const x = parseInt(cell.dataset.x);
        const y = parseInt(cell.dataset.y);
        
        this.showGhost(x, y);
    }

    handleCellMouseOut() {
        this.clearGhost();
    }

    handleCellClick(e, type) {
        if (!this.draggingShip || type !== 'player' || this.gameState !== 'setup') return;
        
        const cell = e.target;
        const x = parseInt(cell.dataset.x);
        const y = parseInt(cell.dataset.y);
        
        if (this.placeShip(x, y, this.dragSize, this.dragVertical)) {
            this.draggingShip.classList.remove('active');
            this.draggingShip = null;
            document.body.style.cursor = '';
            
            this.updateShipCounters();
            this.updateReadyButton();
        }
    }

    showGhost(x, y) {
        this.clearGhost();
        
        const canPlace = this.canPlaceShip(x, y, this.dragSize, this.dragVertical);
        
        for (let i = 0; i < this.dragSize; i++) {
            const cx = x + (this.dragVertical ? 0 : i);
            const cy = y + (this.dragVertical ? i : 0);
            
            if (cx < 0 || cx >= 10 || cy < 0 || cy >= 10) continue;
            
            const cell = this.getCell(cx, cy, 'player');
            if (cell) {
                cell.classList.add('ghost');
                if (!canPlace) cell.classList.add('bad');
                this.ghostCells.push(cell);
            }
        }
    }

    clearGhost() {
        this.ghostCells.forEach(cell => {
            cell.classList.remove('ghost', 'bad');
        });
        this.ghostCells = [];
    }

    canPlaceShip(x, y, size, vertical) {
        for (let i = 0; i < size; i++) {
            const cx = x + (vertical ? 0 : i);
            const cy = y + (vertical ? i : 0);
            
            if (cx < 0 || cx >= 10 || cy < 0 || cy >= 10) return false;
            if (this.playerBoardData[cy][cx] !== null) return false;
            
            // Проверка соседних клеток
            for (let dy = -1; dy <= 1; dy++) {
                for (let dx = -1; dx <= 1; dx++) {
                    const nx = cx + dx;
                    const ny = cy + dy;
                    
                    if (nx >= 0 && nx < 10 && ny >= 0 && ny < 10) {
                        if (this.playerBoardData[ny][nx] !== null) return false;
                    }
                }
            }
        }
        return true;
    }

    placeShip(x, y, size, vertical) {
        if (!this.canPlaceShip(x, y, size, vertical)) {
            this.addLog('Нельзя разместить корабль здесь!', 'error');
            return false;
        }
        
        // Сохраняем корабль
        const ship = {
            x, y, size, vertical,
            hits: 0,
            cells: []
        };
        
        // Размещаем на доске
        for (let i = 0; i < size; i++) {
            const cx = x + (vertical ? 0 : i);
            const cy = y + (vertical ? i : 0);
            
            this.playerBoardData[cy][cx] = ship;
            ship.cells.push({ x: cx, y: cy, hit: false });
            
            const cell = this.getCell(cx, cy, 'player');
            if (cell) {
                cell.classList.add('ship');
            }
        }
        
        this.playerShips.push(ship);
        this.shipCounters[size].placed++;
        
        this.addLog(`Разместили ${size}-палубный корабль`, 'system');
        return true;
    }

    getCell(x, y, type) {
        return document.querySelector(`.cell[data-x="${x}"][data-y="${y}"][data-type="${type}"]`);
    }

    updateShipCounters() {
        let totalPlaced = 0;
        
        Object.entries(this.shipCounters).forEach(([size, data]) => {
            const counter = this.shipyard.querySelector(`.ship-counter[data-size="${size}"]`);
            if (counter) {
                counter.dataset.placed = data.placed;
                const countElement = counter.querySelector('.ship-count');
                if (countElement) {
                    countElement.textContent = `Осталось: ${data.total - data.placed}`;
                    
                    if (data.placed >= data.total) {
                        counter.classList.add('disabled');
                    } else {
                        counter.classList.remove('disabled');
                    }
                }
            }
            
            totalPlaced += data.placed;
        });
        
        if (this.placedCount) {
            this.placedCount.textContent = totalPlaced;
        }
        return totalPlaced;
    }

    updateReadyButton() {
        const totalPlaced = this.updateShipCounters();
        
        if (this.readyBtn && this.gameStatus) {
            if (totalPlaced === 10) {
                this.readyBtn.disabled = false;
                this.gameStatus.textContent = 'Все корабли размещены!';
            } else {
                this.readyBtn.disabled = true;
                this.gameStatus.textContent = `Размещено: ${totalPlaced}/10 кораблей`;
            }
        }
    }

    handleEnemyCellClick(e) {
        if (this.gameState !== 'playing' || this.currentTurn !== this.user?.id) {
            return;
        }
        
        const cell = e.target;
        const x = parseInt(cell.dataset.x);
        const y = parseInt(cell.dataset.y);
        
        // Отправляем ход через WebSocket
        if (this.ws && this.ws.readyState === WebSocket.OPEN && this.room) {
            this.ws.send(JSON.stringify({
                type: 'move',
                room: this.room,
                x: x,
                y: y
            }));
            
            this.addLog(`Выстрел в (${x}, ${y})`, 'system');
        }
    }

    // Авторизация
       async login(username, password) {
        console.log("Попытка входа:", username);
        try {
            this.addLog('Попытка входа...', 'system');
            const response = await fetch('/api/login', {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                },
                body: JSON.stringify({ username, password })
            });
            
            console.log("Ответ сервера (статус):", response.status);
            
            // Пытаемся получить JSON из ответа, даже если статус не 200
            let data;
            try {
                data = await response.json();
            } catch (error) {
                console.error("Ошибка парсинга JSON:", error);
                // Если не удалось распарсить JSON, создаем объект с ошибкой
                data = { success: false, error: 'Сервер вернул неверный формат данных' };
            }
            
            console.log("Ответ сервера (данные):", data);
            
            if (data.success) {
                this.user = data.user;
                this.token = data.token;
                
                this.showGameScreen();
                this.addLog(`Добро пожаловать, ${this.user.username}!`, 'system');
                
                // Подключаем WebSocket
                this.connectWebSocket();
                
                return true;
            } else {
                // Используем сообщение об ошибке от сервера, если оно есть, или общее
                this.addLog(`Ошибка: ${data.error || 'Неверные учетные данные'}`, 'error');
                return false;
            }
        } catch (error) {
            console.error("Ошибка при входе:", error);
            this.addLog(`Ошибка сети: ${error.message}`, 'error');
            return false;
        }
    }

    async register(username, password) {
        console.log("Попытка регистрации:", username);
        try {
            this.addLog('Попытка регистрации...', 'system');
            const response = await fetch('/api/register', {
                method: 'POST',
                headers: { 
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                },
                body: JSON.stringify({ username, password })
            });
            
            console.log("Ответ сервера (статус):", response.status);
            
            let data;
            try {
                data = await response.json();
            } catch (error) {
                console.error("Ошибка парсинга JSON:", error);
                data = { success: false, error: 'Сервер вернул неверный формат данных' };
            }
            
            console.log("Ответ сервера (данные):", data);
            
            if (data.success) {
                this.addLog('Регистрация успешна! Теперь войдите.', 'system');
                // Очищаем поля
                if (this.usernameInput) this.usernameInput.value = '';
                if (this.passwordInput) this.passwordInput.value = '';
                return true;
            } else {
                this.addLog(`Ошибка: ${data.error || 'Ошибка регистрации'}`, 'error');
                return false;
            }
        } catch (error) {
            console.error("Ошибка при регистрации:", error);
            this.addLog(`Ошибка сети: ${error.message}`, 'error');
            return false;
        }
    }

    // Логирование
    addLog(message, type = 'system') {
        // Всегда выводим в консоль
        console.log(`[${type.toUpperCase()}] ${message}`);
        
        // Добавляем в UI только если элемент существует
        if (this.gameLog) {
            try {
                const entry = document.createElement('div');
                entry.className = `log-entry ${type}`;
                entry.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
                this.gameLog.appendChild(entry);
                this.gameLog.scrollTop = this.gameLog.scrollHeight;
            } catch (error) {
                console.error("Ошибка добавления лога:", error);
            }
        }
    }

    logout() {
        this.user = null;
        this.token = null;
        this.room = null;
        this.opponent = null;
        this.gameState = 'setup';
        
        if (this.ws) {
            this.ws.close();
            this.ws = null;
        }
        
        this.showAuthScreen();
        this.addLog('Вы вышли из системы', 'system');
    }

    showAuthScreen() {
        if (this.authPanel && this.gameScreen) {
            this.authPanel.classList.remove('hidden');
            this.gameScreen.classList.add('hidden');
        }
    }

    showGameScreen() {
        if (this.authPanel && this.gameScreen) {
            this.authPanel.classList.add('hidden');
            this.gameScreen.classList.remove('hidden');
            
            if (this.user && this.playerName) {
                this.playerName.textContent = this.user.username;
                this.playerRating.textContent = this.user.elo;
                this.playerWins.textContent = this.user.wins;
                this.playerLosses.textContent = this.user.losses;
            }
            
            // Сбрасываем игровое состояние
            this.resetGame();
        }
    }

    resetGame() {
        // Сбрасываем доски
        this.playerShips = [];
        this.enemyShips = [];
        this.playerBoardData = this.createEmptyBoard();
        this.enemyBoardData = this.createEmptyBoard();
        
        // Сбрасываем счетчики кораблей
        Object.keys(this.shipCounters).forEach(size => {
            this.shipCounters[size].placed = 0;
        });
        
        // Сбрасываем UI
        this.createBoards();
        this.createShipyard();
        this.updateReadyButton();
        
        // Сбрасываем информацию
        this.room = null;
        this.opponent = null;
        this.currentTurn = null;
        
        if (this.opponentInfo) this.opponentInfo.textContent = 'Противник: не найден';
        if (this.turnInfo) this.turnInfo.textContent = 'Ход: -';
        if (this.roomInfo) this.roomInfo.textContent = 'Комната: -';
        if (this.gameStatus) this.gameStatus.textContent = 'Расставьте корабли';
        
        // Очищаем чат и лог
        if (this.chatMessages) this.chatMessages.innerHTML = '';
    }

    // WebSocket
    connectWebSocket() {
        if (!this.token) return;
        
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${protocol}//${window.location.host}/ws/${this.token}`;
        this.ws = new WebSocket(wsUrl);
        
        this.ws.onopen = () => {
            this.addLog('Подключено к серверу', 'system');
        };
        
        this.ws.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                this.handleWebSocketMessage(data);
            } catch (error) {
                this.addLog('Ошибка обработки сообщения от сервера', 'error');
                console.error('WebSocket parse error:', error);
            }
        };
        
        this.ws.onclose = () => {
            this.addLog('Отключено от сервера', 'error');
            // Переподключаемся через 5 секунд
            setTimeout(() => {
                if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
                    this.connectWebSocket();
                }
            }, 5000);
        };
        
        this.ws.onerror = (error) => {
            this.addLog('Ошибка WebSocket соединения', 'error');
            console.error('WebSocket error:', error);
        };
    }

    handleWebSocketMessage(data) {
        console.log('WebSocket message:', data);
        
        switch (data.type) {
            case 'match_found':
                this.handleMatchFound(data);
                break;
            case 'waiting_for_match':
                this.addLog('Ищем противника...', 'system');
                break;
            case 'game_start':
                this.handleGameStart(data);
                break;
            case 'move_result':
                this.handleMoveResult(data);
                break;
            case 'game_over':
                this.handleGameOver(data);
                break;
            case 'chat_message':
                this.handleChatMessage(data);
                break;
            case 'player_ready':
                this.handlePlayerReady(data);
                break;
            case 'error':
                this.addLog(`Ошибка: ${data.message}`, 'error');
                break;
            default:
                console.log('Unknown message type:', data.type);
        }
    }

    handleMatchFound(data) {
        this.room = data.room;
        this.opponent = data.opponent;
        this.gameState = 'waiting';
        
        if (this.roomInfo) this.roomInfo.textContent = `Комната: ${this.room}`;
        if (this.opponentInfo) this.opponentInfo.textContent = `Противник: ${this.opponent.username} (рейтинг: ${this.opponent.elo})`;
        if (this.gameStatus) this.gameStatus.textContent = 'Ожидание готовности противника...';
        
        this.addLog(`Найден противник: ${this.opponent.username}`, 'system');
        this.addLog('Разместите корабли и нажмите "Готов к бою!"', 'system');
    }

    handleGameStart(data) {
        this.gameState = 'playing';
        this.currentTurn = data.first_turn;
        
        if (this.turnInfo) {
            this.turnInfo.textContent = this.currentTurn === this.user.id ? 
                'Ход: ваш' : 'Ход: противника';
        }
        
        this.addLog('Игра началась!', 'system');
        
        if (this.currentTurn === this.user.id) {
            this.addLog('Ваш ход!', 'system');
        } else {
            this.addLog('Ход противника', 'system');
        }
    }

    // Логирование
    addLog(message, type = 'system') {
        // Всегда выводим в консоль
        console.log(`[${type.toUpperCase()}] ${message}`);
        
        // Добавляем в UI только если элемент существует
        if (this.gameLog) {
            try {
                const entry = document.createElement('div');
                entry.className = `log-entry ${type}`;
                entry.textContent = `[${new Date().toLocaleTimeString()}] ${message}`;
                this.gameLog.appendChild(entry);
                this.gameLog.scrollTop = this.gameLog.scrollHeight;
            } catch (error) {
                console.error("Ошибка добавления лога:", error);
            }
        }
    }

    // Обработчики событий
    initEventListeners() {
        console.log("Инициализация обработчиков событий...");
        
        // Авторизация
        if (this.loginBtn) {
            this.loginBtn.addEventListener('click', () => {
                const username = this.usernameInput ? this.usernameInput.value.trim() : '';
                const password = this.passwordInput ? this.passwordInput.value.trim() : '';
                
                if (username && password) {
                    this.login(username, password);
                } else {
                    this.addLog('Заполните все поля', 'error');
                }
            });
        }
        
        if (this.registerBtn) {
            this.registerBtn.addEventListener('click', () => {
                const username = this.usernameInput ? this.usernameInput.value.trim() : '';
                const password = this.passwordInput ? this.passwordInput.value.trim() : '';
                
                if (username && password) {
                    if (username.length < 3) {
                        this.addLog('Имя пользователя должно быть не менее 3 символов', 'error');
                        return;
                    }
                    if (password.length < 4) {
                        this.addLog('Пароль должен быть не менее 4 символов', 'error');
                        return;
                    }
                    this.register(username, password);
                } else {
                    this.addLog('Заполните все поля', 'error');
                }
            });
        }
        
        if (this.logoutBtn) {
            this.logoutBtn.addEventListener('click', () => {
                this.logout();
            });
        }
        
        // Управление
        if (this.rotateBtn) {
            this.rotateBtn.addEventListener('click', () => {
                if (this.draggingShip) {
                    this.dragVertical = !this.dragVertical;
                    this.addLog('Повернули корабль', 'system');
                }
            });
        }
        
        if (this.findMatchBtn) {
            this.findMatchBtn.addEventListener('click', () => {
                if (this.ws && this.ws.readyState === WebSocket.OPEN) {
                    // Проверяем, все ли корабли расставлены
                    const totalPlaced = this.updateShipCounters();
                    if (totalPlaced !== 10) {
                        this.addLog('Сначала расставьте все корабли!', 'error');
                        return;
                    }
                    
                    this.ws.send(JSON.stringify({
                        type: 'find_match'
                    }));
                    this.addLog('Ищем игру...', 'system');
                    if (this.gameStatus) this.gameStatus.textContent = 'Поиск противника...';
                } else {
                    this.addLog('Нет соединения с сервером', 'error');
                }
            });
        }
        
        if (this.readyBtn) {
            this.readyBtn.addEventListener('click', () => {
                if (this.ws && this.ws.readyState === WebSocket.OPEN && this.room) {
                    const ships = this.playerShips.map(ship => ({
                        x: ship.x,
                        y: ship.y,
                        size: ship.size,
                        vertical: ship.vertical
                    }));
                    
                    this.ws.send(JSON.stringify({
                        type: 'place_ships',
                        room: this.room,
                        ships: ships
                    }));
                    
                    if (this.gameStatus) this.gameStatus.textContent = 'Ожидание противника...';
                    this.readyBtn.disabled = true;
                    this.addLog('Вы готовы к игре!', 'system');
                }
            });
        }
        
        // Чат
        if (this.sendChatBtn) {
            this.sendChatBtn.addEventListener('click', () => {
                this.sendChatMessage();
            });
        }
        
        if (this.chatInput) {
            this.chatInput.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') {
                    this.sendChatMessage();
                }
            });
        }
        
        // Глобальные обработчики
        document.addEventListener('mouseup', () => {
            if (this.draggingShip) {
                this.draggingShip.classList.remove('active');
                this.draggingShip = null;
                document.body.style.cursor = '';
                this.clearGhost();
            }
        });
        
        document.addEventListener('keydown', (e) => {
            if ((e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') && this.draggingShip) {
                e.preventDefault();
                this.dragVertical = !this.dragVertical;
                this.addLog('Повернули корабль (клавиша R)', 'system');
            }
        });
        
        console.log("Обработчики событий инициализированы");
    }

    sendChatMessage() {
        const message = this.chatInput ? this.chatInput.value.trim() : '';
        if (!message) return;
        
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
            this.addLog('Нет соединения с сервером', 'error');
            return;
        }
        
        if (!this.room) {
            this.addLog('Вы не в игре', 'error');
            return;
        }
        
        this.ws.send(JSON.stringify({
            type: 'chat',
            room: this.room,
            message: message
        }));
        
        // Добавляем свое сообщение в чат
        if (this.chatMessages) {
            const messageElement = document.createElement('div');
            messageElement.className = 'chat-message';
            messageElement.innerHTML = `<strong>Вы:</strong> ${message}`;
            this.chatMessages.appendChild(messageElement);
            this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
        }
        
        if (this.chatInput) this.chatInput.value = '';
    }

    handleChatMessage(data) {
        if (this.chatMessages) {
            const messageElement = document.createElement('div');
            messageElement.className = 'chat-message';
            messageElement.innerHTML = `<strong>${data.from}:</strong> ${data.message}`;
            this.chatMessages.appendChild(messageElement);
            this.chatMessages.scrollTop = this.chatMessages.scrollHeight;
        }
    }

    handlePlayerReady(data) {
        this.addLog(`${data.username} готов к игре`, 'system');
    }

    handleMoveResult(data) {
        // Обновляем доску
        const isMyMove = data.player_id === this.user.id;
        const cell = this.getCell(data.x, data.y, isMyMove ? 'enemy' : 'player');
        
        if (cell) {
            if (data.result === 'hit') {
                cell.classList.add('hit');
                this.addLog(`${isMyMove ? 'Вы' : 'Противник'} попали в (${data.x}, ${data.y})!`, 'system');
            } else {
                cell.classList.add('miss');
                this.addLog(`${isMyMove ? 'Вы' : 'Противник'} промахнулись в (${data.x}, ${data.y})`, 'system');
            }
        }
        
        // Обновляем информацию о ходе
        this.currentTurn = data.next_turn;
        if (this.turnInfo) {
            this.turnInfo.textContent = this.currentTurn === this.user.id ? 
                'Ход: ваш' : 'Ход: противника';
        }
        
        if (this.currentTurn === this.user.id) {
            this.addLog('Ваш ход!', 'system');
        }
    }

    handleGameOver(data) {
        this.gameState = 'finished';
        
        if (data.winner === this.user.id) {
            this.addLog('Вы победили! 🎉', 'system');
            if (this.gameStatus) this.gameStatus.textContent = 'Победа!';
        } else {
            this.addLog('Вы проиграли', 'system');
            if (this.gameStatus) this.gameStatus.textContent = 'Поражение';
        }
        
        // Можно показать кнопку "Играть снова"
        setTimeout(() => {
            this.resetGame();
            this.addLog('Игра завершена. Расставьте корабли для новой игры.', 'system');
        }, 3000);
    }

    updateUI() {
        console.log("Обновление UI...");
        // Инициализируем UI
        this.showAuthScreen();
        this.addLog('Добро пожаловать в Морской Бой!', 'system');
        this.addLog('Для начала войдите или зарегистрируйтесь', 'system');
    }
}

// Запуск игры при загрузке страницы
document.addEventListener('DOMContentLoaded', () => {
    console.log("DOM загружен, запуск игры...");
    try {
        window.game = new BattleshipGame();
        console.log('Игра успешно инициализирована');
    } catch (error) {
        console.error('Ошибка инициализации игры:', error);
        alert('Ошибка загрузки игры. Проверьте консоль для деталей.');
    }
});