import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { abrirMenu, mockViewport, restoreMatchMedia } from "@/lib/test-utils";
import { MemoryRouter, useLocation } from "react-router-dom";
import { TeamPage } from "./TeamPage";

type Q = { data?: unknown; isPending?: boolean; isError?: boolean; error?: unknown; refetch?: () => void };
const st = vi.hoisted(() => ({
  session: { session: { token: "t" } as unknown, loading: false },
  dex: { isPending: false, isError: false, data: { species: {}, items: {}, meta: {} } } as Q,
  roster: {} as Q,
  remove: vi.fn(),
}));

vi.mock("@/lib/session", () => ({ useSession: () => st.session }));
vi.mock("@/lib/toast", () => ({ useToast: () => ({ toast: () => {} }) }));
vi.mock("@/lib/queries", () => ({
  useActiveSeason: () => ({ data: { season_id: 3, season_name: "T3", max_team_size: 8, restrictions: {} } }),
  useMe: () => ({ data: { username: "ash" } }),
  useDexEssentials: () => st.dex,
  useDexDetails: () => ({ data: undefined }),
  useRoster: () => st.roster,
  usePlayerBans: () => ({ data: [] }),
  useRegisterTeam: () => ({ mutateAsync: vi.fn() }),
  useAddPokemon: () => ({}), useEditSet: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRemovePokemon: () => ({ mutateAsync: st.remove, isPending: false }),
  useSwapPokemon: () => ({}), useRotationHistory: () => ({ isPending: false, data: { rotations: [] } }),
  usePresets: () => ({ isPending: false, data: [] }),
  useCreatePreset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdatePreset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeletePreset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDrafts: () => ({ isPending: false, data: [] }),
  useCreateDraft: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateDraft: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteDraft: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/components/builder/TeamBuilder", () => ({ TeamBuilder: () => <div /> }));
// El editor real es enorme: basta con poder provocar un cambio.
vi.mock("@/components/builder/SetEditor", () => ({
  SetEditor: ({ mon, onChange }: { mon: { nature: string | null }; onChange: (m: unknown) => void }) => (
    <button onClick={() => onChange({ ...mon, nature: "Jolly" })}>tocar set</button>
  ),
}));
vi.mock("@/lib/dex/useLearnset", () => ({
  useLearnset: () => ({ learnset: {}, error: null }),
  useLearnsets: () => ({ map: {}, pending: false, error: null, retry: () => {} }),
}));
vi.mock("@/lib/dex/validate", () => ({ checkSet: () => [], checkSetProblems: () => [] }));
vi.mock("@/lib/card-image", async (orig) => ({ ...(await orig<object>()), renderCardImage: () => Promise.resolve(null) }));
vi.mock("@/lib/sprite-overlay", async (orig) => ({ ...(await orig<object>()), resolveOverlaySprite: () => Promise.resolve(null) }));

const mon = (id: number, name: string, inLineup = false) => ({
  pokemon_id: id, name, held_item: "Leftovers", ability: "Pressure", nature: "Adamant", tera_type: null,
  moves: ["Protect"], evs: { hp: 252 }, ivs: {}, types: "Dragon / Flying", sprite_url: null, in_lineup: inLineup,
});
const roster = {
  pool: [mon(1, "Dragonite", true), mon(2, "Gengar", false)],
  max_team_size: 8,
  max_rotations: 2,
  rotations_used: 1,
  rotations_remaining: 1,
  validation: { state: "ok", errors: [] },
};

function LocationProbe() {
  const loc = useLocation();
  return <span data-testid="location-search">{loc.search}</span>;
}

function renderPage(initialEntry = "/team") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <TeamPage />
      <LocationProbe />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockViewport(true);
  st.session = { session: { token: "t" }, loading: false };
  st.dex = { isPending: false, isError: false, data: { species: {}, items: {}, meta: {} } };
  st.roster = { isPending: false, data: roster };
  st.remove.mockReset();
});

afterEach(() => {
  restoreMatchMedia();
});

describe("TeamPage · carga", () => {
  it("mientras carga la sesión muestra un estado de carga, no una página en blanco", () => {
    st.session = { session: null, loading: true };
    renderPage();
    expect(screen.getByRole("status")).toHaveTextContent("Cargando");
  });

  it("mientras carga el dex muestra el estado de carga", () => {
    st.dex = { isPending: true };
    renderPage();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("mientras carga el equipo muestra el estado de carga", () => {
    st.roster = { isPending: true };
    renderPage();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("al resolver, el contenido entra con Reveal", () => {
    const { container } = renderPage();
    expect(container.querySelector(".animate-in.fade-in-0")).toBeInTheDocument();
  });
});

describe("TeamPage · pestañas y URL", () => {
  it("cambia entre Equipo oficial y Laboratorio sincronizando ?tab=lab en la URL", async () => {
    renderPage("/team?tab=lab");
    expect(screen.getByRole("region", { name: "Presets" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Laboratorio" })).toHaveAttribute("aria-checked", "true");

    await userEvent.click(screen.getByRole("radio", { name: "Equipo oficial" }));
    expect(screen.getByTestId("location-search")).toHaveTextContent(/^$/);
    expect(screen.getByRole("region", { name: "Resumen del equipo" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("radio", { name: "Laboratorio" }));
    expect(screen.getByTestId("location-search")).toHaveTextContent("?tab=lab");
    expect(screen.getByRole("region", { name: "Presets" })).toBeInTheDocument();
  });
});

describe("TeamPage · bento, rotaciones, Lineup/Banca y ficha", () => {
  it("muestra la tarjeta de rotaciones disponibles con cifra, meter, pool y lineup/banca", () => {
    renderPage();
    const rotCard = screen.getByRole("region", { name: "Rotaciones disponibles" });
    expect(rotCard).toHaveTextContent("1 / 2");
    expect(within(rotCard).getByRole("meter", { name: "Rotaciones disponibles" })).toBeInTheDocument();
    expect(rotCard).toHaveTextContent("Si usás otros 6 en tu próxima batalla, gastás una.");
    expect(rotCard).toHaveTextContent("2/8");
    expect(rotCard).toHaveTextContent("Lineup activo: 1 · Banca: 1");
  });

  it("marca Lineup o Banca según in_lineup y atenúa la banca", () => {
    renderPage();
    const dragoniteCard = screen.getByRole("region", { name: "Dragonite" });
    const gengarCard = screen.getByRole("region", { name: "Gengar" });
    expect(dragoniteCard).toHaveTextContent("Lineup");
    expect(dragoniteCard).not.toHaveClass("team-bento-bench");
    expect(gengarCard).toHaveTextContent("Banca");
    expect(gengarCard).toHaveClass("team-bento-bench");
  });

  it("al tocar una tarjeta abre la ficha con carta holo y las acciones del pokémon", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: /Gengar/ }));
    const ficha = await screen.findByRole("dialog");
    expect(ficha).toHaveTextContent("Gengar");
    expect(ficha).toHaveTextContent("Leftovers");
    expect(ficha).toHaveTextContent("Protect");
    expect(within(ficha).getByRole("button", { name: /Editar/ })).toBeInTheDocument();
    const mas = within(ficha).getByRole("button", { name: "Más acciones de Gengar" });
    await abrirMenu(mas);
    expect(screen.getByRole("menuitem", { name: /Copiar set/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Cambiar por otro/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Quitar del equipo/ })).toBeInTheDocument();
  });

  it("Quitar desde la ficha pide confirmación y no quita hasta confirmar", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: /Gengar/ }));
    const ficha = await screen.findByRole("dialog");
    await abrirMenu(within(ficha).getByRole("button", { name: "Más acciones de Gengar" }));
    await userEvent.click(screen.getByRole("menuitem", { name: /Quitar/ }));
    const dialogo = await screen.findByRole("alertdialog");
    expect(dialogo).toHaveTextContent("¿Quitar a Gengar?");
    expect(st.remove).not.toHaveBeenCalled();
    await userEvent.click(within(dialogo).getByRole("button", { name: "Quitar" }));
    expect(st.remove).toHaveBeenCalledWith(2);
  });

  it("en teléfono muestra el bento compacto con rotaciones, pool y tarjetas sin romperse", () => {
    mockViewport(false);
    renderPage();
    const rotCard = screen.getByRole("region", { name: "Rotaciones disponibles" });
    expect(rotCard).toHaveTextContent("1 / 2");
    expect(rotCard).toHaveTextContent("Pool 2/8");
    expect(screen.getByRole("button", { name: /Dragonite/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Gengar/ })).toBeInTheDocument();
  });
});

describe("TeamPage · descartar cambios", () => {
  async function abrirEditor() {
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: /Dragonite/ }));
    const ficha = await screen.findByRole("dialog");
    await userEvent.click(within(ficha).getByRole("button", { name: /Editar/ }));
    return screen.findByRole("dialog", { name: /Editar el set de Dragonite/ });
  }

  it("cerrar el editor sin cambios NO pide confirmación", async () => {
    await abrirEditor();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("cerrar el editor con cambios sin guardar SÍ pide confirmación", async () => {
    const editor = await abrirEditor();
    await userEvent.click(within(editor).getByRole("button", { name: "tocar set" }));
    await userEvent.keyboard("{Escape}");
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("¿Descartar los cambios?");
  });
});

describe("TeamPage · resumen, reglas y rotaciones", () => {
  it("monta el resumen del equipo al inicio con el estado de validación", () => {
    renderPage();
    const resumen = screen.getByRole("region", { name: "Resumen del equipo" });
    expect(resumen).toHaveTextContent("Válido");
  });

  it("los errores de Showdown son una lista y 'Ir al set' abre el editor del pokémon mencionado", async () => {
    st.roster = { isPending: false, data: { ...roster, validation: { state: "errors", errors: ["Gengar: Shadow Ball es ilegal.", "Equipo inválido"], checked_at: null } } };
    renderPage();
    const alerta = screen.getByRole("alert");
    expect(within(alerta).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("region", { name: "Resumen del equipo" })).toHaveTextContent("2 errores");
    const ir = within(alerta).getAllByRole("button", { name: /Ir al set/ });
    expect(ir).toHaveLength(1); // solo el que nombra a un pokémon del pool
    await userEvent.click(ir[0]);
    expect(await screen.findByRole("dialog")).toHaveTextContent("Gengar");
  });

  it("las reglas de rotación están plegadas por defecto", () => {
    renderPage();
    expect(screen.getByRole("button", { name: /Cómo funcionan/ })).toHaveAttribute("aria-expanded", "false");
  });
});
