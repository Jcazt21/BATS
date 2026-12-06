# Mi equipo 2.0 y laboratorio de equipos: diseño

Fecha: 2026-12-05 · Estado: borrador para aprobación

## Intención

El equipo es lo central del torneo, pero la pantalla "Mi equipo" (`web/src/pages/TeamPage.tsx`) tiene dos problemas:

1. **Diseño:** no sigue el lenguaje del resto del sitio. La Pokédex y Estadísticas usan `MagicBento`, cartas holo, acentos del color del tipo y cifras en `font-card-mono`. "Mi equipo" usa tarjetas planas (`components/team/MonCard.tsx`) con sprite chico, sin hover ni brillo. El resumen y las rotaciones copian ese estilo a mano, y `SetEditor` tiene estilos propios.
2. **No hay dónde experimentar.** Hoy el único lugar donde armar es el equipo oficial, y equivocarse sale caro:
   - Cada temporada da `max_team_changes` rotaciones (hoy 2). El ETL detecta una rotación cuando en una batalla usás un grupo de 6 distinto a tu lineup anterior (`bats_core/db/etl.py:505-610`). Volver atrás cuesta otra rotación.
   - "Cambiar por otro" (`POST /api/teams/me/swap`) reemplaza una especie del pool y **se pierde la configuración** del Pokémon que sale.
   - Cuando sale una temporada con reglas nuevas, no hay dónde bocetar ideas.

El laboratorio es el lugar para probar **antes** de gastar una rotación o de perder un set. Así lo dijo el usuario: "si cambias un pokemon no puedes volver a el entonces en ese momento hace falta el laboratorio tambien cuando sale un season nuevo con nuevas reglas unos quiere probar cosas y ir haciedno bocetos".

## Modelo del torneo (contexto que hay que respetar)

- **Pool:** hasta 8 Pokémon registrados por jugador (`tournament.roster_pokemon`).
- **Lineup:** los 6 que usa en batalla (`tournament.roster_lineup`). No se elige en la web: lo fija y actualiza el ETL según lo usado en batalla. `RosterPokemon.in_lineup` lo expone en el frontend.
- **Rotación:** el ETL la cuenta cuando el grupo usado en una batalla difiere del lineup actual, sin importar cuántos Pokémon cambien (+1 a `roster.changes_used`). Sin rotaciones disponibles, la batalla no se bloquea: se registra `rotation_exceeded`.
- **"Editar"** (`PATCH /api/teams/me/pokemon/{id}`) cambia el set sin cambiar la especie y sin gastar rotación.
- **"Cambiar por otro"** (`swap`) reemplaza una especie. Solo se permite con el registro abierto (`_ensure_open`).

## Se entrega en tres partes, en este orden

Cada parte se puede probar y revisar sola.

1. **Rediseño del equipo oficial** con el lenguaje de la Pokédex y Estadísticas, y la estructura de pestañas.
2. **Presets por Pokémon** (backend + frontend + mock).
3. **Bocetos de lineup** (backend + frontend + mock).

## Objetivos

### Estructura de la página (decidida con mockup, opción A)

- "Mi equipo" tiene dos pestañas en la misma página: **"Equipo oficial" | "Laboratorio"**. No se agrega nada al navbar. El usuario pidió explícitamente "en la pantalla de mi equipo para no tener que poner un boton nuevo en el navbar".
- La separación entre las dos pestañas es total: el laboratorio nunca se muestra mezclado con el oficial.

### Parte 1: equipo oficial

- Grilla bento con el componente real `components/effects/MagicBento.tsx`, con `--mb-glow` del color del tipo de cada Pokémon, como hace la grilla de la Pokédex (`pages/PokedexPage.tsx:131-150`).
- Una tarjeta grande de **rotaciones disponibles**: cifra en `font-card-mono` (por ejemplo "1 / 2"), un `Meter` y el texto "Si usás otros 6 en tu próxima batalla, gastás una".
- Las 8 tarjetas del pool marcan **Lineup** o **Banca** según `in_lineup`. La banca se ve más apagada.
- Al tocar una tarjeta se ve el set (carta holo con `components/home/PokemonHolo.tsx`, que ya acepta la forma de `RosterPokemon`) con las acciones "Editar" y "Cambiar por otro".
- Se mantienen: cobertura de tipos / resumen, errores de reglas, historial de rotaciones y los estados actuales (sin sesión → `SignInCard`, sin equipo → registro con `TeamBuilder`, cargando, error).
- `SetEditor` y las hojas de edición pasan al mismo lenguaje (sin los estilos crudos de `SetEditor.tsx:259,291`).
- El diseño tiene que seguir "todos los componentes que tiene la página como el hover, cards" (palabras del usuario). Se reutilizan `PageHeader`, `Group`, `Meter`, `TypeBadge`, `Reveal`, `SegmentedControl`, `WIDE_ROW` y los encabezados `text-title3 border-b` con contador en `font-card-mono`.

