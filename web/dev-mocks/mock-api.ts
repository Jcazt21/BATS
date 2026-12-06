import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

/**
 * Solo desarrollo (`npm run dev:mock`): responde las rutas GET públicas (sesión, equipo, stats,
 * perfiles y Pokédex) y el CRUD en memoria de presets (`/api/teams/me/presets`) con
 * `dev-mocks/data.json` para ver la app sin Supabase ni API.
 * `season_id` se ignora: todas las temporadas muestran los mismos datos.
 * Lo que no esté contemplado aquí sigue yendo al proxy.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- forma libre del JSON de mocks
type Data = Record<string, any>;
/** `undefined` = 404. */
type Handler = (d: Data, params: string[], query: URLSearchParams) => unknown;

export interface MockLabSet {
  species: string;
  held_item?: string | null;
  ability?: string | null;
  nature?: string | null;
  tera_type?: string | null;
  moves: string[];
  evs: Record<string, number>;
  ivs: Record<string, number>;
}

export interface MockPreset {
  preset_id: number;
  name: string | null;
  set: MockLabSet;
  created_at: string;
  updated_at: string;
}

export interface MockDraft {
  draft_id: number;
  name: string;
  team: MockLabSet[];
  created_at: string;
  updated_at: string;
}

const MAX_PRESETS = 200;
const MAX_DRAFTS = 50;

// Igual que _norm() en bats_core/api/routes/pokemon_stats.py: "Landorus-Therian" == "landorustherian"
const norm = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

const pokedexEntry: Handler = (d, [species]) => {
  const row = d.pokedex.species.find((r: { species: string }) => norm(r.species) === norm(species));
  return row && { ...row, total_slots: d.pokedex.total_slots, ...d.pokedex_entries[row.species] };
};

type MockBattle = { battle_id: string; date: string; winner: string | null; players: string[]; turns: number };

/** Cara a cara armado con `recent_battles`; el pokémon con más KOs sale del top MVP de cada uno. */
const headToHead: Handler = (d, _, q) => {
  const a = (q.get("a") ?? "").toLowerCase();
  const b = (q.get("b") ?? "").toLowerCase();
  if (!a || a === b) return undefined;
  const battles = (d.recent_battles as MockBattle[]).filter((x) => {
    const ps = x.players.map((p) => p.toLowerCase());
    return ps.includes(a) && ps.includes(b);
  });
  const killer = (u: string) => {
    const m = (d.mvp as { species: string; player: string; total_kills: number }[]).find((r) => r.player.toLowerCase() === u);
    return battles.length && m ? { species: m.species, kills: m.total_kills } : null;
  };
  return {
    a, b,
    wins_a: battles.filter((x) => x.winner?.toLowerCase() === a).length,
    wins_b: battles.filter((x) => x.winner?.toLowerCase() === b).length,
    ties: battles.filter((x) => !x.winner).length,
    battles: battles.slice(0, Number(q.get("limit") ?? 5)).map((x) => ({
      battle_id: x.battle_id, date: x.date, winner: x.winner?.toLowerCase() ?? null, turns: x.turns,
    })),
    top_killer: { a: killer(a), b: killer(b) },
  };
};

