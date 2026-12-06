import { useCallback, useMemo, type CSSProperties } from "react";
import { ArrowLeftRight, BookmarkPlus, ClipboardCopy } from "lucide-react";
import { ResponsiveSheet } from "@/components/app/ResponsiveSheet";
import { TypeBadge, TypeBadges } from "@/components/app/TypeBadge";
import { PokemonHolo } from "@/components/home/PokemonHolo";
import { MonActions } from "@/components/team/MonActions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useMediaQuery } from "@/hooks/use-media-query";
import type { RosterPokemon } from "@/lib/api";
import { speciesById, toId, type DexEssentials } from "@/lib/dex/snapshot";
import { isPokemonType, parseTypes } from "@/lib/pokemon-types";
import { useDexDetails } from "@/lib/queries";

interface PokemonDetailSheetProps {
  pokemon: RosterPokemon | null;
  dex: DexEssentials;
  banned: boolean;
  closed: boolean;
  onClose: () => void;
  onEdit: (pokemon: RosterPokemon) => void;
  onCopy: (pokemon: RosterPokemon) => void;
  onSwap: (pokemon: RosterPokemon) => void;
  onRemove: (pokemon: RosterPokemon) => void;
  onSavePreset?: (pokemon: RosterPokemon) => void;
  savingPreset?: boolean;
}

const STAT_KEYS: [string, string][] = [
  ["hp", "HP"],
  ["atk", "Atk"],
  ["def", "Def"],
  ["spa", "SpA"],
  ["spd", "SpD"],
  ["spe", "Spe"],
];

function formatSpread(rec: Record<string, number>, defaultVal: number): string[] {
  const byId = new Map(Object.entries(rec).map(([k, v]) => [toId(k), v]));
  const parts: string[] = [];
  for (const [id, label] of STAT_KEYS) {
    const val = byId.get(id);
    if (val !== undefined && val !== defaultVal) parts.push(`${val} ${label}`);
  }
  return parts;
}

/**
 * Ficha compacta de un pokémon del equipo oficial: carta holográfica a la izquierda,
 * detalles del set y acciones ("Editar", "Cambiar por otro", copiar y quitar) a la derecha.
 */
