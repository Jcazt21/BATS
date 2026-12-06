import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it, vi } from "vitest";
import { createMockMiddleware, type MockPreset } from "./mock-api";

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
