"""A restore stays in the input (decision 2026-12-03).

User test: "살리기" then "원래대로 두기" on another piece dropped the restored piece again, because
the restore lived only on the screen. The restore answer now carries `used_input` with the piece
in keep_ids, and a lock or another restore sent with it keeps the piece.
"""

from fastapi.testclient import TestClient

from app.main import app
from app.schemas.enums import Op
from tests.engine.helpers import load_scenario_a

client = TestClient(app)


def _restore(inp: dict, strategy: str, activity_id: str) -> dict:
    res = client.post(
        "/recoveries/restore", json={"input": inp, "strategy": strategy, "activity_id": activity_id}
    )
    assert res.status_code == 200
    return res.json()


def test_restore_returns_the_input_with_the_piece_kept() -> None:
    body = _restore(load_scenario_a().model_dump(mode="json"), "relaxed", "omotesando")
    assert body["used_input"]["keep_ids"] == ["omotesando"]


def test_a_lock_after_a_restore_keeps_the_restored_piece() -> None:
    body = _restore(load_scenario_a().model_dump(mode="json"), "relaxed", "omotesando")
    res = client.post(
        "/recoveries/lock", json={"input": body["used_input"], "activity_ids": ["harajuku"]}
    )
    assert res.status_code == 200
    out = res.json()
    assert out["used_input"]["keep_ids"] == ["omotesando"]
    for c in out["candidates"]:
        ops = {x["activity_id"]: x["op"] for x in c["changes"]}
        assert ops["omotesando"] != Op.DROP, c["strategy"]


def test_keep_ids_must_name_pieces_of_the_day() -> None:
    inp = load_scenario_a().model_dump(mode="json")
    inp["keep_ids"] = ["nowhere"]
    assert client.post("/recoveries", json=inp).status_code == 422
