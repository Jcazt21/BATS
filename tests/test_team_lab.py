"""
tests/test_team_lab.py
======================
Laboratorio de equipos: /api/teams/me/presets y /api/teams/me/drafts.
Necesita una base DESECHABLE en BATS_TEST_DSN.
"""
import os
import unittest
import uuid
from pathlib import Path
from unittest import mock

from fastapi.testclient import TestClient

from bats_core.api import auth
from bats_core.api.main import app
from bats_core.api.routes import team_lab
from bats_core.db.connection import BATSDatabase

DSN = os.environ.get("BATS_TEST_DSN")
DB_DIR = Path(__file__).parent.parent / "bats_core" / "db"

GARCHOMP = {
    "species": "Garchomp", "held_item": "Life Orb", "ability": "Rough Skin", "nature": "Jolly",
    "tera_type": "Steel", "moves": ["Swords Dance", "Earthquake", "Scale Shot", "Stone Edge"],
    "evs": {"atk": 252, "spe": 252, "hp": 4}, "ivs": {},
}
ROTOM = {
    "species": "Rotom-Wash", "held_item": "Leftovers", "ability": "Levitate", "nature": "Bold",
    "tera_type": None, "moves": ["Hydro Pump", "Volt Switch"], "evs": {"hp": 252, "def": 252}, "ivs": {"atk": 0},
}


