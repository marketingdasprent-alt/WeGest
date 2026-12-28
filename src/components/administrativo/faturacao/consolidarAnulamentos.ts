// Junta os vários movimentos de conta-corrente de um mesmo documento numa só linha e distingue
// uma nota de crédito de correção de uma que anula a fatura inteira. Só para o ecrã da
// Faturação: o extrato do cliente continua a mostrar cada movimento.
import { round2 } from '@/utils/financeiro';
import { isEstornoDeNotaCredito, type FaturacaoRow, type MovimentoRaw } from '../faturacao';

/** Linha de `notas_credito`, incluindo as que caem fora do período mostrado. */
export interface NotaCreditoResumo {
  id: string;
  codigo: number | null;
  cobranca_id: string | null;
  valor: number;
  motivo: string | null;
  estado: string;
  documento_externo_ref: string | null;
  created_at: string;
}

interface MovimentosDaNota {
  emissao: FaturacaoRow[];
  estorno: FaturacaoRow[];
}

const TOLERANCIA = 0.005;
const FATURA_JA_ANULADA = 'fatura já anulada';

/** "X | Anulada: Y | Nota de Débito N na KeyInvoice" → as três partes (é assim que a anulação grava). */
export function lerMotivoNota(motivo: string | null | undefined): {
  emissao: string | null;
  anulacao: string | null;
  notaDebito: string | null;
} {
  let resto = (motivo ?? '').trim();
  let notaDebito: string | null = null;
  let anulacao: string | null = null;
  const nd = resto.match(/\s*\|\s*Nota de Débito (.+?) na KeyInvoice$/);
  if (nd) {
    notaDebito = nd[1];
    resto = resto.slice(0, nd.index);
  }
  const an = resto.match(/(?:^|\s*\|\s*)Anulada: ([\s\S]*)$/);
  if (an) {
    anulacao = an[1].trim() || null;
    resto = resto.slice(0, an.index);
  }
  return { emissao: resto.trim() || null, anulacao, notaDebito };
}

/** A nota, somada às ativas emitidas antes dela, credita a fatura por inteiro? */
export function creditaFaturaInteira(
  nota: NotaCreditoResumo,
  notasDaCobranca: NotaCreditoResumo[],
  totalFatura: number | null | undefined
): boolean {
  if (!totalFatura || totalFatura <= 0) return false;
  const anteriores = notasDaCobranca.filter(
    (n) => n.id !== nota.id && n.estado === 'ativo' && n.created_at < nota.created_at
  );
  const creditado = [nota, ...anteriores].reduce((s, n) => s + (Number(n.valor) || 0), 0);
  return round2(creditado) >= round2(totalFatura) - TOLERANCIA;
}

function agruparPor<T>(itens: T[], chave: (item: T) => string | null): Map<string, T[]> {
  const grupos = new Map<string, T[]>();
  for (const item of itens) {
    const k = chave(item);
    if (!k) continue;
    const grupo = grupos.get(k);
    if (grupo) grupo.push(item);
    else grupos.set(k, [item]);
  }
  return grupos;
}

/** Par crédito/débito do mesmo documento → uma linha com os dois valores. */
function juntarPar(linhas: FaturacaoRow[], principal: 'credito' | 'debito'): FaturacaoRow {
  const base = linhas.find((l) => l.tipo === principal) ?? linhas[0];
  return {
    ...base,
    credito: linhas.find((l) => l.credito != null)?.credito ?? null,
    debito: linhas.find((l) => l.debito != null)?.debito ?? null,
  };
}

const comTexto = (...valores: Array<string | null | undefined>) =>
  valores.find((v) => !!v && v !== '—') ?? null;

/**
 * @param rows linhas de `mergeMovimentosToRows` (o id é o do movimento)
 * @param raw os movimentos que lhes deram origem
 * @param notas todas as notas de crédito das cobranças envolvidas
 */
