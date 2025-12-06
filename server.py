from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse, JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
import uvicorn
import asyncio
import json
import sqlite3
import hashlib
import secrets
from typing import Dict, List, Optional
from datetime import datetime
from pydantic import BaseModel
import os

app = FastAPI()

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Статические файлы
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_DIR = os.path.join(BASE_DIR, "static")
os.makedirs(STATIC_DIR, exist_ok=True)
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

# Модели
class RegisterRequest(BaseModel):
    username: str
    password: str

class LoginRequest(BaseModel):
    username: str
    password: str

# БД
DB_PATH = os.path.join(BASE_DIR, "battleship.db")

def init_db():
    """Инициализация базы данных"""
    print(f"Инициализация базы данных: {DB_PATH}")
    
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    # Создаем таблицу users
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        elo INTEGER DEFAULT 1000,
        wins INTEGER DEFAULT 0,
        losses INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
    """)
    
    # Создаем таблицу games
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS games (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        player1_id INTEGER,
        player2_id INTEGER,
        winner_id INTEGER,
        player1_ships TEXT,
        player2_ships TEXT,
        moves TEXT,
        started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        ended_at TIMESTAMP,
        FOREIGN KEY(player1_id) REFERENCES users(id),
        FOREIGN KEY(player2_id) REFERENCES users(id),
        FOREIGN KEY(winner_id) REFERENCES users(id)
    )
    """)
    
    conn.commit()
    conn.close()
    print("База данных успешно инициализирована")

def hash_password(password: str) -> str:
    return hashlib.sha256(password.encode()).hexdigest()

def create_user(username: str, password: str) -> Optional[dict]:
    try:
        print(f"Создание пользователя: {username}")
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        cursor.execute(
            "INSERT INTO users (username, password) VALUES (?, ?)",
            (username, hash_password(password))
        )
        conn.commit()
        user_id = cursor.lastrowid
        
        # Получаем созданного пользователя
        cursor.execute(
            "SELECT id, username, elo, wins, losses FROM users WHERE id = ?",
            (user_id,)
        )
        user = cursor.fetchone()
        conn.close()
        
        if user:
            result = {
                "id": user[0],
                "username": user[1],
                "elo": user[2],
                "wins": user[3],
                "losses": user[4]
            }
            print(f"Пользователь создан: {result}")
            return result
        return None
    except sqlite3.IntegrityError as e:
        print(f"Пользователь уже существует: {e}")
        return None
    except Exception as e:
        print(f"Ошибка создания пользователя: {e}")
        return None

def get_user_by_credentials(username: str, password: str) -> Optional[dict]:
    try:
        print(f"Поиск пользователя: {username}")
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        
        cursor.execute(
            "SELECT id, username, elo, wins, losses FROM users WHERE username = ? AND password = ?",
            (username, hash_password(password))
        )
        
        row = cursor.fetchone()
        conn.close()
        
        if row:
            result = {
                "id": row[0],
                "username": row[1],
                "elo": row[2],
                "wins": row[3],
                "losses": row[4]
            }
            print(f"Пользователь найден: {result}")
            return result
        print(f"Пользователь не найден: {username}")
        return None
    except Exception as e:
        print(f"Ошибка получения пользователя: {e}")
        return None

def get_user_by_id(user_id: int) -> Optional[dict]:
    try:
        conn = sqlite3.connect(DB_PATH)
        cursor = conn.cursor()
        
        cursor.execute(
            "SELECT id, username, elo, wins, losses FROM users WHERE id = ?",
            (user_id,)
        )
        
        row = cursor.fetchone()
        conn.close()
        
        if row:
            return {
                "id": row[0],
                "username": row[1],
                "elo": row[2],
                "wins": row[3],
                "losses": row[4]
            }
        return None
    except Exception as e:
        print(f"Ошибка получения пользователя по ID: {e}")
        return None

