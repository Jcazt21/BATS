import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Bookmark, BookmarkPlus, ClipboardCopy, Loader2, Lock, Plus } from "lucide-react";
import { PageHeader } from "@/components/app/PageHeader";
import { Group, GroupRow } from "@/components/app/Group";
import { PokemonArtwork } from "@/components/app/PokemonArtwork";
import { ResponsiveSheet } from "@/components/app/ResponsiveSheet";
import { Reveal } from "@/components/app/Reveal";
import { SegmentedControl } from "@/components/app/SegmentedControl";
import { EmptyState, ErrorState } from "@/components/app/States";
import { TypeBadges } from "@/components/app/TypeBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { SignInCard } from "@/components/SignInCard";
import { DraftsSection } from "@/components/team/DraftsSection";
import { PokemonDetailSheet } from "@/components/team/PokemonDetailSheet";
import { PresetPickerList } from "@/components/team/PresetPickerList";
import { PresetsSection } from "@/components/team/PresetsSection";
import { cloneLabSet, presetErrorMessage, rosterToLabSet } from "@/components/team/presetValidation";
import { RotationRules } from "@/components/team/RotationRules";
import { RuleErrors } from "@/components/team/RuleErrors";
import { TeamBento } from "@/components/team/TeamBento";
import { TeamSummary } from "@/components/team/TeamSummary";
import { SetEditor } from "@/components/builder/SetEditor";
import { TeamBuilder } from "@/components/builder/TeamBuilder";
import type { LabSet, PokemonPayload, Preset, RosterInfo, RosterPokemon } from "@/lib/api";
import type { DexEssentials } from "@/lib/dex/snapshot";
import { speciesById, toId } from "@/lib/dex/snapshot";
import { useLearnset } from "@/lib/dex/useLearnset";
import { checkSetProblems, type BuilderMon, type RuleSeason } from "@/lib/dex/validate";
import { ApiError } from "@/lib/http";
import { WIDE_ROW } from "@/lib/layout";
import { teamErrorMessage } from "@/lib/dex/ruleMessages";
import {
  useActiveSeason, useAddPokemon, useCreatePreset, useDexEssentials, useDrafts, useEditSet, useMe, usePlayerBans, usePresets,
  useRegisterTeam, useRemovePokemon, useRoster, useRotationHistory, useSwapPokemon,
} from "@/lib/queries";
import { clearDraft, draftKey } from "@/lib/draft";
import { useSession } from "@/lib/session";
import { toPaste } from "@/lib/showdown";
import { useToast } from "@/lib/toast";
import { fmtDateShort } from "@/lib/format";
import { cn } from "@/lib/utils";

type TeamTab = "official" | "lab";

function toBuilderMon(p: RosterPokemon): BuilderMon {
  return {
    species: p.name, held_item: p.held_item, ability: p.ability, nature: p.nature, tera_type: p.tera_type,
    moves: p.moves, evs: p.evs, ivs: p.ivs,
  };
}

/** Los metadatos (color/generación/egg groups/tipos) salen del dex local; la API los vuelve a
 *  resolver del lado del servidor (bats_core.dex.resolve_entries) — lo que viaje aquí es orientativo. */
function toPayload(dex: DexEssentials, mon: BuilderMon): PokemonPayload {
  const sp = speciesById(dex, mon.species);
  return {
    name: sp?.name ?? mon.species, national_dex: sp?.num ?? null, types: sp ? sp.types.join(" / ") : null,
    sprite_url: null, held_item: mon.held_item, ability: mon.ability, nature: mon.nature, tera_type: mon.tera_type,
    moves: mon.moves, evs: mon.evs, ivs: mon.ivs, color: sp?.color ?? null, generation: sp?.gen ?? null,
    egg_groups: sp?.eggGroups ?? [],
  };
}