/** Batallas por día armadas con las fechas de `recent_battles`: ventana contigua que termina en la última. */
const battlesPerDay: Handler = (d, _, q) => {
  const days = Number(q.get("days") ?? 30);
  const porDia = new Map<string, number>();
  for (const b of d.recent_battles as MockBattle[]) porDia.set(b.date.slice(0, 10), (porDia.get(b.date.slice(0, 10)) ?? 0) + 1);
  const fechas = [...porDia.keys()].sort();
  if (!fechas.length) return { days: [], last_7: 0, prev_7: 0 };
  const fin = new Date(`${fechas.at(-1)}T00:00:00Z`);
  let total = 0;
  const serie = Array.from({ length: days }, (_, i) => {
    const dia = new Date(fin.getTime() - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    const battles = porDia.get(dia) ?? 0;
    total += battles;
    return { date: dia, battles, total };
  });
  const suma = (xs: typeof serie) => xs.reduce((n, x) => n + x.battles, 0);
  return { days: serie, last_7: suma(serie.slice(-7)), prev_7: suma(serie.slice(-14, -7)) };
};

const rutas: [RegExp, Handler][] = [
  // Sesión y equipo
  [/^\/api\/me$/, (d) => d.me],
  [/^\/api\/teams\/active-season$/, (d) => d.season],
  [/^\/api\/teams\/me$/, (d) => d.roster],
  [/^\/api\/teams\/me\/banned$/, (d) => d.banned],
  [/^\/api\/teams\/me\/history$/, (d) => d.rotation_history],
  // Votación de bans (la Home muestra el estado)
  [/^\/api\/ban\/status$/, (d) => d.ban_status],
  [/^\/api\/ban\/me$/, (d) => d.ban_eligibility],
  // Stats
  [/^\/api\/stats\/seasons$/, (d) => d.seasons],
  [/^\/api\/stats\/summary$/, (d) => d.summary],
  [/^\/api\/stats\/mvp$/, (d) => d.mvp],
  [/^\/api\/stats\/leaderboard$/, (d) => d.leaderboard],
  [/^\/api\/stats\/recent-battles$/, (d, _, q) => d.recent_battles.slice(0, Number(q.get("limit") ?? 8))],
  [/^\/api\/stats\/battles\/([^/]+)$/, (d, [id]) => d.battle_details[id]],
  [/^\/api\/stats\/head-to-head$/, headToHead],
  [/^\/api\/stats\/battles-per-day$/, battlesPerDay],
  [/^\/api\/stats\/collectors$/, (d) => (Object.values(d.player_pokedex) as { seen: unknown[] }[]).filter((p) => p.seen.length > 0)],
  // Perfiles y estadísticas por especie
  [/^\/api\/players\/([^/]+)$/, (d, [user]) => d.players[user.toLowerCase()]],
  [/^\/api\/players\/([^/]+)\/pokedex$/, (d, [user]) => d.player_pokedex[user.toLowerCase()]],
  [/^\/api\/players\/([^/]+)\/pokedex\/stats$/, (d, [user]) => d.player_pokedex_stats[user.toLowerCase()]],
  [/^\/api\/stats\/pokemon$/, (d) => d.pokedex],
  [/^\/api\/stats\/pokemon\/([^/]+)$/, pokedexEntry],
];

function json(res: ServerResponse, body: unknown, status = 200) {
  res.statusCode = status;
  if (status === 204) {
    res.end();
    return;
  }
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw ? JSON.parse(raw) : {};
}

export interface PresetStore {
  list: () => MockPreset[];
  create: (body: unknown) => { status: number; body: unknown };
  update: (id: number, body: unknown) => { status: number; body: unknown };
  remove: (id: number) => { status: number; body?: unknown };
}

/** Almacén en memoria para `/api/teams/me/presets` (se pierde al reiniciar Vite). */
export function createPresetStore(initial: MockPreset[] = []): PresetStore {
  const items: MockPreset[] = structuredClone(initial);
  let nextId = Math.max(0, ...items.map((p) => p.preset_id)) + 1;

  const sorted = () =>
    [...items].sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.preset_id - a.preset_id);

  const parseBody = (raw: unknown): { name: string | null; set: MockPreset["set"] } | null => {
    if (!raw || typeof raw !== "object") return null;
    const rec = raw as { name?: unknown; set?: MockPreset["set"] };
    if (!rec.set || typeof rec.set !== "object" || typeof rec.set.species !== "string" || !rec.set.species.trim()) {
      return null;
    }
    const name = typeof rec.name === "string" && rec.name.trim() ? rec.name.trim().slice(0, 60) : null;
    return {
      name,
      set: {
        species: rec.set.species,
        held_item: rec.set.held_item ?? null,
        ability: rec.set.ability ?? null,
        nature: rec.set.nature ?? null,
        tera_type: rec.set.tera_type ?? null,
        moves: Array.isArray(rec.set.moves) ? [...rec.set.moves] : [],
        evs: rec.set.evs && typeof rec.set.evs === "object" ? { ...rec.set.evs } : {},
        ivs: rec.set.ivs && typeof rec.set.ivs === "object" ? { ...rec.set.ivs } : {},
      },
    };
  };

  return {
    list: () => sorted(),
    create: (raw) => {
      if (items.length >= MAX_PRESETS) return { status: 409, body: { detail: `preset_limit:${MAX_PRESETS}` } };
      const parsed = parseBody(raw);
      if (!parsed) return { status: 422, body: { detail: "invalid_species" } };
      const now = new Date().toISOString();
      const created: MockPreset = {
        preset_id: nextId++,
        name: parsed.name,
        set: parsed.set,
        created_at: now,
        updated_at: now,
      };
      items.push(created);
      return { status: 201, body: structuredClone(created) };
    },
    update: (id, raw) => {
      const idx = items.findIndex((p) => p.preset_id === id);
      if (idx < 0) return { status: 404, body: { detail: "Preset no encontrado." } };
      const parsed = parseBody(raw);
      if (!parsed) return { status: 422, body: { detail: "invalid_species" } };
      const updated: MockPreset = {
        ...items[idx],
        name: parsed.name,
        set: parsed.set,
        updated_at: new Date().toISOString(),
      };
      items[idx] = updated;
      return { status: 200, body: structuredClone(updated) };
    },
    remove: (id) => {
      const idx = items.findIndex((p) => p.preset_id === id);
      if (idx < 0) return { status: 404, body: { detail: "Preset no encontrado." } };
      items.splice(idx, 1);
      return { status: 204 };
    },
  };
}

