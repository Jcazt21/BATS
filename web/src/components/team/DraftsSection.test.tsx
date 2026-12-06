import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPortal } from "react-dom";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { abrirMenu, mockViewport, restoreMatchMedia } from "@/lib/test-utils";
import type { Draft, Preset, RosterInfo, RosterPokemon } from "@/lib/api";
import type { DexEssentials, Species } from "@/lib/dex/snapshot";
import { DraftsSection } from "./DraftsSection";

const st = vi.hoisted(() => ({
  drafts: { isPending: false, isError: false, data: [] as Draft[], refetch: vi.fn() } as {
    isPending: boolean;
    isError: boolean;
    error?: unknown;
    data?: Draft[];
    refetch: () => void;
  },
  presets: [] as Preset[],
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@/lib/toast", () => ({ useToast: () => ({ toast: () => {} }) }));
vi.mock("@/lib/queries", () => ({
  useDrafts: () => st.drafts,
  usePresets: () => ({ isPending: false, isError: false, data: st.presets }),
  useCreateDraft: () => ({ mutateAsync: st.create, isPending: false }),
  useUpdateDraft: () => ({ mutateAsync: st.update, isPending: false }),
  useDeleteDraft: () => ({ mutateAsync: st.remove, isPending: false }),
  useDexDetails: () => ({ isPending: false, isError: false, data: { moves: {}, natures: {} } }),
}));
vi.mock("@/lib/dex/useLearnset", () => ({
  useLearnset: () => ({ learnset: ["earthquake", "shadowball", "icebeam"], error: null, retry: () => {} }),
  useLearnsets: () => ({
    map: {
      garchomp: ["earthquake"],
      dragapult: ["shadowball"],
      weavile: ["icebeam"],
      kingambit: ["kowtowcleave"],
      heatran: ["lavaplume"],
      tapufini: ["moonblast"],
      scizormega: ["bulletpunch"],
    },
    pending: false,
    error: null,
    retry: () => {},
  }),
}));
vi.mock("@/components/builder/SpeciesPicker", () => ({
  SpeciesPicker: ({ open, onPick }: { open: boolean; onPick: (sp: Species) => void }) =>
    open
      ? createPortal(
          <div role="dialog" aria-label="Elegir especie">
            <button type="button" onClick={() => onPick(dex.species.weavile)}>Elegir Weavile</button>
            <button type="button" onClick={() => onPick(dex.species.garchomp)}>Elegir Garchomp</button>
            <button type="button" onClick={() => onPick(dex.species.heatran)}>Elegir Heatran</button>
            <button type="button" onClick={() => onPick(dex.species.tapufini)}>Elegir Tapu Fini</button>
            <button type="button" onClick={() => onPick(dex.species.scizormega)}>Elegir Scizor-Mega</button>
            <button type="button" onClick={() => onPick(dex.species.kingambit)}>Elegir Kingambit</button>
          </div>,
          document.body,
        )
      : null,
}));
vi.mock("@/components/builder/SetEditor", () => ({
  SetEditor: ({ mon, onChange }: { mon: { held_item?: string | null }; onChange: (m: unknown) => void }) => (
    <div>
      <span>Editor de set</span>
      <button type="button" onClick={() => onChange({ ...mon, held_item: "Choice Band" })}>
        Poner Choice Band
      </button>
    </div>
  ),
}));

function makeSpecies(id: string, name: string, types: string[], num: number): Species {
  return {
    id, name, types, num, bst: 600, baseStats: { hp: 100, atk: 100, def: 100, spa: 100, spd: 100, spe: 100 },
    color: "Blue", eggGroups: ["Dragon"], gen: 4, tags: [], abilities: ["Pressure", "Infiltrator"],
    spriteid: id, baseSpecies: name, forme: null, prevo: null, isNonstandard: null,
    restricted: false, paradox: false, ultraBeast: false, pseudo: false, leagueLegal: true,
  };
}

const dex: DexEssentials = {
  meta: { generated_at: "x", ps_commit: "x", counts: { species: 7, moves: 3 }, formats: { league: "x", sparring: "x" } },
  species: {
    garchomp: makeSpecies("garchomp", "Garchomp", ["Dragon", "Ground"], 445),
    dragapult: makeSpecies("dragapult", "Dragapult", ["Dragon", "Ghost"], 887),
    weavile: makeSpecies("weavile", "Weavile", ["Dark", "Ice"], 461),
    kingambit: makeSpecies("kingambit", "Kingambit", ["Dark", "Steel"], 983),
    heatran: makeSpecies("heatran", "Heatran", ["Fire", "Steel"], 485),
    tapufini: makeSpecies("tapufini", "Tapu Fini", ["Water", "Fairy"], 788),
    scizormega: makeSpecies("scizormega", "Scizor-Mega", ["Bug", "Steel"], 212),
  },
  items: {
    choicespecs: { id: "choicespecs", name: "Choice Specs", desc: "" },
    choiceband: { id: "choiceband", name: "Choice Band", desc: "" },
  },
};

const rosterMon = (id: number, name: string, inLineup: boolean): RosterPokemon => ({
  pokemon_id: id, name, types: null, sprite_url: null, held_item: null, ability: null,
  nature: null, tera_type: null, moves: [], evs: {}, ivs: {}, added_at: null, in_lineup: inLineup,
});

const sampleRoster: RosterInfo = {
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
    rosterMon(1, "Weavile", true),
    rosterMon(2, "Garchomp", true),
    rosterMon(3, "Heatran", false),
  ],
  validation: { state: "ok", errors: [], checked_at: null },
};

const samplePresets: Preset[] = [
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
];

const sampleDrafts: Draft[] = [
  {
    draft_id: 1,
    name: "Plan Dragapult",
    team: [
      {
        species: "Weavile", held_item: null, ability: null, nature: null, tera_type: null,
        moves: ["Ice Beam"], evs: {}, ivs: {},
      },
      {
        species: "Dragapult", held_item: "Choice Specs", ability: "Infiltrator", nature: "Timid",
        tera_type: "Ghost", moves: ["Shadow Ball"], evs: { spa: 252 }, ivs: {},
      },
    ],
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-05T10:00:00Z",
  },
  {
    draft_id: 2,
    name: "Sin Ice ni legal",
    team: [
      { species: "Kingambit", moves: ["Kowtow Cleave"], evs: {}, ivs: {} },
    ],
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-05T09:00:00Z",
  },
];

beforeEach(() => {
  mockViewport(true);
  st.drafts = { isPending: false, isError: false, data: sampleDrafts, refetch: vi.fn() };
  st.presets = structuredClone(samplePresets);
  st.create.mockReset().mockResolvedValue(sampleDrafts[0]);
  st.update.mockReset().mockResolvedValue(sampleDrafts[0]);
  st.remove.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  restoreMatchMedia();
});

describe("DraftsSection", () => {
  it("muestra estado de carga, error con reintentar y estado vacío", async () => {
    st.drafts = { isPending: true, isError: false, refetch: vi.fn() };
    const { rerender } = render(
      <DraftsSection dex={dex} banned={new Set()} season={{ type_of_month: "Ice", restrictions: {} }} closed={false} />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Cargando");

    const retry = vi.fn();
    st.drafts = { isPending: false, isError: true, error: new Error("fallo"), refetch: retry };
    rerender(<DraftsSection dex={dex} banned={new Set()} season={{ type_of_month: "Ice", restrictions: {} }} closed={false} />);
    expect(screen.getByRole("alert")).toHaveTextContent("fallo");
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(retry).toHaveBeenCalledOnce();

    st.drafts = { isPending: false, isError: false, data: [], refetch: vi.fn() };
    rerender(<DraftsSection dex={dex} banned={new Set()} season={{ type_of_month: "Ice", restrictions: {} }} closed={false} />);
    expect(screen.getByText("Aún no tienes bocetos")).toBeInTheDocument();
  });

  it("muestra avisos de reglas en un boceto inválido y la distancia al equipo oficial", () => {
    render(
      <DraftsSection
        dex={dex}
        banned={new Set(["kingambit"])}
        season={{ type_of_month: "Ice", restrictions: {} }}
        roster={sampleRoster}
        closed={false}
      />,
    );

    expect(screen.getByText("Plan Dragapult")).toBeInTheDocument();
    expect(screen.getByText("✓ Válido")).toBeInTheDocument();
    expect(screen.getByText("Dragapult no está en tu pool")).toBeInTheDocument();

    expect(screen.getByText("Sin Ice ni legal")).toBeInTheDocument();
    expect(screen.getByText(/Hay pokémon baneados.*Kingambit/)).toBeInTheDocument();
  });

  it("exige nombre obligatorio, permite agregar buscando y desde preset (sin enlazar), limita a 6, edita, renombra y borra", async () => {
    render(
      <DraftsSection
        dex={dex}
        banned={new Set()}
        season={{ type_of_month: "Ice", restrictions: {} }}
        closed={false}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: /Nuevo boceto/ }));
    const dialog = await screen.findByRole("dialog", { name: "Nuevo boceto" });

    // Nombre obligatorio
    await userEvent.click(within(dialog).getByRole("button", { name: "Crear boceto" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("El nombre del boceto es obligatorio.");
    expect(st.create).not.toHaveBeenCalled();

    await userEvent.type(within(dialog).getByLabelText("Nombre del boceto"), "Mi idea");

    // Agregar desde preset (copia el set)
    await userEvent.click(within(dialog).getByRole("button", { name: /Desde preset/ }));
    const presetSheet = await screen.findByRole("dialog", { name: "Agregar desde preset" });
    await userEvent.click(within(presetSheet).getByRole("button", { name: /Dragapult · Specs/ }));

    // Mutar el preset en memoria después de copiar NO cambia el boceto
    st.presets[0].set.held_item = "Life Orb";
    st.presets[0].set.moves = ["Draco Meteor"];

    // Agregar buscando hasta llegar a 6
    await userEvent.click(within(dialog).getByRole("button", { name: /Buscar Pokémon/ }));
    const picker = await screen.findByRole("dialog", { name: "Elegir especie" });
    await userEvent.click(within(picker).getByRole("button", { name: "Elegir Weavile" }));
    await userEvent.click(within(picker).getByRole("button", { name: "Elegir Garchomp" }));
    await userEvent.click(within(picker).getByRole("button", { name: "Elegir Heatran" }));
    await userEvent.click(within(picker).getByRole("button", { name: "Elegir Tapu Fini" }));
    await userEvent.click(within(picker).getByRole("button", { name: "Elegir Scizor-Mega" }));

    // Con 6 pokémon no deja agregar más
    expect(within(dialog).getByRole("button", { name: /Buscar Pokémon/ })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: /Desde preset/ })).toBeDisabled();

    await userEvent.click(within(dialog).getByRole("button", { name: "Crear boceto" }));
    expect(st.create).toHaveBeenCalledWith({
      name: "Mi idea",
      team: expect.arrayContaining([
        expect.objectContaining({
          species: "Dragapult",
          held_item: "Choice Specs",
          moves: ["Shadow Ball"],
        }),
      ]),
    });
    expect(st.create.mock.calls[0][0].team).toHaveLength(6);

    // Editar set en un boceto existente
    await userEvent.click(screen.getByRole("button", { name: "Editar Plan Dragapult" }));
    const editDialog = await screen.findByRole("dialog", { name: /Editar boceto/ });
    await userEvent.click(within(editDialog).getAllByRole("button", { name: /Editar set/ })[0]);
    const setDialog = await screen.findByRole("dialog", { name: /Set · Weavile/ });
    await userEvent.click(within(setDialog).getByRole("button", { name: "Poner Choice Band" }));
    await userEvent.click(within(setDialog).getByRole("button", { name: "Listo" }));
    await userEvent.click(within(editDialog).getByRole("button", { name: "Guardar boceto" }));
    expect(st.update).toHaveBeenCalledWith({
      draftId: 1,
      payload: expect.objectContaining({
        name: "Plan Dragapult",
        team: expect.arrayContaining([expect.objectContaining({ species: "Weavile", held_item: "Choice Band" })]),
      }),
    });

    // Renombrar
    await abrirMenu(screen.getByRole("button", { name: "Acciones de Plan Dragapult" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /Renombrar/ }));
    const renameDialog = await screen.findByRole("dialog", { name: "Renombrar boceto" });
    const input = within(renameDialog).getByRole("textbox");
    await userEvent.clear(input);
    await userEvent.type(input, "Plan nuevo");
    await userEvent.click(within(renameDialog).getByRole("button", { name: "Guardar nombre" }));
    expect(st.update).toHaveBeenLastCalledWith({
      draftId: 1,
      payload: { name: "Plan nuevo", team: sampleDrafts[0].team },
    });

    // Borrar con confirmación
    await abrirMenu(screen.getByRole("button", { name: "Acciones de Plan Dragapult" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /Borrar/ }));
    const confirmDialog = await screen.findByRole("alertdialog");
    expect(confirmDialog).toHaveTextContent("¿Borrar este boceto?");
    expect(st.remove).not.toHaveBeenCalled();
    await userEvent.click(within(confirmDialog).getByRole("button", { name: "Borrar" }));
    expect(st.remove).toHaveBeenCalledWith(1);
  });

  it("el atajo 'Cambiar por otro' dispara el swap con el set del boceto y se deshabilita si el registro está cerrado", async () => {
    const onSwap = vi.fn();
    const { rerender } = render(
      <DraftsSection
        dex={dex}
        banned={new Set()}
        season={{ type_of_month: "Ice", restrictions: {} }}
        roster={sampleRoster}
        closed={false}
        onSwapFromDraft={onSwap}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Editar Plan Dragapult" }));
    const dialog = await screen.findByRole("dialog", { name: /Editar boceto/ });
    const swapBtn = within(dialog).getByRole("button", { name: /Cambiar por otro/ });
    expect(swapBtn).toBeEnabled();
    await userEvent.click(swapBtn);
    expect(onSwap).toHaveBeenCalledWith(
      expect.objectContaining({
        species: "Dragapult",
        held_item: "Choice Specs",
        moves: ["Shadow Ball"],
      }),
    );

    rerender(
      <DraftsSection
        dex={dex}
        banned={new Set()}
        season={{ type_of_month: "Ice", restrictions: {} }}
        roster={sampleRoster}
        closed
        onSwapFromDraft={onSwap}
      />,
    );
    const closedBtn = within(screen.getByRole("dialog", { name: /Editar boceto/ })).getByRole("button", { name: /Cambiar por otro/ });
    expect(closedBtn).toBeDisabled();
    expect(screen.getByRole("dialog", { name: /Editar boceto/ })).toHaveTextContent("El registro está cerrado");
  });
});