export function TeamPage() {
  const { session, loading } = useSession();
  const season = useActiveSeason();
  const roster = useRoster();
  const dex = useDexEssentials();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab: TeamTab = searchParams.get("tab") === "lab" ? "lab" : "official";
  const closed = !!season.data?.restrictions?.registration_closed;

  function setTab(next: TeamTab) {
    setSearchParams((cur) => {
      const params = new URLSearchParams(cur);
      if (next === "lab") params.set("tab", "lab");
      else params.delete("tab");
      return params;
    }, { replace: true });
  }

  let body;
  // Nunca en blanco: mientras se resuelve sesión, dex o equipo hay un esqueleto del tamaño de la lista.
  const cargando = loading || (!!session && (dex.isPending || (tab === "official" && !dex.isError && roster.isPending)));
  if (cargando) body = <Group loading loadingRows={4} />;
  else if (!session) {
    body = <div className="flex justify-center"><SignInCard title="Tu equipo" description="Inicia sesión con el correo con el que te registró el admin." /></div>;
  } else if (dex.isError) {
    body = <ErrorState error={dex.error} onRetry={() => dex.refetch()} />;
  } else if (tab === "lab") {
    body = <LabView dex={dex.data!} roster={roster.isError ? undefined : roster.data} closed={closed} />;
  } else if (roster.isError) {
    const status = roster.error instanceof ApiError ? roster.error.status : 0;
    body =
      status === 404 ? (closed
        ? <EmptyState icon={<Lock strokeWidth={1.25} />} title="El registro está cerrado" description="No registraste un equipo a tiempo. Habla con el administrador." />
        : <Register dex={dex.data!} maxSize={season.data?.max_team_size ?? 8} />)
      : status === 403 ? <EmptyState title="Tu cuenta no está en esta temporada" description="Pídele al administrador que te agregue a la whitelist." />
      : <ErrorState error={roster.error} onRetry={() => roster.refetch()} />;
  } else {
    body = <RosterView closed={closed} dex={dex.data!} />;
  }

  return (
    <div className={`flex flex-col gap-8 ${WIDE_ROW}`}>
      <PageHeader
        eyebrow={season.data ? `${season.data.season_name} · hasta ${season.data.max_team_size} pokémon` : undefined}
        title="Mi equipo"
        subtitle="Registra tu pool, comprueba las reglas en vivo y consulta tus rotaciones."
      />
      {!loading && !!session && (
        <div>
          <SegmentedControl
            value={tab}
            onChange={setTab}
            label="Secciones de Mi equipo"
            options={[
              { value: "official", label: "Equipo oficial" },
              { value: "lab", label: "Laboratorio" },
            ]}
          />
        </div>
      )}
      {cargando ? body : <Reveal key={tab}>{body}</Reveal>}
    </div>
  );
}

// ── Laboratorio ───────────────────────────────────────────────────────────────