function normalizeLabSet(raw: MockLabSet): MockLabSet {
  return {
    species: raw.species,
    held_item: raw.held_item ?? null,
    ability: raw.ability ?? null,
    nature: raw.nature ?? null,
    tera_type: raw.tera_type ?? null,
    moves: Array.isArray(raw.moves) ? [...raw.moves] : [],
    evs: raw.evs && typeof raw.evs === "object" ? { ...raw.evs } : {},
    ivs: raw.ivs && typeof raw.ivs === "object" ? { ...raw.ivs } : {},
  };
}

export interface DraftStore {
  list: () => MockDraft[];
  create: (body: unknown) => { status: number; body: unknown };
  update: (id: number, body: unknown) => { status: number; body: unknown };
  remove: (id: number) => { status: number; body?: unknown };
}

/** Almacén en memoria para `/api/teams/me/drafts` (se pierde al reiniciar Vite). */
export function createDraftStore(initial: MockDraft[] = []): DraftStore {
  const items: MockDraft[] = structuredClone(initial);
  let nextId = Math.max(0, ...items.map((d) => d.draft_id)) + 1;

  const sorted = () =>
    [...items].sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.draft_id - a.draft_id);

  const parseBody = (raw: unknown): { ok: true; name: string; team: MockLabSet[] } | { ok: false; detail: string } => {
    if (!raw || typeof raw !== "object") return { ok: false, detail: "invalid_body" };
    const rec = raw as { name?: unknown; team?: unknown };
    const name = typeof rec.name === "string" ? rec.name.trim().slice(0, 60) : "";
    if (!name) return { ok: false, detail: "invalid_name" };
    if (!Array.isArray(rec.team) || rec.team.length > 6) return { ok: false, detail: "invalid_team" };
    const team: MockLabSet[] = [];
    for (const s of rec.team) {
      if (!s || typeof s !== "object" || typeof (s as MockLabSet).species !== "string" || !(s as MockLabSet).species.trim()) {
        return { ok: false, detail: "invalid_species" };
      }
      team.push(normalizeLabSet(s as MockLabSet));
    }
    return { ok: true, name, team };
  };

  return {
    list: () => sorted(),
    create: (raw) => {
      if (items.length >= MAX_DRAFTS) return { status: 409, body: { detail: `draft_limit:${MAX_DRAFTS}` } };
      const parsed = parseBody(raw);
      if (!parsed.ok) return { status: 422, body: { detail: parsed.detail } };
      const now = new Date().toISOString();
      const created: MockDraft = {
        draft_id: nextId++,
        name: parsed.name,
        team: parsed.team,
        created_at: now,
        updated_at: now,
      };
      items.push(created);
      return { status: 201, body: structuredClone(created) };
    },
    update: (id, raw) => {
      const idx = items.findIndex((d) => d.draft_id === id);
      if (idx < 0) return { status: 404, body: { detail: "Boceto no encontrado." } };
      const parsed = parseBody(raw);
      if (!parsed.ok) return { status: 422, body: { detail: parsed.detail } };
      const updated: MockDraft = {
        ...items[idx],
        name: parsed.name,
        team: parsed.team,
        updated_at: new Date().toISOString(),
      };
      items[idx] = updated;
      return { status: 200, body: structuredClone(updated) };
    },
    remove: (id) => {
      const idx = items.findIndex((d) => d.draft_id === id);
      if (idx < 0) return { status: 404, body: { detail: "Boceto no encontrado." } };
      items.splice(idx, 1);
      return { status: 204 };
    },
  };
}

