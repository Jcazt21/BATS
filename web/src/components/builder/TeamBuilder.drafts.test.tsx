import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { mockViewport, restoreMatchMedia } from "@/lib/test-utils";
import type { Draft } from "@/lib/api";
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
  items: {
    choicespecs: { id: "choicespecs", name: "Choice Specs", desc: "" },
    leftovers: { id: "leftovers", name: "Leftovers", desc: "" },
  },
};

const drafts: Draft[] = [
  {
    draft_id: 1,
    name: "Boceto Dragapult",
    team: [
      {
        species: "Dragapult", held_item: "Choice Specs", ability: "Infiltrator", nature: "Timid",
        tera_type: "Ghost", moves: ["Shadow Ball"], evs: { spa: 252 }, ivs: {},
      },
    ],
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-05T10:00:00Z",
  },
];

beforeEach(() => {
  mockViewport(true);
});

afterEach(() => {
  restoreMatchMedia();
});

describe("TeamBuilder · cargar boceto en registro", () => {
  it("carga un boceto directamente si el armador está vacío sin disparar onSave", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <TeamBuilder
        dex={dex}
        initial={[]}
        season={{ restrictions: {} }}
        banned={new Set()}
        maxSize={8}
        drafts={drafts}
        onSave={onSave}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: /Cargar boceto/ }));
    const sheet = await screen.findByRole("dialog", { name: "Cargar boceto" });
    await userEvent.click(within(sheet).getByRole("button", { name: /Boceto Dragapult/ }));

    expect(screen.getByTestId("builder-set")).toHaveTextContent("Dragapult · Choice Specs");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("pide confirmación antes de reemplazar si el armador ya tiene pokémon", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <TeamBuilder
        dex={dex}
        initial={[{ species: "Garchomp", held_item: "Leftovers", moves: ["Earthquake"], evs: {}, ivs: {} }]}
        season={{ restrictions: {} }}
        banned={new Set()}
        maxSize={8}
        drafts={drafts}
        onSave={onSave}
      />,
    );

    expect(screen.getByTestId("builder-set")).toHaveTextContent("Garchomp · Leftovers");
    await userEvent.click(screen.getByRole("button", { name: /Cargar boceto/ }));
    const sheet = await screen.findByRole("dialog", { name: "Cargar boceto" });
    await userEvent.click(within(sheet).getByRole("button", { name: /Boceto Dragapult/ }));

    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent("¿Reemplazar tu equipo actual?");
    expect(confirm).toHaveTextContent(/Ya tienes 1 pokémon/);

    // Cancelar conserva el equipo actual
    await userEvent.click(within(confirm).getByRole("button", { name: "Cancelar" }));
    expect(screen.getByTestId("builder-set")).toHaveTextContent("Garchomp · Leftovers");

    // Reemplazar copia el boceto sin llamar onSave
    await userEvent.click(within(sheet).getByRole("button", { name: /Boceto Dragapult/ }));
    const confirm2 = await screen.findByRole("alertdialog");
    await userEvent.click(within(confirm2).getByRole("button", { name: "Reemplazar" }));
    expect(screen.getByTestId("builder-set")).toHaveTextContent("Dragapult · Choice Specs");
    expect(onSave).not.toHaveBeenCalled();
  });
});
