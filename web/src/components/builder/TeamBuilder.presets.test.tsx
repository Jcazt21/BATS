import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mockViewport, restoreMatchMedia } from "@/lib/test-utils";
import type { Preset } from "@/lib/api";
import type { DexEssentials, Species } from "@/lib/dex/snapshot";
import type { BuilderMon } from "@/lib/dex/validate";
import { TeamBuilder } from "./TeamBuilder";

vi.mock("@/lib/toast", () => ({ useToast: () => ({ toast: () => {} }) }));
vi.mock("@/lib/dex/useLearnset", () => ({
  useLearnset: () => ({ learnset: ["shadowball", "earthquake"], error: null, retry: () => {} }),
  useLearnsets: () => ({ map: { dragapult: ["shadowball"], garchomp: ["earthquake"] }, pending: false, error: null, retry: () => {} }),
}));
vi.mock("@/components/builder/SetEditor", () => ({
  SetEditor: ({ mon }: { mon: BuilderMon }) => <div data-testid="builder-set">{mon.species} · {mon.held_item}</div>,
}));
vi.mock("@/components/builder/SpeciesPicker", () => ({ SpeciesPicker: () => null }));

function species(id: string, name: string, types: string[], num: number): Species {
  return {
    id, name, types, num, bst: 600, baseStats: {}, color: "Blue", eggGroups: [], gen: 8,
    tags: [], abilities: ["Infiltrator"], spriteid: id, baseSpecies: name, forme: null, prevo: null,
    isNonstandard: null, restricted: false, paradox: false, ultraBeast: false, pseudo: false, leagueLegal: true,
  };
}

const dex: DexEssentials = {
  meta: { generated_at: "x", ps_commit: "x", counts: { species: 2, moves: 0 }, formats: { league: "x", sparring: "x" } },
  species: {
    dragapult: species("dragapult", "Dragapult", ["Dragon", "Ghost"], 887),
    garchomp: species("garchomp", "Garchomp", ["Dragon", "Ground"], 445),
  },
  items: { choicespecs: { id: "choicespecs", name: "Choice Specs", desc: "" } },
};

const presets: Preset[] = [
  {
    preset_id: 1,
    name: "Dragapult · Specs",
    set: {
      species: "Dragapult", held_item: "Choice Specs", ability: "Infiltrator", nature: "Timid",
      tera_type: "Ghost", moves: ["Shadow Ball"], evs: { spa: 252 }, ivs: {},
    },
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-05T10:00:00Z",
  },
  {
    preset_id: 2,
    name: "Garchomp · Tanque",
    set: {
      species: "Garchomp", held_item: null, ability: null, nature: null,
      tera_type: null, moves: ["Earthquake"], evs: {}, ivs: {},
    },
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-05T09:00:00Z",
  },
];

beforeEach(() => {
  mockViewport(true);
});

afterEach(() => {
  restoreMatchMedia();
});

describe("TeamBuilder · agregar desde preset", () => {
  it("permite agregar un pokémon al registro copiando el set de un preset y deshabilita especies ya usadas", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <TeamBuilder
        dex={dex}
        initial={[]}
        context={[{ species: "Garchomp", moves: ["Earthquake"], evs: {}, ivs: {} }]}
        season={{ restrictions: {} }}
        banned={new Set()}
        maxSize={3}
        presets={presets}
        inline
        onSave={onSave}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: /Agregar desde preset/ }));
    const sheet = await screen.findByRole("dialog", { name: "Agregar desde preset" });

    // Garchomp ya está en context, así que aparece deshabilitado con motivo
    const garchompBtn = within(sheet).getByRole("button", { name: /Garchomp · Tanque/ });
    expect(garchompBtn).toBeDisabled();
    expect(garchompBtn).toHaveTextContent("Ya está en tu equipo");

    // Elegir Dragapult copia su set completo al builder
    await userEvent.click(within(sheet).getByRole("button", { name: /Dragapult · Specs/ }));
    expect(screen.getByTestId("builder-set")).toHaveTextContent("Dragapult · Choice Specs");
  });
});
