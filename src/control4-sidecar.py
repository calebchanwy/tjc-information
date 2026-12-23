"""Restricted newline-JSON bridge to a Control4 director."""

import asyncio
import ipaddress
import json
import logging
import re
import sys
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

import aiohttp
from pyControl4.account import C4Account
from pyControl4.director import C4Director
from pyControl4.room import C4Room


MAX_MESSAGE = 1024 * 1024
logging.getLogger("pyControl4.account").disabled = True


class AdapterError(Exception):
    pass


async def connection_step(label, operation):
    try:
        return await operation
    except Exception as exc:
        if isinstance(exc, aiohttp.ServerFingerprintMismatch):
            raise AdapterError("Controller certificate changed or does not match the confirmed fingerprint.") from None
        if isinstance(exc, TimeoutError):
            raise AdapterError(f"{label}: the request timed out.") from None
        if isinstance(exc, aiohttp.ClientConnectorCertificateError):
            raise AdapterError(f"{label}: the server certificate could not be verified.") from None
        if isinstance(exc, aiohttp.ClientConnectorDNSError):
            raise AdapterError(f"{label}: the server name could not be resolved.") from None
        if isinstance(exc, aiohttp.ClientConnectorError):
            raise AdapterError(f"{label}: could not connect to the server.") from None
        if isinstance(exc, aiohttp.ServerDisconnectedError):
            raise AdapterError(f"{label}: the server closed the connection.") from None
        if isinstance(exc, aiohttp.ClientConnectionError):
            raise AdapterError(f"{label}: network connection failed.") from None
        if isinstance(exc, AdapterError):
            raise AdapterError(f"{label}: {exc}") from None
        raise AdapterError(f"{label} failed. Check the controller and account settings.") from None


class RestrictedSession:
    """Keep redirects and credentials within the intended origin."""

    def __init__(self, session, host):
        self.session = session
        self.host = host

    @asynccontextmanager
    async def request(self, method, url, **kwargs):
        parsed = urlsplit(url)
        if (parsed.scheme != "https" or parsed.hostname != self.host
                or parsed.port not in (None, 443) or parsed.username is not None
                or parsed.password is not None):
            raise AdapterError("Unexpected network destination.")
        kwargs["allow_redirects"] = False
        async with self.session.request(method, url, **kwargs) as response:
            if not 200 <= response.status < 300:
                raise AdapterError(f"Control4 returned HTTP {response.status}.")
            yield response

    def get(self, url, **kwargs):
        return self.request("GET", url, **kwargs)

    def post(self, url, **kwargs):
        return self.request("POST", url, **kwargs)


def item_id(value):
    if isinstance(value, bool):
        raise AdapterError("Invalid item ID.")
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,10}", value):
        value = int(value)
    if not isinstance(value, int) or not 1 <= value <= 2147483647:
        raise AdapterError("Invalid item ID.")
    return value


def director_host(host):
    if not isinstance(host, str):
        raise AdapterError("Director address must be an IPv4 or IPv6 literal.")
    if "%" in host and not re.fullmatch(r"[^%]+%[A-Za-z0-9_.-]+", host):
        raise AdapterError("Director address must be an IPv4 or IPv6 literal.")
    try:
        ip = ipaddress.ip_address(host)
    except (ValueError, TypeError):
        raise AdapterError("Director address must be an IPv4 or IPv6 literal.") from None
    return str(ip)


def certificate_pin(value):
    if not isinstance(value, str):
        raise AdapterError("A SHA-256 certificate fingerprint is required.")
    text = value.replace(":", "")
    if not re.fullmatch(r"[0-9a-fA-F]{64}", text):
        raise AdapterError("A SHA-256 certificate fingerprint is required.")
    return aiohttp.Fingerprint(bytes.fromhex(text))


def named_items(items, id_key="id"):
    result = []
    for entry in items:
        if not isinstance(entry, dict):
            raise AdapterError("Unsupported Control4 response.")
        try:
            identifier = item_id(entry[id_key])
        except (KeyError, AdapterError):
            continue
        name = entry.get("name")
        result.append({"id": identifier, "name": name if isinstance(name, str) and name else str(identifier)})
    return result


