"""
checklist/crypto.py — AES-256-GCM encryption at rest (NFR-12).

Evidence files are encrypted before they reach storage and decrypted when
served; the TOTP secret is encrypted the same way. Key: ``EVIDENCE_ENCRYPTION_KEY``
(base64 of 32 random bytes — ``python -c "import os,base64;print(base64.b64encode(os.urandom(32)).decode())"``).
If unset, a key is derived from Django's SECRET_KEY (HKDF-SHA256) so the feature
is always on; set an explicit key in production and back it up with the data.

Stored blob = MAGIC (8 bytes) | nonce (12) | ciphertext+tag. Files without the
magic prefix are legacy plaintext and are served unchanged.
"""
import base64
import os

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from django.conf import settings

MAGIC = b'ICATENC1'


class IntegrityError(Exception):
    """Ciphertext failed authentication (tampered or wrong key)."""


def _key():
    raw = getattr(settings, 'EVIDENCE_ENCRYPTION_KEY', '') or ''
    if raw:
        key = base64.b64decode(raw)
        if len(key) != 32:
            raise ValueError('EVIDENCE_ENCRYPTION_KEY must be base64 of exactly 32 bytes (AES-256).')
        return key
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=b'icat-evidence-v1',
                info=b'aes-256-gcm').derive(settings.SECRET_KEY.encode('utf-8'))


def encrypt_bytes(data: bytes) -> bytes:
    nonce = os.urandom(12)
    return MAGIC + nonce + AESGCM(_key()).encrypt(nonce, data, MAGIC)


def is_encrypted(blob: bytes) -> bool:
    return blob[:len(MAGIC)] == MAGIC


def decrypt_bytes(blob: bytes) -> bytes:
    if not is_encrypted(blob):
        return blob                                     # legacy plaintext
    nonce, body = blob[8:20], blob[20:]
    try:
        return AESGCM(_key()).decrypt(nonce, body, MAGIC)
    except Exception as exc:                            # InvalidTag etc.
        raise IntegrityError('Stored evidence failed authentication (tampered or wrong key).') from exc


def encrypt_text(text: str) -> str:
    return base64.b64encode(encrypt_bytes(text.encode('utf-8'))).decode('ascii')


def decrypt_text(token: str) -> str:
    return decrypt_bytes(base64.b64decode(token)).decode('utf-8')
