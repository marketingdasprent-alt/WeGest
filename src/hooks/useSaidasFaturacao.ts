import { useState } from 'react';
import { toast } from 'sonner';
import { DOC_TIPO_LABEL, filtrarFaturacao } from '@/components/administrativo/faturacao';
import type { LinhaFaturacao } from '@/components/administrativo/faturacao/documentosFiscais';
import {
  exportarExcel,
  imprimirFaturacao,
} from '@/components/administrativo/faturacao/exportarFaturacao';
import {
  isDocTipo,
  ordenarFaturacao,
  SEPARADORES,
} from '@/components/administrativo/faturacao/separadores';
import { carregarFaturacao, montarLinhas } from '@/hooks/useFaturacaoDocumentos';
import { TODOS, type useFiltrosFaturacao } from '@/hooks/useFiltrosFaturacao';

const EXPORT_CAP = 5000;

/** Excel e impressão: o mesmo que está no ecrã, mas com todas as páginas. */
export function useSaidasFaturacao(
  filtros: ReturnType<typeof useFiltrosFaturacao>,
  estacoesMap: Record<string, string>
) {
  const [ocupado, setOcupado] = useState(false);

  async function carregarTudo(): Promise<{ linhas: LinhaFaturacao[]; capped: boolean }> {
    const dados = await carregarFaturacao(filtros.filtrosServidor, EXPORT_CAP);
    const { linhas } = montarLinhas(dados, estacoesMap);
    const filtradas = filtrarFaturacao(linhas, { ...filtros.filtrosLista, ...filtros.filtrosTipo });
    return {
      linhas: ordenarFaturacao(filtradas, filtros.sortField, filtros.sortDir),
      capped: dados.capped,
    };
  }

  async function exportar() {
    const id = toast.loading('A exportar…');
    setOcupado(true);
    try {
      const { linhas, capped } = await carregarTudo();
      if (!linhas.length) {
        toast.error('Nada para exportar.', { id });
        return;
      }
      exportarExcel(linhas);
      toast.success(
        capped
          ? `Exportados os primeiros ${EXPORT_CAP} movimentos.`
          : `${linhas.length} movimentos exportados.`,
        { id }
      );
    } catch (e: unknown) {
      console.error('Erro a exportar:', e);
      toast.error('Erro ao exportar.', { id });
    } finally {
      setOcupado(false);
    }
  }

  async function imprimir() {
    const id = toast.loading('A preparar impressão…');
    setOcupado(true);
    try {
      const { linhas } = await carregarTudo();
      if (!linhas.length) {
        toast.error('Nada para imprimir.', { id });
        return;
      }
      const { docTipo, separador, estacaoId, utilizador } = filtros;
      const nomeSeparador = SEPARADORES.find((s) => s.value === separador)?.label ?? '';
      const aberta = imprimirFaturacao(linhas, {
        estacao: filtros.filtrosServidor.estacaoId ? (estacoesMap[estacaoId] ?? '—') : 'Todas',
        periodo: filtros.periodo.periodoLabel,
        pesquisa: filtros.pesquisa.trim(),
        tipo: isDocTipo(docTipo)
          ? DOC_TIPO_LABEL[docTipo]
          : separador === 'todos'
            ? ''
            : nomeSeparador,
        utilizador: utilizador === TODOS ? '' : utilizador,
      });
      if (aberta) toast.success('Pronto para imprimir.', { id });
      else toast.error('Pop-up bloqueado.', { id });
    } catch (e: unknown) {
      console.error('Erro a imprimir:', e);
      toast.error('Erro ao imprimir.', { id });
    } finally {
      setOcupado(false);
    }
  }

  return { ocupado, exportar, imprimir };
}
