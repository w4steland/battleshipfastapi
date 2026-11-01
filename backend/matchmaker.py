# Управление комнатами, очередью матчей и сетевым боем
import asyncio
import secrets
from datetime import datetime
from typing import Dict, List, Optional, Any, Set, Tuple
from fastapi import WebSocket

from backend.config import PVP_WIN_ELO, PVP_LOSS_ELO, BOT_WIN_ELO, BOT_LOSS_ELO
from backend.database import get_user, update_stats, save_game
from backend.game_engine import (
    check_fleet,
    find_ship,
    get_cells,
    get_halo,
    is_sunk,
    random_fleet
)
from backend.bot import Bot

BOT_ID = -1


class Matchmaker:
    """Менеджер WebSocket-подключений, комнат и игрового процесса."""

    def __init__(self):
        self.conns: Dict[int, WebSocket] = {}
        self.queue: List[int] = []
        self.rooms: Dict[str, Dict[str, Any]] = {}
        self.user_room: Dict[int, str] = {}

    # --- Подключения ---

    async def connect(self, uid: int, ws: WebSocket):
        """Регистрирует новое соединение пользователя."""
        await ws.accept()
        # Если у игрока уже открыта вкладка, мягко закрываем старую
        if uid in self.conns:
            try:
                await self.conns[uid].close(code=1000, reason="Новый вход")
            except Exception:
                pass
        self.conns[uid] = ws

    async def disconnect(self, uid: int):
        """Очищает данные при обрыве соединения или закрытии страницы."""
        if uid in self.conns:
            del self.conns[uid]

        if uid in self.queue:
            self.queue.remove(uid)

        # Проверяем, был ли игрок в активной комнате
        room_id = self.user_room.get(uid)
        if room_id and room_id in self.rooms:
            room = self.rooms[room_id]
            opp_id = room["p2"] if room["p1"] == uid else room["p1"]

            if room["status"] == "playing":
                # Техническая победа оставшемуся игроку
                await self.finish_game(room_id, winner=opp_id, loser=uid, reason="disconnect")
            else:
                # Если игра еще не началась — отменяем
                if opp_id != BOT_ID:
                    await self.send(opp_id, {
                        "type": "opponent_disconnected",
                        "message": "Соперник покинул матч."
                    })
                    if opp_id in self.user_room:
                        del self.user_room[opp_id]
                del self.rooms[room_id]

            if uid in self.user_room:
                del self.user_room[uid]

    async def send(self, uid: int, msg: dict):
        """Отправляет JSON-сообщение игроку, если он в сети."""
        if uid in self.conns:
            try:
                await self.conns[uid].send_json(msg)
            except Exception:
                pass

    # --- Поиск игры ---

    async def find_pvp(self, uid: int):
        """Ставит игрока в очередь или сразу соединяет с ожидающим."""
        if uid in self.queue:
            return

        # Убираем тех, кто успел отключиться
        self.queue = [u for u in self.queue if u in self.conns]

        opp_id = None
        for cand in self.queue:
            if cand != uid and cand in self.conns:
                opp_id = cand
                break

        if opp_id:
            self.queue.remove(opp_id)
            room_id = f"pvp_{secrets.token_hex(6)}"

            u_info = get_user(uid)
            opp_info = get_user(opp_id)

            room = {
                "id": room_id,
                "mode": "pvp",
                "diff": None,
                "p1": uid,
                "p2": opp_id,
                "p1_ready": False,
                "p2_ready": False,
                "p1_ships": [],
                "p2_ships": [],
                "p1_hits": set(),
                "p2_hits": set(),
                "p1_shots": set(),
                "p2_shots": set(),
                "moves": [],
                "turn": uid,
                "status": "setup",
                "bot": None,
                "created_at": datetime.now()
            }

            self.rooms[room_id] = room
            self.user_room[uid] = room_id
            self.user_room[opp_id] = room_id

            await self.send(uid, {
                "type": "match_found",
                "room": room_id,
                "mode": "pvp",
                "opponent": opp_info
            })
            await self.send(opp_id, {
                "type": "match_found",
                "room": room_id,
                "mode": "pvp",
                "opponent": u_info
            })
        else:
            self.queue.append(uid)
            await self.send(uid, {
                "type": "waiting_for_match",
                "message": "Поиск соперника в сети..."
            })

    async def cancel_pvp(self, uid: int):
        """Отменяет поиск PvP-матча."""
        if uid in self.queue:
            self.queue.remove(uid)
        await self.send(uid, {
            "type": "search_cancelled",
            "message": "Поиск отменен."
        })

    async def start_bot(self, uid: int, diff: str = "smart"):
        """Запускает одиночный бой против ИИ бота."""
        room_id = f"bot_{secrets.token_hex(6)}"
        bot = Bot(diff=diff)

        bot_info = {
            "id": BOT_ID,
            "username": "ИИ Адмирал" if diff == "smart" else "ИИ Матрос",
            "elo": 1200 if diff == "smart" else 900,
            "wins": 42,
            "losses": 18,
            "is_bot": True,
            "difficulty": diff
        }

        room = {
            "id": room_id,
            "mode": "bot",
            "diff": diff,
            "p1": uid,
            "p2": BOT_ID,
            "p1_ready": False,
            "p2_ready": True,  # Бот готов сразу
            "p1_ships": [],
            "p2_ships": bot.fleet,
            "p1_hits": set(),
            "p2_hits": set(),
            "p1_shots": set(),
            "p2_shots": set(),
            "moves": [],
            "turn": uid,
            "status": "setup",
            "bot": bot,
            "created_at": datetime.now()
        }

        self.rooms[room_id] = room
        self.user_room[uid] = room_id

        await self.send(uid, {
            "type": "match_found",
            "room": room_id,
            "mode": "bot",
            "opponent": bot_info
        })

    # --- Расстановка кораблей ---

    async def place_ships(self, uid: int, room_id: str, ships: List[dict]):
        """Принимает и проверяет расстановку флота от игрока."""
        if room_id not in self.rooms:
            await self.send(uid, {"type": "error", "message": "Комната не найдена"})
            return

        room = self.rooms[room_id]
        if room["status"] != "setup":
            return

        # Проверка правил
        ok, err = check_fleet(ships)
        if not ok:
            await self.send(uid, {"type": "error", "message": err or "Ошибка расстановки"})
            return

        if room["p1"] == uid:
            room["p1_ships"] = ships
            room["p1_ready"] = True
            opp_id = room["p2"]
        else:
            room["p2_ships"] = ships
            room["p2_ready"] = True
            opp_id = room["p1"]

        # Уведомляем оппонента о готовности
        if opp_id != BOT_ID:
            u_info = get_user(uid)
            name = u_info["username"] if u_info else "Противник"
            await self.send(opp_id, {"type": "player_ready", "username": name})

        # Если оба готовы — начинаем бой
        if room["p1_ready"] and room["p2_ready"]:
            room["status"] = "playing"
            room["turn"] = room["p1"]

            start_msg = {
                "type": "game_start",
                "first_turn": room["turn"],
                "room": room_id
            }
            await self.send(room["p1"], start_msg)
            if room["p2"] != BOT_ID:
                await self.send(room["p2"], start_msg)

    # --- Выстрелы ---

    async def make_move(self, uid: int, room_id: str, x: int, y: int):
        """Обрабатывает залп игрока по координатам (x, y)."""
        if room_id not in self.rooms:
            await self.send(uid, {"type": "error", "message": "Комната не найдена"})
            return

        room = self.rooms[room_id]
        if room["status"] != "playing":
            await self.send(uid, {"type": "error", "message": "Игра не активна"})
            return

        if room["turn"] != uid:
            await self.send(uid, {"type": "error", "message": "Сейчас не ваш ход"})
            return

        # Определяем, кто стреляет, а кто обороняется
        if uid == room["p1"]:
            def_id = room["p2"]
            def_ships = room["p2_ships"]
            shots = room["p1_shots"]
            hits = room["p1_hits"]
        else:
            def_id = room["p1"]
            def_ships = room["p1_ships"]
            shots = room["p2_shots"]
            hits = room["p2_hits"]

        pos = (x, y)
        if pos in shots:
            await self.send(uid, {"type": "error", "message": "Вы уже стреляли сюда"})
            return

        shots.add(pos)

        # Проверяем попадание
        target_ship = find_ship(x, y, def_ships)
        is_hit = target_ship is not None
        sunk = False
        sunk_sz = 0
        sunk_cells = []
        halo_cells = []

        if is_hit:
            hits.add(pos)
            sunk = is_sunk(target_ship, hits)
            if sunk:
                sunk_sz = target_ship["size"]
                sunk_cells = get_cells(target_ship)
                halo_cells = get_halo(sunk_cells)
                # Автоматически исключаем периметр вокруг потопленного корабля
                for h in halo_cells:
                    shots.add((h["x"], h["y"]))

        # Правило повторного хода при попадании
        next_turn = uid if is_hit else def_id
        room["turn"] = next_turn

        room["moves"].append({
            "player": uid,
            "x": x,
            "y": y,
            "hit": is_hit,
            "sunk": sunk,
            "size": sunk_sz,
            "time": datetime.now().isoformat()
        })

        result_msg = {
            "type": "move_result",
            "player_id": uid,
            "x": x,
            "y": y,
            "result": "hit" if is_hit else "miss",
            "ship_destroyed": sunk,
            "ship_size": sunk_sz,
            "destroyed_ship_cells": sunk_cells,
            "halo_cells": halo_cells,
            "next_turn": next_turn,
            "continue_turn": is_hit
        }

        await self.send(room["p1"], result_msg)
        if room["p2"] != BOT_ID:
            await self.send(room["p2"], result_msg)

        # Победа: все 20 палуб уничтожены
        if len(hits) == 20:
            await self.finish_game(room_id, winner=uid, loser=def_id)
            return

        # Если играем с ботом и настал его черед — передаем управление ИИ
        if room["mode"] == "bot" and next_turn == BOT_ID:
            asyncio.create_task(self.bot_turns(room_id))

    async def bot_turns(self, room_id: str):
        """Ходы бота в цикле (пока попадает — стреляет снова с небольшой паузой)."""
        await asyncio.sleep(0.6)  # Пауза для естественности

        while True:
            if room_id not in self.rooms:
                break
            room = self.rooms[room_id]
            if room["status"] != "playing" or room["turn"] != BOT_ID:
                break

            bot: Bot = room["bot"]
            p1_id = room["p1"]
            p1_ships = room["p1_ships"]
            bot_shots = room["p2_shots"]
            bot_hits = room["p2_hits"]

            # Выбор клетки
            x, y = bot.choose_shot()
            pos = (x, y)
            bot_shots.add(pos)

            # Проверка
            target_ship = find_ship(x, y, p1_ships)
            is_hit = target_ship is not None
            sunk = False
            sunk_sz = 0
            sunk_cells = []
            halo_cells = []

            if is_hit:
                bot_hits.add(pos)
                sunk = is_sunk(target_ship, bot_hits)
                if sunk:
                    sunk_sz = target_ship["size"]
                    sunk_cells = get_cells(target_ship)
                    halo_cells = get_halo(sunk_cells)
                    for h in halo_cells:
                        bot_shots.add((h["x"], h["y"]))

            # Бот обновляет свою память
            bot.register_shot(
                x=x, y=y,
                hit=is_hit,
                sunk=sunk,
                sunk_cells=sunk_cells,
                sunk_sz=sunk_sz
            )

            next_turn = BOT_ID if is_hit else p1_id
            room["turn"] = next_turn

            room["moves"].append({
                "player": BOT_ID,
                "x": x,
                "y": y,
                "hit": is_hit,
                "sunk": sunk,
                "size": sunk_sz,
                "time": datetime.now().isoformat()
            })

            result_msg = {
                "type": "move_result",
                "player_id": BOT_ID,
                "x": x,
                "y": y,
                "result": "hit" if is_hit else "miss",
                "ship_destroyed": sunk,
                "ship_size": sunk_sz,
                "destroyed_ship_cells": sunk_cells,
                "halo_cells": halo_cells,
                "next_turn": next_turn,
                "continue_turn": is_hit
            }
            await self.send(p1_id, result_msg)

            # Проверка победы бота
            if len(bot_hits) == 20:
                await self.finish_game(room_id, winner=BOT_ID, loser=p1_id)
                break

            # Если попал — ждем немного и стреляем еще раз
            if is_hit:
                await asyncio.sleep(0.7)
            else:
                break

    # --- Завершение партии ---

    async def finish_game(self, room_id: str, winner: int, loser: int, reason: str = "normal"):
        """Подводит итоги матча, обновляет статистику и сохраняет игру в базу."""
        if room_id not in self.rooms:
            return

        room = self.rooms[room_id]
        room["status"] = "finished"
        is_bot = room["mode"] == "bot"

        # Обновляем ELO в базе
        update_stats(winner, loser, vs_bot=is_bot)

        # Сохраняем матч в историю
        save_game(
            p1=room["p1"],
            p2=room["p2"],
            winner=winner,
            mode=room["mode"],
            diff=room.get("diff"),
            p1_ships=room["p1_ships"],
            p2_ships=room["p2_ships"],
            moves=room["moves"]
        )

        p1_stats = get_user(room["p1"])
        p2_stats = get_user(room["p2"]) if not is_bot else None

        p1_won = winner == room["p1"]
        delta_p1 = (BOT_WIN_ELO if p1_won else BOT_LOSS_ELO) if is_bot else (PVP_WIN_ELO if p1_won else PVP_LOSS_ELO)

        await self.send(room["p1"], {
            "type": "game_over",
            "winner": winner,
            "won": p1_won,
            "elo_change": f"+{delta_p1}" if p1_won else f"-{delta_p1}",
            "reason": reason,
            "user_stats": p1_stats
        })

        if not is_bot and room["p2"] > 0:
            p2_won = winner == room["p2"]
            delta_p2 = PVP_WIN_ELO if p2_won else PVP_LOSS_ELO
            await self.send(room["p2"], {
                "type": "game_over",
                "winner": winner,
                "won": p2_won,
                "elo_change": f"+{delta_p2}" if p2_won else f"-{delta_p2}",
                "reason": reason,
                "user_stats": p2_stats
            })

        # Освобождаем память
        if room["p1"] in self.user_room:
            del self.user_room[room["p1"]]
        if room["p2"] in self.user_room:
            del self.user_room[room["p2"]]
        del self.rooms[room_id]

    # --- Чат ---

    async def send_chat(self, uid: int, room_id: str, text: str):
        """Пересылает текстовое сообщение оппоненту."""
        if room_id not in self.rooms:
            return
        room = self.rooms[room_id]
        clean_text = text.strip()[:150]
        if not clean_text:
            return

        u_info = get_user(uid)
        sender = u_info["username"] if u_info else "Игрок"

        opp_id = room["p2"] if room["p1"] == uid else room["p1"]
        if opp_id != BOT_ID:
            await self.send(opp_id, {
                "type": "chat_message",
                "from": sender,
                "message": clean_text
            })


# Глобальный экземпляр менеджера
matchmaker = Matchmaker()
