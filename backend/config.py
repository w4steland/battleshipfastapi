# Конфигурация и основные константы игры
import os
from pathlib import Path

# Пути к папкам и файлам
BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"
DB_PATH = BASE_DIR / "battleship.db"

# Параметры игрового поля
BOARD_SIZE = 10
LETTERS = ["А", "Б", "В", "Г", "Д", "Е", "Ж", "З", "И", "К"]

# Состав флота: размер корабля -> количество
FLEET = {
    4: 1,  # 1 четырехпалубный (линкор)
    3: 2,  # 2 трехпалубных (крейсер)
    2: 3,  # 3 двухпалубных (эсминец)
    1: 4   # 4 однопалубных (катер)
}

TOTAL_SHIPS = sum(FLEET.values())  # 10 кораблей
TOTAL_DECKS = sum(sz * cnt for sz, cnt in FLEET.items())  # 20 палуб

# Начисление и списание очков ELO
BASE_ELO = 1000
PVP_WIN_ELO = 15
PVP_LOSS_ELO = 10
BOT_WIN_ELO = 8
BOT_LOSS_ELO = 5
