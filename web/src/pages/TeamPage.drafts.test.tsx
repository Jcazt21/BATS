import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { mockViewport, restoreMatchMedia } from "@/lib/test-utils";
import type { Draft } from "@/lib/api";
import type { DexEssentials, Species } from "@/lib/dex/snapshot";
import { TeamPage } from "./TeamPage";

const st = vi.hoisted(() => ({
  closed: false,
  drafts: [] as Draft[],
  swap: vi.fn(),
  createPreset: vi.fn(),
}));

function makeSpecies(id: string, name: string, types: string[], num: number): Species {
  return {
    id, name, types, num, bst: 600, baseStats: { hp: 100, atk: 100, def: 100, spa: 100, spd: 100, spe: 100 },
    color: "Blue", eggGroups: ["Dragon"], gen: 4, tags: [], abilities: ["Rough Skin"],
    spriteid: id, baseSpecies: name, forme: null, prevo: null, isNonstandard: null,
    restricted: false, paradox: false, ultraBeast: false, pseudo: false, leagueLegal: true,
  };
}

const dex: DexEssentials = {
  meta: { generated_at: "x", ps_commit: "x", counts: { species: 3, moves: 0 }, formats: { league: "x", sparring: "x" } },
  species: {
    garchomp: makeSpecies("garchomp", "Garchomp", ["Dragon", "Ground"], 445),
    gengar: makeSpecies("gengar", "Gengar", ["Ghost", "Poison"], 94),
    dragapult: makeSpecies("dragapult", "Dragapult", ["Dragon", "Ghost"], 887),
  },
  items: {
    choicespecs: { id: "choicespecs", name: "Choice Specs", desc: "" },
  },
};

vi.mock("@/lib/session", () => ({ useSession: () => ({ session: { token: "t" }, loading: false }) }));
vi.mock("@/lib/toast", () => ({ useToast: () => ({ toast: () => {} }) }));
vi.mock("@/lib/queries", () => ({
  useActiveSeason: () => ({
    data: { season_id: 3, season_name: "T3", max_team_size: 8, restrictions: { registration_closed: st.closed } },
  }),
  useMe: () => ({ data: { username: "ash" } }),
  useDexEssentials: () => ({ isPending: false, isError: false, data: dex }),
  useDexDetails: () => ({ data: undefined }),
  useRoster: () => ({
    isPending: false,
    isError: false,
    data: {
      username: "ash",
      season_id: 3,
      season_name: "T3",
      lineup_set: true,
      pool: [
        {
          pokemon_id: 1, name: "Gengar", held_item: "Choice Scarf", ability: "Cursed Body", nature: "Timid",
          tera_type: "Ghost", moves: ["Shadow Ball"], evs: { spa: 252 }, ivs: {}, types: "Ghost / Poison",
          sprite_url: null, in_lineup: true, added_at: null,
        },
        {
          pokemon_id: 2, name: "Garchomp", held_item: "Leftovers", ability: "Rough Skin", nature: "Impish",
          tera_type: null, moves: ["Earthquake"], evs: { hp: 252 }, ivs: {}, types: "Dragon / Ground",
          sprite_url: null, in_lineup: false, added_at: null,
        },
      ],
      max_team_size: 8, max_rotations: 2, rotations_used: 0, rotations_remaining: 2,
      validation: { state: "ok", errors: [], checked_at: null },
    },
  }),
  usePlayerBans: () => ({ data: [] }),
  useRegisterTeam: () => ({ mutateAsync: vi.fn() }),
  useAddPokemon: () => ({ mutateAsync: vi.fn() }),
  useEditSet: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRemovePokemon: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSwapPokemon: () => ({ mutateAsync: st.swap, isPending: false }),
  useRotationHistory: () => ({ isPending: false, data: { rotations: [] } }),
  usePresets: () => ({ isPending: false, isError: false, data: [] }),
  useCreatePreset: () => ({ mutateAsync: st.createPreset, isPending: false }),
  useUpdatePreset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeletePreset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDrafts: () => ({ isPending: false, isError: false, data: st.drafts, refetch: vi.fn() }),
  useCreateDraft: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateDraft: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteDraft: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/dex/useLearnset", () => ({
  useLearnset: () => ({ learnset: ["shadowball"], error: null, retry: () => {} }),
  useLearnsets: () => ({ map: { garchomp: ["earthquake"], gengar: ["shadowball"], dragapult: ["shadowball"] }, pending: false, error: null, retry: () => {} }),
}));

const sampleDrafts: Draft[] = [
  {
    draft_id: 1,
    name: "Meter Dragapult",
    team: [
      { species: "Gengar", held_item: "Choice Scarf", moves: ["Shadow Ball"], evs: {}, ivs: {} },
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
  st.closed = false;
  st.drafts = sampleDrafts;
  st.swap.mockReset().mockResolvedValue({ ok: true, pokemon_id: 99 });
  st.createPreset.mockReset().mockResolvedValue({});
});

afterEach(() => {
  restoreMatchMedia();
});

describe("TeamPage · integración de bocetos y atajo Cambiar por otro", () => {
  it("muestra Bocetos en Laboratorio, abre el flujo de swap con el set del boceto y permite guardar el saliente", async () => {
    render(
      <MemoryRouter initialEntries={["/team?tab=lab"]}>
        <TeamPage />
      </MemoryRouter>,
    );

    const draftsRegion = screen.getByRole("region", { name: "Bocetos" });
    expect(within(draftsRegion).getByText("Dragapult no está en tu pool")).toBeInTheDocument();

    await userEvent.click(within(draftsRegion).getByRole("button", { name: "Editar Meter Dragapult" }));
    const draftDialog = await screen.findByRole("dialog", { name: /Editar boceto · Meter Dragapult/ });
    await userEvent.click(within(draftDialog).getByRole("button", { name: /Cambiar por otro/ }));

    const swapSheet = await screen.findByRole("dialog", { name: /Meter a Dragapult en tu pool/ });
    expect(swapSheet).toHaveTextContent("Choice Specs · Infiltrator · Timid");

    // Elegir a Garchomp como el que sale
    await userEvent.click(within(swapSheet).getByRole("button", { name: /Garchomp/ }));
    expect(swapSheet).toHaveTextContent("¿Guardar el set actual de Garchomp como preset?");

    await userEvent.click(within(swapSheet).getByRole("button", { name: "Guardar" }));
    expect(st.createPreset).toHaveBeenCalledWith({
      name: null,
      set: expect.objectContaining({ species: "Garchomp", held_item: "Leftovers" }),
    });

    await userEvent.click(within(swapSheet).getByRole("button", { name: "Reemplazar a Garchomp" }));
    expect(st.swap).toHaveBeenCalledWith({
      removeId: 2,
      add: expect.objectContaining({
        name: "Dragapult",
        held_item: "Choice Specs",
        ability: "Infiltrator",
        nature: "Timid",
        tera_type: "Ghost",
        moves: ["Shadow Ball"],
      }),
    });
  });

  it("muestra 'Cambiar por otro' deshabilitado con el motivo cuando el registro está cerrado", async () => {
    st.closed = true;
    render(
      <MemoryRouter initialEntries={["/team?tab=lab"]}>
        <TeamPage />
      </MemoryRouter>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Editar Meter Dragapult" }));
    const draftDialog = await screen.findByRole("dialog", { name: /Editar boceto · Meter Dragapult/ });
    const swapBtn = within(draftDialog).getByRole("button", { name: /Cambiar por otro/ });
    expect(swapBtn).toBeDisabled();
    expect(draftDialog).toHaveTextContent("El registro está cerrado");
  });
});