function LabView({ dex, roster, closed }: { dex: DexEssentials; roster?: RosterInfo; closed: boolean }) {
  const season = useActiveSeason();
  const bans = usePlayerBans();
  const swap = useSwapPokemon();
  const createPreset = useCreatePreset();
  const { toast } = useToast();
  const banned = useMemo(() => new Set((bans.data ?? []).map((b) => b.name.toLowerCase())), [bans.data]);
  const ruleSeason: RuleSeason = useMemo(() => ({
    type_of_month: season.data?.type_of_month,
    max_team_size: 6,
    restrictions: season.data?.restrictions ?? {},
  }), [season.data]);

  const [swapIn, setSwapIn] = useState<LabSet | null>(null);
  const [swapOut, setSwapOut] = useState<RosterPokemon | null>(null);
  const [savedOutId, setSavedOutId] = useState<number | null>(null);
  const [swapError, setSwapError] = useState<string | null>(null);

  const swapInSpecies = swapIn ? speciesById(dex, swapIn.species) : null;

  function closeSwapIn() {
    setSwapIn(null);
    setSwapOut(null);
    setSavedOutId(null);
    setSwapError(null);
  }

  async function saveOutAsPreset(pokemon: RosterPokemon) {
    try {
      await createPreset.mutateAsync({ name: null, set: rosterToLabSet(pokemon) });
      setSavedOutId(pokemon.pokemon_id);
      toast({ title: "Set guardado como preset", description: `${pokemon.name} está disponible en Laboratorio.`, tone: "success" });
    } catch (err) {
      toast({ title: "No se pudo guardar el preset", description: presetErrorMessage(err), tone: "error" });
    }
  }

  async function confirmSwapIn() {
    if (!swapIn || !swapOut) return;
    setSwapError(null);
    try {
      await swap.mutateAsync({ removeId: swapOut.pokemon_id, add: toPayload(dex, cloneLabSet(swapIn)) });
      closeSwapIn();
      toast({ title: "Pokémon reemplazado", tone: "success" });
    } catch (err) {
      const msg = teamErrorMessage(err);
      setSwapError(msg);
      toast({ title: "No se pudo reemplazar", description: msg, tone: "error" });
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <PresetsSection dex={dex} banned={banned} />
      <DraftsSection
        dex={dex}
        banned={banned}
        season={ruleSeason}
        roster={roster}
        closed={closed}
        onSwapFromDraft={(mon) => {
          setSwapOut(null);
          setSavedOutId(null);
          setSwapError(null);
          setSwapIn(mon);
        }}
      />

      {/* Atajo "Cambiar por otro" desde un boceto: el set entrante ya viene cargado */}
      <ResponsiveSheet
        open={!!swapIn && !!roster}
        onOpenChange={(open) => {
          if (!open) closeSwapIn();
        }}
        title={`Meter a ${swapInSpecies?.name ?? swapIn?.species ?? ""} en tu pool`}
        description="Elige qué pokémon de tu pool sale. El set del boceto ya está cargado."
      >
        {swapIn && roster && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center gap-3 rounded-2xl bg-secondary/40 p-3 ring-1 ring-border">
              <div className="grid size-12 shrink-0 place-items-center">
                <PokemonArtwork name={swapInSpecies?.name ?? swapIn.species} dexNum={swapInSpecies?.num} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-subhead font-semibold text-foreground">
                    {swapInSpecies?.name ?? swapIn.species}
                  </span>
                  <TypeBadges types={swapInSpecies ? swapInSpecies.types.join(" / ") : null} />
                </div>
                <p className="truncate text-caption text-muted-foreground">
                  {[swapIn.held_item, swapIn.ability, swapIn.nature].filter(Boolean).join(" · ") || "Sin detalles"}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-footnote font-medium text-foreground">¿Cuál sale de tu pool?</span>
              <ul className="flex flex-col gap-1.5" aria-label="Pokémon de tu pool">
                {roster.pool.map((p) => {
                  const sp = speciesById(dex, p.name);
                  const selected = swapOut?.pokemon_id === p.pokemon_id;
                  return (
                    <li key={p.pokemon_id}>
                      <button
                        type="button"
                        aria-pressed={selected}
                        onClick={() => {
                          setSwapOut(p);
                          setSwapError(null);
                        }}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          selected
                            ? "bg-secondary ring-2 ring-primary"
                            : "bg-secondary/40 hover:bg-secondary",
                        )}
                      >
                        <div className="grid size-10 shrink-0 place-items-center">
                          <PokemonArtwork name={p.name} dexNum={sp?.num} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-subhead font-semibold text-foreground">{p.name}</span>
                            <Badge variant={p.in_lineup ? "default" : "secondary"}>
                              {p.in_lineup ? "Lineup" : "Banca"}
                            </Badge>
                          </div>
                          <p className="truncate text-caption text-muted-foreground">
                            {[p.held_item, p.nature].filter(Boolean).join(" · ") || "Sin detalles"}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            {swapOut && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-warning-soft px-3 py-2.5 text-footnote">
                <span className="flex items-center gap-1.5 text-foreground">
                  <BookmarkPlus className="size-4 shrink-0 text-warning" aria-hidden />
                  ¿Guardar el set actual de {swapOut.name} como preset?
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={savedOutId === swapOut.pokemon_id || createPreset.isPending}
                  onClick={() => void saveOutAsPreset(swapOut)}
                >
                  {savedOutId === swapOut.pokemon_id ? "Guardado" : "Guardar"}
                </Button>
              </div>
            )}

            {swapError && (
              <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-footnote text-destructive">
                {swapError}
              </p>
            )}

            <Button
              size="lg"
              disabled={!swapOut || swap.isPending}
              onClick={() => void confirmSwapIn()}
            >
              {swap.isPending ? (
                <><Loader2 className="animate-spin" /> Reemplazando…</>
              ) : swapOut ? (
                `Reemplazar a ${swapOut.name}`
              ) : (
                "Elige un pokémon para reemplazar"
              )}
            </Button>
          </div>
        )}
      </ResponsiveSheet>
    </div>
  );
}

// ── Registro ──────────────────────────────────────────────────────────────────

function Register({ dex, maxSize }: { dex: DexEssentials; maxSize: number }) {
  const season = useActiveSeason();
  const bans = usePlayerBans();
  const presets = usePresets();
  const drafts = useDrafts();
  const register = useRegisterTeam();
  const me = useMe();
  const { toast } = useToast();
  const [dirty, setDirty] = useState(false);
  const banned = useMemo(() => new Set((bans.data ?? []).map((b) => b.name.toLowerCase())), [bans.data]);
  const ruleSeason: RuleSeason = useMemo(() => ({
    type_of_month: season.data?.type_of_month, max_team_size: maxSize, restrictions: season.data?.restrictions ?? {},
  }), [season.data, maxSize]);
  // Sin temporada o sin usuario no hay clave estable: se trabaja sin borrador.
  const key = season.data && me.data ? draftKey(season.data.season_id, me.data.username) : undefined;
  // El borrador se restaura al montar TeamBuilder: hay que esperar a tener la clave (si me falla, sin borrador).
  const waitingKey = me.isPending || season.isPending;

  // Avisa del navegador al cerrar o recargar la pestaña con cambios sin registrar.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  return (
    <div className="mx-auto w-full max-w-4xl">
      {waitingKey ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-36 rounded-2xl" />
          <Skeleton className="h-36 rounded-2xl" />
        </div>
      ) : (
        <TeamBuilder
          key={key ?? "sin-borrador"}
          dex={dex} initial={[]} season={ruleSeason} banned={banned} maxSize={maxSize}
          presets={presets.data ?? []}
          drafts={drafts.data ?? []}
          draftKey={key} onDirtyChange={setDirty}
          saveLabel="Registrar equipo"
          onSave={async (team) => {
            await register.mutateAsync(team.map((m) => toPayload(dex, m)));
            toast({ title: "Equipo registrado", tone: "success" });
          }}
        />
      )}
    </div>
  );
}

