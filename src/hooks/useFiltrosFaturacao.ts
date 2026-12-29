import { useEffect, useMemo, useState } from 'react';
import {
  addMonths,
  addWeeks,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  isThisWeek,
  startOfMonth,
  startOfWeek,
  subMonths,
  subWeeks,
} from 'date-fns';
import { pt } from 'date-fns/locale';
import { toggleSort } from '@/components/ui/sortable-table-head';
import type { FiltrosFaturacao } from '@/components/administrativo/faturacao';
import {
  isDocTipo,
  SEPARADORES,
  tiposDoSeparador,
  type SentidoOrdem,
  type SeparadorFaturacao,
} from '@/components/administrativo/faturacao/separadores';
import { useEstadoPersistido } from '@/hooks/useEstadoPersistido';
import type { FiltrosServidorFaturacao } from '@/hooks/useFaturacaoDocumentos';
import { capitalize, fmtDay } from '@/utils/financeiro';

export const TODAS = 'todas';
export const TODOS = 'todos';
export const WEEK_STARTS_ON = 1;

export type PeriodoFaturacao = 'semana' | 'mes' | 'tudo';

/** Semana escolhida sobrevive a voltar atrás (o componente remonta e perdia a
 *  seleção, caindo sempre na semana anterior). sessionStorage, não localStorage
 *  — é preferência da sessão, não deve persistir para sempre nem entre utilizadores. */
