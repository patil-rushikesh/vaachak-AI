"""Regressions for malformed provider data found by the deterministic evaluation."""
import json
from pathlib import Path

import httpx
import pytest

import ai
import db
import feedback


def provider(monkeypatch, payload):
    monkeypatch.setenv("GROQ_API_KEY", "synthetic-provider-test-key")
    monkeypatch.setattr(ai, "_models", lambda kind: ["fixture-model"])
    monkeypatch.setattr(
        ai, "_client", lambda timeout: httpx.Client(
            transport=httpx.MockTransport(lambda request: httpx.Response(200, json=payload)),
            timeout=timeout,
        ),
    )


def coaching(score):
    return {"choices": [{"message": {"content": json.dumps({
        "score": score, "verdict": "Invalid provider score must not reach feedback.",
        "corrections": [], "strengths": [],
    })}}]}


@pytest.mark.parametrize("payload", [
    [], None, 42, {"text": None}, {"text": 42}, {"text": False},
    {"text": []}, {"text": {}},
])
def test_transcribe_rejects_malformed_provider_output(tmp_path, monkeypatch, payload):
    provider(monkeypatch, payload)
    audio = tmp_path / "speech.wav"
    audio.write_bytes(b"synthetic audio; transport is mocked")
    assert ai.transcribe(str(audio)) == ""


@pytest.mark.parametrize("score", [
    "Infinity", "-Infinity", "NaN", "1e309", float("inf"), float("-inf"), float("nan"),
])
def test_nonfinite_coaching_score_uses_rules_fallback(monkeypatch, score):
    provider(monkeypatch, coaching(score))
    expected = feedback.analyse("free", None, "He like music.")
    actual = feedback.analyse_full("free", None, "He like music.")
    assert actual["source"] == "rules"
    for key in ("score", "grammar"):
        assert actual[key] == expected[key]
    assert actual.get("verdict") == expected.get("verdict")


@pytest.mark.parametrize("payload", [[], {"text": None}, {"text": 42}])
def test_invalid_asr_cannot_create_a_graded_attempt(client, world, monkeypatch, payload):
    provider(monkeypatch, payload)
    audio = (Path(__file__).resolve().parents[2] / "postman/fixtures/silence.wav").read_bytes()
    before = set((db.data_dir() / "audio").iterdir())
    response = client.post(
        "/api/attempts", headers=world["a"],
        data={"set_id": "en-present-agreement", "item_index": 0,
              "client_uuid": "invalid-provider-001"},
        files={"audio": ("speech.wav", audio, "audio/wav")},
    )
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "transcription_failed"
    assert response.json()["error"]["request_id"] == response.headers["x-request-id"]
    assert set((db.data_dir() / "audio").iterdir()) == before
    with db.connect() as conn:
        assert conn.execute("SELECT count(*) FROM attempts").fetchone()[0] == 0
    state = client.get("/api/me/submissions/invalid-provider-001", headers=world["a"]).json()
    assert state["status"] == "failed"


def test_nonfinite_coaching_attempt_persists_rules_result(client, world, monkeypatch):
    provider(monkeypatch, coaching("Infinity"))
    response = client.post(
        "/api/attempts", headers=world["a"],
        data={"set_id": "en-present-agreement", "item_index": 0,
              "transcript": "She go to school.", "client_uuid": "invalid-score-001"},
    )
    assert response.status_code == 200
    result = response.json()
    assert result["source"] == "rules"
    assert isinstance(result["score"], int) and 0 <= result["score"] <= 100
    saved = client.get(f"/api/attempts/{result['id']}", headers=world["a"]).json()
    assert saved["source"] == "rules" and saved["score"] == result["score"]


@pytest.mark.parametrize("text", [" 42 ", " None ", " I work. "])
def test_real_transcript_strings_are_preserved(tmp_path, monkeypatch, text):
    provider(monkeypatch, {"text": text})
    audio = tmp_path / "speech.wav"
    audio.write_bytes(b"synthetic audio; transport is mocked")
    assert ai.transcribe(str(audio)) == text.strip()
