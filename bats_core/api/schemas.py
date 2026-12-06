"""
BATS API — Modelos Pydantic de los request bodies.

Antes cada router traía los suyos declarados inline, mezclados con los endpoints.
"""
from datetime import date
from typing import Annotated, Any, List, Optional

from pydantic import BaseModel, Field

from ..blog import MAX_CHARS, TITLE_MAX


# ── Equipos (bats_core/api/routes/teams.py) ────────────────────────────────────

class PokemonEntry(BaseModel):
    name:         str
    national_dex: Optional[int]        = None
    types:        Optional[str]        = None
    sprite_url:   Optional[str]        = None
    held_item:    Optional[str]        = None
    ability:      Optional[str]        = None
    nature:       Optional[str]        = None
    tera_type:    Optional[str]        = None
    moves:        list[str]            = []
    evs:          dict[str, int]       = {}
    ivs:          dict[str, int]       = {}
    color:        Optional[str]        = None
    generation:   Optional[int]        = None
    egg_groups:   list[str]            = []


class EditSetRequest(PokemonEntry):
    """Campos editables de un set; la especie debe seguir siendo la registrada."""


class RegisterRequest(BaseModel):
    pokemon:  list[PokemonEntry]


class AddPokemonRequest(BaseModel):
    pokemon: list[PokemonEntry]


class SwapRequest(BaseModel):
    remove_pokemon_id: int
    add: PokemonEntry


class ValidateRequest(BaseModel):
    pokemon: list[PokemonEntry]
    lineup:  bool = False      # True: son los (hasta 6) que se llevan a batalla; aplica los límites del dex


# ── Laboratorio de equipos (bats_core/api/routes/team_lab.py) ─────────────────

_STATS = r"^(hp|atk|def|spa|spd|spe)$"


class LabSet(BaseModel):
    """Forma de un set guardado (la de BuilderMon en el frontend). Solo se valida la
    forma: las reglas de la temporada activa las avisa el cliente."""
    species:   str                       = Field(min_length=1, max_length=80)
    held_item: Optional[str]             = Field(None, max_length=60)
    ability:   Optional[str]             = Field(None, max_length=60)
    nature:    Optional[str]             = Field(None, max_length=30)
    tera_type: Optional[str]             = Field(None, max_length=30)
    moves:     List[Annotated[str, Field(min_length=1, max_length=60)]] = Field(default_factory=list, max_length=4)
    evs:       dict[Annotated[str, Field(pattern=_STATS)], Annotated[int, Field(ge=0, le=252)]] = Field(default_factory=dict)
    ivs:       dict[Annotated[str, Field(pattern=_STATS)], Annotated[int, Field(ge=0, le=31)]]  = Field(default_factory=dict)


class PresetRequest(BaseModel):
    name: Optional[str] = Field(None, max_length=60)
    set:  LabSet


class DraftRequest(BaseModel):
    name: str          = Field(min_length=1, max_length=60)
    team: List[LabSet] = Field(default_factory=list, max_length=6)


# ── Bans (bats_core/api/routes/ban.py) ─────────────────────────────────────────

class SubmitBanRequest(BaseModel):
    pokemon_name:  str
    pokemon_types: str | None = None
    sprite_url:    str | None = None
    national_dex:  int | None = None


# ── Ingesta (bats_core/api/routes/ingest.py) ───────────────────────────────────

class IngestBattleRequest(BaseModel):
    # battle.fact_battles.battle_id es VARCHAR(80)
    battle_id: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{0,79}$", description="p.ej. gen9pinchesgueysleague-249")
    format: str = Field(pattern=r"^[a-z0-9]{1,60}$", description="id del formato, p.ej. gen9pinchesgueysleague")
    date: str = Field(pattern=r"^\d{4}-\d{2}-\d{2}$", description="YYYY-MM-DD")
    log: dict = Field(description="Contenido del .log.json de PS (p1, p2, winner, turns, log, ...)")


class RosterValidationRequest(BaseModel):
    """Veredictos producidos por el TeamValidator real de Showdown."""
    ps_commit: str | None = None
    results: dict[str, list[str]]


