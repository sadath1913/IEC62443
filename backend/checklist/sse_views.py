"""
sse_views.py — Server-Sent Events endpoint pushing live account notices
(currently just forced logout) to the browser.

Deliberately a plain Django view rather than a DRF APIView:
  - It's a GET, so no CSRF token is needed, and the browser's EventSource
    API cannot send one anyway (no custom headers).
  - It sidesteps DRF's SafeSessionAuthentication (which enforces a CSRF
    header on every request, not just unsafe methods) — using Django's
    own request.user, populated by AuthenticationMiddleware from the
    session cookie, is all this endpoint needs.

Deployment note: this holds the HTTP connection open per client for the
life of the tab, so the app server needs a worker model that tolerates
long-lived connections (e.g. Django's dev server, or gunicorn with
`--worker-class gthread` / multiple threads). A single sync worker will
be blocked by each connected client.
"""

import json
import queue

from django.http import JsonResponse, StreamingHttpResponse

from .events import subscribe, unsubscribe

PING_INTERVAL_SECONDS = 20


def event_stream(request):
    if not request.user.is_authenticated:
        return JsonResponse({'detail': 'Authentication credentials were not provided.'}, status=401)

    user_id = request.user.pk
    own_session_key = request.session.session_key
    q = subscribe(user_id)

    def gen():
        try:
            yield ': connected\n\n'
            while True:
                try:
                    event, data = q.get(timeout=PING_INTERVAL_SECONDS)
                except queue.Empty:
                    yield ': ping\n\n'
                    continue

                if event == 'force_logout' and data.get('exclude_session_key') == own_session_key:
                    # This event was meant for the sessions we replaced, not
                    # for the one that's still supposed to be logged in.
                    continue

                yield f'event: {event}\ndata: {json.dumps(data)}\n\n'
                if event == 'force_logout':
                    return
        finally:
            unsubscribe(user_id, q)

    response = StreamingHttpResponse(gen(), content_type='text/event-stream')
    response['Cache-Control'] = 'no-cache'
    response['X-Accel-Buffering'] = 'no'  # disable nginx response buffering, if fronted by one
    return response
