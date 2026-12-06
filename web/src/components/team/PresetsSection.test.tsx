import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { abrirMenu, mockViewport, restoreMatchMedia } from "@/lib/test-utils";
import type { Preset } from "@/lib/api";
import type { DexEssentials, Species } from "@/lib/dex/snapshot";
import { PresetsSection } from "./PresetsSection";

const st = vi.hoisted(() => ({
  presets: { isPending: false, isError: false, data: [] as Preset[], refetch: vi.fn() } as {
    isPending: boolean;
    isError: boolean;
    error?: unknown;
    data?: Preset[];
    refetch: () => void;
  },
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@/lib/toast", () => ({ useToast: () => ({ toast: () => {} }) }));
vi.mock("@/lib/queries", () => ({
  usePresets: () => st.presets,
  useCreatePreset: () => ({ mutateAsync: st.create, isPending: false }),
  useUpdatePreset: () => ({ mutateAsync: st.update, isPending: false }),
  useDeletePreset: () => ({ mutateAsync: st.remove, isPending: false }),
  useDexDetails: () => ({ isPending: false, isError: false, data: { moves: {}, natures: {} } }),
}));
vi.mock("@/lib/dex/useLearnset", () => ({
  useLearnset: () => ({ learnset: ["earthquake", "swordsdance"], error: null, retry: () => {} }),
  useLearnsets: () => ({
    map: {
      garchomp: ["earthquake", "swordsdance"],
      kingambit: ["kowtowcleave", "suckerpunch"],
    },
    pending: false,
    error: null,
    retry: () => {},
  }),
}));
vi.mock("@/components/builder/SpeciesPicker", () => ({
  SpeciesPicker: ({ open, onPick }: { open: boolean; onPick: (sp: Species) => void }) =>
    open ? (
      <div role="dialog" aria-label="Elegir especie">
        <button type="button" onClick={() => onPick(dex.species.garchomp)}>
          Elegir Garchomp
        </button>
      </div>
    ) : null,
}));
vi.mock("@/components/builder/SetEditor", () => ({
  SetEditor: ({ mon, onChange }: { mon: { held_item?: string | null }; onChange: (m: unknown) => void }) => (
    <div>
      <span>Editor de set</span>
      <button type="button" onClick={() => onChange({ ...mon, held_item: "Choice Scarf" })}>
        Poner Choice Scarf
      </button>
    </div>
  ),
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
  meta: { generated_at: "x", ps_commit: "x", counts: { species: 2, moves: 2 }, formats: { league: "x", sparring: "x" } },
  species: {
    garchomp: makeSpecies("garchomp", "Garchomp", ["Dragon", "Ground"], 445),
    kingambit: makeSpecies("kingambit", "Kingambit", ["Dark", "Steel"], 983),
  },
  items: {
    lifeorb: { id: "lifeorb", name: "Life Orb", desc: "" },
    choicescarf: { id: "choicescarf", name: "Choice Scarf", desc: "" },
    leftovers: { id: "leftovers", name: "Leftovers", desc: "" },
  },
};

const samplePresets: Preset[] = [
  {
    preset_id: 1,
    name: "Garchomp · Swords Dance",
    set: {
      species: "Garchomp", held_item: "Life Orb", ability: "Rough Skin", nature: "Jolly",
      tera_type: "Fire", moves: ["Swords Dance", "Earthquake"], evs: { atk: 252, spe: 252 }, ivs: {},
    },
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-05T10:00:00Z",
  },
  {
    preset_id: 2,
    name: "Kingambit · Prohibido",
    set: {
      species: "Kingambit", held_item: "Leftovers", ability: "Rough Skin", nature: "Adamant",
      tera_type: "Dark", moves: ["Kowtow Cleave"], evs: { atk: 252 }, ivs: {},
    },
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-05T09:00:00Z",
  },
];

beforeEach(() => {
  mockViewport(true);
  st.presets = { isPending: false, isError: false, data: samplePresets, refetch: vi.fn() };
  st.create.mockReset().mockResolvedValue(samplePresets[0]);
  st.update.mockReset().mockResolvedValue(samplePresets[0]);
  st.remove.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  restoreMatchMedia();
});

describe("PresetsSection", () => {
  it("muestra estado de carga, error con reintentar y estado vacío", async () => {
    st.presets = { isPending: true, isError: false, refetch: vi.fn() };
    const { rerender } = render(<PresetsSection dex={dex} banned={new Set()} />);
    expect(screen.getByRole("status")).toHaveTextContent("Cargando");

    const retry = vi.fn();
    st.presets = { isPending: false, isError: true, error: new Error("fallo de red"), refetch: retry };
    rerender(<PresetsSection dex={dex} banned={new Set()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("fallo de red");
    await userEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(retry).toHaveBeenCalledOnce();

    st.presets = { isPending: false, isError: false, data: [], refetch: vi.fn() };
    rerender(<PresetsSection dex={dex} banned={new Set()} />);
    expect(screen.getByText("Aún no tienes presets")).toBeInTheDocument();
  });

  it("muestra el aviso en un preset inválido y filtra por Todos / Válidos / Con problemas", async () => {
    render(<PresetsSection dex={dex} banned={new Set(["kingambit"])} />);

    expect(screen.getByText("Garchomp · Swords Dance")).toBeInTheDocument();
    expect(screen.getByText("✓ Válido")).toBeInTheDocument();
    expect(screen.getByText("Kingambit · Prohibido")).toBeInTheDocument();
    expect(screen.getByText(/Hay pokémon baneados.*Kingambit/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Válidos esta temporada" }));
    expect(screen.getByText("Garchomp · Swords Dance")).toBeInTheDocument();
    expect(screen.queryByText("Kingambit · Prohibido")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Con problemas" }));
    expect(screen.queryByText("Garchomp · Swords Dance")).not.toBeInTheDocument();
    expect(screen.getByText("Kingambit · Prohibido")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Todos" }));
    expect(screen.getByText("Garchomp · Swords Dance")).toBeInTheDocument();
    expect(screen.getByText("Kingambit · Prohibido")).toBeInTheDocument();
  });

  it("muestra el aviso cuando un set tiene movimientos o EVs inválidos", () => {
    st.presets = {
      isPending: false,
      isError: false,
      data: [
        {
          preset_id: 3,
          name: "Garchomp · Ilegal",
          set: {
            species: "Garchomp", held_item: "Life Orb", ability: "Rough Skin", nature: "Jolly",
            tera_type: "Fire", moves: ["Hyper Beam"], evs: { atk: 252 }, ivs: {},
          },
          created_at: "2026-12-01T10:00:00Z",
          updated_at: "2026-12-05T10:00:00Z",
        },
      ],
      refetch: vi.fn(),
    };
    render(<PresetsSection dex={dex} banned={new Set()} />);
    expect(screen.getByText(/Garchomp no aprende Hyper Beam/)).toBeInTheDocument();
  });

  it("permite crear, editar, renombrar y borrar (con confirmación) un preset", async () => {
    render(<PresetsSection dex={dex} banned={new Set(["kingambit"])} />);

    // Crear
    await userEvent.click(screen.getByRole("button", { name: /Nuevo preset/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Elegir Garchomp" }));
    const createDialog = await screen.findByRole("dialog", { name: /Nuevo preset/ });
    await userEvent.type(within(createDialog).getByPlaceholderText(/Garchomp/), "Garchomp · Scarf");
    await userEvent.click(within(createDialog).getByRole("button", { name: "Poner Choice Scarf" }));
    await userEvent.click(within(createDialog).getByRole("button", { name: "Crear preset" }));
    expect(st.create).toHaveBeenCalledWith({
      name: "Garchomp · Scarf",
      set: expect.objectContaining({ species: "Garchomp", held_item: "Choice Scarf" }),
    });

    // Editar (permitido incluso si el preset es de una especie baneada)
    await userEvent.click(screen.getByRole("button", { name: "Editar Kingambit · Prohibido" }));
    const editDialog = await screen.findByRole("dialog", { name: /Editar preset/ });
    expect(editDialog).toHaveTextContent(/Kingambit/);
    await userEvent.click(within(editDialog).getByRole("button", { name: "Poner Choice Scarf" }));
    const saveBtn = within(editDialog).getByRole("button", { name: "Guardar preset" });
    expect(saveBtn).toBeEnabled();
    await userEvent.click(saveBtn);
    expect(st.update).toHaveBeenCalledWith({
      presetId: 2,
      payload: expect.objectContaining({
        name: "Kingambit · Prohibido",
        set: expect.objectContaining({ species: "Kingambit", held_item: "Choice Scarf" }),
      }),
    });

    // Renombrar
    await abrirMenu(screen.getByRole("button", { name: "Acciones de Garchomp · Swords Dance" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /Renombrar/ }));
    const renameDialog = await screen.findByRole("dialog", { name: "Renombrar preset" });
    const nameInput = within(renameDialog).getByRole("textbox");
    await userEvent.clear(nameInput);
    await userEvent.type(nameInput, "Chomp SD");
    await userEvent.click(within(renameDialog).getByRole("button", { name: "Guardar nombre" }));
    expect(st.update).toHaveBeenCalledWith({
      presetId: 1,
      payload: { name: "Chomp SD", set: samplePresets[0].set },
    });

    // Borrar con confirmación
    await abrirMenu(screen.getByRole("button", { name: "Acciones de Garchomp · Swords Dance" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /Borrar/ }));
    const confirmDialog = await screen.findByRole("alertdialog");
    expect(confirmDialog).toHaveTextContent("¿Borrar este preset?");
    expect(st.remove).not.toHaveBeenCalled();
    await userEvent.click(within(confirmDialog).getByRole("button", { name: "Borrar" }));
    expect(st.remove).toHaveBeenCalledWith(1);
  });

  it("importa varios pokémon desde Showdown creando un preset por cada uno", async () => {
    render(<PresetsSection dex={dex} banned={new Set()} />);

    await userEvent.click(screen.getByRole("button", { name: /Importar de Showdown/ }));
    const importDialog = await screen.findByRole("dialog", { name: "Importar de Showdown" });
    const textarea = within(importDialog).getByRole("textbox");
    await userEvent.type(textarea, "Garchomp @ Life Orb\n- Earthquake\n\nKingambit @ Leftovers\n- Kowtow Cleave");
    await userEvent.click(within(importDialog).getByRole("button", { name: /Importar/ }));

    expect(st.create).toHaveBeenCalledTimes(2);
    expect(st.create).toHaveBeenNthCalledWith(1, {
      name: null,
      set: expect.objectContaining({ species: "Garchomp", held_item: "Life Orb", moves: ["Earthquake"] }),
    });
    expect(st.create).toHaveBeenNthCalledWith(2, {
      name: null,
      set: expect.objectContaining({ species: "Kingambit", held_item: "Leftovers", moves: ["Kowtow Cleave"] }),
    });
  });
});
