"""
BATS — Laboratorio de equipos: presets por pokémon y bocetos de lineup.

Espacio personal del jugador: nunca toca el equipo oficial (roster, lineup,
rotaciones, active_rosters.json) ni depende del registro abierto. La identidad
sale siempre de la sesión. Tablas en tournament.* (migración v17).

Endpoints:
  GET    /api/teams/me/presets             → mis presets (más reciente primero)
  POST   /api/teams/me/presets             → crea un preset
  PUT    /api/teams/me/presets/{id}        → reemplaza nombre y set
  DELETE /api/teams/me/presets/{id}        → borra un preset
  GET    /api/teams/me/drafts              → mis bocetos (más reciente primero)
  POST   /api/teams/me/drafts              → crea un boceto
  PUT    /api/teams/me/drafts/{id}         → reemplaza nombre y lineup
  DELETE /api/teams/me/drafts/{id}         → borra un boceto
"""
import json

from fastapi import APIRouter, Depends, HTTPException, Response

from ...teamset import to_id
from ..auth import require_player
from ..common import iso
from ..db import get_db
from ..schemas import DraftRequest, LabSet, PresetRequest

router = APIRouter(prefix="/api/teams/me", tags=["team-lab"])

MAX_PRESETS = 200
MAX_DRAFTS = 50


def _me(player: dict) -> str:
    return player["username"].lower()


def _set_json(s: LabSet) -> str:
    return json.dumps(s.model_dump(), ensure_ascii=False)


def _preset_out(row: dict) -> dict:
    return {
        "preset_id":  row["preset_id"],
        "name":       row["name"],
        "set":        row["set_data"],
        "created_at": iso(row["created_at"]),
        "updated_at": iso(row["updated_at"]),
    }


def _draft_out(row: dict) -> dict:
    return {
        "draft_id":   row["draft_id"],
        "name":       row["name"],
        "team":       row["team"],
        "created_at": iso(row["created_at"]),
        "updated_at": iso(row["updated_at"]),
    }


def _check_species(s: LabSet) -> str:
    species_id = to_id(s.species)
    if not species_id:
        raise HTTPException(status_code=422, detail="invalid_species")
    return species_id


# ── Presets ───────────────────────────────────────────────────────────────────

_PRESET_COLS = "preset_id, name, set_data, created_at, updated_at"


@router.get("/presets")
def list_presets(player: dict = Depends(require_player)):
    with get_db() as db:
        rows = db.fetchall(
            f"SELECT {_PRESET_COLS} FROM tournament.team_presets WHERE username = %s "
            "ORDER BY updated_at DESC, preset_id DESC",
            (_me(player),),
        )
    return [_preset_out(r) for r in rows]


@router.post("/presets", status_code=201)
def create_preset(body: PresetRequest, player: dict = Depends(require_player)):
    species_id = _check_species(body.set)
    me = _me(player)
    with get_db() as db:
        # Serializa las altas del mismo jugador para que el límite no se pase en paralelo.
        db.execute("SELECT pg_advisory_xact_lock(hashtext('team_presets:' || %s))", (me,))
        count = db.fetchone("SELECT COUNT(*) AS n FROM tournament.team_presets WHERE username = %s", (me,))["n"]
        if count >= MAX_PRESETS:
            raise HTTPException(status_code=409, detail=f"preset_limit:{MAX_PRESETS}")
        row = db.fetchone(
            f"""
            INSERT INTO tournament.team_presets (username, name, species, species_id, set_data)
            VALUES (%s, %s, %s, %s, %s::jsonb)
            RETURNING {_PRESET_COLS}
            """,
            (me, body.name, body.set.species, species_id, _set_json(body.set)),
        )
    return _preset_out(row)


@router.put("/presets/{preset_id}")
def update_preset(preset_id: int, body: PresetRequest, player: dict = Depends(require_player)):
    species_id = _check_species(body.set)
    with get_db() as db:
        row = db.fetchone(
            f"""
            UPDATE tournament.team_presets
            SET name = %s, species = %s, species_id = %s, set_data = %s::jsonb, updated_at = NOW()
            WHERE preset_id = %s AND username = %s
            RETURNING {_PRESET_COLS}
            """,
            (body.name, body.set.species, species_id, _set_json(body.set), preset_id, _me(player)),
        )
    if row is None:
        raise HTTPException(status_code=404, detail="Preset no encontrado.")
    return _preset_out(row)


@router.delete("/presets/{preset_id}", status_code=204)
def delete_preset(preset_id: int, player: dict = Depends(require_player)):
    with get_db() as db:
        row = db.fetchone(
            "DELETE FROM tournament.team_presets WHERE preset_id = %s AND username = %s RETURNING 1",
            (preset_id, _me(player)),
        )
    if row is None:
        raise HTTPException(status_code=404, detail="Preset no encontrado.")
    return Response(status_code=204)


# ── Bocetos ───────────────────────────────────────────────────────────────────

_DRAFT_COLS = "draft_id, name, team, created_at, updated_at"


def _team_json(body: DraftRequest) -> str:
    for s in body.team:
        _check_species(s)
    return json.dumps([s.model_dump() for s in body.team], ensure_ascii=False)


@router.get("/drafts")
def list_drafts(player: dict = Depends(require_player)):
    with get_db() as db:
        rows = db.fetchall(
            f"SELECT {_DRAFT_COLS} FROM tournament.team_drafts WHERE username = %s "
            "ORDER BY updated_at DESC, draft_id DESC",
            (_me(player),),
        )
    return [_draft_out(r) for r in rows]


@router.post("/drafts", status_code=201)
def create_draft(body: DraftRequest, player: dict = Depends(require_player)):
    team = _team_json(body)
    me = _me(player)
    with get_db() as db:
        db.execute("SELECT pg_advisory_xact_lock(hashtext('team_drafts:' || %s))", (me,))
        count = db.fetchone("SELECT COUNT(*) AS n FROM tournament.team_drafts WHERE username = %s", (me,))["n"]
        if count >= MAX_DRAFTS:
            raise HTTPException(status_code=409, detail=f"draft_limit:{MAX_DRAFTS}")
        row = db.fetchone(
            f"""
            INSERT INTO tournament.team_drafts (username, name, team)
            VALUES (%s, %s, %s::jsonb)
            RETURNING {_DRAFT_COLS}
            """,
            (me, body.name, team),
        )
    return _draft_out(row)


@router.put("/drafts/{draft_id}")
def update_draft(draft_id: int, body: DraftRequest, player: dict = Depends(require_player)):
    team = _team_json(body)
    with get_db() as db:
        row = db.fetchone(
            f"""
            UPDATE tournament.team_drafts
            SET name = %s, team = %s::jsonb, updated_at = NOW()
            WHERE draft_id = %s AND username = %s
            RETURNING {_DRAFT_COLS}
            """,
            (body.name, team, draft_id, _me(player)),
        )
    if row is None:
        raise HTTPException(status_code=404, detail="Boceto no encontrado.")
    return _draft_out(row)


@router.delete("/drafts/{draft_id}", status_code=204)
def delete_draft(draft_id: int, player: dict = Depends(require_player)):
    with get_db() as db:
        row = db.fetchone(
            "DELETE FROM tournament.team_drafts WHERE draft_id = %s AND username = %s RETURNING 1",
            (draft_id, _me(player)),
        )
    if row is None:
        raise HTTPException(status_code=404, detail="Boceto no encontrado.")
    return Response(status_code=204)
