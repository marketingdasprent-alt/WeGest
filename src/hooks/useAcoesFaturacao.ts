import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { LinhaFaturacao } from '@/components/administrativo/faturacao/documentosFiscais';
import type { ReciboCobrancaAlvo } from '@/components/faturacao/RecibosDialog';
import type { ParcelamentoFaturaAlvo } from '@/components/faturacao/ParcelamentoDialog';
import type { NotaCreditoCobranca } from '@/components/renting/contratos/NotaCreditoDialog';
import { anularNotaCreditoNoProvider, anularReciboNoProvider } from '@/lib/faturacao';

/** Os erros do Supabase são objetos com `message`, nem sempre instâncias de Error. */
function mensagemDeErro(e: unknown): string {
  if (typeof e === 'object' && e !== null && 'message' in e && typeof e.message === 'string')
    return e.message || 'tente novamente';
  return 'tente novamente';
}

/** Cobrança com o que já foi pago e creditado; null quando não existe. */
async function resolverCobranca(cobrancaId: string) {
  const { data: cob, error: cobErr } = await supabase
    .from('contrato_cobrancas')
    .select(
      'id,org_id,descricao,valor_total,taxa_iva,emite_fatura_fiscal,estado,destinatario_id,destinatario_nome,contrato_id,documento_externo_ref'
    )
    .eq('id', cobrancaId)
    .maybeSingle();
  if (cobErr) throw cobErr;
  if (!cob) return null;
  const { data: recs, error: recsErr } = await supabase
    .from('recibos')
    .select('valor')
    .eq('referencia', cobrancaId)
    .eq('estado', 'ativo');
  if (recsErr) throw recsErr;
  const pago = (recs ?? []).reduce((s, r) => s + Number(r.valor || 0), 0);
  const { data: ncs, error: ncsErr } = await supabase
    .from('notas_credito')
    .select('valor')
    .eq('cobranca_id', cobrancaId)
    .eq('estado', 'ativo');
  if (ncsErr) throw ncsErr;
  const creditado = (ncs ?? []).reduce((s, n) => s + Number(n.valor || 0), 0);
  return { cob, pago, creditado };
}

interface OpcoesAcoes {
  /** Fecha o painel do documento antes de abrir outro diálogo. */
  onFechar: () => void;
  /** Recarrega a lista depois de emitir ou anular. */
  onAlterado: () => void;
}