export function PokemonDetailSheet({
  pokemon,
  dex,
  banned,
  closed,
  onClose,
  onEdit,
  onCopy,
  onSwap,
  onRemove,
  onSavePreset,
  savingPreset = false,
}: PokemonDetailSheetProps) {
  const wide = useMediaQuery("(min-width: 768px)");
  const details = useDexDetails();
  const moveType = useCallback(
    (move: string) => details.data?.moves[toId(move)]?.type,
    [details.data],
  );

  const sp = pokemon ? speciesById(dex, pokemon.name) : null;
  const typesStr = pokemon ? (pokemon.types ?? (sp ? sp.types.join(" / ") : null)) : null;
  const mainType = parseTypes(typesStr)[0];
  const accent = mainType && isPokemonType(mainType)
    ? ({ "--primary": `var(--type-${mainType})` } as CSSProperties)
    : undefined;

  const evParts = useMemo(() => (pokemon ? formatSpread(pokemon.evs, 0) : []), [pokemon]);
  const ivParts = useMemo(() => (pokemon ? formatSpread(pokemon.ivs, 31) : []), [pokemon]);

  return (
    <ResponsiveSheet
      open={!!pokemon}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={pokemon?.name ?? ""}
      className="sm:max-w-[700px] [&_[data-slot=dialog-header]]:sr-only"
    >
      {pokemon && (
        <div
          className={
            wide
              ? "grid gap-5 md:grid-cols-[auto_minmax(0,1fr)] md:items-center"
              : "flex flex-col gap-3"
          }
          style={accent}
        >
          <div className="flex justify-center py-1">
            <PokemonHolo
              key={pokemon.pokemon_id}
              pokemon={pokemon}
              dexNum={sp?.num}
              sprite={sp?.spriteid}
              moveType={moveType}
              width={wide ? 205 : 165}
            />
          </div>

          <div className="flex min-w-0 flex-col gap-3">
            <div className={wide ? "pr-7" : undefined}>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-title3 font-semibold text-foreground">{pokemon.name}</h2>
                <Badge variant={pokemon.in_lineup ? "default" : "secondary"}>
                  {pokemon.in_lineup ? "Lineup" : "Banca"}
                </Badge>
                {banned && <Badge variant="destructive">Baneado</Badge>}
              </div>
              <TypeBadges types={typesStr} className="mt-1.5" />
            </div>

            <dl className="grid grid-cols-2 gap-2">
              <MetaTile label="Objeto" value={pokemon.held_item ?? "Sin objeto"} />
              <MetaTile label="Habilidad" value={pokemon.ability ?? "Sin habilidad"} />
              <MetaTile label="Naturaleza" value={pokemon.nature ?? "Neutra"} />
              <MetaTile
                label="Tera Type"
                value={pokemon.tera_type ?? "Tipo primario"}
                typeSlug={pokemon.tera_type ? toId(pokemon.tera_type) : undefined}
              />
            </dl>

            {pokemon.moves.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="text-caption text-muted-foreground">Movimientos</span>
                <ul className="grid grid-cols-2 gap-1.5">
                  {pokemon.moves.map((mv) => {
                    const rawType = moveType(mv);
                    const mvType = rawType ? toId(rawType) : "";
                    return (
                      <li
                        key={mv}
                        className="flex min-w-0 items-center justify-between gap-1.5 rounded-xl bg-secondary/50 px-2.5 py-1.5 text-footnote text-foreground"
                      >
                        <span className="truncate font-medium">{mv}</span>
                        {isPokemonType(mvType) && <TypeBadge type={mvType} className="shrink-0" />}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            <p className="font-card-mono text-caption text-muted-foreground tabular">
              <span>EVs: {evParts.length ? evParts.join(" / ") : "Sin EVs"}</span>
              {ivParts.length > 0 && <span> · IVs: {ivParts.join(" / ")}</span>}
            </p>

            {!closed ? (
              <div className="flex flex-col gap-2">
                <MonActions
                  name={pokemon.name}
                  onEdit={() => {
                    onClose();
                    onEdit(pokemon);
                  }}
                  onCopy={() => onCopy(pokemon)}
                  onSwap={() => {
                    onClose();
                    onSwap(pokemon);
                  }}
                  onRemove={() => {
                    onClose();
                    onRemove(pokemon);
                  }}
                />
                {onSavePreset && (
                  <Button
                    variant="outline"
                    size="lg"
                    className="w-full"
                    disabled={savingPreset}
                    onClick={() => onSavePreset(pokemon)}
                  >
                    <BookmarkPlus /> Guardar como preset
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap gap-2">
                  {onSavePreset && (
                    <Button
                      variant="secondary"
                      size="lg"
                      className="flex-1"
                      disabled={savingPreset}
                      onClick={() => onSavePreset(pokemon)}
                    >
                      <BookmarkPlus /> Guardar como preset
                    </Button>
                  )}
                  <Button variant="secondary" size="lg" className="flex-1" onClick={() => onCopy(pokemon)}>
                    <ClipboardCopy /> Copiar set
                  </Button>
                </div>
                <div className="flex flex-col gap-1">
                  <Button variant="secondary" size="lg" className="w-full" disabled aria-describedby="swap-closed-reason">
                    <ArrowLeftRight /> Cambiar por otro
                  </Button>
                  <p id="swap-closed-reason" className="text-center text-caption text-muted-foreground">
                    El registro está cerrado
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </ResponsiveSheet>
  );
}

function MetaTile({ label, value, typeSlug }: { label: string; value: string; typeSlug?: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-secondary/50 px-2.5 py-2">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 flex items-center gap-1.5 truncate text-footnote font-medium text-foreground">
        {typeSlug && isPokemonType(typeSlug) ? (
          <TypeBadge type={typeSlug} />
        ) : (
          <span className="truncate">{value}</span>
        )}
      </dd>
    </div>
  );
}
