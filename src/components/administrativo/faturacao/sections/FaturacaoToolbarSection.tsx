import {
  Building2,
  CreditCard,
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  X,
  Search,
  FileText,
  UserRound,
  CalendarRange,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { pt } from 'date-fns/locale';
import { startOfMonth, endOfMonth } from 'date-fns';
import { METODO_OPTIONS, DOC_TIPO_LABEL } from '../../faturacao';

type Periodo = 'semana' | 'mes' | 'tudo';
const PERIODO_LABEL: Record<Periodo, string> = {
  semana: 'Por semana',
  mes: 'Por mês',
  tudo: 'Todas as datas',
};
const DOC_TIPO_OPTIONS = Object.entries(DOC_TIPO_LABEL).map(([value, label]) => ({
  value,
  label,
}));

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
  // Constantes
  TODAS: string;
  TODOS: string;
}

export function FaturacaoToolbarSection({
  estacoes,
  estacaoId,
  onEstacaoChange,
  metodo,
  onMetodoChange,
  pesquisa,
  onPesquisaChange,
  docTipo,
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
  TODAS,
  TODOS,
}: FaturacaoToolbarSectionProps) {
  return (
    <>
      <div className="relative w-full sm:w-auto">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={pesquisa}
          onChange={(e) => onPesquisaChange(e.target.value)}
          placeholder="Nº documento, contrato, cliente, valor…"
          aria-label="Pesquisar na faturação"
          className="h-9 w-full pl-8 pr-8 sm:w-[260px]"
        />
        {pesquisa && (
          <button
            type="button"
            onClick={() => onPesquisaChange('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            aria-label="Limpar pesquisa"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-2">
        <FileText className="h-4 w-4 text-muted-foreground shrink-0" />
        <Select value={docTipo} onValueChange={onDocTipoChange}>
          <SelectTrigger className="h-9 min-w-[160px]" aria-label="Tipo de documento">
            <SelectValue placeholder="Todos os documentos" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todos os documentos</SelectItem>
            {DOC_TIPO_OPTIONS.map((d) => (
              <SelectItem key={d.value} value={d.value}>
                {d.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center gap-2">
        <UserRound className="h-4 w-4 text-muted-foreground shrink-0" />
        <Select value={utilizador} onValueChange={onUtilizadorChange}>
          <SelectTrigger className="h-9 min-w-[160px]" aria-label="Utilizador">
            <SelectValue placeholder="Todos os utilizadores" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todos os utilizadores</SelectItem>
            {utilizadores.map((u) => (
              <SelectItem key={u} value={u}>
                {u}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center gap-2">
        <Building2 className="h-4 w-4 text-muted-foreground shrink-0" />
        <Select value={estacaoId} onValueChange={onEstacaoChange}>
          <SelectTrigger className="h-9 min-w-[160px]">
            <SelectValue placeholder="Todas as estações" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODAS}>Todas as estações</SelectItem>
            {estacoes.map((e) => (
              <SelectItem key={e.id} value={e.id}>
                {e.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center gap-2">
        <CreditCard className="h-4 w-4 text-muted-foreground shrink-0" />
        <Select value={metodo} onValueChange={onMetodoChange}>
          <SelectTrigger className="h-9 min-w-[160px]">
            <SelectValue placeholder="Todos os métodos" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todos os métodos</SelectItem>
            {METODO_OPTIONS.map((m) => (
              <SelectItem key={m.value} value={m.value}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex items-center gap-2">
        <CalendarRange className="h-4 w-4 text-muted-foreground shrink-0" />
        <Select value={periodo} onValueChange={(v) => onPeriodoChange(v as Periodo)}>
          <SelectTrigger className="h-9 min-w-[150px]" aria-label="Período">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(PERIODO_LABEL) as Periodo[]).map((p) => (
              <SelectItem key={p} value={p}>
                {PERIODO_LABEL[p]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {periodo !== 'tudo' && (
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="icon"
            className="h-9 w-9"
            onClick={onPreviousWeek}
            aria-label="Período anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="h-9 gap-2 min-w-[210px] justify-center"
              >
                <CalendarIcon className="h-4 w-4" />
                {getWeekLabel()}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0 pointer-events-auto" align="start">
              <div className={periodo === 'semana' ? 'p-3 border-b' : 'hidden'}>
                <div className="flex flex-wrap gap-1.5">
                  {periodo === 'semana' &&
                    weekShortcuts.map((s) => (
                      <Button
                        key={s.label}
                        variant="outline"
                        size="sm"
                        className="text-xs h-7"
                        onClick={() => onWeekShortcut(s.date)}
                      >
                        {s.label}
                      </Button>
                    ))}
                </div>
              </div>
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
              <div className="p-2 text-center text-xs text-muted-foreground border-t bg-muted/50">
                {periodo === 'mes'
                  ? 'Clique num dia para selecionar o mês inteiro'
                  : 'Clique num dia para selecionar a semana inteira (Seg-Dom)'}
              </div>
            </PopoverContent>
          </Popover>
          <Button
            variant="outline"
            size="icon"
            className="h-9 w-9"
            onClick={onNextWeek}
            disabled={isCurrentWeek}
            aria-label="Período seguinte"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}

      {hasFilters && (
        <Button variant="ghost" size="sm" className="h-9 gap-1" onClick={onLimparFiltros}>
          <X className="h-4 w-4" /> Limpar Filtros
        </Button>
      )}

      <div className="ml-auto">
        <span className="text-sm text-muted-foreground">
          {totalCount} {totalCount === 1 ? 'registo' : 'registos'}
        </span>
      </div>
    </>
  );
}
