-- =============================================================================
-- BATS — Migración v17: laboratorio de equipos (presets y bocetos)
-- =============================================================================
-- Espacio personal de cada jugador en "Mi equipo":
--   · team_presets: sets guardados de un pokémon (varios por especie).
--   · team_drafts:  bocetos de lineup (hasta 6 pokémon) para probar combinaciones.
--
-- Nunca modifican el equipo oficial (roster, lineup, rotaciones) ni dependen
-- del registro abierto. Persisten entre temporadas; las reglas de la temporada
-- activa las avisa el frontend, el servidor solo valida la forma del set.
--
-- Viven en tournament.* (nunca se trunca en cascada) y no tienen FKs hacia
-- battle.* ni hacia player_accounts. username va en minúsculas; el rename de
-- cuentas lo actualiza (_rename_username_cascade en api/routes/admin.py).
--
-- Despliegue: primero --apply-schema y después el código nuevo.
-- Idempotente.
-- =============================================================================

CREATE TABLE IF NOT EXISTS tournament.team_presets (
  preset_id   BIGSERIAL    PRIMARY KEY,
  username    TEXT         NOT NULL,
  name        VARCHAR(60),                 -- opcional: "Garchomp · Swords Dance"
  species     VARCHAR(80)  NOT NULL,       -- nombre tal como vino: "Rotom-Wash"
  species_id  VARCHAR(60)  NOT NULL,       -- id de Showdown: "rotomwash"
  set_data    JSONB        NOT NULL,       -- {species, held_item, ability, nature, tera_type, moves, evs, ivs}
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_team_presets_user
  ON tournament.team_presets (username, updated_at DESC);

CREATE TABLE IF NOT EXISTS tournament.team_drafts (
  draft_id    BIGSERIAL    PRIMARY KEY,
  username    TEXT         NOT NULL,
  name        VARCHAR(60)  NOT NULL,
  team        JSONB        NOT NULL,       -- lista de hasta 6 sets con la forma de set_data
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_team_drafts_user
  ON tournament.team_drafts (username, updated_at DESC);