class Adapter:
    def __init__(self):
        self.session = None
        self.director = None
        self.items = []
        self.scenes = []
        self.rooms = []
        self.os_major = None

    async def disconnect(self):
        session, self.session = self.session, None
        self.director = None
        self.items = []
        self.scenes = []
        self.rooms = []
        self.os_major = None
        if session is not None:
            await session.close()
        return {"disconnected": True}

    async def connect(self, params):
        await self.disconnect()
        host = director_host(params.get("host"))
        fingerprint = certificate_pin(params.get("fingerprint"))
        username, password = params.get("username"), params.get("password")
        if not isinstance(username, str) or not username or not isinstance(password, str) or not password:
            raise AdapterError("Username and password are required.")

        try:
            async with aiohttp.ClientSession() as cloud:
                account = C4Account(username, password, RestrictedSession(cloud, "apis.control4.com"))
                await connection_step("Control4 account sign-in", account.get_account_bearer_token())
                controller = await connection_step("Control4 account lookup", account.get_account_controllers())
                common_name = controller["controllerCommonName"]
                version = await connection_step("Controller version lookup", account.get_controller_os_version(controller["href"]))
                token = (await connection_step("Controller authorization", account.get_director_bearer_token(common_name)))["token"]
                del account
            match = re.match(r"^(\d{1,3})\.(\d{1,3})(?:[.\-+]|$)", version) if isinstance(version, str) else None
            if not match:
                raise AdapterError("Could not recognize the controller OS version reported by Control4.")
            if tuple(map(int, match.groups())) < (2, 9):
                raise AdapterError(f"Control4 reports OS {int(match.group(1))}.{int(match.group(2))}; OS 2.9 or later is required.")
            self.os_major = int(match.group(1))
            connector = aiohttp.TCPConnector(ssl=fingerprint)
            self.session = aiohttp.ClientSession(connector=connector)
            url_host = f"[{host}]" if ":" in host else host
            self.director = C4Director(url_host, token, RestrictedSession(self.session, host))
            self.items = await connection_step("Controller inventory", self.director.get_all_item_info())
            if not isinstance(self.items, list):
                raise AdapterError("Unsupported Control4 item response.")
            self.rooms = named_items([item for item in self.items if isinstance(item, dict) and item.get("typeName") == "room"])
            agents = [item for item in self.items if isinstance(item, dict) and item.get("proxy") == "control4_agent_adv_lighting"]
            if len(agents) > 1:
                raise AdapterError("Multiple Advanced Lighting agents are not supported.")
            if agents:
                scene_data = json.loads(await connection_step(
                    "Lighting scene lookup", self.director.send_get_request("/api/v1/agents/advanced_lighting")
                ))
                if not isinstance(scene_data, list):
                    raise AdapterError("Unsupported Control4 scene response.")
                self.scenes = named_items(scene_data, "scene_id")
            return {"scenes": self.scenes, "rooms": self.rooms}
        except BaseException:
            await self.disconnect()
            raise

    def require_connection(self):
        if self.director is None:
            raise AdapterError("Control4 is not connected.")

    async def activate_scene(self, params):
        self.require_connection()
        scene = item_id(params.get("sceneId"))
        if scene not in {entry["id"] for entry in self.scenes}:
            raise AdapterError("Unknown scene.")
        agents = [item for item in self.items if isinstance(item, dict) and item.get("proxy") == "control4_agent_adv_lighting"]
        if len(agents) != 1:
            raise AdapterError("Advanced Lighting agent is unavailable.")
        agent = item_id(agents[0].get("id"))
        await self.director.send_post_request(f"/api/v1/items/{agent}/commands", "ACTIVATE_SCENE", {"SCENE_ID": scene})
        return {"activated": True}

    async def room_sources(self, room):
        self.require_connection()
        room = item_id(room)
        if room not in {entry["id"] for entry in self.rooms}:
            raise AdapterError("Unknown room.")
        if self.os_major < 3:
            raise AdapterError("Playable room source discovery on Control4 OS 2 has not been verified.")
        configuration = await self.director.get_ui_configuration()
        if not isinstance(configuration, dict) or not isinstance(configuration.get("experiences"), list):
            raise AdapterError("Playable room sources are unavailable.")
        names = {entry["id"]: entry["name"] for entry in named_items(self.items)}
        result = {"video": [], "audio": []}
        seen = {"video": set(), "audio": set()}
        for experience in configuration["experiences"]:
            if not isinstance(experience, dict) or experience.get("room_id") != room:
                continue
            kind = {"watch": "video", "listen": "audio"}.get(experience.get("type"))
            if kind is None:
                continue
            sources = experience.get("sources")
            if not isinstance(sources, dict) or not isinstance(sources.get("source"), list):
                raise AdapterError("Playable room sources are unavailable.")
            for entry in named_items(sources["source"]):
                identifier = entry["id"]
                if identifier not in seen[kind]:
                    result[kind].append({"id": identifier, "name": names.get(identifier, entry["name"])})
                    seen[kind].add(identifier)
        return result

    async def set_room_sources(self, params):
        room_id = item_id(params.get("roomId"))
        video = params.get("videoId")
        audio = params.get("audioId")
        if video is None and audio is None:
            raise AdapterError("Select a video or audio source.")
        video = None if video is None else item_id(video)
        audio = None if audio is None else item_id(audio)
        sources = await self.room_sources(room_id)
        if ((video is not None and video not in {entry["id"] for entry in sources["video"]})
                or (audio is not None and audio not in {entry["id"] for entry in sources["audio"]})):
            raise AdapterError("Source is not playable in this room.")
        room = C4Room(self.director, room_id)
        if video is not None:
            await room.set_video_and_audio_source(video)
        if audio is not None:
            try:
                await room.set_audio_source(audio)
            except Exception:
                if video is not None:
                    raise AdapterError("Video source was applied, but audio source failed.") from None
                raise
        return {"videoApplied": video is not None, "audioApplied": audio is not None}

    async def dispatch(self, method, params):
        if method == "connect":
            return await self.connect(params)
        if method == "disconnect":
            return await self.disconnect()
        if method == "activateScene":
            return await self.activate_scene(params)
        if method == "getRoomSources":
            return await self.room_sources(params.get("roomId"))
        if method == "setRoomSources":
            return await self.set_room_sources(params)
        raise AdapterError("Unsupported operation.")


