import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { abrirMenu, mockViewport, restoreMatchMedia } from "@/lib/test-utils";
import type { Preset } from "@/lib/api";
import type { DexEssentials, Species } from "@/lib/dex/snapshot";
import { TeamPage } from "./TeamPage";

const st = vi.hoisted(() => ({
  closed: false,
  presets: [] as Preset[],
  swap: vi.fn(),
  createPreset: vi.fn(),
  editSet: vi.fn(),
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
  meta: { generated_at: "x", ps_commit: "x", counts: { species: 4, moves: 0 }, formats: { league: "x", sparring: "x" } },
  species: {
    garchomp: makeSpecies("garchomp", "Garchomp", ["Dragon", "Ground"], 445),
    gengar: makeSpecies("gengar", "Gengar", ["Ghost", "Poison"], 94),
    dragapult: makeSpecies("dragapult", "Dragapult", ["Dragon", "Ghost"], 887),
    kingambit: makeSpecies("kingambit", "Kingambit", ["Dark", "Steel"], 983),
  },
  items: {},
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
    data: {
      pool: [
        {
          pokemon_id: 1, name: "Gengar", held_item: "Choice Scarf", ability: "Cursed Body", nature: "Timid",
          tera_type: "Ghost", moves: ["Shadow Ball"], evs: { spa: 252 }, ivs: {}, types: "Ghost / Poison",
          sprite_url: null, in_lineup: true,
        },
        {
          pokemon_id: 2, name: "Garchomp", held_item: "Leftovers", ability: "Rough Skin", nature: "Impish",
          tera_type: null, moves: ["Earthquake"], evs: { hp: 252 }, ivs: {}, types: "Dragon / Ground",
          sprite_url: null, in_lineup: false,
        },
      ],
      max_team_size: 8, max_rotations: 2, rotations_used: 0, rotations_remaining: 2,
      validation: { state: "ok", errors: [] },
    },
  }),
  usePlayerBans: () => ({ data: [{ pokemon_id: 99, name: "Kingambit", types: "Dark / Steel", sprite_url: null }] }),
  useRegisterTeam: () => ({ mutateAsync: vi.fn() }),
  useAddPokemon: () => ({ mutateAsync: vi.fn() }),
  useEditSet: () => ({ mutateAsync: st.editSet, isPending: false }),
  useRemovePokemon: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSwapPokemon: () => ({ mutateAsync: st.swap, isPending: false }),
  useRotationHistory: () => ({ isPending: false, data: { rotations: [] } }),
  usePresets: () => ({ isPending: false, isError: false, data: st.presets }),
  useCreatePreset: () => ({ mutateAsync: st.createPreset, isPending: false }),
  useUpdatePreset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeletePreset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDrafts: () => ({ isPending: false, isError: false, data: [] }),
  useCreateDraft: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateDraft: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteDraft: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/components/builder/TeamBuilder", () => ({ TeamBuilder: () => <div data-testid="swap-builder" /> }));
vi.mock("@/components/builder/SetEditor", () => ({
  SetEditor: ({ mon }: { mon: { held_item?: string | null; nature?: string | null } }) => (
    <div data-testid="set-editor">{mon.held_item} · {mon.nature}</div>
  ),
}));
vi.mock("@/lib/dex/useLearnset", () => ({
  useLearnset: () => ({ learnset: [], error: null, retry: () => {} }),
  useLearnsets: () => ({ map: { garchomp: [], gengar: [], dragapult: [], kingambit: [] }, pending: false, error: null, retry: () => {} }),
}));
vi.mock("@/lib/dex/validate", () => ({ checkSet: () => [], checkSetProblems: () => [] }));
vi.mock("@/lib/card-image", async (orig) => ({ ...(await orig<object>()), renderCardImage: () => Promise.resolve(null) }));
vi.mock("@/lib/sprite-overlay", async (orig) => ({ ...(await orig<object>()), resolveOverlaySprite: () => Promise.resolve(null) }));

const presetsList: Preset[] = [
  {
    preset_id: 10,
    name: "Dragapult · Specs",
    set: {
      species: "Dragapult", held_item: "Choice Specs", ability: "Infiltrator", nature: "Timid",
      tera_type: "Ghost", moves: ["Shadow Ball"], evs: { spa: 252 }, ivs: {},
    },
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-05T10:00:00Z",
  },
  {
    preset_id: 11,
    name: "Garchomp · Swords Dance",
    set: {
      species: "Garchomp", held_item: "Life Orb", ability: "Rough Skin", nature: "Jolly",
      tera_type: "Fire", moves: ["Swords Dance", "Earthquake"], evs: { atk: 252 }, ivs: {},
    },
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-05T09:00:00Z",
  },
  {
    preset_id: 12,
    name: "Kingambit · Sweeper",
    set: {
      species: "Kingambit", held_item: "Leftovers", ability: "Supreme Overlord", nature: "Adamant",
      tera_type: "Dark", moves: ["Swords Dance"], evs: { atk: 252 }, ivs: {},
    },
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-05T08:00:00Z",
  },
];

function renderTeam() {
  return render(
    <MemoryRouter initialEntries={["/team"]}>
      <TeamPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockViewport(true);
  st.closed = false;
  st.presets = presetsList;
  st.swap.mockReset().mockResolvedValue({ ok: true, pokemon_id: 99 });
  st.createPreset.mockReset().mockResolvedValue(presetsList[0]);
  st.editSet.mockReset().mockResolvedValue({ ok: true });
});

afterEach(() => {
  restoreMatchMedia();
});

describe("TeamPage · integración de presets en equipo oficial", () => {
  it("en 'Cambiar por otro' muestra Mis presets primero, bloquea en-pool y prohibidos, ofrece guardar el set actual y llama a swap con el set elegido", async () => {
    renderTeam();

    await userEvent.click(screen.getByRole("button", { name: /Gengar/ }));
    const ficha = await screen.findByRole("dialog");
    await abrirMenu(within(ficha).getByRole("button", { name: "Más acciones de Gengar" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /Cambiar por otro/ }));

    const swapSheet = await screen.findByRole("dialog", { name: /Reemplazar a Gengar/ });
    expect(within(swapSheet).getByRole("tab", { name: "Mis presets" })).toHaveAttribute("aria-selected", "true");
    expect(within(swapSheet).getByRole("tab", { name: "Buscar Pokémon" })).toBeInTheDocument();

    // Ofrece guardar el set actual de Gengar antes de confirmar
    expect(swapSheet).toHaveTextContent("¿Guardar el set actual de Gengar como preset?");
    await userEvent.click(within(swapSheet).getByRole("button", { name: "Guardar" }));
    expect(st.createPreset).toHaveBeenCalledWith({
      name: null,
      set: expect.objectContaining({ species: "Gengar", held_item: "Choice Scarf", moves: ["Shadow Ball"] }),
    });

    // Los de especie en el pool y los prohibidos aparecen apagados con su motivo
    const garchompBtn = within(swapSheet).getByRole("button", { name: /Garchomp · Swords Dance/ });
    expect(garchompBtn).toBeDisabled();
    expect(garchompBtn).toHaveTextContent("Ya está en tu equipo");

    const kingambitBtn = within(swapSheet).getByRole("button", { name: /Kingambit · Sweeper/ });
    expect(kingambitBtn).toBeDisabled();
    expect(kingambitBtn).toHaveTextContent(/baneados.*Kingambit/i);

    // Al elegir un preset válido llama a swap con su set
    const dragapultBtn = within(swapSheet).getByRole("button", { name: /Dragapult · Specs/ });
    expect(dragapultBtn).toBeEnabled();
    await userEvent.click(dragapultBtn);
    expect(st.swap).toHaveBeenCalledWith({
      removeId: 1,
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

  it("permite 'Guardar como preset' desde la ficha con registro abierto y cerrado, y deshabilita 'Cambiar por otro' con motivo cuando está cerrado", async () => {
    // Registro abierto
    renderTeam();
    await userEvent.click(screen.getByRole("button", { name: /Gengar/ }));
    const fichaAbierta = await screen.findByRole("dialog");
    await userEvent.click(within(fichaAbierta).getByRole("button", { name: /Guardar como preset/ }));
    expect(st.createPreset).toHaveBeenCalledWith({
      name: null,
      set: expect.objectContaining({ species: "Gengar", held_item: "Choice Scarf" }),
    });
  });

  it("con el registro cerrado mantiene 'Guardar como preset' activo y muestra 'Cambiar por otro' deshabilitado con el motivo", async () => {
    st.closed = true;
    renderTeam();

    await userEvent.click(screen.getByRole("button", { name: /Gengar/ }));
    const ficha = await screen.findByRole("dialog");

    const savePresetBtn = within(ficha).getByRole("button", { name: /Guardar como preset/ });
    expect(savePresetBtn).toBeEnabled();
    await userEvent.click(savePresetBtn);
    expect(st.createPreset).toHaveBeenCalledOnce();

    const swapBtn = within(ficha).getByRole("button", { name: /Cambiar por otro/ });
    expect(swapBtn).toBeDisabled();
    expect(ficha).toHaveTextContent("El registro está cerrado");
  });

  it("en 'Editar' solo lista presets de la misma especie y aplica su set al editor", async () => {
    renderTeam();

    await userEvent.click(screen.getByRole("button", { name: /Garchomp/ }));
    const ficha = await screen.findByRole("dialog");
    await userEvent.click(within(ficha).getByRole("button", { name: /Editar/ }));

    const editorSheet = await screen.findByRole("dialog", { name: /Editar el set de Garchomp/ });
    expect(within(editorSheet).getByRole("button", { name: "Garchomp · Swords Dance" })).toBeInTheDocument();
    expect(within(editorSheet).queryByRole("button", { name: /Dragapult/ })).not.toBeInTheDocument();
    expect(within(editorSheet).queryByRole("button", { name: /Kingambit/ })).not.toBeInTheDocument();

    expect(within(editorSheet).getByTestId("set-editor")).toHaveTextContent("Leftovers · Impish");
    await userEvent.click(within(editorSheet).getByRole("button", { name: "Garchomp · Swords Dance" }));
    expect(within(editorSheet).getByTestId("set-editor")).toHaveTextContent("Life Orb · Jolly");
  });
});