# Менеджер соединений
class ConnectionManager:
    def __init__(self):
        self.active_connections: Dict[int, WebSocket] = {}
        self.waiting_players: List[int] = []
        self.game_rooms: Dict[str, Dict] = {}
    
    async def connect(self, user_id: int, websocket: WebSocket):
        await websocket.accept()
        self.active_connections[user_id] = websocket
    
    def disconnect(self, user_id: int):
        if user_id in self.active_connections:
            del self.active_connections[user_id]
        
        # Удаляем из очереди ожидания
        if user_id in self.waiting_players:
            self.waiting_players.remove(user_id)
        
        # Завершаем игры с этим игроком
        for room_id, room in list(self.game_rooms.items()):
            if user_id in [room['player1'], room['player2']]:
                self.end_game(room_id, user_id)
    
    async def send_to_user(self, user_id: int, message: dict):
        if user_id in self.active_connections:
            try:
                await self.active_connections[user_id].send_json(message)
            except:
                pass
    
    async def find_match(self, user_id: int) -> Optional[str]:
        if user_id in self.waiting_players:
            return None
        
        if self.waiting_players:
            opponent_id = self.waiting_players.pop(0)
            
            # Создаем комнату
            room_id = f"room_{secrets.token_hex(8)}"
            self.game_rooms[room_id] = {
                "player1": user_id,
                "player2": opponent_id,
                "player1_ready": False,
                "player2_ready": False,
                "player1_ships": None,
                "player2_ships": None,
                "status": "waiting",
                "turn": user_id,  # Первый ходит тот, кто создал комнату
                "moves": []
            }
            
            # Уведомляем игроков
            opponent_info = get_user_by_id(opponent_id)
            await self.send_to_user(user_id, {
                "type": "match_found",
                "room": room_id,
                "opponent": opponent_info
            })
            
            user_info = get_user_by_id(user_id)
            await self.send_to_user(opponent_id, {
                "type": "match_found",
                "room": room_id,
                "opponent": user_info
            })
            
            return room_id
        else:
            self.waiting_players.append(user_id)
            await self.send_to_user(user_id, {
                "type": "waiting_for_match"
            })
            return None
    
    async def place_ships(self, user_id: int, room_id: str, ships: List[dict]):
        if room_id not in self.game_rooms:
            return False
        
        room = self.game_rooms[room_id]
        
        if room["player1"] == user_id:
            room["player1_ships"] = ships
            room["player1_ready"] = True
            opponent_id = room["player2"]
        else:
            room["player2_ships"] = ships
            room["player2_ready"] = True
            opponent_id = room["player1"]
        
        # Уведомляем оппонента
        user_info = get_user_by_id(user_id)
        await self.send_to_user(opponent_id, {
            "type": "player_ready",
            "username": user_info["username"]
        })
        
        # Если оба готовы, начинаем игру
        if room["player1_ready"] and room["player2_ready"]:
            room["status"] = "playing"
            
            # Уведомляем обоих игроков
            await self.send_to_user(room["player1"], {
                "type": "game_start",
                "first_turn": room["turn"]
            })
            
            await self.send_to_user(room["player2"], {
                "type": "game_start",
                "first_turn": room["turn"]
            })
        
        return True
    
    def end_game(self, room_id: str, disconnected_user_id: int = None):
        if room_id in self.game_rooms:
            room = self.game_rooms[room_id]
            
            # Определяем победителя
            if disconnected_user_id:
                winner_id = room["player2"] if disconnected_user_id == room["player1"] else room["player1"]
            else:
                # Здесь должна быть логика определения победителя по ходам
                winner_id = room["player1"]  # Временно
            
            # Сохраняем игру в БД
            self.save_game(room_id, room, winner_id)
            
            # Уведомляем игроков
            asyncio.create_task(self.send_to_user(room["player1"], {
                "type": "game_over",
                "winner": winner_id
            }))
            
            asyncio.create_task(self.send_to_user(room["player2"], {
                "type": "game_over",
                "winner": winner_id
            }))
            
            del self.game_rooms[room_id]
    
    def save_game(self, room_id: str, room: dict, winner_id: int):
        try:
            conn = sqlite3.connect(DB_PATH)
            cursor = conn.cursor()
            
            cursor.execute("""
            INSERT INTO games 
            (player1_id, player2_id, winner_id, player1_ships, player2_ships, moves, ended_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """, (
                room["player1"],
                room["player2"],
                winner_id,
                json.dumps(room["player1_ships"]),
                json.dumps(room["player2_ships"]),
                json.dumps(room["moves"]),
                datetime.now().isoformat()
            ))
            
            # Обновляем статистику
            if winner_id == room["player1"]:
                cursor.execute("UPDATE users SET wins = wins + 1 WHERE id = ?", (room["player1"],))
                cursor.execute("UPDATE users SET losses = losses + 1 WHERE id = ?", (room["player2"],))
            else:
                cursor.execute("UPDATE users SET wins = wins + 1 WHERE id = ?", (room["player2"],))
                cursor.execute("UPDATE users SET losses = losses + 1 WHERE id = ?", (room["player1"],))
            
            conn.commit()
            conn.close()
        except Exception as e:
            print(f"Ошибка сохранения игры: {e}")

manager = ConnectionManager()

# Событие запуска приложения
@app.on_event("startup")
async def startup_event():
    """Инициализация при запуске"""
    print("Запуск сервера Морской Бой")
    init_db()

# HTTP endpoints
@app.post("/api/register")
async def register(request: RegisterRequest):
    print(f"Запрос регистрации: username={request.username}")
    user = create_user(request.username, request.password)
    print(f"Результат create_user: {user}")
    
    if user:
        return JSONResponse({
            "success": True,
            "user": user,
            "token": f"user_{user['id']}_{secrets.token_hex(8)}"
        })
    else:
        return JSONResponse({
            "success": False,
            "error": "Пользователь уже существует"
        }, status_code=400)

