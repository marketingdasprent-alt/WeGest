/**
 * "Anular faturação" com documento fiscal: a regra da AT (Ofício-Circulado 25120)
 * decide pelo motivo se a fatura se anula no programa de faturação ou se corrige
 * por nota de crédito. Antes, anular aqui só anulava no WeGest e a fatura
 * continuava válida na KeyInvoice e na AT (23/12/2026).
 */
import type { AnulacaoFaturaNoProvider } from './faturacao';
import { hojeEmLisboa } from '../../supabase/functions/_shared/faturacao/anulacaoFatura';

export type MotivoAnulacao =
  | 'dados_errados'
  | 'nao_aconteceu'
  | 'valor_errado'
  | 'cancelado_depois';
export type ViaAnulacao = 'anular' | 'nota_credito';

export const MOTIVOS_ANULACAO: ReadonlyArray<{
  id: MotivoAnulacao;
  label: string;
  via: ViaAnulacao;
}> = [
  {
    id: 'dados_errados',
    label: 'Dados do cliente ou da fatura errados (NIF, nome, morada ou descrição)',
    via: 'anular',
  },
  { id: 'nao_aconteceu', label: 'O aluguer não chegou a acontecer', via: 'anular' },
  { id: 'valor_errado', label: 'Valor errado ou fatura em duplicado', via: 'nota_credito' },
  {
    id: 'cancelado_depois',
    label: 'Aluguer cancelado ou encurtado depois de faturado',
    via: 'nota_credito',
  },
];

export function viaDoMotivo(motivo: MotivoAnulacao): ViaAnulacao {
  return MOTIVOS_ANULACAO.find((m) => m.id === motivo)?.via ?? 'nota_credito';
}

/** Texto que fica registado no programa de faturação e na nota de crédito. */
export function textoMotivoAnulacao(motivo: MotivoAnulacao, detalhe?: string | null): string {
  const label = MOTIVOS_ANULACAO.find((m) => m.id === motivo)?.label ?? 'Anulação';
  const extra = (detalhe ?? '').trim();
  return extra ? `${label}: ${extra}` : label;
}

/** Fatura emitida hoje (dia de Lisboa). A KeyInvoice só anula faturas do próprio dia:
 *  as outras corrigem-se por nota de crédito. */
export function faturaDeHoje(dataEmissao: string | null | undefined, agora = new Date()): boolean {
  const s = String(dataEmissao ?? '').trim();
  if (!s) return false;
  let dia = s;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return false;
    dia = hojeEmLisboa(d);
  }
  return dia === hojeEmLisboa(agora);
}

export interface CobrancaParaAnular {
  id: string;
  /** Número da fatura no programa de faturação (só para as mensagens). */
  ref: string | null;
  /** Tem documento fiscal certificado emitido. */
  fiscal: boolean;
}

export type ResultadoAnulacao =
  | {
      id: string;
      ref: string | null;
      estado: 'anulada';
      noFornecedor: 'anulada' | 'ja_anulada' | 'sem_documento';
    }
  /** Anulada no WeGest; falta a nota de crédito no programa de faturação. aviso = o
   *  motivo era de anular, mas a KeyInvoice já não anula esta fatura. */
  | { id: string; ref: string | null; estado: 'por_creditar'; aviso?: string }
  | { id: string; ref: string | null; estado: 'erro'; erro: string };

export interface DepsAnulacao {
  anularNoFornecedor: (cobrancaId: string, motivo: string) => Promise<AnulacaoFaturaNoProvider>;
  /** Anula a cobrança no WeGest (anularCobrancasFaturacao). Lança em erro. */
  anularLocal: (cobrancaId: string) => Promise<void>;
}

/**
 * Anula uma a uma. Via "anular": primeiro no programa de faturação; se ele recusar,
 * essa cobrança fica como estava. Via "nota de crédito": anula no WeGest e devolve-a
 * para a nota de crédito (a NC sobre uma cobrança anulada é aceite; ao contrário,
 * anular depois da NC anulava a própria NC no WeGest).
 */
export async function anularCobrancas(
  alvos: CobrancaParaAnular[],
  escolha: { motivo: MotivoAnulacao; texto: string } | null,
  deps: DepsAnulacao
): Promise<ResultadoAnulacao[]> {
  const resultados: ResultadoAnulacao[] = [];
  for (const alvo of alvos) {
    const base = { id: alvo.id, ref: alvo.ref };
    const nome = alvo.ref ? `A fatura ${alvo.ref}` : 'A fatura';
    if (alvo.fiscal && !escolha) {
      resultados.push({ ...base, estado: 'erro', erro: `${nome}: escolha o motivo da anulação.` });
      continue;
    }
    if (!alvo.fiscal || !escolha) {
      try {
        await deps.anularLocal(alvo.id);
        resultados.push({ ...base, estado: 'anulada', noFornecedor: 'sem_documento' });
      } catch (e) {
        resultados.push({ ...base, estado: 'erro', erro: `${nome}: ${mensagemDe(e)}` });
      }
      continue;
    }
    if (viaDoMotivo(escolha.motivo) === 'anular') {
      const r = await deps.anularNoFornecedor(alvo.id, escolha.texto);
      if (!r.ok && r.soNotaCredito) {
        // Fatura de outro dia: a KeyInvoice já não a anula (nada foi pedido lá). Segue
        // pelo caminho da nota de crédito, como os outros motivos.
        try {
          await deps.anularLocal(alvo.id);
          resultados.push({ ...base, estado: 'por_creditar', aviso: r.error });
        } catch (e) {
          resultados.push({ ...base, estado: 'erro', erro: `${nome}: ${mensagemDe(e)}` });
        }
        continue;
      }
      if (!r.ok) {
        resultados.push({
          ...base,
          estado: 'erro',
          erro: r.semFatura
            ? `${nome} não foi encontrada no WeGest para anular na KeyInvoice. Corrija por nota de crédito.`
            : (r.error ?? `${nome} não foi anulada na KeyInvoice.`),
        });
        continue;
      }
      try {
        await deps.anularLocal(alvo.id);
        resultados.push({
          ...base,
          estado: 'anulada',
          noFornecedor: r.jaAnulada ? 'ja_anulada' : 'anulada',
        });
      } catch (e) {
        resultados.push({
          ...base,
          estado: 'erro',
          erro:
            `${nome} ficou anulada na KeyInvoice, mas a cobrança não ficou anulada no WeGest ` +
            `(${mensagemDe(e)}). Tente de novo: a KeyInvoice não volta a anular.`,
        });
      }
      continue;
    }
    try {
      await deps.anularLocal(alvo.id);
      resultados.push({ ...base, estado: 'por_creditar' });
    } catch (e) {
      resultados.push({ ...base, estado: 'erro', erro: `${nome}: ${mensagemDe(e)}` });
    }
  }
  return resultados;
}

function mensagemDe(e: unknown): string {
  return (e as { message?: string })?.message || 'tente novamente';
}
