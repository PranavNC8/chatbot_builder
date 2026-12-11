import base64
import hashlib
import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Dict, Optional

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from cryptography.fernet import Fernet, InvalidToken
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from sqlalchemy.orm import Session

from app.core.config import studio_settings
from app.core.database import get_db
from app.models.db_models import User

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# 1. Password Hashing (Argon2)
# ---------------------------------------------------------------------------
_password_hasher = PasswordHasher()


def hash_password(plain_password: str) -> str:
    return _password_hasher.hash(plain_password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    try:
        return _password_hasher.verify(hashed_password, plain_password)
    except (VerifyMismatchError, InvalidHashError):
        return False


# ---------------------------------------------------------------------------
# 2. JWT Authentication
# ---------------------------------------------------------------------------
_bearer_scheme = HTTPBearer()


def create_access_token(user_id: str, email: str) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(minutes=studio_settings.jwt_access_token_expire_minutes)
    payload = {
        "sub": user_id,
        "email": email,
        "iat": now,
        "exp": expire,
    }
    return jwt.encode(
        payload,
        studio_settings.jwt_secret_key,
        algorithm=studio_settings.jwt_algorithm,
    )


def decode_access_token(token: str) -> dict:
    try:
        return jwt.decode(
            token,
            studio_settings.jwt_secret_key,
            algorithms=[studio_settings.jwt_algorithm],
        )
    except jwt.InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
        ) from exc


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(_bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    payload = decode_access_token(credentials.credentials)
    user_id = payload.get("sub")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
        )
    user = db.query(User).filter(User.id == user_id).first()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
        )
    return user


# ---------------------------------------------------------------------------
# 3. Fernet Secret Encryption
# ---------------------------------------------------------------------------
def _get_fernet() -> Fernet:
    raw_key = (studio_settings.fernet_encryption_key or "").strip()
    if not raw_key:
        if studio_settings.jwt_secret_key == "change-me-to-a-long-random-hex-string":
            logger.warning(
                "SECURITY WARNING: Using default JWT_SECRET_KEY with unset FERNET_ENCRYPTION_KEY. "
                "Set strong random JWT_SECRET_KEY and FERNET_ENCRYPTION_KEY in .env for production."
            )
        else:
            logger.warning(
                "FERNET_ENCRYPTION_KEY is not set; deriving deterministic dev key from JWT_SECRET_KEY."
            )
        digest = hashlib.sha256(studio_settings.jwt_secret_key.encode("utf-8")).digest()
        derived_key = base64.urlsafe_b64encode(digest)
        return Fernet(derived_key)
    return Fernet(raw_key.encode("utf-8"))


def encrypt_env_secrets(secrets_dict: Dict[str, str]) -> str:
    cleaned = {
        str(k): str(v)
        for k, v in (secrets_dict or {}).items()
        if k is not None and str(k).strip() and v is not None and str(v).strip()
    }
    serialized = json.dumps(cleaned).encode("utf-8")
    return _get_fernet().encrypt(serialized).decode("utf-8")


def decrypt_env_secrets(ciphertext: Optional[str]) -> Dict[str, str]:
    if not ciphertext or not ciphertext.strip():
        return {}
    try:
        decrypted = _get_fernet().decrypt(ciphertext.encode("utf-8")).decode("utf-8")
        data = json.loads(decrypted)
        return data if isinstance(data, dict) else {}
    except (InvalidToken, json.JSONDecodeError) as exc:
        raise ValueError("Failed to decrypt environment secrets") from exc

