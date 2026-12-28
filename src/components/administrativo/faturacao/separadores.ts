// Separadores da Faturação, contagens por tipo e ordenação da lista. Só cálculo.
import { round2 } from '@/utils/financeiro';
import { DOC_TIPO_LABEL, type DocTipo, type FaturacaoRow } from '../faturacao';
import type { LinhaFaturacao } from './documentosFiscais';

export type SeparadorFaturacao = 'todos' | 'faturas' | 'recibos' | 'notas' | 'anulamentos';

interface DefinicaoSeparador {
  value: SeparadorFaturacao;
  label: string;
  /** Vazio = todos os tipos, incluindo danos e ajustes. */
  tipos: readonly DocTipo[];
}

export const SEPARADORES: readonly DefinicaoSeparador[] = [
  { value: 'todos', label: 'Todos', tipos: [] },
  { value: 'faturas', label: 'Faturas', tipos: ['fatura', 'fatura_recibo'] },
  { value: 'recibos', label: 'Recibos', tipos: ['recibo'] },
  { value: 'notas', label: 'Notas de crédito', tipos: ['nota_credito'] },
  {
    value: 'anulamentos',
    label: 'Anulamentos',
    tipos: ['anulamento_fatura', 'anulamento_nota_credito', 'anulamento_recibo'],
  },
];

/** Tipos raros: só aparecem no filtro quando há algum para mostrar. */
const SO_QUANDO_EXISTEM: readonly DocTipo[] = ['dano', 'ajuste', 'anulamento_recibo'];
const TODOS_OS_TIPOS = Object.keys(DOC_TIPO_LABEL) as DocTipo[];

export const isDocTipo = (v: string): v is DocTipo => v in DOC_TIPO_LABEL;

export const tiposDoSeparador = (s: SeparadorFaturacao): readonly DocTipo[] =>
  SEPARADORES.find((d) => d.value === s)?.tipos ?? [];

export function contarPorTipo(rows: FaturacaoRow[]): Record<DocTipo, number> {
  const contagem = Object.fromEntries(TODOS_OS_TIPOS.map((t) => [t, 0])) as Record<DocTipo, number>;
  for (const r of rows) contagem[r.docTipo] += 1;
  return contagem;
}

export function contarPorSeparador(
  porTipo: Record<DocTipo, number>
): Record<SeparadorFaturacao, number> {
  const somar = (tipos: readonly DocTipo[]) =>
    (tipos.length ? tipos : TODOS_OS_TIPOS).reduce((s, t) => s + porTipo[t], 0);
  return Object.fromEntries(SEPARADORES.map((d) => [d.value, somar(d.tipos)])) as Record<
    SeparadorFaturacao,
    number
  >;
}

export function opcoesDeDocumento(
  separador: SeparadorFaturacao,
  porTipo: Record<DocTipo, number>,
  escolhido: string
): { value: string; label: string; count: number }[] {
  const tipos = tiposDoSeparador(separador);
  return (tipos.length ? tipos : TODOS_OS_TIPOS)
    .filter((t) => porTipo[t] > 0 || t === escolhido || !SO_QUANDO_EXISTEM.includes(t))
    .map((t) => ({ value: t, label: DOC_TIPO_LABEL[t], count: porTipo[t] }));
}

export type SentidoOrdem = 'asc' | 'desc';

/** Um campo guardado de uma versão anterior da página (ex.: "descritivo") cai na data. */
function valorDeOrdenacao(r: FaturacaoRow, campo: string): string | number {
  switch (campo) {
    case 'id':
      return r.numeroDoc === '—' ? '' : r.numeroDoc;
    case 'clienteNome':
      return r.clienteNome;
    case 'credito':
      return r.credito ?? 0;
    case 'debito':
      return r.debito ?? 0;
    case 'estacaoNome':
      return r.estacaoNome;
    case 'utilizador':
      return r.utilizador;
    default:
      return r.createdAt;
  }
}

const comparador = new Intl.Collator('pt', { numeric: true, sensitivity: 'base' });

export function ordenarFaturacao<T extends FaturacaoRow>(
  rows: T[],
  campo: string,
  sentido: SentidoOrdem
): T[] {
  const fator = sentido === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = valorDeOrdenacao(a, campo);
    const vb = valorDeOrdenacao(b, campo);
    const ordem =
      typeof va === 'number' && typeof vb === 'number'
        ? va - vb
        : comparador.compare(String(va), String(vb));
    return ordem * fator;
  });
}

/** O valor de um anulamento: a crédito quando desfaz uma fatura, a débito nos outros. */
export function valorDoAnulamento(l: LinhaFaturacao): number {
  return Math.abs((l.docTipo === 'anulamento_fatura' ? l.credito : l.debito) ?? l.valor ?? 0);
}

/** Total de um bloco de anulamentos; um anulamento que foi ele próprio anulado não conta. */
export function totalAnulado(linhas: LinhaFaturacao[]): number {
  return round2(linhas.filter((l) => !l.anulado).reduce((s, l) => s + valorDoAnulamento(l), 0));
}

/** O que se pode fazer a partir de uma linha. */
export interface AcoesDaLinha {
  fazerRecibo: boolean;
  parcelar: boolean;
  notaCredito: boolean;
  /** Texto do botão de anular, ou null quando já não há nada a anular. */
  anular: string | null;
}

export function acoesDaLinha(r: FaturacaoRow): AcoesDaLinha {
  const faturaViva =
    !r.anulado && !!r.cobrancaId && (r.docTipo === 'fatura' || r.docTipo === 'fatura_recibo');
  // Fatura anulada só no WeGest, sem nota de crédito: é a partir daqui que ela se emite.
  const anuladaSemNota =
    r.docTipo === 'anulamento_fatura' && !!r.cobrancaId && !r.notaCreditoId && !r.anulado;
  return {
    fazerRecibo: faturaViva,
    parcelar: faturaViva,
    notaCredito: faturaViva || anuladaSemNota,
    anular: textoAnular(r),
  };
}

function textoAnular(r: FaturacaoRow): string | null {
  if (r.anulado) return null;
  if (r.docTipo === 'fatura' && r.cobrancaId) return 'Anular fatura';
  if (r.docTipo === 'recibo' && r.reciboId) return 'Anular recibo';
  if ((r.docTipo === 'nota_credito' || r.docTipo === 'anulamento_fatura') && r.notaCreditoId)
    return 'Anular nota de crédito';
  return null;
}
