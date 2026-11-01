# Главный сервер игры "Морской бой" (FastAPI + WebSockets)
import os
import logging
from contextlib import asynccontextmanager
from typing import Optional

from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, Header
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import uvicorn

from backend.config import STATIC_DIR
from backend.database import (
    init_db,
    find_user,
    get_user,
    add_user,
    get_leaders,
    save_session,
    get_user_by_token,
    drop_session
)
from backend.auth import hash_password, verify_password, make_token
from backend.game_engine import random_fleet
from backend.matchmaker import matchmaker

# Настройка логирования
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
log = logging.getLogger("battleship")


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Инициализация базы данных при старте приложения."""
    log.info("Инициализация базы данных...")
    init_db()
    log.info("Сервер готов к работе.")
    yield
    log.info("Сервер остановлен.")


app = FastAPI(title="Морской Бой", lifespan=lifespan)

# Разрешаем запросы (CORS)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Подключение статических файлов (HTML, CSS, JS)
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


# Схема для входа и регистрации
class UserAuth(BaseModel):
    username: str = Field(..., min_length=3, max_length=24)
    password: str = Field(..., min_length=4, max_length=64)


# --- REST API ---

@app.get("/")
async def index():
    """Отдает главную страницу игры."""
    return FileResponse(STATIC_DIR / "index.html")


@app.post("/api/register")
async def register(form: UserAuth):
    """Регистрация нового игрока."""
    name = form.username.strip()
    if find_user(name):
        return JSONResponse({"success": False, "error": "Такой позывной уже занят"}, status_code=400)

    pwd_hash, salt = hash_password(form.password)
    user = add_user(name, pwd_hash, salt)
    token = make_token(user["id"])
    save_session(token, user["id"])

    log.info("Зарегистрирован новый игрок: %s (id: %d)", name, user["id"])
    return {"success": True, "user": user, "token": token}


@app.post("/api/login")
async def login(form: UserAuth):
    """Вход существующего игрока по паролю."""
    user = find_user(form.username.strip())
    if not user:
        return JSONResponse({"success": False, "error": "Неверный логин или пароль"}, status_code=401)

    if not verify_password(form.password, user["password"], user.get("salt"), user["id"]):
        return JSONResponse({"success": False, "error": "Неверный логин или пароль"}, status_code=401)

    token = make_token(user["id"])
    save_session(token, user["id"])

    # Убираем пароль и соль из ответа
    user_info = {
        "id": user["id"],
        "username": user["username"],
        "elo": user["elo"],
        "wins": user["wins"],
        "losses": user["losses"],
        "bot_wins": user.get("bot_wins", 0),
        "bot_losses": user.get("bot_losses", 0)
    }

    log.info("Игрок вошел в систему: %s (id: %d)", user["username"], user["id"])
    return {"success": True, "user": user_info, "token": token}


@app.get("/api/me")
async def get_me(token: Optional[str] = Header(None, alias="X-Auth-Token")):
    """Проверяет валидность сессии и возвращает данные игрока."""
    if not token:
        raise HTTPException(status_code=401, detail="Токен отсутствует")

    user = get_user_by_token(token)
    if not user:
        raise HTTPException(status_code=401, detail="Сессия истекла")

    return {"success": True, "user": user}


@app.post("/api/logout")
async def logout(token: Optional[str] = Header(None, alias="X-Auth-Token")):
    """Завершает сессию и удаляет токен."""
    if token:
        drop_session(token)
    return {"success": True}


@app.get("/api/leaderboard")
async def leaderboard():
    """Возвращает топ-10 командиров флота."""
    return {"success": True, "leaderboard": get_leaders(10)}


@app.get("/api/fleet/random")
async def get_random_fleet():
    """Возвращает сгенерированную случайную расстановку 10 кораблей."""
    return {"success": True, "ships": random_fleet()}


# --- WebSocket соединение для боя ---

@app.websocket("/ws/{token}")
async def ws_handler(ws: WebSocket, token: str):
    """
    Обработчик реального времени: поиск соперника,
    ход боя, выстрелы и обмен сообщениями.
    """
    user = get_user_by_token(token)

    # Запасной вариант для старых токенов
    if not user and token.startswith("user_"):
        parts = token.split("_")
        if len(parts) >= 2 and parts[1].isdigit():
            user = get_user(int(parts[1]))
            if user:
                save_session(token, user["id"])

    if not user:
        await ws.close(code=1008, reason="Неверный токен")
        return

    uid = user["id"]
    await matchmaker.connect(uid, ws)
    log.info("Игрок подключился к сокету: %s (id: %d)", user["username"], uid)

    try:
        while True:
            data = await ws.receive_json()
            kind = data.get("type")

            if kind == "find_match":
                await matchmaker.find_pvp(uid)

            elif kind == "cancel_search":
                await matchmaker.cancel_pvp(uid)

            elif kind == "start_bot":
                diff = data.get("difficulty", "smart")
                await matchmaker.start_bot(uid, diff=diff)

            elif kind == "place_ships":
                room_id = data.get("room")
                ships = data.get("ships", [])
                await matchmaker.place_ships(uid, room_id, ships)

            elif kind == "move":
                room_id = data.get("room")
                x, y = data.get("x"), data.get("y")
                if room_id and isinstance(x, int) and isinstance(y, int):
                    await matchmaker.make_move(uid, room_id, x, y)

            elif kind == "chat":
                room_id = data.get("room")
                text = data.get("message", "")
                if room_id and text:
                    await matchmaker.send_chat(uid, room_id, text)

    except WebSocketDisconnect:
        log.info("Сокет отключен (id: %d)", uid)
        await matchmaker.disconnect(uid)
    except Exception as err:
        log.error("Ошибка в сокете (id: %d): %s", uid, err)
        await matchmaker.disconnect(uid)


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    log.info("Запуск сервера игры на порту %d", port)
    uvicorn.run("server:app", host="0.0.0.0", port=port, reload=True)