export function consolidarAnulamentos(
  rows: FaturacaoRow[],
  raw: MovimentoRaw[],
  notas: NotaCreditoResumo[]
): FaturacaoRow[] {
  const notaPorId = new Map(notas.map((n) => [n.id, n]));
  const notasPorCobranca = agruparPor(notas, (n) => n.cobranca_id);
  const faturaPorCobranca = new Map<string, { numero: string | null; total: number | null }>();
  for (const m of raw) {
    if (m.cobranca_id && m.cobranca)
      faturaPorCobranca.set(m.cobranca_id, {
        numero: m.cobranca.documento_externo_ref,
        total: m.cobranca.valor_total,
      });
  }

  const porNota = new Map<string, MovimentosDaNota>();
  for (const r of rows) {
    if (r.origem !== 'nota_credito' || !r.notaCreditoId) continue;
    const chave = `${r.notaCreditoId}|${r.entidadeId}`;
    const grupo = porNota.get(chave) ?? { emissao: [], estorno: [] };
    (isEstornoDeNotaCredito(r.descritivo) ? grupo.estorno : grupo.emissao).push(r);
    porNota.set(chave, grupo);
  }

  /** id da linha original → o que fica no lugar dela (null = absorvida por outra). */
  const troca = new Map<string, FaturacaoRow | null>();
  const substituir = (linhas: FaturacaoRow[], nova: FaturacaoRow | null) => {
    linhas.forEach((l) => troca.set(l.id, null));
    if (nova) troca.set(nova.id, nova);
  };

  const anulamentosDeFatura = agruparPor(
    rows.filter((r) => r.docTipo === 'anulamento_fatura'),
    (r) => r.cobrancaId
  );

  for (const { emissao, estorno } of porNota.values()) {
    const primeira = emissao[0] ?? estorno[0];
    const nota = primeira.notaCreditoId ? notaPorId.get(primeira.notaCreditoId) : undefined;
    const fatura = primeira.cobrancaId ? faturaPorCobranca.get(primeira.cobrancaId) : undefined;
    const motivos = lerMotivoNota(nota?.motivo);
    const numeroNota = comTexto(nota?.documento_externo_ref, primeira.numeroNotaCredito);
    const anulada = nota ? nota.estado === 'anulado' : primeira.anulado || estorno.length > 0;

    if (emissao.length) {
      const faturaJaAnulada = emissao.some((l) => l.descritivo.includes(FATURA_JA_ANULADA));
      const linha: FaturacaoRow = {
        ...juntarPar(emissao, 'credito'),
        anulado: anulada,
        motivo: motivos.emissao,
        numeroNotaCredito: numeroNota,
        numeroAnulado: null,
      };
      // Anulação feita no contrato: a cobrança foi revertida e a NC só a formaliza. É um
      // anulamento só, e o documento fiscal dele é a nota de crédito. Uma nota parcial fica à
      // parte: a reversão continua a poder receber a nota de crédito do que falta.
      const reversao =
        faturaJaAnulada && !anulada && linha.cobrancaId
          ? anulamentosDeFatura.get(linha.cobrancaId)?.[0]
          : undefined;
      const cobreReversao =
        !!reversao &&
        !troca.has(reversao.id) &&
        round2(linha.credito ?? 0) >= round2(reversao.credito ?? 0) - TOLERANCIA;
      if (reversao && cobreReversao) {
        substituir(emissao, null);
        troca.set(reversao.id, {
          ...reversao,
          notaCreditoId: linha.notaCreditoId,
          numeroDoc: numeroNota ?? reversao.numeroDoc,
          numeroNotaCredito: numeroNota,
          motivo: motivos.emissao,
        });
      } else {
        const inteira =
          !!nota &&
          creditaFaturaInteira(
            nota,
            notasPorCobranca.get(nota.cobranca_id ?? '') ?? [],
            fatura?.total
          );
        // Com a reversão na lista, ela é o anulamento; sem se saber o total, vale o que a nota diz.
        const eAnulamento =
          !reversao && (inteira || (faturaJaAnulada && !anulada && !fatura?.total));
        substituir(emissao, {
          ...linha,
          docTipo: eAnulamento ? 'anulamento_fatura' : 'nota_credito',
          numeroAnulado: eAnulamento ? (fatura?.numero ?? null) : null,
        });
      }
    }

    if (estorno.length) {
      substituir(estorno, {
        ...juntarPar(estorno, 'debito'),
        numeroDoc: motivos.notaDebito ?? numeroNota ?? '—',
        numeroNotaCredito: numeroNota,
        numeroAnulado: numeroNota,
        motivo: motivos.anulacao,
        anulado: false,
      });
    }
  }

  return rows.flatMap((r) => {
    if (troca.has(r.id)) {
      const nova = troca.get(r.id);
      return nova ? [nova] : [];
    }
    if ((r.docTipo === 'fatura' || r.docTipo === 'fatura_recibo') && r.cobrancaId && !r.anulado) {
      const ativas = (notasPorCobranca.get(r.cobrancaId) ?? []).filter((n) => n.estado === 'ativo');
      const total = faturaPorCobranca.get(r.cobrancaId)?.total;
      const inteira = ativas.some((n) => creditaFaturaInteira(n, ativas, total));
      return [inteira ? { ...r, anulado: true } : r];
    }
    return [r];
  });
}
