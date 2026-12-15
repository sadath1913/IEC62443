"""
checklist/mfa.py — optional TOTP two-factor authentication (RFC 6238), NFR-08 "MFA-ready".

Standard-library implementation (HMAC-SHA1, 6 digits, 30 s step) compatible with
Google/Microsoft Authenticator, FreeOTP, etc. The secret is stored AES-256-GCM
encrypted. A code is accepted once only (replay protection) within ±1 step.
"""
import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote

from .crypto import decrypt_text, encrypt_text

STEP = 30
DIGITS = 6
WINDOW = 1


def new_secret():
    return base64.b32encode(secrets.token_bytes(20)).decode('ascii').rstrip('=')


def _hotp(secret_b32, counter):
    key = base64.b32decode(secret_b32 + '=' * (-len(secret_b32) % 8), casefold=True)
    digest = hmac.new(key, struct.pack('>Q', counter), hashlib.sha1).digest()
    off = digest[-1] & 0x0F
    code = (struct.unpack('>I', digest[off:off + 4])[0] & 0x7FFFFFFF) % (10 ** DIGITS)
    return str(code).zfill(DIGITS)


def totp(secret_b32, at=None):
    return _hotp(secret_b32, int((time.time() if at is None else at) // STEP))


def verify(secret_b32, code, last_step=0, at=None):
    """Return the matched time-step (int) or None. Rejects reused steps."""
    code = ''.join(ch for ch in str(code or '') if ch.isdigit())
    if len(code) != DIGITS:
        return None
    now_step = int((time.time() if at is None else at) // STEP)
    for step in range(now_step - WINDOW, now_step + WINDOW + 1):
        if step > last_step and hmac.compare_digest(_hotp(secret_b32, step), code):
            return step
    return None


def provisioning_uri(secret_b32, username, issuer='ICAT'):
    return (f'otpauth://totp/{quote(issuer)}:{quote(username)}?secret={secret_b32}'
            f'&issuer={quote(issuer)}&algorithm=SHA1&digits={DIGITS}&period={STEP}')


def store_secret(profile, secret_b32):
    profile.mfa_secret = encrypt_text(secret_b32)


def read_secret(profile):
    return decrypt_text(profile.mfa_secret) if profile.mfa_secret else ''


def check_code(profile, code):
    """Verify + consume a code for this profile. True on success."""
    secret = read_secret(profile)
    if not secret:
        return False
    step = verify(secret, code, profile.mfa_last_step)
    if step is None:
        return False
    profile.mfa_last_step = step
    profile.save(update_fields=['mfa_last_step'])
    return True