/** Middleware exportable para servir el mock en Vite y probarlo en unit tests. */
export function createMockMiddleware(loadData: () => Data) {
  let presetStore: PresetStore | null = null;
  let draftStore: DraftStore | null = null;
  const presets = () => (presetStore ??= createPresetStore((loadData().presets as MockPreset[] | undefined) ?? []));
  const drafts = () => (draftStore ??= createDraftStore((loadData().drafts as MockDraft[] | undefined) ?? []));

  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const method = (req.method ?? "GET").toUpperCase();
    const url = new URL(req.url ?? "/", "http://mock");

    if (url.pathname === "/api/teams/me/presets") {
      if (method === "GET") return json(res, presets().list());
      if (method === "POST") {
        let body: unknown;
        try { body = await readJsonBody(req); }
        catch { return json(res, { detail: "JSON inválido." }, 400); }
        const out = presets().create(body);
        return json(res, out.body, out.status);
      }
      return next();
    }

    const presetMatch = url.pathname.match(/^\/api\/teams\/me\/presets\/([^/]+)$/);
    if (presetMatch) {
      const id = Number(presetMatch[1]);
      if (!Number.isInteger(id) || id <= 0) {
        return json(res, { detail: "Preset no encontrado." }, 404);
      }
      if (method === "PUT") {
        let body: unknown;
        try { body = await readJsonBody(req); }
        catch { return json(res, { detail: "JSON inválido." }, 400); }
        const out = presets().update(id, body);
        return json(res, out.body, out.status);
      }
      if (method === "DELETE") {
        const out = presets().remove(id);
        return json(res, out.body, out.status);
      }
      return next();
    }

    if (url.pathname === "/api/teams/me/drafts") {
      if (method === "GET") return json(res, drafts().list());
      if (method === "POST") {
        let body: unknown;
        try { body = await readJsonBody(req); }
        catch { return json(res, { detail: "JSON inválido." }, 400); }
        const out = drafts().create(body);
        return json(res, out.body, out.status);
      }
      return next();
    }

    const draftMatch = url.pathname.match(/^\/api\/teams\/me\/drafts\/([^/]+)$/);
    if (draftMatch) {
      const id = Number(draftMatch[1]);
      if (!Number.isInteger(id) || id <= 0) {
        return json(res, { detail: "Boceto no encontrado." }, 404);
      }
      if (method === "PUT") {
        let body: unknown;
        try { body = await readJsonBody(req); }
        catch { return json(res, { detail: "JSON inválido." }, 400); }
        const out = drafts().update(id, body);
        return json(res, out.body, out.status);
      }
      if (method === "DELETE") {
        const out = drafts().remove(id);
        return json(res, out.body, out.status);
      }
      return next();
    }

    if (method !== "GET") return next();
    for (const [patron, handler] of rutas) {
      const m = url.pathname.match(patron);
      if (!m) continue;
      const body = handler(loadData(), m.slice(1).map(decodeURIComponent), url.searchParams);
      return body === undefined ? json(res, { detail: "No encontrado (mock)." }, 404) : json(res, body);
    }
    next();
  };
}

export function mockApi(): Plugin {
  const data = (): Data => JSON.parse(readFileSync(new URL("./data.json", import.meta.url), "utf8"));
  const middleware = createMockMiddleware(data);
  return {
    name: "bats-mock-api",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void middleware(req, res, next);
      });
    },
  };
}