/** Ações sobre um documento da Faturação: recibo, nota de crédito, parcelamento e anulação. */
export function useAcoesFaturacao({ onFechar, onAlterado }: OpcoesAcoes) {
  const [orgId, setActionOrgId] = useState('');
  const [reciboOpen, setReciboOpen] = useState(false);
  const [reciboAlvo, setReciboAlvo] = useState<ReciboCobrancaAlvo | null>(null);
  const [ncAlvo, setNcAlvo] = useState<NotaCreditoCobranca | null>(null);
  const [ncJaCreditado, setNcJaCreditado] = useState(0);
  const [ncMotivo, setNcMotivo] = useState('');
  const [anularRow, setAnularRow] = useState<LinhaFaturacao | null>(null);
  const [anularBusy, setAnularBusy] = useState(false);
  const [anularMotivo, setAnularMotivo] = useState('');
  const [parcelamentoAlvo, setParcelamentoAlvo] = useState<ParcelamentoFaturaAlvo | null>(null);

  const [aPreparar, setAPreparar] = useState(false);
  const pedidoAtual = useRef(0);

  /** Quem fecha o painel ou abre outro documento já não quer o diálogo que estava a caminho. */
  function cancelarPreparacao() {
    pedidoAtual.current += 1;
    setAPreparar(false);
  }

  /** A cobrança desta linha, já com o aviso dado quando não se consegue ler. */
  async function cobrancaOuAviso(cobrancaId: string) {
    const pedido = ++pedidoAtual.current;
    setAPreparar(true);
    try {
      const r = await resolverCobranca(cobrancaId);
      if (pedido !== pedidoAtual.current) return null;
      setAPreparar(false);
      if (!r) toast.error('Cobrança não encontrada.');
      return r;
    } catch (e: unknown) {
      if (pedido !== pedidoAtual.current) return null;
      setAPreparar(false);
      console.error('Erro ao ler a cobrança:', e);
      toast.error(`Erro ao ler a cobrança: ${mensagemDeErro(e)}`);
      return null;
    }
  }

  async function abrirReciboParaRow(row: LinhaFaturacao) {
    if (!row.cobrancaId) return;
    const r = await cobrancaOuAviso(row.cobrancaId);
    if (!r) return;
    // O estado real da cobrança é a razão a mostrar primeiro — "já está
    // liquidada" era mostrado também para uma fatura ANULADA (achado ao
    // testar manualmente: saldoPagar chega a 0 tanto por ter sido paga como
    // por ter sido anulada e creditada; o aviso tem de dizer qual das duas
    // é verdade, não assumir sempre "liquidada").
    if (r.cob.estado === 'anulada') {
      toast.info('Esta fatura foi anulada — não é possível registar um recibo.');
      return;
    }
    const total = Math.round((Number(r.cob.valor_total) || 0) * 100) / 100;
    const saldoPagar = Math.round((total - r.pago - r.creditado) * 100) / 100;
    if (saldoPagar <= 0.005) {
      toast.info('Esta fatura já está liquidada.');
      return;
    }
    onFechar();
    setActionOrgId(r.cob.org_id);
    setReciboAlvo({
      id: r.cob.id,
      descricao: r.cob.descricao,
      valor_total: r.cob.valor_total,
      saldoPagar,
      destinatario_id: r.cob.destinatario_id,
      destinatario_nome: r.cob.destinatario_nome,
      contrato_id: r.cob.contrato_id,
      documento_externo_ref: r.cob.documento_externo_ref,
    });
    setReciboOpen(true);
  }

  async function abrirNcParaRow(row: LinhaFaturacao, motivoPadrao = '') {
    if (!row.cobrancaId) return;
    const r = await cobrancaOuAviso(row.cobrancaId);
    if (!r) return;
    if (!r.cob.emite_fatura_fiscal) {
      toast.error('Cobrança interna não tem fatura a creditar.');
      return;
    }
    const total = Math.round((Number(r.cob.valor_total) || 0) * 100) / 100;
    const saldoCreditar = Math.round((total - r.creditado) * 100) / 100;
    if (saldoCreditar <= 0.005) {
      toast.info('Esta fatura já está totalmente creditada.');
      return;
    }
    onFechar();
    setActionOrgId(r.cob.org_id);
    setNcJaCreditado(r.creditado);
    setNcMotivo(motivoPadrao);
    setNcAlvo({
      id: r.cob.id,
      descricao: r.cob.descricao,
      valor_total: r.cob.valor_total,
      taxa_iva: r.cob.taxa_iva,
      destinatario_id: r.cob.destinatario_id,
      destinatario_nome: r.cob.destinatario_nome,
      contrato_id: r.cob.contrato_id ?? null,
      documento_externo_ref: r.cob.documento_externo_ref,
    });
  }

  async function abrirParcelarParaRow(row: LinhaFaturacao) {
    if (!row.cobrancaId) return;
    const invoice = row.documento;
    if (!invoice || invoice.tipo !== 'FT') {
      toast.error('Só é possível parcelar uma Factura (FT) por liquidar.');
      return;
    }
    const r = await cobrancaOuAviso(row.cobrancaId);
    if (!r) return;
    // Mesmo motivo do fix em abrirReciboParaRow: o estado real da cobrança é
    // a razão a mostrar primeiro, nunca assumir "já está liquidada" quando na
    // verdade foi anulada.
    if (r.cob.estado === 'anulada') {
      toast.info('Esta fatura foi anulada — não é possível criar um acordo de pagamento.');
      return;
    }
    const total = Math.round((Number(r.cob.valor_total) || 0) * 100) / 100;
    // Mesma fórmula que abrirReciboParaRow: total − recibos ativos − NC ativas.
    const saldoPagar = Math.round((total - r.pago - r.creditado) * 100) / 100;
    if (saldoPagar <= 0.005) {
      toast.info('Esta fatura já está liquidada.');
      return;
    }
    onFechar();
    setParcelamentoAlvo({
      cobrancaId: r.cob.id,
      contratoId: r.cob.contrato_id,
      numeroDocumento: r.cob.documento_externo_ref || row.numeroDoc || '',
      // `invoice` (não `invoice?.`): o gate acima já devolveu se `invoice` fosse
      // null — chegado aqui está sempre definido (é uma const, nunca reatribuído).
      dataDocumento: invoice.data_emissao || row.dataMovimento || '',
      valorTotal: total,
      saldoPagar,
      titularId: r.cob.destinatario_id,
      titularNome: r.cob.destinatario_nome,
      titularNif: invoice.cliente_nif ?? null,
    });
  }

  async function abrirAnular(row: LinhaFaturacao) {
    if (row.docTipo === 'fatura') {
      await abrirNcParaRow(
        row,
        `Anulação da fatura ${row.numeroDoc !== '—' ? row.numeroDoc : row.contratoLabel}`.trim()
      );
      return;
    }
    onFechar();
    setAnularRow(row);
  }

  async function confirmarAnular() {
    const row = anularRow;
    if (!row) return;
    const motivo = anularMotivo.trim();
    if (!motivo) {
      toast.error('Indica o motivo da anulação.');
      return;
    }
    setAnularBusy(true);
    try {
      if (row.docTipo === 'recibo' && row.reciboId) {
        const { error } = await supabase
          .from('recibos')
          .update({ estado: 'anulado', observacoes: motivo })
          .eq('id', row.reciboId)
          .eq('estado', 'ativo');
        if (error) throw error;
        if (row.referencia) {
          const { error: cobrancaErr } = await supabase
            .from('contrato_cobrancas')
            .update({ estado: 'emitida' })
            .eq('id', row.referencia)
            .eq('estado', 'paga');
          if (cobrancaErr) {
            console.error('Falha ao reabrir a cobrança do recibo:', cobrancaErr);
            toast.error(
              `Recibo anulado, mas a fatura pode continuar como paga: ${cobrancaErr.message}`
            );
          }
        }
        // Se este recibo pertence a uma parcela de acordo, reabre-a (estava
        // liquidacao_pendente/paga) e fecha a linha do outbox associada —
        // sem isto a parcela ficava presa e o drain (5 em 5 min) tentava
        // emitir um RC para um pagamento já anulado. No-op se não pertencer
        // a nenhum acordo.
        const { error: parcelaErr } = await supabase.rpc('acordo_parcela_reverter_pagamento', {
          p_recibo_id: row.reciboId,
        });
        if (parcelaErr) {
          console.error('Falha ao reverter parcela do acordo:', parcelaErr);
          toast.error(
            `Recibo anulado, mas a parcela do acordo pode ter ficado desatualizada: ${parcelaErr.message}`
          );
        }
        await anularReciboNoProvider(row.reciboId);
        toast.success('Recibo anulado (anulamento lançado na conta-corrente).');
      } else if (row.notaCreditoId) {
        const { data: ncAtual } = await supabase
          .from('notas_credito')
          .select('motivo')
          .eq('id', row.notaCreditoId)
          .single();
        const motivoFinal = (ncAtual?.motivo ?? '').trim()
          ? `${(ncAtual?.motivo ?? '').trim()} | Anulada: ${motivo}`
          : `Anulada: ${motivo}`;
        // Primeiro no programa de faturação: se lá recusar, a NC fica ativa
        // aqui também, para os dois lados não ficarem diferentes.
        const noProvider = await anularNotaCreditoNoProvider(row.notaCreditoId, motivo);
        if (!noProvider.ok) {
          toast.error(
            `Não foi possível anular a nota de crédito na KeyInvoice: ${noProvider.error}`
          );
          return;
        }
        const nd = noProvider.notaDebito;
        const { error } = await supabase
          .from('notas_credito')
          .update({
            estado: 'anulado',
            motivo: nd ? `${motivoFinal} | Nota de Débito ${nd} na KeyInvoice` : motivoFinal,
          })
          .eq('id', row.notaCreditoId);
        if (error) throw error;
        toast.success(
          nd
            ? `Nota de crédito anulada. Na KeyInvoice ficou a Nota de Débito ${nd}${noProvider.jaExistia ? ' (já existia)' : ''}.`
            : 'Nota de crédito anulada.'
        );
        if (noProvider.aviso) toast.warning(noProvider.aviso);
      }
      onAlterado();
      setAnularRow(null);
      setAnularMotivo('');
    } catch (e: unknown) {
      console.error('Erro ao anular:', e);
      toast.error(`Erro ao anular: ${mensagemDeErro(e)}`);
    } finally {
      setAnularBusy(false);
    }
  }

  return {
    orgId,
    aPreparar,
    cancelarPreparacao,
    /** Há um diálogo de ação aberto. */
    dialogoAberto: reciboOpen || !!ncAlvo || !!parcelamentoAlvo || !!anularRow,
    reciboOpen,
    setReciboOpen,
    reciboAlvo,
    ncAlvo,
    fecharNc: () => setNcAlvo(null),
    ncJaCreditado,
    ncMotivo,
    parcelamentoAlvo,
    fecharParcelamento: () => setParcelamentoAlvo(null),
    anularRow,
    anularBusy,
    anularMotivo,
    setAnularMotivo,
    confirmarAnular,
    fecharAnular: () => {
      if (anularBusy) return;
      setAnularRow(null);
      setAnularMotivo('');
    },
    abrirRecibo: abrirReciboParaRow,
    abrirNotaCredito: (row: LinhaFaturacao) => abrirNcParaRow(row),
    abrirParcelar: abrirParcelarParaRow,
    abrirAnular,
  };
}