@unittest.skipUnless(DSN, "Define BATS_TEST_DSN apuntando a una base desechable.")
class TestTeamLab(unittest.TestCase):

    @classmethod
    def setUpClass(cls):
        with BATSDatabase(DSN) as db:
            db.apply_schema(DB_DIR / "schema.sql")
            db.apply_migrations(DB_DIR / "migrations")

    def setUp(self):
        env = mock.patch.dict(os.environ, {"BATS_DB_DSN": DSN})
        env.start()
        self.addCleanup(env.stop)
        self.tag = uuid.uuid4().hex[:8]
        self.ana, self.bea = f"Ana{self.tag}", f"Bea{self.tag}"
        self.as_player(self.ana)
        self.addCleanup(app.dependency_overrides.clear)
        self.addCleanup(self._cleanup)
        self.client = TestClient(app, raise_server_exceptions=False)

    def as_player(self, username: str):
        app.dependency_overrides[auth.require_player] = lambda: {
            "user_id": "u", "email": f"{username}@x.test", "username": username, "is_admin": False,
        }

    def _cleanup(self):
        with BATSDatabase(DSN) as db:
            db.execute("DELETE FROM tournament.team_presets WHERE username LIKE %s", (f"%{self.tag}",))
            db.execute("DELETE FROM tournament.team_drafts WHERE username LIKE %s", (f"%{self.tag}",))
            db.commit()

    # ── Presets ───────────────────────────────────────────────────────────────

    def test_crear_y_listar_presets(self):
        res = self.client.post("/api/teams/me/presets", json={"name": "Garchomp · SD", "set": GARCHOMP})
        self.assertEqual(res.status_code, 201)
        created = res.json()
        self.assertEqual(created["name"], "Garchomp · SD")
        self.assertEqual(created["set"]["moves"], GARCHOMP["moves"])
        self.assertEqual(created["set"]["evs"], GARCHOMP["evs"])
        self.client.post("/api/teams/me/presets", json={"set": ROTOM})

        listed = self.client.get("/api/teams/me/presets").json()
        self.assertEqual([p["set"]["species"] for p in listed], ["Rotom-Wash", "Garchomp"])
        self.assertIsNone(listed[0]["name"])
        with BATSDatabase(DSN) as db:
            row = db.fetchone("SELECT username, species_id FROM tournament.team_presets WHERE preset_id = %s",
                              (created["preset_id"],))
        self.assertEqual(row, {"username": self.ana.lower(), "species_id": "garchomp"})

    def test_varios_presets_de_la_misma_especie(self):
        for name in ("SD", "Stealth Rock"):
            self.assertEqual(
                self.client.post("/api/teams/me/presets", json={"name": name, "set": GARCHOMP}).status_code, 201)
        self.assertEqual(len(self.client.get("/api/teams/me/presets").json()), 2)

    def test_editar_preset(self):
        pid = self.client.post("/api/teams/me/presets", json={"set": GARCHOMP}).json()["preset_id"]
        res = self.client.put(f"/api/teams/me/presets/{pid}", json={"name": "Nuevo", "set": ROTOM})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["name"], "Nuevo")
        self.assertEqual(res.json()["set"]["species"], "Rotom-Wash")
        with BATSDatabase(DSN) as db:
            self.assertEqual(db.fetchone("SELECT species_id FROM tournament.team_presets WHERE preset_id = %s",
                                         (pid,))["species_id"], "rotomwash")

    def test_borrar_preset(self):
        pid = self.client.post("/api/teams/me/presets", json={"set": GARCHOMP}).json()["preset_id"]
        self.assertEqual(self.client.delete(f"/api/teams/me/presets/{pid}").status_code, 204)
        self.assertEqual(self.client.get("/api/teams/me/presets").json(), [])
        self.assertEqual(self.client.delete(f"/api/teams/me/presets/{pid}").status_code, 404)

    def test_no_se_ven_ni_tocan_presets_ajenos(self):
        pid = self.client.post("/api/teams/me/presets", json={"set": GARCHOMP}).json()["preset_id"]
        self.as_player(self.bea)
        self.assertEqual(self.client.get("/api/teams/me/presets").json(), [])
        self.assertEqual(self.client.put(f"/api/teams/me/presets/{pid}", json={"set": ROTOM}).status_code, 404)
        self.assertEqual(self.client.delete(f"/api/teams/me/presets/{pid}").status_code, 404)
        self.as_player(self.ana)
        self.assertEqual(self.client.get("/api/teams/me/presets").json()[0]["set"]["species"], "Garchomp")

    def test_forma_del_set_invalida(self):
        casos = [
            {**GARCHOMP, "moves": ["a", "b", "c", "d", "e"]},
            {**GARCHOMP, "evs": {"atk": 300}},
            {**GARCHOMP, "ivs": {"spe": 32}},
            {**GARCHOMP, "evs": {"velocidad": 4}},
            {**GARCHOMP, "species": ""},
            {**GARCHOMP, "species": "---"},
        ]
        for s in casos:
            res = self.client.post("/api/teams/me/presets", json={"set": s})
            self.assertEqual(res.status_code, 422, s)
        self.assertEqual(self.client.get("/api/teams/me/presets").json(), [])

    def test_limite_de_presets(self):
        with mock.patch.object(team_lab, "MAX_PRESETS", 2):
            for _ in range(2):
                self.assertEqual(self.client.post("/api/teams/me/presets", json={"set": GARCHOMP}).status_code, 201)
            res = self.client.post("/api/teams/me/presets", json={"set": GARCHOMP})
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.json()["detail"], "preset_limit:2")

    def test_sin_sesion_responde_401_o_503(self):
        app.dependency_overrides.clear()
        self.assertIn(self.client.get("/api/teams/me/presets").status_code, (401, 403, 503))

    # ── Bocetos ───────────────────────────────────────────────────────────────

    def test_crear_editar_y_borrar_boceto(self):
        res = self.client.post("/api/teams/me/drafts", json={"name": "Plan lluvia", "team": [GARCHOMP, ROTOM]})
        self.assertEqual(res.status_code, 201)
        draft = res.json()
        self.assertEqual(draft["name"], "Plan lluvia")
        self.assertEqual([s["species"] for s in draft["team"]], ["Garchomp", "Rotom-Wash"])

        res = self.client.put(f"/api/teams/me/drafts/{draft['draft_id']}", json={"name": "Otro", "team": [ROTOM]})
        self.assertEqual(res.status_code, 200)
        self.assertEqual([s["species"] for s in res.json()["team"]], ["Rotom-Wash"])
        self.assertEqual(self.client.get("/api/teams/me/drafts").json()[0]["name"], "Otro")

        self.assertEqual(self.client.delete(f"/api/teams/me/drafts/{draft['draft_id']}").status_code, 204)
        self.assertEqual(self.client.get("/api/teams/me/drafts").json(), [])

    def test_boceto_maximo_6_y_con_nombre(self):
        self.assertEqual(
            self.client.post("/api/teams/me/drafts", json={"name": "Siete", "team": [GARCHOMP] * 7}).status_code, 422)
        self.assertEqual(
            self.client.post("/api/teams/me/drafts", json={"name": "", "team": [GARCHOMP]}).status_code, 422)
        self.assertEqual(
            self.client.post("/api/teams/me/drafts", json={"name": "Seis", "team": [GARCHOMP] * 6}).status_code, 201)

    def test_bocetos_ajenos(self):
        did = self.client.post("/api/teams/me/drafts", json={"name": "Mío", "team": []}).json()["draft_id"]
        self.as_player(self.bea)
        self.assertEqual(self.client.get("/api/teams/me/drafts").json(), [])
        self.assertEqual(self.client.put(f"/api/teams/me/drafts/{did}", json={"name": "X", "team": []}).status_code, 404)
        self.assertEqual(self.client.delete(f"/api/teams/me/drafts/{did}").status_code, 404)

    def test_el_rename_de_cuenta_mueve_presets_y_bocetos(self):
        from bats_core.api.routes.admin import _rename_username_cascade
        self.client.post("/api/teams/me/presets", json={"set": GARCHOMP})
        self.client.post("/api/teams/me/drafts", json={"name": "B", "team": [GARCHOMP]})
        nuevo = f"Nueva{self.tag}"
        with BATSDatabase(DSN) as db:
            cascade = _rename_username_cascade(db, self.ana, nuevo)
            db.commit()
        self.assertEqual((cascade["presets"], cascade["drafts"]), (1, 1))
        self.assertEqual(self.client.get("/api/teams/me/presets").json(), [])
        self.as_player(nuevo)
        self.assertEqual(len(self.client.get("/api/teams/me/presets").json()), 1)
        self.assertEqual(len(self.client.get("/api/teams/me/drafts").json()), 1)

    def test_el_laboratorio_no_toca_el_equipo_oficial(self):
        """Guardar presets y bocetos no escribe en roster, roster_pokemon ni roster_lineup."""
        def counts():
            with BATSDatabase(DSN) as db:
                return tuple(db.fetchone(f"SELECT COUNT(*) AS n FROM tournament.{t}")["n"]
                             for t in ("roster", "roster_pokemon", "roster_lineup"))
        before = counts()
        self.client.post("/api/teams/me/presets", json={"set": GARCHOMP})
        self.client.post("/api/teams/me/drafts", json={"name": "B", "team": [GARCHOMP]})
        self.assertEqual(counts(), before)
