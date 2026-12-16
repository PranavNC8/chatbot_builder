import ipaddress
import socket
from typing import Dict
from urllib.parse import urljoin, urlparse

from fastapi import HTTPException, status
import httpx

from app.core.config import studio_settings


def _is_disallowed_ip(ip_obj: ipaddress._BaseAddress, *, allow_local: bool = False) -> bool:
    if ip_obj.is_link_local or ip_obj.is_multicast or ip_obj.is_unspecified:
        return True
    if ip_obj.is_reserved:
        return True
    if ip_obj.is_private or ip_obj.is_loopback:
        return not (allow_local and studio_settings.allow_local_providers)
    return False


def validate_safe_url(url: str, *, allow_local: bool = False) -> str:
    """
    Validates an outbound URL against SSRF risks:
    - Enforces http:// or https:// scheme with a valid hostname.
    - Resolves all DNS records and checks every IP against private/loopback/link-local/reserved/multicast/unspecified ranges.
    - Allows private/loopback IPs ONLY when allow_local=True AND studio_settings.allow_local_providers=True.
    """
    clean = (url or "").strip()
    parsed = urlparse(clean)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="URL must use http:// or https:// with a valid hostname.",
        )

    host = parsed.hostname.lower()
    local_permitted = bool(allow_local and studio_settings.allow_local_providers)

    if not local_permitted and (host in ("localhost", "0.0.0.0", "::1") or host.endswith(".local")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Blocked private or internal network address",
        )

    try:
        ip = ipaddress.ip_address(host)
        if _is_disallowed_ip(ip, allow_local=allow_local):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Blocked private or internal network address",
            )
    except ValueError:
        try:
            infos = socket.getaddrinfo(host, None)
        except socket.gaierror as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Could not resolve hostname '{host}': {exc}",
            ) from exc
        for info in infos:
            addr = info[4][0].split("%")[0]
            try:
                resolved_ip = ipaddress.ip_address(addr)
            except ValueError:
                continue
            if _is_disallowed_ip(resolved_ip, allow_local=allow_local):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Blocked private or internal network address",
                )

    return clean


async def safe_fetch_url(
    client: httpx.AsyncClient,
    url: str,
    headers: Dict[str, str],
    *,
    allow_local: bool = False,
    max_redirects: int = 5,
) -> httpx.Response:
    """
    Fetches a URL with follow_redirects=False and validates every redirect hop
    against validate_safe_url before following it.
    """
    current = validate_safe_url(url, allow_local=allow_local)
    for _ in range(max_redirects + 1):
        resp = await client.get(current, headers=headers, follow_redirects=False)
        if resp.status_code in (301, 302, 303, 307, 308):
            location = resp.headers.get("location")
            if not location:
                return resp
            current = validate_safe_url(urljoin(current, location), allow_local=allow_local)
            continue
        return resp
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail="Too many HTTP redirects while fetching URL.",
    )