### Parte 2: presets

- Un preset es un set guardado de un Pokémon: especie, item, habilidad, naturaleza, tera, movimientos, EVs, IVs (la forma de `BuilderMon`, `web/src/lib/dex/validate.ts:15-24`) y un nombre opcional (por ejemplo "Garchomp · Swords Dance").
- Puede haber **varios presets de la misma especie**.
- Pestaña Laboratorio, sección "Presets":
  - Grilla de tarjetas con artwork, nombre, item · habilidad · naturaleza y movimientos.
  - Filtros "Todos / Válidos esta temporada / Con problemas".
  - Botones "＋ Nuevo preset" (con el mismo `SetEditor`) e "Importar de Showdown" (reusar `lib/showdown.ts` y `PasteIO.tsx`).
  - Editar, renombrar y borrar presets.
- **En "Cambiar por otro"** del equipo oficial, la hoja tiene dos pestañas: "Mis presets" (primera) y "Buscar Pokémon" (el flujo actual). Al elegir un preset, el nuevo Pokémon entra con su set. Los presets prohibidos o de una especie que ya está en el pool aparecen apagados con el motivo.
- **Antes de reemplazar** un Pokémon, la hoja ofrece "¿Guardar el set actual de X como preset?".
- **En "Editar"** se puede aplicar un preset de la misma especie (la especie no cambia: el servidor responde `species_mismatch` si cambia).
- **"Guardar como preset"** está siempre disponible desde la ficha de cada Pokémon del equipo oficial, con el registro abierto o cerrado. Así el set nunca se pierde, aunque el cambio llegue más adelante. Decisión mía.
- **Con el registro cerrado**, las entradas que dependen del swap ("Cambiar por otro" con presets y el atajo desde un boceto) se muestran deshabilitadas con el motivo ("El registro está cerrado"), no ocultas. Decisión mía, igual que el 409 `registration_closed` del servidor.

### Parte 3: bocetos

- Un boceto es un **lineup de 6** con nombre, para probar combinaciones. El usuario lo dijo así: "un lineup de 6 para probar combinaciones". No es un pool de 8.
- Es **libre**: puede incluir cualquier Pokémon, esté o no en tu pool, cada uno con su set completo. Cada Pokémon del boceto se puede cargar desde un preset.
- **El boceto no modifica nada del equipo oficial** (la única excepción es usarlo como punto de partida al registrarse, ver más abajo). En cambio, informa qué tan lejos está de tu equipo real:
  - **Fuera de tu pool:** "Dragapult y Kingambit no están en tu pool".
  - **Costo en rotaciones** (textos definidos por mí; el ETL cuenta una rotación por cambio de grupo y solo mira las especies usadas que están en el pool):
    - Mismas 6 especies que tu lineup: "Es tu lineup actual: no gasta rotación".
    - Todavía no jugaste batallas (lineup vacío): "Tu primera batalla fija el lineup: no gasta rotación".
    - Hay especies fuera de tu pool: "Primero tenés que meter X en tu pool con 'Cambiar por otro'". No se muestra el costo hasta que todas estén en el pool.
    - Distinto de tu lineup y te quedan rotaciones: "Usar este lineup te cuesta 1 rotación (te quedan N de M)".
    - Distinto de tu lineup y no te quedan: "No te quedan rotaciones: si lo usás, la batalla queda registrada como infracción (rotation_exceeded)".
  - **Reglas:** los avisos de la temporada activa.
- Desde un Pokémon del boceto que no está en tu pool hay un atajo a "Cambiar por otro" con su set ya cargado (reusa el flujo de la Parte 2).
- **Registro de temporada nueva** (respuesta del usuario: el armador de registro puede cargar presets y un boceto completo):
  - Sin equipo registrado, la pestaña "Equipo oficial" muestra el armador de registro (`TeamBuilder`) como hoy, y la pestaña "Laboratorio" sigue disponible.
  - En el armador de registro se puede **cargar un boceto completo** como punto de partida: sus 6 Pokémon con sus sets se copian al armador y el jugador puede completar el pool hasta 8. Si el armador ya tiene Pokémon, se pide confirmación antes de reemplazarlos.
  - También se puede **agregar un Pokémon desde un preset**, uno por uno.
  - Nada se registra hasta que el jugador confirma el registro como hoy, y el servidor valida con `check_team`. Es la única entrada en la que un boceto llega al equipo oficial, siempre por una acción explícita del jugador.
  - Con equipo registrado y "Agregar" disponible, se aplica lo mismo: se puede agregar desde un preset.
- Cargar un preset en un boceto **copia** el set; editar o borrar el preset después no cambia el boceto. Decisión mía: es lo más predecible y evita enlaces rotos.

### Reglas y temporadas (aplica a presets y bocetos)

