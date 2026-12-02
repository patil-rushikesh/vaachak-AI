"""Regression and failure-path coverage for the architecture review fixes."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from types import SimpleNamespace

import pytest

import ai
import audio_store
import db
from conftest import make_user
from test_courses import build_course


@pytest.fixture
def drafting(monkeypatch):
    calls = []
    monkeypatch.setattr(ai, "configured", lambda: True)
    monkeypatch.setenv("VAACHAK_DRAFTS_PER_MINUTE", "100")

    def generate(*args):
        calls.append(args)
        return [{"kind": "read", "text": "We work together."}]

    monkeypatch.setattr(ai, "generate_items", generate)
    return calls


def generate(client, headers, queued=False, identity=None):
    body = {"topic": "Everyday English", "count": 1}
    if queued:
        body["client_uuid"] = identity or str(uuid4())
    return client.post("/api/ai/jobs" if queued else "/api/ai/items", headers=headers, json=body)


@pytest.mark.parametrize("zone", ["", " ", "\t\n", "Invalid/Timezone", "../UTC"])
def test_invalid_timezone_is_rejected_without_corrupting_stats(client, world, zone):
    response = client.patch("/api/me/preferences", headers=world["a"], json={"timezone": zone})
    assert response.status_code == 422
    assert client.get("/api/me/preferences", headers=world["a"]).json()["timezone"] == "UTC"
    assert client.get("/api/me/stats", headers=world["a"]).status_code == 200


@pytest.mark.parametrize("zone", ["", "Invalid/Timezone"])
def test_legacy_invalid_timezone_cannot_break_stats(client, world, zone):
    with db.connect() as conn:
        conn.execute("UPDATE users SET timezone=? WHERE email=?", (zone, "asha@s.test"))
        conn.commit()
    assert client.get("/api/me/stats", headers=world["a"]).status_code == 200
    assert client.get(f"/api/classes/{world['cls']['id']}/performance", headers=world["t"]).status_code == 200


@pytest.mark.parametrize("kind", ["choice", "fill", "listen"])
@pytest.mark.parametrize("options,correct", [(["", "A", "B"], 1), (["A", "  ", "B"], 0), (["A", "B", ""], 1)])
def test_blank_quiz_options_are_rejected_without_changing_answer(client, world, kind, options, correct):
    item = {"kind": kind, "options": options, "correct": correct}
    item["text" if kind == "listen" else "prompt"] = "Pick ___"
    response = client.post(f"/api/classes/{world['cls']['id']}/assignments", headers=world["t"], json={"title": "Quiz", "items": [item]})
    assert response.status_code == 422
    assert "must not be blank" in response.json()["detail"]
    assert client.get(f"/api/classes/{world['cls']['id']}/assignments", headers=world["t"]).json() == []


def test_trimming_valid_options_preserves_correct_answer_and_grading(client, world):
    item = {"kind": "choice", "prompt": "Choose B", "options": [" A ", " B "], "correct": 1}
    response = client.post(f"/api/classes/{world['cls']['id']}/assignments", headers=world["t"], json={"title": "Quiz", "items": [item]})
    assert response.status_code == 200
    identity = response.json()["id"]
    response = client.post("/api/attempts", headers=world["a"], data={"assignment_id": identity, "item_index": 0, "choice": 1})
    assert response.status_code == 200 and response.json()["score"] == 100
    assert response.json()["target"] == "B"


@pytest.mark.parametrize("target", ["class", "course", "unit", "lesson", "assignment", "recording", "course_patch", "unit_patch", "lesson_put", "assignment_patch"])
def test_required_names_and_titles_reject_whitespace(client, world, target):
    course, lesson, _ = build_course(client, world["t"], publish=False)
    unit = client.get(f"/api/courses/{course}", headers=world["t"]).json()["units"][0]["id"]
    assignment = client.post(f"/api/classes/{world['cls']['id']}/assignments", headers=world["t"], json={"title": "Existing", "items": [{"kind": "read", "text": "Hello."}]}).json()["id"]
    routes = {
        "class": ("POST", "/api/classes", {"name": " \t "}),
        "course": ("POST", "/api/courses", {"title": " \t "}),
        "unit": ("POST", f"/api/courses/{course}/units", {"title": " \t "}),
        "lesson": ("POST", f"/api/units/{unit}/lessons", {"title": " \t "}),
        "assignment": ("POST", f"/api/classes/{world['cls']['id']}/assignments", {"title": " \t "}),
        "course_patch": ("PATCH", f"/api/courses/{course}", {"title": " \t "}),
        "unit_patch": ("PATCH", f"/api/units/{unit}", {"title": " \t "}),
        "lesson_put": ("PUT", f"/api/lessons/{lesson}", {"title": " \t "}),
        "assignment_patch": ("PATCH", f"/api/assignments/{assignment}", {"title": " \t "}),
    }
    if target == "recording":
        from test_courses import WAV
        response = client.post("/api/recordings", headers=world["t"], data={"title": " \t ", "duration_ms": 1000}, files={"file": ("voice.wav", WAV, "audio/wav")})
    else:
        method, path, body = routes[target]
        response = client.request(method, path, headers=world["t"], json=body)
    assert response.status_code == 422, response.text


def test_required_names_trim_valid_input(client, world):
    response = client.post("/api/classes", headers=world["t"], json={"name": "  Evening English  "})
    assert response.status_code == 200 and response.json()["name"] == "Evening English"


def test_editor_autosaves_do_not_consume_ai_rate_limit(client, world, drafting):
    identity = str(uuid4())
    for revision in range(8):
        response = client.put(f"/api/teacher/drafts/{identity}", headers=world["t"], json={"revision": revision, "payload": {"title": f"Edit {revision}"}})
        assert response.status_code == 200
    assert generate(client, world["t"]).status_code == 200
    assert len(drafting) == 1


@pytest.mark.parametrize("queued", [False, True])
def test_zero_global_budget_disables_both_generation_routes(client, world, drafting, monkeypatch, queued):
    monkeypatch.setenv("VAACHAK_GENERATION_DAILY_JOBS", "0")
    response = generate(client, world["t"], queued)
    assert response.status_code == 429
    assert response.headers["Retry-After"]
    assert drafting == []
    with db.connect() as conn:
        assert conn.execute("SELECT count(*) FROM generation_usage").fetchone()[0] == 0


def test_generation_budget_combines_routes_and_replay_is_free(client, world, drafting, monkeypatch):
    monkeypatch.setenv("VAACHAK_GENERATION_DAILY_JOBS", "2")
    identity = str(uuid4())
    assert generate(client, world["t"], True, identity).status_code == 200
    assert generate(client, world["t"]).status_code == 200
    assert generate(client, world["t"], True, identity).status_code == 200
    assert generate(client, world["t"]).status_code == 429
    assert generate(client, world["t"], True).status_code == 429
    assert len(drafting) == 1


def test_generation_budget_is_shared_between_teachers_and_atomic(client, world, drafting, monkeypatch):
    monkeypatch.setenv("VAACHAK_GENERATION_DAILY_JOBS", "1")
    other = make_user(client, "teacher", "Other Teacher", "other@budget.test")
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(generate, client, world["t"])
        second = pool.submit(generate, client, other, True)
        assert sorted([first.result().status_code, second.result().status_code]) == [200, 429]
    with db.connect() as conn:
        assert conn.execute("SELECT count(*) FROM generation_usage").fetchone()[0] == 1


def test_teacher_budget_and_rolling_expiry(client, world, drafting):
    for _ in range(9):
        assert generate(client, world["t"]).status_code == 200
    assert generate(client, world["t"], True).status_code == 200
    assert generate(client, world["t"]).status_code == 429
    with db.connect() as conn:
        conn.execute("UPDATE generation_usage SET created_at=?", ((datetime.now(timezone.utc) - timedelta(hours=25)).isoformat(),))
        conn.commit()
    assert generate(client, world["t"]).status_code == 200


def test_failed_generation_consumes_budget_but_unconfigured_provider_does_not(client, world, drafting, monkeypatch):
    monkeypatch.setenv("VAACHAK_GENERATION_DAILY_JOBS", "1")
    monkeypatch.setattr(ai, "configured", lambda: False)
    assert generate(client, world["t"]).status_code == 503
    monkeypatch.setattr(ai, "configured", lambda: True)
    monkeypatch.setattr(ai, "generate_items", lambda *args: None)
    assert generate(client, world["t"]).status_code == 502
    assert generate(client, world["t"], True).status_code == 429


def test_rejected_pending_job_does_not_consume_budget(client, world, drafting):
    assert generate(client, world["t"], True).status_code == 200
    assert generate(client, world["t"], True).status_code == 200
    assert generate(client, world["t"], True).status_code == 429
    with db.connect() as conn:
        assert conn.execute("SELECT count(*) FROM generation_usage").fetchone()[0] == 2


def test_v7_upgrade_preserves_users_jobs_and_usage_idempotently(client, world):
    identity = str(uuid4())
    created = datetime.now(timezone.utc).isoformat()
    with db.connect() as conn:
        teacher = conn.execute("SELECT id FROM users WHERE role='teacher'").fetchone()[0]
        conn.execute("INSERT INTO generation_jobs(id,user_id,request_hash,payload,status,created_at) VALUES(?,?,?,?,?,?)", (identity, teacher, "legacy", "{}", "failed", created))
        conn.execute("UPDATE users SET timezone='' WHERE email='asha@s.test'")
        conn.execute("DROP TABLE generation_usage")
        conn.execute("DELETE FROM schema_migrations WHERE version=8")
        conn.commit()
    db.init()
    db.init()
    with db.connect() as conn:
        usage = conn.execute("SELECT * FROM generation_usage").fetchall()
        assert len(usage) == 1 and usage[0]["id"] == identity and usage[0]["created_at"] == created
        assert conn.execute("SELECT timezone FROM users WHERE email='asha@s.test'").fetchone()[0] == "UTC"
        assert conn.execute("SELECT max(version) FROM schema_migrations").fetchone()[0] == 8
    assert client.get("/api/me", headers=world["a"]).status_code == 200
    assert client.get(f"/api/classes/{world['cls']['id']}", headers=world["t"]).status_code == 200


def test_archived_classes_disappear_from_stats_and_restore_consistently(client, world):
    identity = world["cls"]["id"]
    def ids():
        listed = client.get("/api/classes", headers=world["a"]).json()
        stats = client.get("/api/me/stats", headers=world["a"]).json()
        return [r["id"] for r in listed], [r["id"] for r in stats["classes"]]
    assert ids() == ([identity], [identity])
    assert client.patch(f"/api/classes/{identity}/archive", headers=world["t"], json={"archived": True}).status_code == 200
    assert ids() == ([], [])
    assert client.patch(f"/api/classes/{identity}/archive", headers=world["t"], json={"archived": False}).status_code == 200
    assert ids() == ([identity], [identity])


def test_s3_readiness_caches_results_and_recovers_without_leaking_provider_errors(client, monkeypatch):
    clock = [100.0]
    calls = []
    failing = [False]
    class Client:
        def head_bucket(self, **kwargs):
            calls.append(kwargs)
            if failing[0]:
                raise RuntimeError("private-provider-details")
        def close(self):
            pass
    monkeypatch.setenv("VAACHAK_AUDIO_STORAGE", "s3")
    monkeypatch.setenv("VAACHAK_AUDIO_BUCKET", "review-bucket")
    monkeypatch.setattr(audio_store, "_readiness_cache", None)
    monkeypatch.setattr(audio_store, "time", SimpleNamespace(monotonic=lambda: clock[0]))
    monkeypatch.setattr(audio_store, "_client", lambda **kwargs: Client())
    assert client.get("/api/ready").status_code == 200
    assert client.get("/api/ready").json()["storage_mode"] == "s3"
    assert len(calls) == 1
    failing[0] = True
    clock[0] += 31
    response = client.get("/api/ready")
    assert response.status_code == 503
    assert response.json()["error"]["request_id"]
    assert "private-provider-details" not in response.text
    assert client.get("/api/ready").status_code == 503 and len(calls) == 2
    failing[0] = False
    clock[0] += 6
    assert client.get("/api/ready").status_code == 200 and len(calls) == 3
    monkeypatch.setenv("VAACHAK_AUDIO_BUCKET", "other-bucket")
    assert client.get("/api/ready").status_code == 200 and len(calls) == 4


def test_local_readiness_checks_audio_directory_writes(client, monkeypatch):
    def unavailable(**kwargs):
        raise PermissionError("private-filesystem-details")
    monkeypatch.setenv("VAACHAK_AUDIO_STORAGE", "local")
    monkeypatch.setattr(audio_store.tempfile, "TemporaryFile", unavailable)
    response = client.get("/api/ready")
    assert response.status_code == 503 and "private-filesystem-details" not in response.text


def test_readiness_uses_real_s3_client_against_disposable_http_service(client, monkeypatch):
    """Exercise boto signing, HeadBucket and error translation without cloud access."""
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    from threading import Thread

    requests = []
    status = [200]
    class Handler(BaseHTTPRequestHandler):
        def do_HEAD(self):
            requests.append(self.path)
            self.send_response(status[0])
            self.end_headers()
        def log_message(self, *args):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    monkeypatch.setenv("VAACHAK_AUDIO_STORAGE", "s3")
    monkeypatch.setenv("AWS_ENDPOINT_URL_S3", f"http://127.0.0.1:{server.server_port}")
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "synthetic-test-key")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "synthetic-test-secret")
    monkeypatch.setenv("VAACHAK_AUDIO_BUCKET", "disposable-review-bucket")
    monkeypatch.setattr(audio_store, "_readiness_cache", None)
    try:
        probe = audio_store._client(probe=True)
        assert probe.meta.config.connect_timeout == probe.meta.config.read_timeout == 1
        assert probe.meta.config.retries["total_max_attempts"] == 1
        probe.close()
        assert client.get("/api/ready").status_code == 200
        assert requests == ["/disposable-review-bucket"]
        status[0] = 403
        monkeypatch.setattr(audio_store, "_readiness_cache", None)
        assert client.get("/api/ready").status_code == 503
        assert requests == ["/disposable-review-bucket"] * 2
    finally:
        server.shutdown()
        thread.join(timeout=2)
        server.server_close()
