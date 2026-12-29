import { useEffect, useRef, type ReactNode } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { startOfMonth, endOfMonth } from 'date-fns';
import { pt } from 'date-fns/locale';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { FiltroChip } from '@/components/filtros/FiltroChip';
import { deveFocarPesquisa } from '@/utils/atalhoPesquisa';
import { cn } from '@/lib/utils';
import { METODO_OPTIONS } from '../../faturacao';

type Periodo = 'semana' | 'mes' | 'tudo';
const PERIODOS: { value: Periodo; label: string }[] = [
  { value: 'semana', label: 'Semana' },
  { value: 'mes', label: 'Mês' },
  { value: 'tudo', label: 'Tudo' },
];

interface FaturacaoToolbarSectionProps {
  // Estação
  estacoes: { id: string; nome: string }[];
  estacaoId: string;
  onEstacaoChange: (v: string) => void;
  // Método
  metodo: string;
  onMetodoChange: (v: string) => void;
  // Pesquisa e filtros da lista
  pesquisa: string;
  onPesquisaChange: (v: string) => void;
  docTipo: string;
  /** Tipos de documento do separador aberto, com a contagem de cada um. */
  docTipoOptions: { value: string; label: string; count?: number }[];
  onDocTipoChange: (v: string) => void;
  utilizador: string;
  utilizadores: string[];
  onUtilizadorChange: (v: string) => void;
  periodo: Periodo;
  onPeriodoChange: (v: Periodo) => void;
  // Semana
  weekStart: Date;
  weekEnd: Date;
  selectedWeek: Date;
  isCurrentWeek: boolean;
  onPreviousWeek: () => void;
  onNextWeek: () => void;
  onWeekDayClick: (day: Date | undefined) => void;
  onWeekShortcut: (d: Date) => void;
  getWeekLabel: () => string;
  weekShortcuts: { label: string; date: Date }[];
  weekStartsOn: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  // Filtros
  hasFilters: boolean;
  onLimparFiltros: () => void;
  totalCount: number;
  /** Separadores por tipo de documento, entre a pesquisa e os filtros. */
  separadores?: ReactNode;
  // Constantes
  TODAS: string;
  TODOS: string;
}

/**
 * Barra de filtros da Faturação, no mesmo desenho da Frota:
 * pesquisa larga + período, separadores e filtros em chips + contagem.
 */
