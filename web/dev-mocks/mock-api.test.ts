import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { createMockMiddleware, type MockDraft, type MockPreset } from "./mock-api";

const seed: MockPreset[] = [
  {
    preset_id: 1,
    name: "Garchomp · SD",
    set: { species: "Garchomp", moves: ["Earthquake"], evs: { atk: 252 }, ivs: {} },
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
  },
];

async function call(
  middleware: ReturnType<typeof createMockMiddleware>,
  method: string,
  url: string,
  body?: unknown,
) {
  const payload = body !== undefined ? JSON.stringify(body) : "";
  const req = Readable.from(payload ? [Buffer.from(payload)] : []) as unknown as IncomingMessage;
  req.method = method;
  req.url = url;

  let ended = "";
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 200,
    setHeader: (k: string, v: string) => { headers[k] = v; },
    end: (chunk?: string) => { ended = chunk ?? ""; },
  } as unknown as ServerResponse;
  const next = vi.fn();

  await middleware(req, res, next);
  return {
    status: res.statusCode,
    headers,
    body: ended ? JSON.parse(ended) : null,
    nextCalled: next.mock.calls.length > 0,
  };
}

describe("mock-api · presets en memoria", () => {
  it("soporta GET, POST, PUT y DELETE en memoria sin tocar otras rutas", async () => {
    const mw = createMockMiddleware(() => ({ me: { username: "ash" }, presets: seed }));

    // GET inicial
    const list1 = await call(mw, "GET", "/api/teams/me/presets");
    expect(list1.status).toBe(200);
    expect(list1.body).toHaveLength(1);

    // POST crea con id nuevo y aparece primero (más reciente)
    const created = await call(mw, "POST", "/api/teams/me/presets", {
      name: "Dragapult · Specs",
      set: { species: "Dragapult", moves: ["Shadow Ball"], evs: {}, ivs: {} },
    });
    expect(created.status).toBe(201);
    expect(created.body.preset_id).toBe(2);
    expect(created.body.name).toBe("Dragapult · Specs");

    const list2 = await call(mw, "GET", "/api/teams/me/presets");
    expect(list2.body.map((p: MockPreset) => p.preset_id)).toEqual([2, 1]);

    // PUT actualiza nombre y set
    const updated = await call(mw, "PUT", "/api/teams/me/presets/1", {
      name: "Garchomp · Tanque",
      set: { species: "Garchomp", held_item: "Rocky Helmet", moves: ["Stealth Rock"], evs: {}, ivs: {} },
    });
    expect(updated.status).toBe(200);
    expect(updated.body.name).toBe("Garchomp · Tanque");
    expect(updated.body.set.held_item).toBe("Rocky Helmet");

    // DELETE devuelve 204 y desaparece de la lista
    const removed = await call(mw, "DELETE", "/api/teams/me/presets/1");
    expect(removed.status).toBe(204);
    expect(removed.body).toBeNull();

    const list3 = await call(mw, "GET", "/api/teams/me/presets");
    expect(list3.body.map((p: MockPreset) => p.preset_id)).toEqual([2]);

    // Ruta GET existente sigue funcionando
    const me = await call(mw, "GET", "/api/me");
    expect(me.status).toBe(200);
    expect(me.body).toEqual({ username: "ash" });

    // Otros POST siguen yendo al proxy (next)
    const otherPost = await call(mw, "POST", "/api/teams/me/swap", {});
    expect(otherPost.nextCalled).toBe(true);
  });

  it("devuelve 404 en PUT y DELETE cuando el preset no existe", async () => {
    const mw = createMockMiddleware(() => ({ presets: seed }));

    const putMissing = await call(mw, "PUT", "/api/teams/me/presets/999", {
      name: "Nada",
      set: { species: "Garchomp", moves: [], evs: {}, ivs: {} },
    });
    expect(putMissing.status).toBe(404);
    expect(putMissing.body.detail).toMatch(/no encontrado/i);

    const delMissing = await call(mw, "DELETE", "/api/teams/me/presets/999");
    expect(delMissing.status).toBe(404);

    const badId = await call(mw, "DELETE", "/api/teams/me/presets/abc");
    expect(badId.status).toBe(404);
  });
});

const draftSeed: MockDraft[] = [
  {
    draft_id: 1,
    name: "Lineup base",
    team: [{ species: "Garchomp", moves: ["Earthquake"], evs: { atk: 252 }, ivs: {} }],
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
  },
];

describe("mock-api · bocetos en memoria", () => {
  it("soporta GET, POST, PUT y DELETE en memoria", async () => {
    const mw = createMockMiddleware(() => ({ drafts: draftSeed }));

    const list1 = await call(mw, "GET", "/api/teams/me/drafts");
    expect(list1.status).toBe(200);
    expect(list1.body).toHaveLength(1);

    const created = await call(mw, "POST", "/api/teams/me/drafts", {
      name: "Plan Lluvia",
      team: [{ species: "Dragapult", moves: ["Shadow Ball"], evs: {}, ivs: {} }],
    });
    expect(created.status).toBe(201);
    expect(created.body.draft_id).toBe(2);
    expect(created.body.name).toBe("Plan Lluvia");

    const list2 = await call(mw, "GET", "/api/teams/me/drafts");
    expect(list2.body.map((d: MockDraft) => d.draft_id)).toEqual([2, 1]);

    const updated = await call(mw, "PUT", "/api/teams/me/drafts/1", {
      name: "Lineup editado",
      team: [{ species: "Garchomp", held_item: "Rocky Helmet", moves: ["Stealth Rock"], evs: {}, ivs: {} }],
    });
    expect(updated.status).toBe(200);
    expect(updated.body.name).toBe("Lineup editado");
    expect(updated.body.team[0].held_item).toBe("Rocky Helmet");

    const removed = await call(mw, "DELETE", "/api/teams/me/drafts/1");
    expect(removed.status).toBe(204);

    const list3 = await call(mw, "GET", "/api/teams/me/drafts");
    expect(list3.body.map((d: MockDraft) => d.draft_id)).toEqual([2]);
  });

  it("devuelve 404 en PUT y DELETE cuando el boceto no existe y 422 si falta el nombre", async () => {
    const mw = createMockMiddleware(() => ({ drafts: draftSeed }));

    const invalid = await call(mw, "POST", "/api/teams/me/drafts", {
      name: "   ",
      team: [],
    });
    expect(invalid.status).toBe(422);

    const putMissing = await call(mw, "PUT", "/api/teams/me/drafts/999", {
      name: "Nada",
      team: [],
    });
    expect(putMissing.status).toBe(404);
    expect(putMissing.body.detail).toMatch(/no encontrado/i);

    const delMissing = await call(mw, "DELETE", "/api/teams/me/drafts/999");
    expect(delMissing.status).toBe(404);

    const badId = await call(mw, "DELETE", "/api/teams/me/drafts/abc");
    expect(badId.status).toBe(404);
  });
});
