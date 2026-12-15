"""Local-network helpers used ONLY in development (DEBUG) to trust the dev server's LAN origins."""
import socket


def lan_ips():
    """Best-effort private IPv4 addresses of this machine (no external traffic is generated)."""
    ips = set()
    try:                                    # the interface the OS would use for outbound traffic
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('10.255.255.255', 1))    # UDP "connect" sends nothing
        ips.add(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except OSError:
        pass
    return sorted(ip for ip in ips if not ip.startswith(('127.', '169.254.')))
