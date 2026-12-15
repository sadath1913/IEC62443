"""
events.py — minimal in-process pub/sub used to push real-time notices
(e.g. forced logout) to a user's open SSE connection.

This is process-local: it only reaches subscribers connected to the same
Python process that publishes the event. That's sufficient for a single
WSGI worker process. If this app is ever deployed behind multiple worker
processes, this needs to be backed by something shared (e.g. Redis
pub/sub) so a publish from one worker reaches subscribers connected to
another.
"""

import queue
import threading

_lock = threading.Lock()
_subscribers = {}  # user_id -> list[queue.Queue]


def subscribe(user_id):
    """Register a new listener for a user and return its queue."""
    q = queue.Queue()
    with _lock:
        _subscribers.setdefault(user_id, []).append(q)
    return q


def unsubscribe(user_id, q):
    """Remove a listener. Safe to call more than once."""
    with _lock:
        subs = _subscribers.get(user_id)
        if not subs:
            return
        try:
            subs.remove(q)
        except ValueError:
            pass
        if not subs:
            _subscribers.pop(user_id, None)


def publish(user_id, event, data=None):
    """Push an event to every open listener for a user."""
    with _lock:
        subs = list(_subscribers.get(user_id, ()))
    for q in subs:
        q.put((event, data or {}))
