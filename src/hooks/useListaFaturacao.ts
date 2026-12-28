import { useMemo } from 'react';
import { filtrarFaturacao } from '@/components/administrativo/faturacao';
import type { LinhaFaturacao } from '@/components/administrativo/faturacao/documentosFiscais';
import {
  contarPorSeparador,
  contarPorTipo,
  opcoesDeDocumento,
  ordenarFaturacao,
} from '@/components/administrativo/faturacao/separadores';
import { TODOS, type useFiltrosFaturacao } from '@/hooks/useFiltrosFaturacao';

const PAGINAS_VISIVEIS = 5;

/** Páginas a mostrar à volta da atual. */
export function janelaDePaginas(page: number, totalPages: number): number[] {
  const fim = Math.min(totalPages, Math.max(1, page - 2) + PAGINAS_VISIVEIS - 1);
  const inicio = Math.max(1, fim - PAGINAS_VISIVEIS + 1);
  return Array.from({ length: fim - inicio + 1 }, (_, i) => inicio + i);
}

/** Das linhas carregadas às que se veem: filtros, contagens, ordem e página. */
export function useListaFaturacao(
  linhas: LinhaFaturacao[],
  filtros: ReturnType<typeof useFiltrosFaturacao>,
  porPagina: number
) {
  const { filtrosLista, filtrosTipo, separador, docTipo, utilizador, sortField, sortDir } = filtros;
  const semTipo = useMemo(() => filtrarFaturacao(linhas, filtrosLista), [linhas, filtrosLista]);
  const porTipo = useMemo(() => contarPorTipo(semTipo), [semTipo]);
  const filtradas = useMemo(
    () => ordenarFaturacao(filtrarFaturacao(semTipo, filtrosTipo), sortField, sortDir),
    [semTipo, filtrosTipo, sortField, sortDir]
  );
  const utilizadores = useMemo(() => {
    const nomes = new Set(linhas.map((l) => l.utilizador).filter((n) => n && n !== '—'));
    if (utilizador !== TODOS) nomes.add(utilizador);
    return [...nomes].sort((a, b) => a.localeCompare(b, 'pt'));
  }, [linhas, utilizador]);

  const totalPages = Math.max(1, Math.ceil(filtradas.length / porPagina));
  // Depois de anular ou filtrar pode haver menos páginas do que a que estava aberta.
  const page = Math.min(filtros.page, totalPages);

  return {
    filtradas,
    daPagina: filtradas.slice((page - 1) * porPagina, page * porPagina),
    contagens: contarPorSeparador(porTipo),
    opcoesDocumento: opcoesDeDocumento(separador, porTipo, docTipo),
    utilizadores,
    page,
    totalPages,
    pageWindow: janelaDePaginas(page, totalPages),
  };
}