async def serve(reader, writer):
    adapter = Adapter()
    try:
        while True:
            line = reader.readline(MAX_MESSAGE + 1)
            if not line:
                break
            if len(line) > MAX_MESSAGE or not line.endswith(b"\n"):
                while line and not line.endswith(b"\n"):
                    line = reader.readline(MAX_MESSAGE + 1)
                response = {"id": None, "error": "Message exceeds limit or is incomplete."}
            else:
                identifier = None
                try:
                    request = json.loads(line)
                    if not isinstance(request, dict):
                        raise AdapterError("Invalid request.")
                    identifier = request.get("id")
                    if (isinstance(identifier, bool) or not isinstance(identifier, (int, str))
                            or len(str(identifier)) > 128):
                        identifier = None
                        raise AdapterError("Invalid request ID.")
                    params = request.get("params", {})
                    if not isinstance(params, dict) or not isinstance(request.get("method"), str):
                        raise AdapterError("Invalid request.")
                    result = await adapter.dispatch(request["method"], params)
                    response = {"id": identifier, "result": result}
                except AdapterError as exc:
                    response = {"id": identifier, "error": str(exc)}
                except Exception:
                    response = {"id": identifier, "error": "Control4 request failed."}
            encoded = json.dumps(response, separators=(",", ":"), ensure_ascii=True).encode() + b"\n"
            if len(encoded) > MAX_MESSAGE:
                encoded = json.dumps({"id": identifier, "error": "Response exceeds limit."}).encode() + b"\n"
            writer.write(encoded)
            writer.flush()
    finally:
        await adapter.disconnect()


if __name__ == "__main__":
    asyncio.run(serve(sys.stdin.buffer, sys.stdout.buffer))
