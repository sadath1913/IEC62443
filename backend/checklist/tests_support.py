"""Shared helpers for tests that go through the real /api/login/ endpoint."""
from rest_framework.test import APIClient


def spa_client():
    """An API client that behaves like the browser SPA: it first fetches /api/csrf/ (which sets the csrftoken
    cookie) and then sends the same value in the X-CSRFToken header on every request."""
    client = APIClient()
    client.get('/api/csrf/')
    client.credentials(HTTP_X_CSRFTOKEN=client.cookies['csrftoken'].value)
    return client
