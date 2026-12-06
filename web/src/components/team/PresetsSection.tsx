import { useMemo, useState, type CSSProperties } from "react";
import { AlertTriangle, Bookmark, ClipboardCopy, Import, Loader2, MoreHorizontal, Pencil, Plus, Tag, Trash2 } from "lucide-react";
import { Group } from "@/components/app/Group";
import { PokemonArtwork } from "@/components/app/PokemonArtwork";
import { ResponsiveSheet } from "@/components/app/ResponsiveSheet";
import { EmptyState, ErrorState } from "@/components/app/States";
import { TypeBadges } from "@/components/app/TypeBadge";
import { PasteIO } from "@/components/builder/PasteIO";
import { SetEditor } from "@/components/builder/SetEditor";
import { SpeciesPicker } from "@/components/builder/SpeciesPicker";
import MagicBento, { type MagicBentoItem } from "@/components/effects/MagicBento";
import { checkPreset, cloneLabSet, presetErrorMessage } from "@/components/team/presetValidation";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useMediaQuery } from "@/hooks/use-media-query";
import type { Preset } from "@/lib/api";
import { speciesById, type DexEssentials } from "@/lib/dex/snapshot";
import { useLearnset, useLearnsets } from "@/lib/dex/useLearnset";
import type { BuilderMon } from "@/lib/dex/validate";
import { parseTypes } from "@/lib/pokemon-types";
import { useCreatePreset, useDeletePreset, usePresets, useUpdatePreset } from "@/lib/queries";
import { toPaste } from "@/lib/showdown";
import { useToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import "./TeamBento.css";

type PresetFilter = "all" | "valid" | "problems";

const FILTERS: { value: PresetFilter; label: string }[] = [
  { value: "all", label: "Todos" },
  { value: "valid", label: "Válidos esta temporada" },
  { value: "problems", label: "Con problemas" },
];

type EditorState =
  | { mode: "create"; name: string; mon: BuilderMon }
  | { mode: "edit"; presetId: number; name: string; mon: BuilderMon };

interface PresetsSectionProps {
  dex: DexEssentials;
  banned: Set<string>;
}

/**
 * Sección "Presets" de la pestaña Laboratorio: muestra los sets guardados del jugador,
 * permite filtrarlos por validez contra la temporada activa, crear/editar con SetEditor,
 * importar pastes de Showdown, renombrar y borrar con confirmación.
 */
export function PresetsSection({ dex, banned }: PresetsSectionProps) {
  const wide = useMediaQuery("(min-width: 1024px)");
  const presets = usePresets();
  const createPreset = useCreatePreset();
  const updatePreset = useUpdatePreset();
  const deletePreset = useDeletePreset();
  const { toast } = useToast();

  const [filter, setFilter] = useState<PresetFilter>("all");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [renaming, setRenaming] = useState<{ preset: Preset; name: string } | null>(null);
  const [deleting, setDeleting] = useState<Preset | null>(null);

  const items = useMemo(() => presets.data ?? [], [presets.data]);
  const speciesIds = useMemo(
    () => items.map((p) => speciesById(dex, p.set.species)?.id).filter((id): id is string => !!id),
    [dex, items],
  );
  const learnsets = useLearnsets(speciesIds);

  const evaluated = useMemo(
    () =>
      items.map((preset) => {
        const sp = speciesById(dex, preset.set.species);
        const learnset = sp ? (learnsets.map[sp.id] ?? null) : null;
        return {
          preset,
          species: sp,
          check: checkPreset(dex, learnset, preset.set, banned),
        };
      }),
    [items, dex, learnsets.map, banned],
  );

  const filtered = useMemo(() => {
    if (filter === "valid") return evaluated.filter((e) => e.check.warnings.length === 0);
    if (filter === "problems") return evaluated.filter((e) => e.check.warnings.length > 0);
    return evaluated;
  }, [evaluated, filter]);

  const editorSpecies = editor ? speciesById(dex, editor.mon.species) : null;
  const { learnset: editorLearnset } = useLearnset(editorSpecies?.id ?? null);
  const editorCheck = useMemo(
    () => (editor ? checkPreset(dex, editorLearnset, editor.mon, banned) : null),
    [dex, editorLearnset, editor, banned],
  );

  function openCreateWithSpecies(speciesName: string) {
    setPickerOpen(false);
    setEditor({
      mode: "create",
      name: "",
      mon: {
        species: speciesName,
        held_item: null,
        ability: null,
        nature: null,
        tera_type: null,
        moves: [],
        evs: {},
        ivs: {},
      },
    });
  }

  function openEdit(preset: Preset) {
    setEditor({
      mode: "edit",
      presetId: preset.preset_id,
      name: preset.name ?? "",
      mon: cloneLabSet(preset.set),
    });
  }

  async function saveEditor() {
    if (!editor) return;
    const trimmed = editor.name.trim();
    const payload = { name: trimmed ? trimmed : null, set: editor.mon };
    try {
      if (editor.mode === "create") {
        await createPreset.mutateAsync(payload);
        toast({ title: "Preset creado", tone: "success" });
      } else {
        await updatePreset.mutateAsync({ presetId: editor.presetId, payload });
        toast({ title: "Preset actualizado", tone: "success" });
      }
      setEditor(null);
    } catch (err) {
      toast({ title: "No se pudo guardar el preset", description: presetErrorMessage(err), tone: "error" });
    }
  }

  async function saveRename() {
    if (!renaming) return;
    const trimmed = renaming.name.trim();
    try {
      await updatePreset.mutateAsync({
        presetId: renaming.preset.preset_id,
        payload: { name: trimmed ? trimmed : null, set: renaming.preset.set },
      });
      toast({ title: "Preset renombrado", tone: "success" });
      setRenaming(null);
    } catch (err) {
      toast({ title: "No se pudo renombrar", description: presetErrorMessage(err), tone: "error" });
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await deletePreset.mutateAsync(deleting.preset_id);
      toast({ title: "Preset borrado", tone: "success" });
      setDeleting(null);
    } catch (err) {
      toast({ title: "No se pudo borrar", description: presetErrorMessage(err), tone: "error" });
    }
  }

  async function importFromShowdown(mons: BuilderMon[]) {
    setImporting(true);
    let saved = 0;
    try {
      for (const mon of mons) {
        await createPreset.mutateAsync({ name: null, set: mon });
        saved++;
      }
      setImportOpen(false);
      toast({
        title: saved === 1 ? "1 preset importado" : `${saved} presets importados`,
        tone: "success",
      });
    } catch (err) {
      toast({
        title: saved > 0 ? `Se importaron ${saved} antes del error` : "No se pudieron importar",
        description: presetErrorMessage(err),
        tone: "error",
      });
    } finally {
      setImporting(false);
    }
  }

  async function copyPreset(preset: Preset) {
    const sp = speciesById(dex, preset.set.species);
    const paste = toPaste({
      name: sp?.name ?? preset.set.species,
      held_item: preset.set.held_item,
      ability: preset.set.ability,
      nature: preset.set.nature,
      tera_type: preset.set.tera_type,
      evs: preset.set.evs,
      ivs: preset.set.ivs,
      moves: preset.set.moves,
    });
    try {
      await navigator.clipboard.writeText(paste);
      toast({ title: "Copiado", description: `${preset.name || sp?.name || preset.set.species} está en el portapapeles.`, tone: "success" });
    } catch {
      toast({ title: "No se pudo copiar", tone: "error" });
    }
  }

  const bentoItems: MagicBentoItem[] = filtered.map(({ preset, species: sp, check }) => {
    const typesStr = sp ? sp.types.join(" / ") : null;
    const primary = parseTypes(typesStr)[0];
    const typeVar = primary ? `var(--type-${primary})` : "var(--primary)";
    const displayName = preset.name || sp?.name || preset.set.species;
    const details = [preset.set.held_item, preset.set.ability, preset.set.nature].filter(Boolean).join(" · ");
    const valid = check.warnings.length === 0;

    return {
      id: preset.preset_id,
      label: displayName,
      className: "team-bento-cell",
      style: { "--mb-glow": typeVar } as CSSProperties,
      content: (
        <div
          style={{ "--cell-type": typeVar } as CSSProperties}
          className="team-bento-mon flex size-full min-w-0 flex-col justify-between gap-2.5 p-3.5"
        >
          <div className="flex items-start gap-2.5">
            <button
              type="button"
              onClick={() => openEdit(preset)}
              aria-label={`Editar ${displayName}`}
              className="flex min-w-0 flex-1 items-start gap-3 rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="grid size-14 shrink-0 place-items-center">
                <PokemonArtwork
                  name={sp?.name ?? preset.set.species}
                  dexNum={sp?.num}
                  className="drop-shadow-[0_6px_10px_oklch(0_0_0/0.35)]"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-subhead font-semibold text-foreground">{displayName}</p>
                {preset.name && sp && (
                  <p className="truncate text-caption text-muted-foreground">{sp.name}</p>
                )}
                <p className="truncate text-footnote text-muted-foreground">{details || "Sin detalles"}</p>
                <p className="mt-0.5 truncate text-caption text-muted-foreground">
                  {preset.set.moves.length ? preset.set.moves.join(" · ") : "Sin movimientos"}
                </p>
              </div>
            </button>

            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="ghost" size="icon-sm" aria-label={`Acciones de ${displayName}`} />}
              >
                <MoreHorizontal />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-auto min-w-40">
                <DropdownMenuItem className="min-h-10 text-subhead" onClick={() => openEdit(preset)}>
                  <Pencil /> Editar
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="min-h-10 text-subhead"
                  onClick={() => setRenaming({ preset, name: preset.name ?? "" })}
                >
                  <Tag /> Renombrar
                </DropdownMenuItem>
                <DropdownMenuItem className="min-h-10 text-subhead" onClick={() => void copyPreset(preset)}>
                  <ClipboardCopy /> Copiar set
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="min-h-10 text-subhead"
                  variant="destructive"
                  onClick={() => setDeleting(preset)}
                >
                  <Trash2 /> Borrar
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-separator pt-2">
            {valid ? (
              <p className="text-caption font-medium text-success">✓ Válido</p>
            ) : (
              <p className="flex min-w-0 items-start gap-1 text-caption font-medium text-warning">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                <span className="truncate" title={check.warnings.join(" · ")}>
                  {check.warnings[0]}
                  {check.warnings.length > 1 ? ` (+${check.warnings.length - 1})` : ""}
                </span>
              </p>
            )}
            <TypeBadges types={typesStr} className="shrink-0" />
          </div>
        </div>
      ),
    };
  });

  const busySave = createPreset.isPending || updatePreset.isPending;

  return (
    <section aria-label="Presets" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-2">
        <div className="flex items-baseline gap-2.5">
          <h2 className="text-title3">Presets</h2>
          <span className="font-card-mono text-subhead text-muted-foreground tabular">
            · {items.length}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => setImportOpen(true)}>
            <Import /> Importar de Showdown
          </Button>
          <Button size="sm" onClick={() => setPickerOpen(true)}>
            <Plus /> Nuevo preset
          </Button>
        </div>
      </div>

      {items.length > 0 && (
        <div role="group" aria-label="Filtrar presets" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => {
            const active = filter === f.value;
            return (
              <button
                key={f.value}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(f.value)}
                className={cn(
                  "rounded-full px-3 py-1 text-footnote font-medium transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-foreground text-background"
                    : "bg-secondary text-muted-foreground hover:text-foreground",
                )}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      )}

      {presets.isPending ? (
        <Group loading loadingRows={3} />
      ) : presets.isError ? (
        <ErrorState error={presets.error} onRetry={() => presets.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Bookmark strokeWidth={1.25} />}
          title="Aún no tienes presets"
          description="Guarda sets por pokémon para reutilizarlos entre temporadas sin perder tus configuraciones."
          action={
            <Button size="sm" onClick={() => setPickerOpen(true)}>
              <Plus /> Nuevo preset
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={filter === "problems" ? "Ningún preset tiene problemas" : "No hay presets válidos esta temporada"}
          description="Cambia el filtro para ver el resto de tus presets guardados."
        />
      ) : (
        <MagicBento
          items={bentoItems}
          columns={wide ? 3 : 1}
          minColumns={1}
          rowHeight={0}
          gap={12}
          radius={20}
          spotlightRadius={240}
          intro={false}
          role="group"
          aria-label="Tus presets guardados"
        />
      )}

      {/* Paso 1 de "Nuevo preset": elegir especie */}
      <SpeciesPicker
        dex={dex}
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        onPick={(sp) => openCreateWithSpecies(sp.name)}
      />

      {/* Crear o editar preset */}
      <ResponsiveSheet
        open={!!editor}
        onOpenChange={(open) => {
          if (!open) setEditor(null);
        }}
        title={editor?.mode === "edit" ? `Editar preset · ${editorSpecies?.name ?? editor.mon.species}` : `Nuevo preset · ${editorSpecies?.name ?? editor?.mon.species ?? ""}`}
        description="Puedes guardar cualquier set; si no cumple las reglas de esta temporada, verás un aviso."
      >
        {editor && (
          <div className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5 text-footnote">
              <span className="font-medium text-foreground">Nombre (opcional)</span>
              <Input
                value={editor.name}
                maxLength={60}
                placeholder={`Ej. ${editorSpecies?.name ?? editor.mon.species} · Swords Dance`}
                onChange={(e) => setEditor((cur) => (cur ? { ...cur, name: e.target.value } : cur))}
              />
            </label>

            {editorCheck && editorCheck.seasonWarnings.length > 0 && (
              <p role="status" className="rounded-xl bg-warning-soft px-3 py-2 text-caption text-warning">
                ⚠ {editorCheck.seasonWarnings.join(" · ")} (Puedes guardarlo igual.)
              </p>
            )}

            <SetEditor
              mon={editor.mon}
              dex={dex}
              onChange={(mon) => setEditor((cur) => (cur ? { ...cur, mon } : cur))}
              problems={editorCheck?.setProblems ?? []}
            />

            <Button size="lg" disabled={busySave} onClick={() => void saveEditor()}>
              {busySave ? <><Loader2 className="animate-spin" /> Guardando…</> : editor.mode === "create" ? "Crear preset" : "Guardar preset"}
            </Button>
          </div>
        )}
      </ResponsiveSheet>

      {/* Importar de Showdown */}
      <ResponsiveSheet
        open={importOpen}
        onOpenChange={(open) => {
          if (!open && !importing) setImportOpen(false);
        }}
        title="Importar de Showdown"
        description="Pega uno o varios pokémon en formato Showdown; cada uno se guardará como preset."
      >
        <PasteIO
          dex={dex}
          team={[]}
          maxSize={200}
          hideCopy
          onImport={(mons) => void importFromShowdown(mons)}
        />
      </ResponsiveSheet>

      {/* Renombrar */}
      <ResponsiveSheet
        open={!!renaming}
        onOpenChange={(open) => {
          if (!open) setRenaming(null);
        }}
        title="Renombrar preset"
        description="Deja el nombre vacío para mostrar el nombre de la especie."
      >
        {renaming && (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void saveRename();
            }}
          >
            <label className="flex flex-col gap-1.5 text-footnote">
              <span className="font-medium text-foreground">Nombre del preset</span>
              <Input
                autoFocus
                value={renaming.name}
                maxLength={60}
                placeholder={renaming.preset.set.species}
                onChange={(e) => setRenaming((cur) => (cur ? { ...cur, name: e.target.value } : cur))}
              />
            </label>
            <Button type="submit" size="lg" disabled={updatePreset.isPending}>
              {updatePreset.isPending ? <><Loader2 className="animate-spin" /> Guardando…</> : "Guardar nombre"}
            </Button>
          </form>
        )}
      </ResponsiveSheet>

      {/* Confirmación de borrado */}
      <AlertDialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Borrar este preset?</AlertDialogTitle>
            <AlertDialogDescription>
              Se eliminará “{deleting?.name || deleting?.set.species}” de tus presets guardados. No afecta a tu equipo oficial.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deletePreset.isPending}
              onClick={(e) => {
                e.preventDefault();
                void confirmDelete();
              }}
            >
              Borrar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
