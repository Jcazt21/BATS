import { describe, expect, it } from "vitest";
import type { LabSet, RosterInfo, RosterPokemon } from "@/lib/api";
import { computeDraftDistance, formatSpanishList } from "./draftDistance";

function rosterMon(id: number, name: string, inLineup: boolean): RosterPokemon {
  return {
    pokemon_id: id,
    name,
    types: null,
    sprite_url: null,
    held_item: null,
    ability: null,
    nature: null,
    tera_type: null,
    moves: [],
    evs: {},
    ivs: {},
    added_at: null,
    in_lineup: inLineup,
  };
}

function labMon(species: string): LabSet {
  return { species, moves: [], evs: {}, ivs: {} };
}

function makeRoster(overrides: Partial<RosterInfo> = {}): RosterInfo {
  return {
    username: "ash",
    season_id: 1,
    season_name: "T1",
    rotations_used: 1,
    rotations_remaining: 1,
    max_team_size: 8,
    max_rotations: 2,
    is_locked: false,
    registered_at: "2026-12-01T00:00:00Z",
    lineup_set: true,
    pool: [
      rosterMon(1, "Garchomp", true),
      rosterMon(2, "Gengar", true),
      rosterMon(3, "Heatran", true),
      rosterMon(4, "Tapu Fini", true),
      rosterMon(5, "Weavile", true),
      rosterMon(6, "Scizor-Mega", true),
      rosterMon(7, "Landorus-Therian", false),
      rosterMon(8, "Clefable", false),
    ],
    validation: { state: "ok", errors: [], checked_at: null },
    ...overrides,
  };
}

describe("formatSpanishList", () => {
  it("formatea 0, 1, 2 y 3+ nombres", () => {
    expect(formatSpanishList([])).toBe("");
    expect(formatSpanishList(["Dragapult"])).toBe("Dragapult");
    expect(formatSpanishList(["Dragapult", "Kingambit"])).toBe("Dragapult y Kingambit");
    expect(formatSpanishList(["Dragapult", "Kingambit", "Clefable"])).toBe("Dragapult, Kingambit y Clefable");
  });
});

describe("computeDraftDistance", () => {
  it("devuelve estado vacío si el boceto no tiene pokémon", () => {
    const res = computeDraftDistance([], makeRoster());
    expect(res.kind).toBe("empty");
    expect(res.outsidePoolText).toBeNull();
    expect(res.costText).toBeNull();
  });

  it("reporta 1 especie fuera del pool en singular y prioriza meterla antes del costo", () => {
    const res = computeDraftDistance(
      [labMon("Garchomp"), labMon("Dragapult")],
      makeRoster({ rotations_remaining: 0, rotations_used: 2 }),
    );
    expect(res.kind).toBe("outside_pool");
    expect(res.outsidePool).toEqual(["Dragapult"]);
    expect(res.outsidePoolText).toBe("Dragapult no está en tu pool");
    expect(res.costText).toBe("Primero tenés que meter Dragapult en tu pool con 'Cambiar por otro'");
  });

  it("reporta 2 y 3 especies fuera del pool en plural con lista natural y sin duplicar", () => {
    const res2 = computeDraftDistance(
      [labMon("Dragapult"), labMon("Kingambit"), labMon("dragapult")],
      makeRoster(),
    );
    expect(res2.outsidePoolText).toBe("Dragapult y Kingambit no están en tu pool");
    expect(res2.costText).toBe("Primero tenés que meter Dragapult y Kingambit en tu pool con 'Cambiar por otro'");

    const res3 = computeDraftDistance(
      [labMon("Dragapult"), labMon("Kingambit"), labMon("Volcarona")],
      makeRoster(),
    );
    expect(res3.outsidePoolText).toBe("Dragapult, Kingambit y Volcarona no están en tu pool");
    expect(res3.costText).toBe("Primero tenés que meter Dragapult, Kingambit y Volcarona en tu pool con 'Cambiar por otro'");
  });

  it("compara por especie usando toId (case/guiones)", () => {
    const res = computeDraftDistance(
      [
        labMon("garchomp"),
        labMon("Gengar"),
        labMon("Heatran"),
        labMon("tapufini"),
        labMon("Weavile"),
        labMon("scizormega"),
      ],
      makeRoster(),
    );
    expect(res.kind).toBe("current_lineup");
    expect(res.outsidePoolText).toBeNull();
    expect(res.costText).toBe("Es tu lineup actual: no gasta rotación");
  });

  it("detecta lineup vacío (sin batallas)", () => {
    const roster = makeRoster({
      lineup_set: false,
      rotations_used: 0,
      rotations_remaining: 2,
      pool: [
        rosterMon(1, "Garchomp", false),
        rosterMon(2, "Gengar", false),
        rosterMon(3, "Heatran", false),
      ],
    });
    const res = computeDraftDistance(
      [labMon("Garchomp"), labMon("Gengar"), labMon("Heatran")],
      roster,
    );
    expect(res.kind).toBe("first_battle");
    expect(res.outsidePoolText).toBeNull();
    expect(res.costText).toBe("Tu primera batalla fija el lineup: no gasta rotación");
  });

  it("indica que cuesta 1 rotación cuando es distinto al lineup y quedan rotaciones", () => {
    const res = computeDraftDistance(
      [
        labMon("Garchomp"),
        labMon("Gengar"),
        labMon("Heatran"),
        labMon("Tapu Fini"),
        labMon("Weavile"),
        labMon("landorus-therian"),
      ],
      makeRoster({ rotations_used: 1, rotations_remaining: 1, max_rotations: 2 }),
    );
    expect(res.kind).toBe("costs_rotation");
    expect(res.outsidePoolText).toBeNull();
    expect(res.costText).toBe("Usar este lineup te cuesta 1 rotación (te quedan 1 de 2)");
  });

  it("avisa infracción rotation_exceeded cuando es distinto y no quedan rotaciones", () => {
    const res = computeDraftDistance(
      [
        labMon("Garchomp"),
        labMon("Gengar"),
        labMon("Heatran"),
        labMon("Tapu Fini"),
        labMon("Weavile"),
        labMon("Clefable"),
      ],
      makeRoster({ rotations_used: 2, rotations_remaining: 0, max_rotations: 2 }),
    );
    expect(res.kind).toBe("rotation_exceeded");
    expect(res.outsidePoolText).toBeNull();
    expect(res.costText).toBe("No te quedan rotaciones: si lo usás, la batalla queda registrada como infracción (rotation_exceeded)");
  });
});
