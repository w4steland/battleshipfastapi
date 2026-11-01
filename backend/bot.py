# Искусственный интеллект для игры против бота
import random
from typing import List, Tuple, Set, Dict, Optional
from backend.config import BOARD_SIZE
from backend.game_engine import random_fleet, get_halo, get_cells


class Bot:
    """
    Бот для морского боя.
    Сложность:
    - 'easy': случайная стрельба, иногда добивает раненые.
    - 'smart': поиск по шахматной сетке и векторный добив по линии.
    """

    def __init__(self, diff: str = "smart"):
        self.diff = diff
        self.fleet: List[Dict] = random_fleet()
        self.shots: Set[Tuple[int, int]] = set()

        # Для добивания подбитого корабля
        self.hits: List[Tuple[int, int]] = []
        self.targets: List[Tuple[int, int]] = []

        # Размеры живых кораблей соперника
        self.alive = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1]

    def choose_shot(self) -> Tuple[int, int]:
        """Выбирает лучшую точку (x, y) для следующего выстрела."""
        if self.diff == "easy":
            return self._easy_shot()
        return self._smart_shot()

    def _easy_shot(self) -> Tuple[int, int]:
        """Простой режим: иногда берет из очереди добивания, чаще стреляет наугад."""
        if self.targets and random.random() < 0.6:
            shot = self.targets.pop(0)
            if shot not in self.shots:
                self.shots.add(shot)
                return shot

        # Случайная нетронутая клетка
        free = [
            (x, y) for x in range(BOARD_SIZE) for y in range(BOARD_SIZE)
            if (x, y) not in self.shots
        ]
        shot = random.choice(free)
        self.shots.add(shot)
        return shot

    def _smart_shot(self) -> Tuple[int, int]:
        """
        Умный режим:
        1. Если есть раненый корабль — добивает его вдоль найденной линии.
        2. Если раненых нет — ищет по шахматной сетке с шагом минимального живого корабля.
        """
        # 1. Режим добивания
        while self.targets:
            pos = self.targets.pop(0)
            if pos not in self.shots:
                self.shots.add(pos)
                return pos

        # 2. Режим поиска
        free = [
            (x, y) for x in range(BOARD_SIZE) for y in range(BOARD_SIZE)
            if (x, y) not in self.shots
        ]
        if not free:
            return (0, 0)

        # Минимальный размер оставшихся кораблей (1, 2, 3...)
        min_sz = min(self.alive) if self.alive else 1

        if min_sz >= 2:
            # Стреляем только в клетки шахматной четности, где корабль может стоять
            parity = [(x, y) for (x, y) in free if (x + y) % min_sz == 0]
            if parity:
                shot = random.choice(parity)
                self.shots.add(shot)
                return shot

        shot = random.choice(free)
        self.shots.add(shot)
        return shot

    def register_shot(
        self,
        x: int,
        y: int,
        hit: bool,
        sunk: bool,
        sunk_cells: Optional[List[Dict[str, int]]] = None,
        sunk_sz: int = 0
    ):
        """Запоминает результат своего выстрела и корректирует цели."""
        pos = (x, y)
        self.shots.add(pos)

        if not hit:
            return

        if sunk:
            # Корабль потоплен: убираем его размер из списка живых
            if sunk_sz in self.alive:
                self.alive.remove(sunk_sz)

            # Периметр вокруг потопленного помечаем простреленным (туда стрелять нет смысла)
            if sunk_cells:
                for h in get_halo(sunk_cells):
                    self.shots.add((h["x"], h["y"]))

            # Сбрасываем режим добивания
            self.hits.clear()
            self.targets.clear()
        else:
            # Корабль ранен, но еще плывет: планируем соседние клетки
            self.hits.append(pos)
            self._calc_targets()

    def _calc_targets(self):
        """Вычисляет приоритетные клетки вокруг раненого судна."""
        self.targets.clear()

        if len(self.hits) == 1:
            # 1 попадание: проверяем все 4 стороны (север, юг, восток, запад)
            hx, hy = self.hits[0]
            neighbors = [(hx + 1, hy), (hx - 1, hy), (hx, hy + 1), (hx, hy - 1)]
            random.shuffle(neighbors)
            for cx, cy in neighbors:
                if 0 <= cx < BOARD_SIZE and 0 <= cy < BOARD_SIZE:
                    if (cx, cy) not in self.shots and (cx, cy) not in self.targets:
                        self.targets.append((cx, cy))

        elif len(self.hits) >= 2:
            # 2+ попаданий: линия уже понятна (горизонталь или вертикаль)
            sorted_hits = sorted(self.hits)
            is_horiz = sorted_hits[0][1] == sorted_hits[1][1]

            if is_horiz:
                # Одинаковый Y: бьем в левый и правый концы
                y = sorted_hits[0][1]
                min_x = sorted_hits[0][0]
                max_x = sorted_hits[-1][0]
                ends = [(max_x + 1, y), (min_x - 1, y)]
            else:
                # Одинаковый X: бьем в верхний и нижний концы
                x = sorted_hits[0][0]
                min_y = sorted_hits[0][1]
                max_y = sorted_hits[-1][1]
                ends = [(x, max_y + 1), (x, min_y - 1)]

            for cx, cy in ends:
                if 0 <= cx < BOARD_SIZE and 0 <= cy < BOARD_SIZE:
                    if (cx, cy) not in self.shots:
                        self.targets.append((cx, cy))
