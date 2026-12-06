import { useMemo, type CSSProperties } from "react";
import { Meter } from "@/components/app/Meter";
import { PokemonArtwork } from "@/components/app/PokemonArtwork";
import { TypeBadges } from "@/components/app/TypeBadge";
import MagicBento, { type MagicBentoItem } from "@/components/effects/MagicBento";
import { Badge } from "@/components/ui/badge";
import { useMediaQuery } from "@/hooks/use-media-query";
import type { RosterInfo, RosterPokemon } from "@/lib/api";
import { speciesById, type DexEssentials } from "@/lib/dex/snapshot";
import { parseTypes } from "@/lib/pokemon-types";
import { cn } from "@/lib/utils";
import "./TeamBento.css";

interface TeamBentoProps {
  roster: RosterInfo;
  dex: DexEssentials;
  banned: Set<string>;
  onSelect: (pokemon: RosterPokemon) => void;
}

/**
 * Grilla bento del equipo oficial: tarjeta principal de rotaciones disponibles y una tarjeta
 * por pokémon del pool con brillo del color de su tipo y distinción entre Lineup y Banca.
 */
export function TeamBento({ roster, dex, banned, onSelect }: TeamBentoProps) {
  const wide = useMediaQuery("(min-width: 1024px)");
  const ordered = useMemo(
    () => [...roster.pool].sort((a, b) => Number(b.in_lineup) - Number(a.in_lineup)),
    [roster.pool],
  );
  const lineupCount = useMemo(() => roster.pool.filter((p) => p.in_lineup).length, [roster.pool]);
  const benchCount = roster.pool.length - lineupCount;

  const rotationsCard: MagicBentoItem = {
    id: "rotations",
    label: "Rotaciones disponibles",
    className: "team-rotations-tile",
    colSpan: wide ? 2 : 12,
    rowSpan: wide ? 2 : 1,
    content: (
      <div className={cn("flex min-w-0 flex-1 flex-col justify-between gap-3", !wide && "gap-2.5")}>
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-footnote text-muted-foreground">Rotaciones disponibles</span>
            {!wide && (
              <span className="font-card-mono text-footnote text-muted-foreground tabular">
                Pool {roster.pool.length}/{roster.max_team_size}
              </span>
            )}
          </div>
          <p className="font-card-mono text-[30px] leading-none font-bold text-foreground tabular">
            {roster.rotations_remaining}{" "}
            <span className="text-subhead font-normal text-muted-foreground">/ {roster.max_rotations}</span>
          </p>
          <Meter
            label="Rotaciones disponibles"
            value={roster.rotations_remaining}
            max={Math.max(1, roster.max_rotations)}
            tone={roster.rotations_remaining === 0 ? "destructive" : "primary"}
          />
          <p className="text-caption text-muted-foreground">
            Si usás otros 6 en tu próxima batalla, gastás una.
          </p>
        </div>

        <div className="flex flex-col gap-1 border-t border-separator pt-2.5">
          {wide && (
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-subhead font-semibold text-foreground">Pool</span>
              <span className="font-card-mono text-subhead text-foreground tabular">
                {roster.pool.length}/{roster.max_team_size}
              </span>
            </div>
          )}
          <p className="text-caption text-muted-foreground tabular">
            Lineup activo: {lineupCount} · Banca: {benchCount}
          </p>
        </div>
      </div>
    ),
  };

  const monCards: MagicBentoItem[] = ordered.map((p) => {
    const sp = speciesById(dex, p.name);
    const typesStr = p.types ?? (sp ? sp.types.join(" / ") : null);
    const primary = parseTypes(typesStr)[0];
    const typeVar = primary ? `var(--type-${primary})` : "var(--primary)";
    const isBanned = banned.has(p.name.toLowerCase());
    const roleLabel = p.in_lineup ? "Lineup" : "Banca";

    return {
      id: p.pokemon_id,
      label: p.name,
      colSpan: wide ? 1 : 6,
      rowSpan: 1,
      className: p.in_lineup ? "team-bento-cell" : "team-bento-cell team-bento-bench",
      style: { "--mb-glow": typeVar } as CSSProperties,
      content: (
        <button
          type="button"
          onClick={() => onSelect(p)}
          aria-label={`${p.name} · ${roleLabel}${isBanned ? " · Baneado" : ""}`}
          style={{ "--cell-type": typeVar } as CSSProperties}
          className={cn(
            "press team-bento-mon relative flex size-full min-w-0 flex-col items-center justify-center gap-1.5 rounded-[inherit] p-3 text-center outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            isBanned && "ring-1 ring-inset ring-destructive/60",
          )}
        >
          <div className="flex w-full items-center justify-between gap-1">
            {isBanned ? (
              <Badge variant="destructive" className="px-1.5 py-0 text-[10px] leading-tight">
                Baneado
              </Badge>
            ) : (
              <span aria-hidden />
            )}
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[10px] leading-tight font-semibold",
                p.in_lineup
                  ? "bg-foreground text-background"
                  : "bg-secondary text-muted-foreground",
              )}
            >
              {roleLabel}
            </span>
          </div>

          <div className="grid size-16 shrink-0 place-items-center sm:size-[72px]">
            <PokemonArtwork
              name={p.name}
              dexNum={sp?.num}
              className="drop-shadow-[0_6px_10px_oklch(0_0_0/0.35)]"
            />
          </div>

          <span className="w-full truncate text-subhead font-semibold text-foreground">
            {p.name}
          </span>

          <TypeBadges types={typesStr} className="justify-center" />
        </button>
      ),
    };
  });

  return (
    <MagicBento
      items={[rotationsCard, ...monCards]}
      columns={wide ? 6 : 12}
      minColumns={wide ? 1 : 2}
      rowHeight={wide ? 156 : 0}
      gap={wide ? 12 : 10}
      radius={20}
      spotlightRadius={240}
      intro={false}
      role="group"
      aria-label="Pokémon de tu equipo"
    />
  );
}
