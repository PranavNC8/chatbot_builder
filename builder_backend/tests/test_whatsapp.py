"""Run unittest discovery with TEST_DATABASE_URL pointing to disposable PostgreSQL."""
import hashlib
import hmac
import json
import os
import tempfile
import unittest

import httpx
from cryptography.fernet import Fernet
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import create_engine

from app.core import database
from app.core.config import studio_settings
from app.core.security import create_access_token
from app.main import app
from app.models.db_models import Project, User, WhatsAppConnection, WhatsAppSession
from app.services import whatsapp_service as wa, whatsapp_worker


class Formatting(unittest.TestCase):
    def test_markup(self):
        self.assertEqual(wa.format_for_whatsapp("## Info\n**Link** [site](https://example.org)"),
                         ["*Info*\n*Link* site: https://example.org"])
        self.assertEqual(wa.format_for_whatsapp("hello there\nhttps://test", max_chars=12),
                         ["hello there", "https://test"])
        self.assertEqual(wa.generate_wa_link("+91 123", "a b"), "https://wa.me/91123?text=a%20b")


@unittest.skipUnless(os.getenv("TEST_DATABASE_URL"), "Requires test PostgreSQL")
class WhatsAppAPI(unittest.TestCase):
    def setUp(self):
        schema = "wa_" + uuid4().hex
        engine = create_engine(os.environ["TEST_DATABASE_URL"], connect_args={"options": f"-csearch_path={schema}"})
        self.addCleanup(engine.dispose)
        with engine.begin() as conn:
            conn.exec_driver_sql(f"CREATE SCHEMA {schema}")

        def cleanup():
            with engine.begin() as conn:
                conn.exec_driver_sql(f"DROP SCHEMA {schema} CASCADE")
        self.addCleanup(cleanup)
        self.addCleanup(database.SessionLocal.configure, bind=database.engine)
        database.SessionLocal.configure(bind=engine)
        self.enter(patch.object(database, "engine", engine))
        self.enter(patch.object(studio_settings, "workspaces_dir_env", self.enter(tempfile.TemporaryDirectory())))
        self.enter(patch.object(studio_settings, "fernet_encryption_key", Fernet.generate_key().decode()))
        self.enter(patch.object(studio_settings, "jwt_secret_key", uuid4().hex))
        self.client = self.enter(TestClient(app))
        database.init_db()
        with database.SessionLocal.begin() as db:
            user = User(email="test@example.org", password_hash="test", full_name="Test")
            db.add(user)
            db.flush()
            cfg = json.loads((studio_settings.template_dir / "config/bot_config.json").read_text(encoding="utf8"))
            cfg["guardrails"]["max_history_turns"] = 1
            project = Project(name="Test", slug="test", config_json=cfg, owner_id=user.id)
            db.add(project)
            db.flush()
            self.client.headers["Authorization"] = "Bearer " + create_access_token(user.id, user.email)
            self.admin = f"/api/v1/projects/{project.id}/whatsapp"
            self.hook = f"/api/v1/webhooks/whatsapp/{project.public_bot_key}"
        self.token = self.client.get(self.admin).json()["verify_token"]
        result = self.client.put(self.admin, json=dict(enabled=True, phone_number_id="42",
                                 app_secret="private-secret", access_token="private-token"))
        self.assertEqual(result.status_code, 200)

    def enter(self, manager):
        value = manager.__enter__()
        self.addCleanup(manager.__exit__, None, None, None)
        return value

    def test_verification_and_secrets(self):
        self.client.put(self.admin, json={"app_secret": "", "access_token": " "})
        result = self.client.get(self.admin)
        self.assertNotIn("private-", result.text)
        with database.SessionLocal() as db:
            row = db.query(WhatsAppConnection).one()
            self.assertNotIn("private-", row.access_token_encrypted + row.app_secret_encrypted)
            self.assertNotIn(self.token, row.verify_token_encrypted)
        self.assertTrue(result.json()["has_access_token"] and result.json()["has_app_secret"])
        params = {"hub.mode": "subscribe", "hub.verify_token": "wrong", "hub.challenge": "0012"}
        self.assertEqual(self.client.get(self.hook, params=params).status_code, 403)
        params["hub.verify_token"] = self.token
        result = self.client.get(self.hook, params=params)
        self.assertEqual((result.status_code, result.text), (200, "0012"))
        self.assertTrue(result.headers["content-type"].startswith("text/plain"))
        rotated = self.client.post(self.admin + "/regenerate-verify-token").json()
        self.assertIsNone(rotated["webhook_verified_at"])
        self.assertEqual(self.client.get(self.hook, params=params).status_code, 403)
        self.client.headers.pop("Authorization")
        self.assertIn(self.client.get(self.admin).status_code, (401, 403))

    def test_owner_only(self):
        with database.SessionLocal.begin() as db:
            user = User(email="other@example.org", password_hash="test", full_name="Other")
            db.add(user)
            db.flush()
            self.client.headers["Authorization"] = "Bearer " + create_access_token(user.id, user.email)
        self.assertEqual(self.client.get(self.admin).status_code, 404)
        self.assertEqual(self.client.put(self.admin, json={"enabled": False}).status_code, 404)
        self.assertEqual(self.client.post(self.admin + "/regenerate-verify-token").status_code, 404)
        self.assertEqual(self.client.post(self.admin + "/test", json={"to": "123456789"}).status_code, 404)

    @patch.object(httpx.AsyncClient, "post")
    def test_graph_failure(self, post):
        self.enter(patch.object(studio_settings, "whatsapp_graph_version", "test-version"))
        post.return_value = httpx.Response(400, json={"error": {"message": "Invalid token private-token"}})
        result = self.client.post(self.admin + "/test", json={"to": "+91 123-456789"})
        self.assertEqual(result.status_code, 502)
        self.assertIn("Invalid token", result.text)
        self.assertNotIn("private-token", result.text)
        self.assertNotIn("private-token", self.client.get(self.admin).text)
        self.assertTrue(post.await_args.args[0].endswith("/test-version/42/messages"))
        self.assertEqual(post.await_args.kwargs["json"]["to"], "91123456789")

    @patch.object(wa, "mark_message_read")
    @patch.object(wa, "send_whatsapp_text")
    def test_delivery(self, send, read):
        def post(msg_id, body, phone="42", kind="text"):
            value = {"metadata": {"phone_number_id": phone}, "messages": [
                {"id": msg_id, "from": "123456789", "type": kind, "text": {"body": body}}]}
            raw = json.dumps({"entry": [{"changes": [{"value": value}]}]}).encode()
            sig = hmac.new(b"private-secret", raw, hashlib.sha256).hexdigest()
            result = self.client.post(self.hook, content=raw, headers={"X-Hub-Signature-256": "sha256=" + sig})
            self.assertEqual(result.status_code, 200)

        for headers in ({}, {"X-Hub-Signature-256": "sha256=bad"}):
            self.assertEqual(self.client.post(self.hook, content=b"{", headers=headers).status_code, 403)
        status = b'{"entry":[{"changes":[{"value":{"statuses":[{"status":"sent"}]}}]}]}'
        signature = "sha256=" + hmac.new(b"private-secret", status, hashlib.sha256).hexdigest()
        result = self.client.post(self.hook, content=status, headers={"X-Hub-Signature-256": signature})
        self.assertEqual(result.status_code, 200)
        post("one", "hello", "43")
        send.assert_not_called()
        with patch.object(whatsapp_worker, "project_chat_events", wraps=whatsapp_worker.project_chat_events) as chat:
            post("one", "hello")
            post("one", "hello")
            chat.assert_called_once()
        with database.SessionLocal() as db:
            self.assertIsNone(db.query(WhatsAppConnection).one().last_error)
        send.assert_awaited_once()
        read.assert_awaited_once()
        post("two", "contact support")
        self.assertIn("support@example.com", send.await_args.args[-1])
        with database.SessionLocal() as db:
            self.assertEqual(len(db.query(WhatsAppSession).one().history_json), 2)
        for channel, count in [("web", 0), ("whatsapp", 2), ("all", 2)]:
            url = self.admin.replace("/whatsapp", "/analytics")
            self.assertEqual(self.client.get(url, params={"channel": channel}).json()["total_turns"], count)

        post("three", "", kind="audio")
        self.assertEqual(send.await_count, 3)
        self.assertIn("text questions", send.await_args.args[-1])
        self.client.put(self.admin, json={"enabled": False})
        post("four", "hello")
        self.assertEqual(send.await_count, 3)