// ── Equipo registrado ─────────────────────────────────────────────────────────

function RosterView({ closed, dex }: { closed: boolean; dex: DexEssentials }) {
  const roster = useRoster();
  const season = useActiveSeason();
  const bans = usePlayerBans();
  const history = useRotationHistory();
  const remove = useRemovePokemon();
  const swap = useSwapPokemon();
  const add = useAddPokemon();
  const presets = usePresets();
  const createPreset = useCreatePreset();
  const me = useMe();
  const { toast } = useToast();

  // Borradores de agregar/reemplazar: clave con contexto, para que descartar la hoja sin querer no pierda trabajo.
  const baseKey = season.data && me.data ? draftKey(season.data.season_id, me.data.username) : undefined;
  const addKey = baseKey && `${baseKey}:add`;
  const swapKey = (id: number) => baseKey && `${baseKey}:swap:${id}`;
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [removing, setRemoving] = useState<RosterPokemon | null>(null);
  const [swapping, setSwapping] = useState<RosterPokemon | null>(null);
  const [savedSwapId, setSavedSwapId] = useState<number | null>(null);
  const [swapError, setSwapError] = useState<string | null>(null);
  const [editing, setEditing] = useState<RosterPokemon | null>(null);
  const [adding, setAdding] = useState(false);
  const [addDirty, setAddDirty] = useState(false);
  const [swapDirty, setSwapDirty] = useState(false);
  const [editDirty, setEditDirty] = useState(false);
  // Cierre pendiente de confirmar porque el sheet tiene cambios sin guardar.
  const [discard, setDiscard] = useState<(() => void) | null>(null);

  const closeAdd = () => { setAdding(false); setAddDirty(false); if (addKey) clearDraft(addKey); };
  const closeSwap = () => {
    if (swapping) { const k = swapKey(swapping.pokemon_id); if (k) clearDraft(k); }
    setSwapping(null);
    setSwapDirty(false);
    setSwapError(null);
    setSavedSwapId(null);
  };
  const closeEdit = () => { setEditing(null); setEditDirty(false); };
  /** Cierra ya si no hay cambios; si los hay, pide confirmación primero. */
  const guardClose = (dirty: boolean, close: () => void) => { if (dirty) setDiscard(() => close); else close(); };

  const r = roster.data!;
  const selected = useMemo(
    () => (selectedId !== null ? r.pool.find((p) => p.pokemon_id === selectedId) ?? null : null),
    [r.pool, selectedId],
  );
  const banned = useMemo(() => new Set((bans.data ?? []).map((b) => b.name.toLowerCase())), [bans.data]);
  const room = r.max_team_size - r.pool.length;
  const ruleSeason: RuleSeason = useMemo(() => ({
    type_of_month: season.data?.type_of_month, max_team_size: r.max_team_size, restrictions: season.data?.restrictions ?? {},
  }), [season.data, r.max_team_size]);
  const contextWithout = (id?: number): BuilderMon[] => r.pool.filter((p) => p.pokemon_id !== id).map(toBuilderMon);
  const poolSpeciesIds = useMemo(
    () => new Set(r.pool.map((p) => speciesById(dex, p.name)?.id ?? toId(p.name))),
    [r.pool, dex],
  );
  const rotations = history.data?.rotations ?? [];

  async function saveAsPreset(pokemon: RosterPokemon, fromSwap = false) {
    try {
      await createPreset.mutateAsync({ name: null, set: rosterToLabSet(pokemon) });
      if (fromSwap) setSavedSwapId(pokemon.pokemon_id);
      toast({ title: "Set guardado como preset", description: `${pokemon.name} está disponible en Laboratorio.`, tone: "success" });
    } catch (err) {
      toast({ title: "No se pudo guardar el preset", description: presetErrorMessage(err), tone: "error" });
    }
  }

  async function swapWithPreset(preset: Preset) {
    if (!swapping) return;
    setSwapError(null);
    try {
      await swap.mutateAsync({ removeId: swapping.pokemon_id, add: toPayload(dex, cloneLabSet(preset.set)) });
      closeSwap();
      toast({ title: "Pokémon reemplazado", tone: "success" });
    } catch (err) {
      const msg = teamErrorMessage(err);
      setSwapError(msg);
      toast({ title: "No se pudo reemplazar", description: msg, tone: "error" });
    }
  }

  async function copy(mons: RosterPokemon[] = r.pool) {
    const paste = mons.map((p) => toPaste(p)).join("\n\n");
    const que = mons.length === 1 ? mons[0].name : "Tu equipo";
    try { await navigator.clipboard.writeText(paste); toast({ title: "Copiado", description: `${que} está en el portapapeles en formato Showdown.`, tone: "success" }); }
    catch { toast({ title: "No se pudo copiar", tone: "error" }); }
  }

  return (
    <div className="flex flex-col gap-8">
      <TeamSummary mons={r.pool} validation={r.validation} />

      {r.validation.state === "errors" && (
        <RuleErrors title="Showdown encontró problemas en tu equipo registrado:" errors={r.validation.errors}
          target={(e) => {
            if (closed) return undefined;
            const p = r.pool.find((m) => e.toLowerCase().includes(m.name.toLowerCase()));
            return p ? () => setEditing(p) : undefined;
          }} />
      )}

      <section aria-label="Pool del equipo" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <h2 className="text-title3">Pool</h2>
            <span className="font-card-mono text-subhead text-muted-foreground tabular">
              {r.pool.length}/{r.max_team_size}
            </span>
            {closed && <Badge variant="warning"><Lock /> Registro cerrado</Badge>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => void copy()}><ClipboardCopy /> Copiar equipo</Button>
            {!closed && room > 0 && <Button size="sm" onClick={() => setAdding(true)}><Plus /> Agregar</Button>}
          </div>
        </div>

        <TeamBento
          roster={r}
          dex={dex}
          banned={banned}
          onSelect={(p) => setSelectedId(p.pokemon_id)}
        />
      </section>

      <div className="grid gap-8 lg:grid-cols-2">
        <section aria-label="Reglas de rotación" className="flex flex-col gap-3">
          <h2 className="flex items-baseline gap-2 border-b border-border pb-2 text-title3">
            Rotaciones
            <span className="font-card-mono text-subhead text-muted-foreground tabular">
              {r.rotations_remaining}/{r.max_rotations}
            </span>
          </h2>
          <div className="rounded-2xl bg-card p-5 shadow-sm ring-1 ring-border">
            <RotationRules maxRotations={r.max_rotations} />
          </div>
        </section>

        <section aria-label="Historial de rotaciones" className="flex flex-col gap-3">
          <h2 className="flex items-baseline gap-2 border-b border-border pb-2 text-title3">
            Historial de rotaciones
            <span className="font-card-mono text-subhead text-muted-foreground tabular">
              {rotations.length}
            </span>
          </h2>
          <Group>
            {history.isPending ? <div className="p-4"><Skeleton className="h-16" /></div> :
              !rotations.length ? <EmptyState title="Aún no has rotado" description="Tu lineup inicial se fija con tu primera batalla." /> :
              rotations.map((rot) => (
                <GroupRow key={rot.change_number}
                  title={`Rotación ${rot.change_number}`}
                  subtitle={<>{rot.removed.length > 0 && <>sale {rot.removed.join(", ")}</>}{rot.removed.length > 0 && rot.added.length > 0 && " · "}{rot.added.length > 0 && <>entra {rot.added.join(", ")}</>}</>}
                  trailing={<span className="font-card-mono text-caption text-muted-foreground tabular">{fmtDateShort(rot.changed_at)}</span>} />
              ))}
          </Group>
        </section>
      </div>

      {/* Ficha del pokémon */}
      <PokemonDetailSheet
        pokemon={selected}
        dex={dex}
        banned={selected ? banned.has(selected.name.toLowerCase()) : false}
        closed={closed}
        onClose={() => setSelectedId(null)}
        onEdit={(p) => setEditing(p)}
        onCopy={(p) => void copy([p])}
        onSwap={(p) => setSwapping(p)}
        onRemove={(p) => setRemoving(p)}
        onSavePreset={(p) => void saveAsPreset(p)}
        savingPreset={createPreset.isPending}
      />

      {/* Quitar */}
      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Quitar a {removing?.name}?</AlertDialogTitle>
            <AlertDialogDescription>Saldrá de tu pool. Podrás agregarlo de nuevo mientras el registro siga abierto.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={remove.isPending} onClick={async (e) => {
              e.preventDefault();
              try { await remove.mutateAsync(removing!.pokemon_id); setRemoving(null); }
              catch (err) { toast({ title: "No se pudo quitar", description: teamErrorMessage(err), tone: "error" }); }
            }}>Quitar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Editar set */}
      <ResponsiveSheet
        open={!!editing} onOpenChange={(o) => !o && guardClose(editDirty, closeEdit)}
        title={`Editar el set de ${editing?.name ?? ""}`}
        description="Objeto, habilidad, naturaleza, tera, movimientos, EVs e IVs. No consume cambios."
      >
        {editing && <EditSetForm dex={dex} pokemon={editing} onDone={closeEdit} onDirtyChange={setEditDirty} />}
      </ResponsiveSheet>

      {/* Agregar */}
      <ResponsiveSheet open={adding} onOpenChange={(o) => (o ? setAdding(true) : guardClose(addDirty, closeAdd))} title="Agregar pokémon" description={`Te caben ${room} más.`}>
        <TeamBuilder
          dex={dex} initial={[]} context={contextWithout()} season={ruleSeason} banned={banned} maxSize={room}
          presets={presets.data ?? []}
          saveLabel="Agregar al equipo" inline draftKey={addKey} onDirtyChange={setAddDirty}
          onSave={async (team) => {
            await add.mutateAsync(team.map((m) => toPayload(dex, m)));
            closeAdd();
            toast({ title: "Pokémon agregados", tone: "success" });
          }}
        />
      </ResponsiveSheet>

      {/* Reemplazar */}
      <ResponsiveSheet
        open={!!swapping} onOpenChange={(o) => !o && guardClose(swapDirty, closeSwap)}
        title={`Reemplazar a ${swapping?.name ?? ""}`}
        description="Elige el pokémon nuevo. El cambio es atómico: si algo falla, no se quita nada."
      >
        {swapping && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-warning-soft px-3 py-2.5 text-footnote">
              <span className="flex items-center gap-1.5 text-foreground">
                <BookmarkPlus className="size-4 shrink-0 text-warning" aria-hidden />
                ¿Guardar el set actual de {swapping.name} como preset?
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={savedSwapId === swapping.pokemon_id || createPreset.isPending}
                onClick={() => void saveAsPreset(swapping, true)}
              >
                {savedSwapId === swapping.pokemon_id ? "Guardado" : "Guardar"}
              </Button>
            </div>

            {swapError && (
              <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-footnote text-destructive">
                {swapError}
              </p>
            )}

            <Tabs defaultValue="presets">
              <TabsList className="w-full">
                <TabsTrigger value="presets">Mis presets</TabsTrigger>
                <TabsTrigger value="search">Buscar Pokémon</TabsTrigger>
              </TabsList>
              <TabsContent value="presets" className="pt-2">
                <PresetPickerList
                  presets={presets.data ?? []}
                  dex={dex}
                  banned={banned}
                  disabledSpeciesIds={poolSpeciesIds}
                  busy={swap.isPending}
                  onSelect={(preset) => void swapWithPreset(preset)}
                />
              </TabsContent>
              <TabsContent value="search" className="pt-2">
                <TeamBuilder
                  dex={dex} initial={[]} context={contextWithout(swapping.pokemon_id)} season={ruleSeason} banned={banned} maxSize={1}
                  saveLabel="Reemplazar" inline draftKey={swapKey(swapping.pokemon_id)} onDirtyChange={setSwapDirty}
                  onSave={async (team) => {
                    await swap.mutateAsync({ removeId: swapping.pokemon_id, add: toPayload(dex, team[0]) });
                    closeSwap();
                    toast({ title: "Pokémon reemplazado", tone: "success" });
                  }}
                />
              </TabsContent>
            </Tabs>
          </div>
        )}
      </ResponsiveSheet>

      {/* Cerrar un sheet con cambios sin guardar */}
      <AlertDialog open={!!discard} onOpenChange={(o) => !o && setDiscard(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Descartar los cambios?</AlertDialogTitle>
            <AlertDialogDescription>Lo que armaste y no guardaste se perderá.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Seguir editando</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => { discard?.(); setDiscard(null); }}>Descartar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function EditSetForm({ dex, pokemon, onDone, onDirtyChange }: {
  dex: DexEssentials; pokemon: RosterPokemon; onDone: () => void; onDirtyChange: (dirty: boolean) => void;
}) {
  const [mon, setMon] = useState<BuilderMon>(() => toBuilderMon(pokemon));
  const editSet = useEditSet();
  const presets = usePresets();
  const { toast } = useToast();
  const dirty = JSON.stringify(mon) !== JSON.stringify(toBuilderMon(pokemon));
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  const species = speciesById(dex, mon.species);
  const { learnset, error: learnsetError } = useLearnset(species?.id ?? null);
  const problems = checkSetProblems(dex, learnset, mon);
  // Sin learnset (cargando o fallido) no se puede garantizar que los movimientos sean legales.
  const learnsetReady = learnset !== null && !learnsetError;

  const targetId = speciesById(dex, pokemon.name)?.id ?? toId(pokemon.name);
  const matchingPresets = useMemo(
    () => (presets.data ?? []).filter((p) => (speciesById(dex, p.set.species)?.id ?? toId(p.set.species)) === targetId),
    [presets.data, dex, targetId],
  );

  async function save() {
    try {
      await editSet.mutateAsync({ pokemonId: pokemon.pokemon_id, payload: toPayload(dex, mon) });
      toast({ title: "Set actualizado", tone: "success" });
      onDone();
    } catch (e) {
      toast({ title: "No se pudo guardar", description: teamErrorMessage(e), tone: "error" });
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {matchingPresets.length > 0 && (
        <div role="group" aria-label={`Presets de ${pokemon.name}`} className="flex flex-col gap-2 rounded-2xl bg-secondary/40 p-3">
          <span className="flex items-center gap-1.5 text-caption font-medium text-muted-foreground">
            <Bookmark className="size-3.5" aria-hidden /> Aplicar un preset de {pokemon.name}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {matchingPresets.map((preset) => (
              <Button
                key={preset.preset_id}
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setMon(cloneLabSet(preset.set, pokemon.name))}
              >
                {preset.name || pokemon.name}
              </Button>
            ))}
          </div>
        </div>
      )}
      <SetEditor mon={mon} dex={dex} onChange={setMon} problems={problems} />
      <Button size="lg" disabled={!learnsetReady || problems.length > 0 || editSet.isPending} onClick={() => void save()}>
        {editSet.isPending ? <><Loader2 className="animate-spin" /> Guardando…</> : "Guardar cambios"}
      </Button>
    </div>
  );
}