# ── Temporadas (bats_core/api/routes/seasons.py) ───────────────────────────────

class CreateSeasonRequest(BaseModel):
    season_name:      str
    type_of_month:    str
    start_date:       date
    max_team_size:    int = 8
    max_team_changes: int = 4
    restrictions:     dict = {}


class UpdateSeasonRequest(BaseModel):
    season_name:      str | None  = None
    type_of_month:    str | None  = None
    start_date:       date | None = None
    end_date:         date | None = None   # enviar None explícito borra la fecha
    clear_end_date:   bool        = False  # True → poner end_date = NULL
    is_active:        bool | None = None
    max_team_size:    Optional[int]  = None
    max_team_changes: Optional[int]  = None
    restrictions:     Optional[dict] = None


class AddBanRequest(BaseModel):
    player_username: str
    pokemon_name:    str  # debe existir en tournament.pokemon_cache


class AddWhitelistRequest(BaseModel):
    username: str


# ── Admin (bats_core/api/routes/admin.py) ──────────────────────────────────────

class AddAccountRequest(BaseModel):
    email:    str
    username: str
    is_admin: bool = False
    # Enlaza la cuenta a un login ya existente en Supabase Auth (auth.users.id) al
    # crearla, en vez de esperar a que se enlace sola en el primer login.
    user_id:  Optional[str] = None


class UpdateAvatarRequest(BaseModel):
    """PATCH /api/me — sprite de entrenador del carnet. `null` quita el sprite (vuelven las iniciales)."""
    avatar: Optional[str] = Field(None, max_length=40)


class UpdatePlayerAccountRequest(BaseModel):
    """
    PATCH /api/admin/players/{id} — todos los campos son opcionales.

    Cambiar `email` desenlaza la cuenta (user_id -> NULL) salvo que se mande
    `link_user_id` en la misma petición: la identidad de sesión sale del email
    (bats_core/api/auth.py::require_player), así que un user_id viejo con un
    email nuevo dejaría al jugador fuera con 403.

    Cambiar `username` hace cascada sobre tournament.roster/bans/ban_whitelist/
    ban_participation en la misma transacción (ver admin.py::_rename_username_cascade).
    NO toca battle.* (hechos históricos con el nick que se usó en Showdown).
    """
    email:          Optional[str]  = None
    username:       Optional[str]  = None
    is_admin:       Optional[bool] = None
    link_user_id:   Optional[str]  = None   # uuid de auth.users: enlaza esta cuenta a ese login
    clear_user_id:  bool           = False  # desenlaza (user_id -> NULL)


class AddPlayerRequest(BaseModel):
    username: str


# ── Reglas de liga (bats_core/api/routes/leaguesettings.py) ───────────────────

class UpdateLeagueSettingsRequest(BaseModel):
    type_of_month:    Optional[str]        = None
    max_team_size:    Optional[int]        = None
    max_team_changes: Optional[int]        = None
    restrictions:     Optional[dict[str, Any]] = None  # merged into current


# ── ETL Cleaner / Ingestas (bats_core/api/routes/etl_cleaner.py) ──────────────

class DeleteFilesRequest(BaseModel):
    # Valores de `file_path` tal como los devuelve GET /files. Para batallas
    # empujadas por la API es 'push:<battle_id>'; para las cargadas antes de la
    # migración es la ruta absoluta que tenía el log en disco.
    file_paths: List[str]


# ── Blog (bats_core/api/routes/blog.py) ───────────────────────────────────────

class CreateBlogPostRequest(BaseModel):
    title:      str  = Field(max_length=TITLE_MAX)
    content_md: str  = Field(max_length=MAX_CHARS)
    publish:    bool = False   # False = borrador


class UpdateBlogPostRequest(BaseModel):
    """PATCH /api/admin/blog/{id} — campos opcionales; el slug nunca cambia."""
    title:        Optional[str]  = Field(None, max_length=TITLE_MAX)
    content_md:   Optional[str]  = Field(None, max_length=MAX_CHARS)
    is_published: Optional[bool] = None
