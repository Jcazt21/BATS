import { describe, expect, it } from "vitest";
import type { LabSet } from "@/lib/api";
import type { DexEssentials, Species } from "@/lib/dex/snapshot";
import { checkDraft } from "./draftValidation";

function makeSpecies(id: string, name: string, overrides: Partial<Species> = {}): Species {
  return {
    id,
    name,
    types: ["Normal"],
    num: 1,
    bst: 500,
    baseStats: { hp: 80, atk: 80, def: 80, spa: 80, spd: 80, spe: 80 },
    color: "Blue",
    eggGroups: ["Field"],
    gen: 9,
    tags: [],
    abilities: ["Intimidate"],
    spriteid: id,
    baseSpecies: name,
    forme: null,
    prevo: null,
    isNonstandard: null,
    restricted: false,
    paradox: false,
    ultraBeast: false,
    pseudo: false,
    leagueLegal: true,
    ...overrides,
  };
}

const dex: DexEssentials = {
  meta: { generated_at: "x", ps_commit: "x", counts: { species: 5, moves: 0 }, formats: { league: "x", sparring: "x" } },
  species: {
    weavile: makeSpecies("weavile", "Weavile", { types: ["Dark", "Ice"] }),
    kingambit: makeSpecies("kingambit", "Kingambit", { types: ["Dark", "Steel"] }),
    greattusk: makeSpecies("greattusk", "Great Tusk", { types: ["Ground", "Fighting"], paradox: true }),
    ironvaliant: makeSpecies("ironvaliant", "Iron Valiant", { types: ["Fairy", "Fighting"], paradox: true }),
    nihilego: makeSpecies("nihilego", "Nihilego", { types: ["Rock", "Poison"], ultraBeast: true }),
  },
  items: {
    leftovers: { id: "leftovers", name: "Leftovers", desc: "" },
  },
};

function mon(species: string, held_item: string | null = null): LabSet {
  return { species, held_item, moves: [], evs: {}, ivs: {} };
}

describe("checkDraft", () => {
  it("aplica reglas de lineup (tipo del mes, bans, límite paradox, item clause, ultra beast)", () => {
    const res = checkDraft(
      dex,
      [
        mon("Kingambit", "Leftovers"),
        mon("Great Tusk", "Leftovers"),
        mon("Iron Valiant"),
        mon("Nihilego"),
      ],
      { type_of_month: "Ice", restrictions: { item_clause: true, max_paradox: 1 } },
      new Set(["kingambit"]),
    );

    expect(res.teamWarnings).toEqual(
      expect.arrayContaining([
        "Hay pokémon baneados en tu equipo: Kingambit.",
        "Te falta un pokémon de tipo Ice.",
        "Hay objetos repetidos: Leftovers.",
        "Las Ultra Beasts no están permitidas: Nihilego.",
        "Llevas 2 Paradox y el máximo es 1.",
      ]),
    );
  });

  it("reporta equipo válido cuando cumple todas las reglas", () => {
    const res = checkDraft(
      dex,
      [mon("Weavile", "Leftovers"), mon("Great Tusk")],
      { type_of_month: "Ice", restrictions: { item_clause: true, max_paradox: 1 } },
      new Set(),
    );
    expect(res.warnings).toEqual([]);
  });
});