@app.post("/api/login")
async def login(request: LoginRequest):
    print(f"Запрос входа: username={request.username}")
    user = get_user_by_credentials(request.username, request.password)
    print(f"Результат get_user_by_credentials: {user}")
    
    if user:
        return JSONResponse({
            "success": True,
            "user": user,
            "token": f"user_{user['id']}_{secrets.token_hex(8)}"
        })
    else:
        return JSONResponse({
            "success": False,
            "error": "Неверное имя пользователя или пароль"
        }, status_code=401)

# WebSocket endpoint
@app.websocket("/ws/{token}")
async def websocket_endpoint(websocket: WebSocket, token: str):
    try:
        parts = token.split("_")
        if len(parts) < 3 or parts[0] != "user":
            await websocket.close(code=1008, reason="Invalid token")
            return
        
        user_id = int(parts[1])
        user = get_user_by_id(user_id)
        
        if not user:
            await websocket.close(code=1008, reason="User not found")
            return
        
        await manager.connect(user_id, websocket)
        
        try:
            while True:
                data = await websocket.receive_json()
                
                if data["type"] == "find_match":
                    await manager.find_match(user_id)
                
                elif data["type"] == "place_ships":
                    room_id = data.get("room")
                    ships = data.get("ships", [])
                    await manager.place_ships(user_id, room_id, ships)
                
                elif data["type"] == "move":
                    room_id = data.get("room")
                    x = data.get("x")
                    y = data.get("y")
                    
                    if room_id in manager.game_rooms:
                        room = manager.game_rooms[room_id]
                        
                        # Проверяем, чей сейчас ход
                        if room["turn"] != user_id:
                            await manager.send_to_user(user_id, {
                                "type": "error",
                                "message": "Не ваш ход"
                            })
                            continue
                        
                        # Сохраняем ход
                        room["moves"].append({
                            "player": user_id,
                            "x": x,
                            "y": y,
                            "timestamp": datetime.now().isoformat()
                        })
                        
                        # Меняем ход
                        room["turn"] = room["player2"] if user_id == room["player1"] else room["player1"]
                        
                        # Отправляем результат обоим игрокам
                        for player_id in [room["player1"], room["player2"]]:
                            await manager.send_to_user(player_id, {
                                "type": "move_result",
                                "player_id": user_id,
                                "x": x,
                                "y": y,
                                "result": "hit",  # Временная заглушка
                                "next_turn": room["turn"]
                            })
                
                elif data["type"] == "chat":
                    room_id = data.get("room")
                    message = data.get("message", "")
                    
                    if room_id in manager.game_rooms:
                        room = manager.game_rooms[room_id]
                        opponent_id = room["player2"] if user_id == room["player1"] else room["player1"]
                        
                        await manager.send_to_user(opponent_id, {
                            "type": "chat_message",
                            "from": user["username"],
                            "message": message
                        })
        
        except WebSocketDisconnect:
            manager.disconnect(user_id)
    
    except Exception as e:
        print(f"WebSocket error: {e}")
        manager.disconnect(user_id)

# Отладочные эндпоинты
@app.get("/debug/db")
async def debug_db():
    """Отладочный эндпоинт для проверки базы данных"""
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    
    # Проверяем таблицы
    cursor.execute("SELECT name FROM sqlite_master WHERE type='table'")
    tables = cursor.fetchall()
    
    users = []
    if tables:
        # Получаем пользователей
        cursor.execute("SELECT id, username, elo, wins, losses FROM users")
        users = cursor.fetchall()
    
    conn.close()
    
    return {
        "tables": [table[0] for table in tables],
        "users": [
            {
                "id": user[0],
                "username": user[1],
                "elo": user[2],
                "wins": user[3],
                "losses": user[4]
            } for user in users
        ],
        "db_path": DB_PATH
    }

@app.post("/api/test/register")
async def test_register():
    """Тестовый эндпоинт для регистрации"""
    import secrets
    test_username = f"test_user_{secrets.token_hex(4)}"
    test_password = "test123"
    
    user = create_user(test_username, test_password)
    
    if user:
        return JSONResponse({
            "success": True,
            "user": user,
            "message": f"Пользователь {test_username} создан"
        })
    else:
        return JSONResponse({
            "success": False,
            "error": "Не удалось создать пользователя"
        }, status_code=400)

@app.post("/api/test/login")
async def test_login():
    """Тестовый эндпоинт для входа"""
    # Получаем первого пользователя из БД
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()
    cursor.execute("SELECT username FROM users LIMIT 1")
    row = cursor.fetchone()
    conn.close()
    
    if row:
        username = row[0]
        return JSONResponse({
            "success": True,
            "message": f"Найден пользователь: {username}"
        })
    else:
        return JSONResponse({
            "success": False,
            "error": "Нет пользователей в БД"
        }, status_code=404)

# Главная страница
@app.get("/")
async def get():
    return FileResponse(os.path.join(STATIC_DIR, "index.html"))

if __name__ == "__main__":
    # Инициализация БД при прямом запуске
    init_db()
    uvicorn.run("server:app", host="0.0.0.0", port=8000, reload=True)