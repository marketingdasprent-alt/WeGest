import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import {
  mergeMovimentosToRows,
  movimentoSelect,
  type MovimentoRaw,
} from '@/components/administrativo/faturacao';
import {
  consolidarAnulamentos,
  type NotaCreditoResumo,
} from '@/components/administrativo/faturacao/consolidarAnulamentos';
import {
  indexarDocumentos,
  ligarDocumentos,
  type DocumentoFiscal,
  type IndiceDocumentos,
  type LinhaFaturacao,
} from '@/components/administrativo/faturacao/documentosFiscais';

/** Prefixo comum: invalidar isto recarrega a lista depois de uma ação. */
export const FATURACAO_QUERY_KEY = ['faturacao-documentos'] as const;

export interface FiltrosServidorFaturacao {
  /** null = todas as estações */
  estacaoId: string | null;
  /** yyyy-MM-dd, ou null sem limite */
  de: string | null;
  ate: string | null;
}

export interface DadosFaturacao {
  raw: MovimentoRaw[];
  notas: NotaCreditoResumo[];
  documentos: DocumentoFiscal[];
  utilizadores: Record<string, string>;
  /** Havia mais movimentos do que o limite pedido. */
  capped: boolean;
}

/** O PostgREST devolve no máximo 1000 linhas por pedido, qualquer que seja o limite. */
const PAGINA = 1000;
/** Ids por pedido: acima disto o endereço do pedido fica demasiado longo. */
const IDS_POR_PEDIDO = 150;

// `string` de propósito: o tipo literal com `raw_response->` faz o TypeScript desistir da inferência.
const COLUNAS_DOCUMENTO: string =
  'id, org_id, contrato_id, cobranca_id, tipo, provider, provider_doctype, provider_docnum, serie, numero, data_emissao, total, cliente_nif, referencia_externa, observacoes, status, erro_msg, created_at, updated_at, anulacao:raw_response->anulacao';
const COLUNAS_NOTA =
  'id, codigo, cobranca_id, valor, motivo, estado, documento_externo_ref, created_at';

const unicos = (ids: Array<string | null | undefined>): string[] =>
  Array.from(new Set(ids.filter((id): id is string => !!id)));

async function porBlocos<T>(ids: string[], ler: (bloco: string[]) => Promise<T[]>): Promise<T[]> {
  const blocos: string[][] = [];
  for (let i = 0; i < ids.length; i += IDS_POR_PEDIDO)
    blocos.push(ids.slice(i, i + IDS_POR_PEDIDO));
  return (await Promise.all(blocos.map(ler))).flat();
}

async function lerMovimentos(f: FiltrosServidorFaturacao, limite: number): Promise<MovimentoRaw[]> {
  const movimentos: MovimentoRaw[] = [];
  while (movimentos.length < limite) {
    const pedir = Math.min(PAGINA, limite - movimentos.length);
    let q = supabase
      .from('conta_movimentos')
      .select(movimentoSelect({ contratoInner: !!f.estacaoId }))
      .order('data_movimento', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(movimentos.length, movimentos.length + pedir - 1);
    if (f.estacaoId) q = q.eq('contrato.estacao_entrega_id', f.estacaoId);
    if (f.de) q = q.gte('data_movimento', f.de);
    if (f.ate) q = q.lte('data_movimento', f.ate);
    const { data, error } = await q;
    if (error) throw error;
    const recebidos = (data ?? []) as unknown as MovimentoRaw[];
    movimentos.push(...recebidos);
    if (recebidos.length < pedir) break;
  }
  return movimentos;
}

async function lerDocumentos(cobrancaIds: string[]): Promise<DocumentoFiscal[]> {
  return porBlocos(cobrancaIds, async (bloco) => {
    const { data, error } = await supabase
      .from('invoices')
      .select(COLUNAS_DOCUMENTO)
      .in('cobranca_id', bloco)
      .in('status', ['emitida', 'anulada']);
    if (error) throw error;
    return (data ?? []) as unknown as DocumentoFiscal[];
  });
}

async function lerNotas(cobrancaIds: string[]): Promise<NotaCreditoResumo[]> {
  return porBlocos(cobrancaIds, async (bloco) => {
    const { data, error } = await supabase
      .from('notas_credito')
      .select(COLUNAS_NOTA)
      .in('cobranca_id', bloco);
    if (error) throw error;
    return (data ?? []) as NotaCreditoResumo[];
  });
}

async function lerUtilizadores(ids: string[]): Promise<Record<string, string>> {
  const perfis = await porBlocos(ids, async (bloco) => {
    const { data, error } = await supabase.from('profiles').select('id, nome').in('id', bloco);
    if (error) throw error;
    return data ?? [];
  });
  return Object.fromEntries(perfis.map((p) => [p.id, p.nome || '—']));
}

/** Movimentos do período e tudo o que lhes está ligado (documentos, notas de crédito, nomes). */
export async function carregarFaturacao(
  filtros: FiltrosServidorFaturacao,
  limite: number
): Promise<DadosFaturacao> {
  const lidos = await lerMovimentos(filtros, limite + 1);
  const raw = lidos.slice(0, limite);
  const cobrancaIds = unicos(raw.flatMap((m) => [m.cobranca_id, m.recibo?.referencia]));
  const [documentos, notas, utilizadores] = await Promise.all([
    lerDocumentos(cobrancaIds),
    lerNotas(cobrancaIds),
    lerUtilizadores(unicos(raw.map((m) => m.created_by))),
  ]);
  return { raw, documentos, notas, utilizadores, capped: lidos.length > limite };
}

export interface FaturacaoMontada {
  linhas: LinhaFaturacao[];
  indice: IndiceDocumentos;
}

/** Dos movimentos crus às linhas do ecrã. A mesma montagem serve a lista, o Excel e a impressão. */
export function montarLinhas(
  dados: DadosFaturacao | undefined,
  estacoesMap: Record<string, string>
): FaturacaoMontada {
  if (!dados) return { linhas: [], indice: new Map() };
  const indice = indexarDocumentos(dados.documentos);
  const rows = consolidarAnulamentos(
    mergeMovimentosToRows(dados.raw, estacoesMap, dados.utilizadores),
    dados.raw,
    dados.notas
  );
  return { linhas: ligarDocumentos(rows, indice, dados.notas), indice };
}

export function useFaturacaoDocumentos(
  filtros: FiltrosServidorFaturacao,
  limite: number,
  estacoesMap: Record<string, string>
) {
  const query = useQuery({
    queryKey: [...FATURACAO_QUERY_KEY, filtros, limite],
    queryFn: () => carregarFaturacao(filtros, limite),
  });
  const montada = useMemo(() => montarLinhas(query.data, estacoesMap), [query.data, estacoesMap]);
  return {
    ...montada,
    capped: query.data?.capped ?? false,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  };
}