const SELECTED_WEEK_KEY = 'faturacao-tab-selected-week';
function lerSemanaGuardada(): Date | null {
  const raw = sessionStorage.getItem(SELECTED_WEEK_KEY);
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Navegação por semana ou mês e as datas que daí resultam. */
function usePeriodoFaturacao(aoMudar: () => void) {
  const [periodo, setPeriodo] = useEstadoPersistido<PeriodoFaturacao>(
    'faturacao.periodo',
    'semana'
  );
  const [selectedWeek, setSelectedWeek] = useState<Date>(
    () => lerSemanaGuardada() ?? subWeeks(new Date(), 1)
  );
  useEffect(() => {
    sessionStorage.setItem(SELECTED_WEEK_KEY, selectedWeek.toISOString());
  }, [selectedWeek]);

  const weekStart = startOfWeek(selectedWeek, { weekStartsOn: WEEK_STARTS_ON });
  const weekEnd = endOfWeek(selectedWeek, { weekStartsOn: WEEK_STARTS_ON });
  const isCurrentWeek = isThisWeek(selectedWeek, { weekStartsOn: WEEK_STARTS_ON });
  const inicio = fmtDay(periodo === 'mes' ? startOfMonth(selectedWeek) : weekStart);
  const fim = fmtDay(periodo === 'mes' ? endOfMonth(selectedWeek) : weekEnd);

  const irPara = (d: Date) => {
    setSelectedWeek(d);
    aoMudar();
  };
  const etiqueta = () => {
    if (periodo === 'mes') return capitalize(format(selectedWeek, 'MMMM yyyy', { locale: pt }));
    const l = `${format(weekStart, 'dd/MM')} - ${format(weekEnd, 'dd/MM/yyyy')}`;
    return isCurrentWeek ? `${l} (Semana Actual)` : l;
  };

  return {
    periodo,
    setPeriodo: (p: PeriodoFaturacao) => {
      setPeriodo(p);
      aoMudar();
    },
    selectedWeek,
    weekStart,
    weekEnd,
    irPara,
    anterior: () =>
      irPara(periodo === 'mes' ? subMonths(selectedWeek, 1) : subWeeks(selectedWeek, 1)),
    seguinte: () =>
      irPara(periodo === 'mes' ? addMonths(selectedWeek, 1) : addWeeks(selectedWeek, 1)),
    noFim: periodo === 'mes' ? isSameMonth(selectedWeek, new Date()) : isCurrentWeek,
    etiqueta,
    de: periodo === 'tudo' ? null : inicio,
    ate: periodo === 'tudo' ? null : fim,
    periodoLabel: periodo === 'tudo' ? 'Todas as datas' : `${inicio} – ${fim}`,
  };
}

/** Estado de tudo o que filtra, ordena e pagina a Faturação. */
export function useFiltrosFaturacao() {
  const [page, setPage] = useState(1);
  const primeiraPagina = () => setPage(1);
  const periodo = usePeriodoFaturacao(primeiraPagina);
  const [estacaoId, setEstacaoId] = useEstadoPersistido<string>('faturacao.estacao', TODAS);
  const [metodo, setMetodo] = useEstadoPersistido<string>('faturacao.metodo', TODOS);
  const [utilizador, setUtilizador] = useEstadoPersistido<string>('faturacao.utilizador', TODOS);
  const [tipoGuardado, setTipo] = useEstadoPersistido<string>('faturacao.tipo', TODOS);
  const [abaGuardada, setAba] = useEstadoPersistido<string>('faturacao.aba', 'todos');
  const [pesquisa, setPesquisa] = useState('');
  const [sortField, setSortField] = useEstadoPersistido('faturacao.ordem', 'createdAt', {
    armazenamento: 'local',
  });
  const [sortDir, setSortDir] = useEstadoPersistido<SentidoOrdem>('faturacao.sentido', 'desc', {
    armazenamento: 'local',
  });

  const separador: SeparadorFaturacao =
    SEPARADORES.find((s) => s.value === abaGuardada)?.value ?? 'todos';
  const tipos = tiposDoSeparador(separador);
  // Um tipo guardado que já não existe, ou que não é deste separador, deixaria a lista vazia.
  const docTipo =
    isDocTipo(tipoGuardado) && (!tipos.length || tipos.includes(tipoGuardado))
      ? tipoGuardado
      : TODOS;

  /** Muda um filtro e volta à primeira página. */
  const comReinicio =
    <T>(mudar: (v: T) => void) =>
    (v: T) => {
      mudar(v);
      primeiraPagina();
    };

  const filtrosServidor = useMemo<FiltrosServidorFaturacao>(
    () => ({ estacaoId: estacaoId === TODAS ? null : estacaoId, de: periodo.de, ate: periodo.ate }),
    [estacaoId, periodo.de, periodo.ate]
  );
  /** Sem o tipo de documento: as contagens dos separadores fazem-se com estes. */
  const filtrosLista = useMemo<FiltrosFaturacao>(
    () => ({
      pesquisa,
      metodo: metodo === TODOS ? '' : metodo,
      utilizador: utilizador === TODOS ? '' : utilizador,
    }),
    [pesquisa, metodo, utilizador]
  );
  const filtrosTipo = useMemo<FiltrosFaturacao>(
    () => ({ tipos, docTipo: docTipo === TODOS ? '' : docTipo }),
    [tipos, docTipo]
  );

  const hasFilters =
    estacaoId !== TODAS ||
    metodo !== TODOS ||
    docTipo !== TODOS ||
    utilizador !== TODOS ||
    pesquisa.trim() !== '' ||
    periodo.periodo !== 'semana';

  return {
    periodo,
    estacaoId,
    setEstacaoId: comReinicio(setEstacaoId),
    metodo,
    setMetodo: comReinicio(setMetodo),
    utilizador,
    setUtilizador: comReinicio(setUtilizador),
    docTipo,
    setDocTipo: comReinicio(setTipo),
    pesquisa,
    setPesquisa: comReinicio(setPesquisa),
    separador,
    setSeparador: (s: SeparadorFaturacao) => {
      setAba(s);
      setTipo(TODOS);
      primeiraPagina();
    },
    page,
    setPage,
    sortField,
    sortDir,
    ordenar: (campo: string) => toggleSort(campo, { sortField, sortDir }, setSortField, setSortDir),
    filtrosServidor,
    filtrosLista,
    filtrosTipo,
    hasFilters,
    limparFiltros: () => {
      setEstacaoId(TODAS);
      setMetodo(TODOS);
      setTipo(TODOS);
      setUtilizador(TODOS);
      setPesquisa('');
      periodo.setPeriodo('semana');
    },
  };
}
