# Морской бой (Battleship)

Классический «Морской бой» с мультиплеером по WebSocket в реальном времени и одиночной игрой против бота. Стек: **FastAPI** + **Vanilla JS**.

## Особенности
* **Хеширование паролей:** `PBKDF2-HMAC-SHA256` со случайной солью (100 000 итераций).
* **Обработка дисконнектов:** при закрытии вкладки или обрыве связи комната сразу закрывается, а оставшемуся игроку засчитывается победа.
* **База данных:** SQLite в режиме WAL (Write-Ahead Logging) для быстрой параллельной записи без блокировок.

## Стек технологий
* **Backend:** Python 3.10+, FastAPI, Uvicorn, WebSockets, SQLite3, Pydantic v2.
* **Frontend:** Vanilla JavaScript (ES6+), HTML5, CSS3.

## Структура проекта
```text
├── backend/
│   ├── auth.py          # Хеширование паролей и токены
│   ├── bot.py           # Логика и алгоритм бота
│   ├── config.py        # Константы и правила флота
│   ├── database.py      # SQLite (WAL), профили, история игр
│   ├── game_engine.py   # Механика морского боя и валидация
│   └── matchmaker.py    # WebSocket-комнаты и обработка ходов
├── static/
│   ├── battleship.js    # Клиентская часть (SPA)
│   ├── index.html       # Разметка экрана
│   └── style.css        # Стили
├── battleship.db        # База данных SQLite
├── requirements.txt     # Зависимости Python
└── server.py            # Точка входа
```

## Запуск
```bash
pip install -r requirements.txt
python server.py
```
Сервер будет доступен по адресу: **http://localhost:8000**