- Presets y bocetos **persisten entre temporadas**; nada se borra solo.
- Se validan contra las reglas de la **temporada activa** y, si algo no cumple, se muestra un aviso con el motivo. Decisión mía sobre qué validador usa cada uno:
  - **Preset:** chequeos del set (`checkSetProblems`) más especie baneada para el jugador (`usePlayerBans`), porque es lo que se puede juzgar con un solo Pokémon.
  - **Boceto:** `checkTeam` en modo lineup (`lineup: true`), porque es un lineup de 6: así el aviso coincide con lo que aplicaría Showdown en batalla. Se reusa lo que ya existe (`checkSetProblems`, `checkTeam` en `lib/dex/validate.ts`, los mensajes de `lib/dex/ruleMessages.ts` y los bans de `usePlayerBans`), así los mensajes salen iguales que en el resto de la app.

### Datos y backend

- Disponibles en celular y PC: se guardan **en la cuenta**, no en el navegador.
- Tablas nuevas en `tournament.*` (nunca se trunca en cascada, sin FKs hacia `battle.*`), en una migración nueva `bats_core/db/migrations/v17.sql`, idempotente y aplicada por `--apply-schema`.
- Endpoints bajo `/api/teams/me/presets` y `/api/teams/me/drafts` (listar, crear, editar, borrar). La identidad sale de la sesión (`require_player`), nunca del body, igual que el resto de `/api/teams/me/*`.
- Las tablas se identifican por `username` en minúsculas, como `tournament.pokedex_seen`. **El rename de cuentas tiene que actualizarlas**: hay que sumarlas a `_rename_username_cascade` en `bats_core/api/routes/admin.py`.
- Crear y editar presets o bocetos **no depende** del registro abierto ni del bloqueo del equipo: es un espacio personal.
- El servidor valida la forma del set (tamaños, 4 movimientos como máximo, 6 Pokémon como máximo por boceto). **No** rechaza por reglas de la temporada: guardar algo ilegal está permitido; el aviso es del frontend.

### Mock

- `npm run dev:mock` tiene que seguir funcionando con todo lo nuevo, porque el usuario desarrolla sin Postgres local.
- `web/dev-mocks/mock-api.ts` hoy solo atiende `GET`. Se extiende para que presets y bocetos acepten `POST`, `PATCH` y `DELETE` **en memoria** (se pierden al reiniciar el servidor de Vite). `data.json` trae algunos presets y bocetos de ejemplo, incluido uno inválido para ver el aviso.

## No objetivos

- No cambia la regla de rotaciones ni dónde se detecta (sigue en el ETL).
- El lineup no se elige desde la web.
- Un boceto no modifica el pool, el lineup ni `active_rosters.json` por su cuenta. Solo se puede copiar al armador de registro, y lo registra el jugador.
- Presets y bocetos no son públicos ni se comparten entre jugadores.
- No se tocan la Pokédex, Estadísticas ni Inicio.
- No se cambian las reglas del torneo (`bats_core/rules.py`) ni la paridad `canonicalSet` / `canonical_set`.

## Antiobjetivos (si pasa esto, fracasamos)

- Que algo del laboratorio modifique el equipo oficial, gaste una rotación o cambie `active_rosters.json`.
- Que "Mi equipo" siga viéndose distinto del resto del sitio, o que aparezcan estilos sueltos en vez de los componentes compartidos.
- Que se pierda lo que hoy funciona: registrar un equipo, editar un set, cambiar por otro, agregar y quitar, los avisos de reglas y el historial de rotaciones.
- Que en el teléfono haya scroll horizontal.
- Que `dev:mock` deje de funcionar.

## Restricciones

- Código, documentación y mensajes al usuario en español (convención del repo).
- Respetar `styles/builder-guard.test.ts`: en builder/SlotBoard/RulesBar/TypeCoverage/MonActions están prohibidos `transition-all`, `ease-in`, `scale(0)` y las duraciones mayores a 300 ms.
- `pandas` no puede entrar al árbol de imports de la API.
- Orden de despliegue de v17: primero `--apply-schema` y después el código nuevo (el código viejo no conoce las tablas nuevas y no le afectan).
- Las pruebas de DB van contra una base desechable (`BATS_TEST_DSN`), nunca contra la real.

## Lo que queda a criterio de quien construye

- El esquema exacto de las tablas: un JSON del set o columnas, límites de cantidad por jugador si hacen falta.
- La distribución exacta del bento del equipo oficial en escritorio y teléfono, siempre que siga la estructura del mockup A y el responsive compacto de Estadísticas.
- Cómo se presenta el diff "fuera de tu pool / costo en rotaciones" dentro de la tarjeta del boceto.
- Si la ficha del Pokémon del equipo oficial es una hoja, un modal o una tarjeta expandida, siempre que use la carta holo y no quede grande con scroll en PC.

## Referencia

- Mockups aprobados: `.superpowers/brainstorm/56445-1796515272/content/team-layout.html` (opción A) y `lab-tab.html`.
