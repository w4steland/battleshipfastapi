# Игровая механика: валидация кораблей, расчет попаданий и ореола
import random
from typing import List, Dict, Tuple, Optional, Set
from backend.config import BOARD_SIZE, FLEET, TOTAL_SHIPS


def get_cells(ship: Dict) -> List[Dict[str, int]]:
    """Возвращает все координаты клеток, которые занимает корабль."""
    x = ship["x"]
    y = ship["y"]
    sz = ship["size"]
    vert = ship["vertical"]
    cells = []
    for i in range(sz):
        cx = x if vert else x + i
        cy = y + i if vert else y
        cells.append({"x": cx, "y": cy})
    return cells


def get_halo(cells: List[Dict[str, int]]) -> List[Dict[str, int]]:
    """
    Вычисляет периметр (ореол) вокруг клеток корабля.
    Сами клетки корабля исключаются. Координаты ограничены полем 0..9.
    """
    ship_coords = {(c["x"], c["y"]) for c in cells}
    halo = set()

    for c in cells:
        cx, cy = c["x"], c["y"]
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                nx, ny = cx + dx, cy + dy
                if 0 <= nx < BOARD_SIZE and 0 <= ny < BOARD_SIZE:
                    if (nx, ny) not in ship_coords:
                        halo.add((nx, ny))

    return [{"x": x, "y": y} for x, y in sorted(halo)]


def check_fleet(ships: List[Dict]) -> Tuple[bool, Optional[str]]:
    """
    Проверяет расстановку по правилам классического морского боя:
    - Ровно 10 кораблей: 1x4, 2x3, 3x2, 4x1.
    - Никакой корабль не выходит за границы поля.
    - Корабли не касаются друг друга (даже углами).
    """
    if not isinstance(ships, list) or len(ships) != TOTAL_SHIPS:
        return False, f"Во флоте должно быть ровно {TOTAL_SHIPS} кораблей."

    # Считаем количество каждого типа
    counts = {4: 0, 3: 0, 2: 0, 1: 0}
    for s in ships:
        sz = s.get("size")
        if sz not in counts:
            return False, f"Недопустимый размер корабля: {sz}."
        counts[sz] += 1

    for sz, expected in FLEET.items():
        if counts[sz] != expected:
            return False, f"Нужно {expected} шт. для {sz}-палубных (сейчас {counts[sz]})."

    # Проверяем границы и дистанцию в 1 клетку между кораблями
    occupied: Set[Tuple[int, int]] = set()
    buffer_zone: Set[Tuple[int, int]] = set()

    for s in ships:
        x, y, sz, vert = s.get("x"), s.get("y"), s.get("size"), s.get("vertical")

        if not all(isinstance(v, (int, bool)) for v in (x, y, sz, vert)):
            return False, "Неверные данные координат корабля."

        # Проверка выхода за край
        if vert:
            if y + sz > BOARD_SIZE or x < 0 or x >= BOARD_SIZE or y < 0:
                return False, f"Корабль вылез за пределы сетки: {s}"
        else:
            if x + sz > BOARD_SIZE or y < 0 or y >= BOARD_SIZE or x < 0:
                return False, f"Корабль вылез за пределы сетки: {s}"

        cells = get_cells(s)
        for c in cells:
            pos = (c["x"], c["y"])
            # Клетка не должна пересекаться с чужим кораблем или его периметром
            if pos in buffer_zone or pos in occupied:
                return False, f"Корабли касаются или накладываются друг на друга: {pos}"
            occupied.add(pos)

        # Добавляем соседние клетки в буфер запретной зоны
        for h in get_halo(cells):
            buffer_zone.add((h["x"], h["y"]))

    return True, None


def find_ship(x: int, y: int, ships: List[Dict]) -> Optional[Dict]:
    """Ищет корабль, на который пришелся залп в точку (x, y)."""
    for s in ships:
        for c in get_cells(s):
            if c["x"] == x and c["y"] == y:
                return s
    return None


def is_sunk(ship: Dict, hits: Set[Tuple[int, int]]) -> bool:
    """Проверяет, все ли палубы корабля подбиты."""
    return all((c["x"], c["y"]) in hits for c in get_cells(ship))


def random_fleet() -> List[Dict]:
    """
    Генерирует готовую случайную расстановку 10 кораблей
    с соблюдением правил отступа в 1 клетку.
    """
    # Список палуб для расстановки от большего к меньшему
    deck_sizes = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1]

    for _ in range(100):
        placed: List[Dict] = []
        occupied: Set[Tuple[int, int]] = set()
        buffer_zone: Set[Tuple[int, int]] = set()
        ok = True

        for sz in deck_sizes:
            put = False
            for _ in range(300):
                vert = random.choice([True, False])
                max_x = BOARD_SIZE - (1 if vert else sz)
                max_y = BOARD_SIZE - (sz if vert else 1)

                x = random.randint(0, max_x)
                y = random.randint(0, max_y)

                candidate = {"x": x, "y": y, "size": sz, "vertical": vert}
                cells = get_cells(candidate)
                coords = {(c["x"], c["y"]) for c in cells}

                # Если место свободно и вокруг нет соседей
                if coords.isdisjoint(occupied) and coords.isdisjoint(buffer_zone):
                    placed.append(candidate)
                    occupied.update(coords)
                    halo = get_halo(cells)
                    buffer_zone.update((h["x"], h["y"]) for h in halo)
                    put = True
                    break

            if not put:
                ok = False
                break

        if ok:
            return placed

    # Запасной дефолтный вариант на случай редкой неудачи цикла
    return [
        {"x": 0, "y": 0, "size": 4, "vertical": False},
        {"x": 0, "y": 2, "size": 3, "vertical": False},
        {"x": 5, "y": 2, "size": 3, "vertical": False},
        {"x": 0, "y": 4, "size": 2, "vertical": False},
        {"x": 4, "y": 4, "size": 2, "vertical": False},
        {"x": 8, "y": 4, "size": 2, "vertical": True},
        {"x": 0, "y": 6, "size": 1, "vertical": False},
        {"x": 2, "y": 6, "size": 1, "vertical": False},
        {"x": 4, "y": 6, "size": 1, "vertical": False},
        {"x": 6, "y": 6, "size": 1, "vertical": False},
    ]
