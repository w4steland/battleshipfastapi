# Хеширование паролей и управление сессиями
import hashlib
import secrets
from typing import Tuple
from backend.database import update_password


def hash_password(pwd: str, salt: str = None) -> Tuple[str, str]:
    """Хеширует пароль через PBKDF2-HMAC-SHA256 с солью."""
    if not salt:
        salt = secrets.token_hex(16)
    hashed = hashlib.pbkdf2_hmac(
        "sha256",
        pwd.encode("utf-8"),
        salt.encode("utf-8"),
        iterations=100_000
    ).hex()
    return hashed, salt


def verify_password(pwd: str, stored_hash: str, salt: str = None, uid: int = None) -> bool:
    """
    Проверяет пароль. Если учетка старая (без соли, чистый SHA-256),
    автоматически обновляет ее до PBKDF2 при успешном входе.
    """
    # Современный вариант с солью
    if salt:
        check_hash, _ = hash_password(pwd, salt)
        return secrets.compare_digest(check_hash, stored_hash)

    # Старый вариант без соли (для обратной совместимости)
    old_hash = hashlib.sha256(pwd.encode("utf-8")).hexdigest()
    if secrets.compare_digest(old_hash, stored_hash):
        if uid:
            new_hash, new_salt = hash_password(pwd)
            update_password(uid, new_hash, new_salt)
        return True

    return False


def make_token(uid: int) -> str:
    """Генерирует случайный токен для авторизации через сокет и заголовки."""
    return f"bs_{uid}_{secrets.token_urlsafe(32)}"
