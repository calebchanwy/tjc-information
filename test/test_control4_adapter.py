import io
import importlib.util
import ipaddress
import json
from pathlib import Path
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from aiohttp import Fingerprint, ServerFingerprintMismatch

spec = importlib.util.spec_from_file_location(
    "control4_adapter", Path(__file__).resolve().parents[1] / "src" / "control4-sidecar.py"
)
adapter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(adapter)


class FakeResponse:
    def __init__(self, status=200):
        self.status = status

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        pass


class AdapterTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.bridge = adapter.Adapter()
        self.bridge.director = MagicMock()
        self.bridge.os_major = 3
        self.bridge.rooms = [{"id": 9, "name": "Room"}]
        self.bridge.scenes = [{"id": 42, "name": "Scene"}]
        self.bridge.items = [
            {"id": 9, "name": "Room", "typeName": "room"},
            {"id": 51, "name": "Television"},
            {"id": 52, "name": "Music"},
            {"id": 8, "proxy": "control4_agent_adv_lighting"},
        ]
        self.bridge.director.get_ui_configuration = AsyncMock(return_value={
            "experiences": [
                {"room_id": 9, "type": "watch", "sources": {"source": [{"id": 51}]}},
                {"room_id": 9, "type": "listen", "sources": {"source": [{"id": 52}]}},
                {"room_id": 10, "type": "watch", "sources": {"source": [{"id": 999}]}},
            ]
        })
        self.bridge.director.send_post_request = AsyncMock()

    async def test_source_discovery_and_selection_order(self):
        sources = await self.bridge.room_sources(9)
        self.assertEqual(sources, {
            "video": [{"id": 51, "name": "Television"}],
            "audio": [{"id": 52, "name": "Music"}],
        })
        calls = []

        class Room:
            def __init__(self, director, room):
                self.room = room

            async def set_video_and_audio_source(self, value):
                calls.append(("video", value))

            async def set_audio_source(self, value):
                calls.append(("audio", value))

        with patch.object(adapter, "C4Room", Room):
            result = await self.bridge.set_room_sources({"roomId": "9", "videoId": 51, "audioId": 52})
        self.assertEqual(calls, [("video", 51), ("audio", 52)])
        self.assertEqual(result, {"videoApplied": True, "audioApplied": True})

    async def test_partial_failure_is_explicit_and_sanitized(self):
        class Room:
            def __init__(self, *args):
                pass

            async def set_video_and_audio_source(self, value):
                pass

            async def set_audio_source(self, value):
                raise RuntimeError("sensitive token")

        with patch.object(adapter, "C4Room", Room):
            with self.assertRaisesRegex(adapter.AdapterError, "Video source was applied, but audio source failed"):
                await self.bridge.set_room_sources({"roomId": 9, "videoId": 51, "audioId": 52})

    async def test_unknown_sources_are_not_sent(self):
        with patch.object(adapter, "C4Room") as room:
            with self.assertRaisesRegex(adapter.AdapterError, "not playable"):
                await self.bridge.set_room_sources({"roomId": 9, "videoId": 999, "audioId": 52})
            room.assert_not_called()

    async def test_os2_sources_are_explicitly_unsupported(self):
        self.bridge.os_major = 2
        with self.assertRaisesRegex(adapter.AdapterError, "has not been verified"):
            await self.bridge.room_sources(9)
        self.bridge.director.get_ui_configuration.assert_not_awaited()

    async def test_scene_command_is_restricted(self):
        await self.bridge.activate_scene({"sceneId": 42})
        self.bridge.director.send_post_request.assert_awaited_once_with(
            "/api/v1/items/8/commands", "ACTIVATE_SCENE", {"SCENE_ID": 42}
        )
        with self.assertRaisesRegex(adapter.AdapterError, "Unknown scene"):
            await self.bridge.activate_scene({"sceneId": 43})
        with self.assertRaisesRegex(adapter.AdapterError, "Unsupported operation"):
            await self.bridge.dispatch("send_post_request", {})

    async def test_redirect_is_rejected_without_following(self):
        session = MagicMock()
        session.request.return_value = FakeResponse(302)
        restricted = adapter.RestrictedSession(session, "192.168.1.1")
        with self.assertRaises(adapter.AdapterError):
            async with restricted.get("https://192.168.1.1/api/v1/items"):
                self.fail("redirect should be rejected")
        self.assertFalse(session.request.call_args.kwargs["allow_redirects"])
        with self.assertRaises(adapter.AdapterError):
            async with restricted.get("https://evil.example/"):
                pass
        self.assertEqual(session.request.call_count, 1)

    async def test_ipv6_director_uses_brackets_and_pinned_session(self):
        cloud = MagicMock()
        cloud.__aenter__ = AsyncMock(return_value=cloud)
        cloud.__aexit__ = AsyncMock()
        director_session = MagicMock()
        director_session.close = AsyncMock()
        account = MagicMock()
        account.get_account_bearer_token = AsyncMock()
        account.get_account_controllers = AsyncMock(return_value={
            "controllerCommonName": "controller", "href": "https://apis.control4.com/account/1",
        })
        account.get_controller_os_version = AsyncMock(return_value="2.9.4.555555-res")
        account.get_director_bearer_token = AsyncMock(return_value={"token": "private-token"})
        director = MagicMock()
        director.get_all_item_info = AsyncMock(return_value=[])
        bridge = adapter.Adapter()
        with patch.object(adapter.aiohttp, "ClientSession", side_effect=[cloud, director_session]), \
             patch.object(adapter.aiohttp, "TCPConnector") as connector, \
             patch.object(adapter, "C4Account", return_value=account), \
             patch.object(adapter, "C4Director", return_value=director) as director_type:
            await bridge.connect({
                "host": "2001:DB8::1", "username": "name", "password": "secret", "fingerprint": "ab" * 32,
            })
            await bridge.disconnect()
        self.assertEqual(director_type.call_args.args[0], "[2001:db8::1]")
        self.assertIsInstance(connector.call_args.kwargs["ssl"], Fingerprint)
        restricted = director_type.call_args.args[2]
        director_session.request.return_value = FakeResponse()
        async with restricted.get("https://[2001:db8::1]/api/v1/items"):
            pass
        self.assertFalse(director_session.request.call_args.kwargs["allow_redirects"])
        with self.assertRaises(adapter.AdapterError):
            async with restricted.get("https://[2001:db8::2]/"):
                pass

    async def test_connect_uses_separate_pinned_session_and_cleans_up(self):
        cloud = MagicMock()
        cloud.__aenter__ = AsyncMock(return_value=cloud)
        cloud.__aexit__ = AsyncMock()
        director_session = MagicMock()
        director_session.close = AsyncMock()
        account = MagicMock()
        account.get_account_bearer_token = AsyncMock()
        account.get_account_controllers = AsyncMock(return_value={
            "controllerCommonName": "controller", "href": "https://apis.control4.com/account/1",
        })
        account.get_controller_os_version = AsyncMock(return_value="3.3.0")
        account.get_director_bearer_token = AsyncMock(return_value={"token": "private-token"})
        director = MagicMock()
        director.get_all_item_info = AsyncMock(return_value=self.bridge.items)
        director.send_get_request = AsyncMock(return_value='[{"scene_id":42,"name":"Scene"}]')
        with patch.object(adapter.aiohttp, "ClientSession", side_effect=[cloud, director_session]) as sessions, \
             patch.object(adapter.aiohttp, "TCPConnector") as connector, \
             patch.object(adapter, "C4Account", return_value=account) as account_type, \
             patch.object(adapter, "C4Director", return_value=director) as director_type:
            bridge = adapter.Adapter()
            result = await bridge.connect({
                "host": "192.168.1.2", "username": "name", "password": "secret", "fingerprint": "ab" * 32,
            })
            await bridge.disconnect()
        self.assertEqual(result, {"scenes": [{"id": 42, "name": "Scene"}], "rooms": [{"id": 9, "name": "Room"}]})
        self.assertEqual(sessions.call_count, 2)
        self.assertIsInstance(connector.call_args.kwargs["ssl"], Fingerprint)
        self.assertIs(account_type.call_args.args[2].session, cloud)
        self.assertIs(director_type.call_args.args[2].session, director_session)
        self.assertIsNot(cloud, director_session)
        director_session.close.assert_awaited_once()

    async def test_installed_account_os_version_api(self):
        account = adapter.C4Account("test-user", "test-password")
        account._send_account_get_request = AsyncMock(return_value='{"osVersion":"2.10.6.561783-res"}')
        version = await account.get_controller_os_version("https://apis.control4.com/account/1")
        self.assertEqual(version, "2.10.6.561783-res")
        account._send_account_get_request.assert_awaited_once_with(
            "https://apis.control4.com/account/1/controller"
        )

    async def test_connection_errors_identify_step_without_disclosing_secrets(self):
        async def rejected():
            raise RuntimeError("secret account password and bearer token")

        with self.assertRaisesRegex(adapter.AdapterError, "Control4 account sign-in failed") as caught:
            await adapter.connection_step("Control4 account sign-in", rejected())
        self.assertNotIn("secret", str(caught.exception))

        async def timed_out():
            raise TimeoutError("sensitive details")

        with self.assertRaisesRegex(adapter.AdapterError, "Controller authorization: the request timed out") as caught:
            await adapter.connection_step("Controller authorization", timed_out())
        self.assertNotIn("sensitive", str(caught.exception))

    async def test_old_controller_version_is_reported_without_extra_cloud_data(self):
        cloud = MagicMock()
        cloud.__aenter__ = AsyncMock(return_value=cloud)
        cloud.__aexit__ = AsyncMock()
        account = MagicMock()
        account.get_account_bearer_token = AsyncMock()
        account.get_account_controllers = AsyncMock(return_value={
            "controllerCommonName": "controller", "href": "https://apis.control4.com/account/1",
        })
        account.get_controller_os_version = AsyncMock(return_value="2.8.4.555555-res")
        account.get_director_bearer_token = AsyncMock(return_value={"token": "private-token"})
        with patch.object(adapter.aiohttp, "ClientSession", return_value=cloud), \
             patch.object(adapter, "C4Account", return_value=account):
            with self.assertRaisesRegex(adapter.AdapterError, r"reports OS 2\.8; OS 2\.9") as caught:
                await adapter.Adapter().connect({
                    "host": "192.168.1.2", "username": "name", "password": "secret", "fingerprint": "ab" * 32,
                })
        self.assertNotIn("555555", str(caught.exception))

    async def test_pin_mismatch_is_rejected_by_aiohttp(self):
        fingerprint = adapter.certificate_pin("00" * 32)
        transport = MagicMock()
        ssl_object = MagicMock()
        ssl_object.getpeercert.return_value = b"different certificate"
        transport.get_extra_info.side_effect = lambda name, *args: {
            "sslcontext": object(), "ssl_object": ssl_object, "peername": ("192.168.1.2", 443),
        }.get(name)
        with self.assertRaises(ServerFingerprintMismatch):
            fingerprint.check(transport)

    async def test_director_connection_failure_closes_session(self):
        cloud = MagicMock()
        cloud.__aenter__ = AsyncMock(return_value=cloud)
        cloud.__aexit__ = AsyncMock()
        director_session = MagicMock()
        director_session.close = AsyncMock()
        account = MagicMock()
        account.get_account_bearer_token = AsyncMock()
        account.get_account_controllers = AsyncMock(return_value={
            "controllerCommonName": "controller", "href": "https://apis.control4.com/account/1",
        })
        account.get_controller_os_version = AsyncMock(return_value="3.3.0")
        account.get_director_bearer_token = AsyncMock(return_value={"token": "private-token"})
        director = MagicMock()
        director.get_all_item_info = AsyncMock(side_effect=ServerFingerprintMismatch(
            b"a" * 32, b"b" * 32, "192.168.1.2", 443
        ))
        bridge = adapter.Adapter()
        with patch.object(adapter.aiohttp, "ClientSession", side_effect=[cloud, director_session]), \
             patch.object(adapter.aiohttp, "TCPConnector"), \
             patch.object(adapter, "C4Account", return_value=account), \
             patch.object(adapter, "C4Director", return_value=director):
            with self.assertRaisesRegex(adapter.AdapterError, "certificate changed"):
                await bridge.connect({
                    "host": "192.168.1.2", "username": "name", "password": "secret", "fingerprint": "ab" * 32,
                })
        director_session.close.assert_awaited_once()
        self.assertIsNone(bridge.director)
        director.send_post_request.assert_not_called()

    async def test_protocol_errors_are_sanitized_and_bounded(self):
        requests = [
            {"id": 1, "method": "nope", "params": {}},
            {"id": 2, "method": "connect", "params": {"host": "outside", "password": "secret"}},
            {"id": 3, "method": "disconnect", "params": {}},
        ]
        input_data = b"".join(json.dumps(value).encode() + b"\n" for value in requests)
        input_data += b"x" * (adapter.MAX_MESSAGE + 1) + b"\n"
        output = io.BytesIO()
        await adapter.serve(io.BytesIO(input_data), output)
        responses = [json.loads(line) for line in output.getvalue().splitlines()]
        self.assertEqual([entry["id"] for entry in responses], [1, 2, 3, None])
        self.assertIn("Unsupported operation", responses[0]["error"])
        self.assertNotIn("secret", output.getvalue().decode())
        self.assertIn("limit", responses[3]["error"])

    def test_invalid_fingerprints_and_hosts(self):
        for value in ("", "ab" * 31, "zz" * 32, None):
            with self.assertRaises(adapter.AdapterError):
                adapter.certificate_pin(value)
        for value in ("example.com", "192.168.1.1/path", "[::1]", "fe80::1%en0/evil", 123):
            with self.assertRaises(adapter.AdapterError):
                adapter.director_host(value)
        for value in ("127.0.0.1", "8.8.8.8", "::1", "2001:db8::1", "::ffff:192.0.2.1", "fe80::1%en0"):
            self.assertEqual(adapter.director_host(value), str(ipaddress.ip_address(value)))
        for value in (0, -1, True):
            with self.assertRaises(adapter.AdapterError):
                adapter.item_id(value)


if __name__ == "__main__":
    unittest.main()
