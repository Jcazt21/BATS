import { useMemo } from "react";
import { PokemonArtwork } from "@/components/app/PokemonArtwork";
import { EmptyState } from "@/components/app/States";
import { checkPreset } from "@/components/team/presetValidation";
import type { Preset } from "@/lib/api";
import { speciesById, toId, type DexEssentials } from "@/lib/dex/snapshot";
import { useLearnsets } from "@/lib/dex/useLearnset";
import { cn } from "@/lib/utils";

interface PresetPickerListProps {
  presets: Preset[];
  dex: DexEssentials;
  banned: Set<string>;
  /** Ids de especie que ya están ocupados (en pool o equipo actual) y no se pueden elegir. */
  disabledSpeciesIds?: Set<string>;
  /** En bocetos libres se permite elegir presets con avisos de temporada (solo avisa). */
  allowProhibited?: boolean;
  onSelect: (preset: Preset) => void;
  busy?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
}

/**
 * Lista reutilizable para elegir un preset al reemplazar o agregar un pokémon.
 * Muestra apagados con motivo los presets prohibidos esta temporada o cuya especie ya está en el pool.
 */
export function PresetPickerList({
  presets,
  dex,
  banned,
  disabledSpeciesIds,
  allowProhibited = false,
  onSelect,
  busy = false,
  emptyTitle = "No tienes presets guardados",
  emptyDescription = "Crea uno en la pestaña Laboratorio o guarda el set de un pokémon del equipo.",
}: PresetPickerListProps) {
  const speciesIds = useMemo(
    () =>
      presets
        .map((p) => speciesById(dex, p.set.species)?.id)
        .filter((id): id is string => !!id),
    [dex, presets],
  );
  const learnsets = useLearnsets(speciesIds);

  if (presets.length === 0) {
    return <EmptyState title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <ul className="flex flex-col gap-1.5" aria-label="Lista de presets">
      {presets.map((preset) => {
        const sp = speciesById(dex, preset.set.species);
        const spId = sp?.id ?? toId(preset.set.species);
        const learnset = sp ? (learnsets.map[sp.id] ?? null) : null;
        const check = checkPreset(dex, learnset, preset.set, banned);
        const inPool = !!disabledSpeciesIds?.has(spId);
        const reason = inPool
          ? "Ya está en tu equipo"
          : check.seasonWarnings[0] ?? null;
        const disabled = inPool || (!allowProhibited && !!check.seasonWarnings[0]) || busy;
        const title = preset.name || sp?.name || preset.set.species;
        const meta = [preset.set.held_item, preset.set.nature, preset.set.ability].filter(Boolean).join(" · ");

        return (
          <li key={preset.preset_id}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onSelect(preset)}
              className={cn(
                "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                disabled
                  ? "cursor-not-allowed bg-secondary/30 opacity-50"
                  : "bg-secondary/40 hover:bg-secondary",
              )}
            >
              <div className="grid size-10 shrink-0 place-items-center">
                <PokemonArtwork name={sp?.name ?? preset.set.species} dexNum={sp?.num} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-subhead font-semibold text-foreground">{title}</p>
                {reason ? (
                  <p className="text-caption font-medium text-warning">{reason}</p>
                ) : (
                  <p className="truncate text-caption text-muted-foreground">
                    {meta || (preset.set.moves.length ? preset.set.moves.join(" · ") : "Sin detalles")}
                  </p>
                )}
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
