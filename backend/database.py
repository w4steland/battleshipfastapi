# Работа с базой данных SQLite
import sqlite3
import json
from datetime import datetime
from typing import Optional, List, Dict, Any
from contextlib import contextmanager

from backend.config import (
    DB_PATH, BASE_ELO,
    PVP_WIN_ELO, PVP_LOSS_ELO,
    BOT_WIN_ELO, BOT_LOSS_ELO
)


@contextmanager
def get_db():
    """Контекстный менеджер для безопасного подключения к SQLite."""
    conn = sqlite3.connect(str(DB_PATH), timeout=10.0)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db():
    """Создает таблицы и накатывает миграции, если их еще нет."""
    with get_db() as conn:
        cur = conn.cursor()

        # Включаем WAL-режим для быстрой одновременной записи
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA foreign_keys=ON")

        # Таблица игроков
        cur.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            salt TEXT,
            elo INTEGER DEFAULT 1000,
            wins INTEGER DEFAULT 0,
            losses INTEGER DEFAULT 0,
            bot_wins INTEGER DEFAULT 0,
            bot_losses INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """)

        # Проверяем колонки, если база уже существовала
        cur.execute("PRAGMA table_info(users)")
        cols = {row["name"] for row in cur.fetchall()}
        if "salt" not in cols:
            cur.execute("ALTER TABLE users ADD COLUMN salt TEXT")
        if "bot_wins" not in cols:
            cur.execute("ALTER TABLE users ADD COLUMN bot_wins INTEGER DEFAULT 0")
        if "bot_losses" not in cols:
            cur.execute("ALTER TABLE users ADD COLUMN bot_losses INTEGER DEFAULT 0")

        # Активные сессии
        cur.execute("""
        CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
        )
        """)

        # Архив сыгранных матчей
        cur.execute("""
        CREATE TABLE IF NOT EXISTS games (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            player1_id INTEGER,
            player2_id INTEGER,
            winner_id INTEGER,
            mode TEXT DEFAULT 'pvp',
            difficulty TEXT,
            player1_ships TEXT,
            player2_ships TEXT,
            moves TEXT,
            started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            ended_at TIMESTAMP
        )
        """)


# --- Игроки ---

def get_user(uid: int) -> Optional[Dict[str, Any]]:
    """Находит игрока по ID."""
    with get_db() as conn:
        cur = conn.cursor()
        cur.execute(
            "SELECT id, username, elo, wins, losses, bot_wins, bot_losses, created_at FROM users WHERE id = ?",
            (uid,)
        )
        row = cur.fetchone()
        return dict(row) if row else None


def find_user(username: str) -> Optional[Dict[str, Any]]:
    """Ищет игрока по логину (вместе с хешем пароля)."""
    with get_db() as conn:
        cur = conn.cursor()
        cur.execute(
            "SELECT id, username, password, salt, elo, wins, losses, bot_wins, bot_losses FROM users WHERE username = ?",
            (username,)
        )
        row = cur.fetchone()
        return dict(row) if row else None


def add_user(username: str, pwd_hash: str, salt: str) -> Dict[str, Any]:
    """Регистрирует нового игрока со стартовым рейтингом."""
    with get_db() as conn:
        cur = conn.cursor()
        cur.execute(
            "INSERT INTO users (username, password, salt, elo, wins, losses) VALUES (?, ?, ?, ?, 0, 0)",
            (username, pwd_hash, salt, BASE_ELO)
        )
        uid = cur.lastrowid
        cur.execute(
            "SELECT id, username, elo, wins, losses, bot_wins, bot_losses FROM users WHERE id = ?",
            (uid,)
        )
        return dict(cur.fetchone())


def update_password(uid: int, pwd_hash: str, salt: str):
    """Обновляет пароль и соль игрока."""
    with get_db() as conn:
        cur = conn.cursor()
        cur.execute(
            "UPDATE users SET password = ?, salt = ? WHERE id = ?",
            (pwd_hash, salt, uid)
        )


def update_stats(winner_id: int, loser_id: int, vs_bot: bool = False):
    """Обновляет ELO и счетчик побед/поражений для победителя и проигравшего."""
    with get_db() as conn:
        cur = conn.cursor()
        win_delta = BOT_WIN_ELO if vs_bot else PVP_WIN_ELO
        loss_delta = BOT_LOSS_ELO if vs_bot else PVP_LOSS_ELO

        # Начисляем победителю
        if winner_id > 0:
            field = "bot_wins" if vs_bot else "wins"
            cur.execute(f"""
                UPDATE users 
                SET {field} = {field} + 1, elo = elo + ?
                WHERE id = ?
            """, (win_delta, winner_id))

        # Списываем у проигравшего (не даем упасть ниже 100)
        if loser_id > 0:
            field = "bot_losses" if vs_bot else "losses"
            cur.execute(f"""
                UPDATE users 
                SET {field} = {field} + 1, elo = MAX(100, elo - ?)
                WHERE id = ?
            """, (loss_delta, loser_id))


def get_leaders(limit: int = 10) -> List[Dict[str, Any]]:
    """Возвращает топ игроков по рейтингу ELO."""
    with get_db() as conn:
        cur = conn.cursor()
        cur.execute("""
            SELECT id, username, elo, wins, losses, bot_wins, bot_losses
            FROM users
            ORDER BY elo DESC, wins DESC
            LIMIT ?
        """, (limit,))
        rows = cur.fetchall()

        leaders = []
        for r in rows:
            u = dict(r)
            total = u["wins"] + u["losses"]
            u["winrate"] = round((u["wins"] / total * 100) if total > 0 else 0, 1)
            leaders.append(u)
        return leaders


# --- Сессии ---

def save_session(token: str, uid: int):
    """Привязывает токен к пользователю."""
    with get_db() as conn:
        cur = conn.cursor()
        cur.execute(
            "INSERT OR REPLACE INTO sessions (token, user_id) VALUES (?, ?)",
            (token, uid)
        )


def get_user_by_token(token: str) -> Optional[Dict[str, Any]]:
    """Находит игрока по токену сессии."""
    with get_db() as conn:
        cur = conn.cursor()
        cur.execute("""
            SELECT u.id, u.username, u.elo, u.wins, u.losses, u.bot_wins, u.bot_losses
            FROM sessions s
            JOIN users u ON s.user_id = u.id
            WHERE s.token = ?
        """, (token,))
        row = cur.fetchone()
        return dict(row) if row else None


def drop_session(token: str):
    """Удаляет сессию при выходе."""
    with get_db() as conn:
        cur = conn.cursor()
        cur.execute("DELETE FROM sessions WHERE token = ?", (token,))


# --- История матчей ---

def save_game(
    p1: int,
    p2: int,
    winner: int,
    mode: str,
    diff: Optional[str],
    p1_ships: list,
    p2_ships: list,
    moves: list
):
    """Сохраняет сыгранную партию в историю."""
    try:
        with get_db() as conn:
            cur = conn.cursor()
            cur.execute("""
                INSERT INTO games 
                (player1_id, player2_id, winner_id, mode, difficulty, player1_ships, player2_ships, moves, ended_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (
                p1, p2, winner, mode, diff,
                json.dumps(p1_ships),
                json.dumps(p2_ships),
                json.dumps(moves),
                datetime.now().isoformat()
            ))
    except Exception as err:
        print(f"Ошибка при записи матча: {err}")
