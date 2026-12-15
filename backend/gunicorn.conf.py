"""Gunicorn settings that are not passed on the command line (picked up automatically from the working dir)."""
import gunicorn

# Do not advertise the application server and its version in the `Server:` response header.
# (Behind nginx the header is already replaced; this covers direct access to the API port.)
gunicorn.SERVER = 'server'
gunicorn.SERVER_SOFTWARE = 'server'