export function FaturacaoToolbarSection({
  estacoes,
  estacaoId,
  onEstacaoChange,
  metodo,
  onMetodoChange,
  pesquisa,
  onPesquisaChange,
  docTipo,
  docTipoOptions,
  onDocTipoChange,
  utilizador,
  utilizadores,
  onUtilizadorChange,
  periodo,
  onPeriodoChange,
  weekStart,
  weekEnd,
  selectedWeek,
  isCurrentWeek,
  onPreviousWeek,
  onNextWeek,
  onWeekDayClick,
  onWeekShortcut,
  getWeekLabel,
  weekShortcuts,
  weekStartsOn,
  hasFilters,
  onLimparFiltros,
  totalCount,
  separadores,
  TODAS,
  TODOS,
}: FaturacaoToolbarSectionProps) {
  const pesquisaRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const aoPremir = (e: KeyboardEvent) => {
      if (!deveFocarPesquisa(e)) return;
      e.preventDefault();
      pesquisaRef.current?.focus();
    };
    window.addEventListener('keydown', aoPremir);
    return () => window.removeEventListener('keydown', aoPremir);
  }, []);

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-primary"
            aria-hidden="true"
          />
          <Input
            ref={pesquisaRef}
            type="search"
            value={pesquisa}
            onChange={(e) => onPesquisaChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && pesquisa) {
                e.preventDefault();
                onPesquisaChange('');
              }
            }}
            placeholder="Pesquisar por nº do documento, contrato, cliente ou valor"
            aria-label="Pesquisar na faturação"
            className="h-11 rounded-xl border-2 border-primary/25 bg-background pl-12 pr-12 text-base shadow-sm transition-colors placeholder:text-muted-foreground/80 hover:border-primary/40 focus-visible:border-primary focus-visible:ring-4 focus-visible:ring-primary/15 focus-visible:ring-offset-0 [&::-webkit-search-cancel-button]:hidden"
          />
          {pesquisa ? (
            <button
              type="button"
              onClick={() => {
                onPesquisaChange('');
                pesquisaRef.current?.focus();
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Limpar pesquisa"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <kbd
              className="pointer-events-none absolute right-4 top-1/2 hidden -translate-y-1/2 rounded border bg-muted px-1.5 font-mono text-xs text-muted-foreground sm:inline-block"
              title="Carrega em / para pesquisar"
            >
              /
            </kbd>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Período"
            className="inline-flex h-11 items-center rounded-lg border bg-muted/40 p-1"
          >
            {PERIODOS.map((p) => (
              <button
                key={p.value}
                type="button"
                aria-pressed={periodo === p.value}
                onClick={() => onPeriodoChange(p.value)}
                className={cn(
                  'h-9 rounded-md px-3 text-sm transition-colors',
                  periodo === p.value
                    ? 'bg-background font-medium text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {p.label}
              </button>
            ))}
          </div>

          {periodo !== 'tudo' && (
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="icon"
                className="h-11 w-11"
                onClick={onPreviousWeek}
                aria-label="Período anterior"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" className="h-11 min-w-[190px] justify-center gap-2">
                    <CalendarIcon className="h-4 w-4" />
                    {getWeekLabel()}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="pointer-events-auto w-auto p-0" align="end">
                  {periodo === 'semana' && weekShortcuts.length > 0 && (
                    <div className="border-b p-3">
                      <div className="flex flex-wrap gap-1.5">
                        {weekShortcuts.map((s) => (
                          <Button
                            key={s.label}
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            onClick={() => onWeekShortcut(s.date)}
                          >
                            {s.label}
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}
                  <Calendar
                    initialFocus
                    mode="single"
                    defaultMonth={selectedWeek}
                    selected={selectedWeek}
                    onSelect={onWeekDayClick}
                    numberOfMonths={2}
                    locale={pt}
                    weekStartsOn={weekStartsOn}
                    className="pointer-events-auto"
                    modifiers={{
                      selected:
                        periodo === 'mes'
                          ? { from: startOfMonth(selectedWeek), to: endOfMonth(selectedWeek) }
                          : { from: weekStart, to: weekEnd },
                    }}
                    modifiersStyles={{
                      selected: {
                        backgroundColor: 'hsl(var(--primary))',
                        color: 'hsl(var(--primary-foreground))',
                        borderRadius: 0,
                      },
                    }}
                  />
                  <div className="border-t bg-muted/50 p-2 text-center text-xs text-muted-foreground">
                    {periodo === 'mes'
                      ? 'Clique num dia para selecionar o mês inteiro'
                      : 'Clique num dia para selecionar a semana inteira (Seg-Dom)'}
                  </div>
                </PopoverContent>
              </Popover>
              <Button
                variant="outline"
                size="icon"
                className="h-11 w-11"
                onClick={onNextWeek}
                disabled={isCurrentWeek}
                aria-label="Período seguinte"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>
      </div>

      {separadores}

      <div className="flex flex-wrap items-center gap-2">
        <FiltroChip
          label="Documento"
          value={docTipo}
          valorNeutro={TODOS}
          options={[{ value: TODOS, label: 'Todos' }, ...docTipoOptions]}
          onChange={onDocTipoChange}
        />
        <FiltroChip
          label="Utilizador"
          value={utilizador}
          valorNeutro={TODOS}
          options={[
            { value: TODOS, label: 'Todos' },
            ...utilizadores.map((u) => ({ value: u, label: u })),
          ]}
          onChange={onUtilizadorChange}
        />
        <FiltroChip
          label="Estação"
          value={estacaoId}
          valorNeutro={TODAS}
          options={[
            { value: TODAS, label: 'Todas' },
            ...estacoes.map((e) => ({ value: e.id, label: e.nome })),
          ]}
          onChange={onEstacaoChange}
        />
        <FiltroChip
          label="Método"
          value={metodo}
          valorNeutro={TODOS}
          options={[{ value: TODOS, label: 'Todos' }, ...METODO_OPTIONS]}
          onChange={onMetodoChange}
        />

        <div className="ml-auto flex items-center gap-1 text-sm text-muted-foreground">
          <span aria-live="polite">
            <strong className="font-semibold text-foreground">{totalCount}</strong>{' '}
            {totalCount === 1 ? 'documento' : 'documentos'}
          </span>
          {hasFilters && (
            <Button variant="link" size="sm" className="h-auto px-2" onClick={onLimparFiltros}>
              Limpar filtros
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
