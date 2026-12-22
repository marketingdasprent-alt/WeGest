import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import {
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  subDays,
  subWeeks,
  addWeeks,
  subMonths,
  addMonths,
  isSameMonth,
  isThisWeek,
  format,
} from 'date-fns';
import { pt } from 'date-fns/locale';
import { RefreshCw, FileSpreadsheet, Printer, Banknote } from 'lucide-react';
import { StickyPageHeader } from '@/components/ui/StickyPageHeader';
import { FinanceiroSection } from '@/components/ui/financeiro-section';
import { Button } from '@/components/ui/button';
import { useEstacoes } from '@/hooks/useEstacoes';
import { useClientesEmpresas } from '@/hooks/useClientesEmpresas';
import {
  movimentoSelect,
  mergeMovimentosToRows,
  filtrarFaturacao,
  DOC_TIPO_LABEL,
  type DocTipo,
  metodoLabel,
  type MovimentoRaw,
  type FaturacaoRow,
} from './faturacao';
import { formatCurrency, formatDateTime } from '@/utils/formatters';
import { fmtDay, capitalize, emptyResumo, getWeekShortcuts } from '@/utils/financeiro';
import type { InvoiceMetadata } from '@/types/faturacao';
import type { FaturacaoDocEmitente } from '@/types/faturacao';
import type { ReciboCobrancaAlvo } from '@/components/faturacao/RecibosDialog';
import type { NotaCreditoCobranca } from '@/components/renting/contratos/NotaCreditoDialog';
import {
  ParcelamentoDialog,
  type ParcelamentoFaturaAlvo,
} from '@/components/faturacao/ParcelamentoDialog';
import { useAcordoAtivoPorCobranca } from '@/hooks/useAcordosPagamento';
import { anularNotaCreditoNoProvider, anularReciboNoProvider } from '@/lib/faturacao';
import { FaturacaoToolbarSection } from './faturacao/sections/FaturacaoToolbarSection';
import { FaturacaoListaSection } from './faturacao/sections/FaturacaoListaSection';
import { FaturacaoDialogsSection } from './faturacao/sections/FaturacaoDialogsSection';
import { FaturacaoAlertasSection } from './faturacao/sections/FaturacaoAlertasSection';
import { useEstadoPersistido } from '@/hooks/useEstadoPersistido';

const PAGE_SIZE = 50,
  WEEK_STARTS_ON = 1,
  EXPORT_CAP = 5000,
  LIST_CAP = 1000,
  TODAS = 'todas',
  TODOS = 'todos';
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
const getWeekShortcutButtons = () => getWeekShortcuts();
const emptyKpi = (dl = '') => emptyResumo(dl);

export type PeriodoFaturacao = 'semana' | 'mes' | 'tudo';
const escHtml = (t: string) =>
  t.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c
  );

type InvoiceDocs = { ft?: InvoiceMetadata; nc?: InvoiceMetadata; rc?: InvoiceMetadata };

export function FaturacaoContent() {
  const navigate = useNavigate();
  const { data: estacoes = [] } = useEstacoes();
  const estacoesMap = useMemo(() => {
    const m: Record<string, string> = {};
    estacoes.forEach((e) => (m[e.id] = e.nome));
    return m;
  }, [estacoes]);

  const [estacaoId, setEstacaoId] = useEstadoPersistido<string>('faturacao.estacao', TODAS);
  const [metodo, setMetodo] = useEstadoPersistido<string>('faturacao.metodo', TODOS);
  const [periodo, setPeriodo] = useEstadoPersistido<PeriodoFaturacao>(
    'faturacao.periodo',
    'semana'
  );
  const [docTipoFiltro, setDocTipoFiltro] = useEstadoPersistido<string>('faturacao.tipo', TODOS);
  const [utilizadorFiltro, setUtilizadorFiltro] = useEstadoPersistido<string>(
    'faturacao.utilizador',
    TODOS
  );
  const [pesquisa, setPesquisa] = useState('');
  const [selectedWeek, setSelectedWeek] = useState<Date>(
    () => lerSemanaGuardada() ?? subWeeks(new Date(), 1)
  );
  const [page, setPage] = useState(1);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    sessionStorage.setItem(SELECTED_WEEK_KEY, selectedWeek.toISOString());
  }, [selectedWeek]);

  const weekStart = startOfWeek(selectedWeek, { weekStartsOn: WEEK_STARTS_ON });
  const weekEnd = endOfWeek(selectedWeek, { weekStartsOn: WEEK_STARTS_ON });
  const isCurrentWeek = isThisWeek(selectedWeek, { weekStartsOn: WEEK_STARTS_ON });
  const weekShortcuts = getWeekShortcutButtons();
  const goToPreviousWeek = () => {
    setSelectedWeek((d) => (periodo === 'mes' ? subMonths(d, 1) : subWeeks(d, 1)));
    setPage(1);
  };
  const goToNextWeek = () => {
    setSelectedWeek((d) => (periodo === 'mes' ? addMonths(d, 1) : addWeeks(d, 1)));
    setPage(1);
  };
  const handleWeekDayClick = (day?: Date) => {
    if (day) {
      setSelectedWeek(day);
      setPage(1);
    }
  };
  const selectWeekShortcut = (d: Date) => {
    setSelectedWeek(d);
    setPage(1);
  };
  const getWeekLabel = () => {
    if (periodo === 'mes') return capitalize(format(selectedWeek, 'MMMM yyyy', { locale: pt }));
    const l = `${format(weekStart, 'dd/MM')} - ${format(weekEnd, 'dd/MM/yyyy')}`;
    return isCurrentWeek ? `${l} (Semana Actual)` : l;
  };

  const [rawMovimentos, setRawMovimentos] = useState<MovimentoRaw[]>([]);
  const [capped, setCapped] = useState(false);
  const [invoiceByCobranca, setInvoiceByCobranca] = useState<Map<string, InvoiceDocs>>(new Map());
  // Um acordo de parcelamento gera VÁRIOS recibos para a MESMA cobrança —
  // invoiceByCobranca só guarda o mais recente por (cobrança, tipo), o que
  // fazia todas as linhas de recibo de um acordo mostrarem sempre o último
  // (achado ao testar manualmente). Chave = numeroDoc (documento_externo_ref
  // do recibo, já escrito de volta) → resolve cada linha ao SEU documento.
  const [invoiceByNumero, setInvoiceByNumero] = useState<Map<string, InvoiceMetadata>>(new Map());
  const [loading, setLoading] = useState(true);
  const [profilesMap, setProfilesMap] = useState<Record<string, string>>({});
  const profilesRef = useRef<Record<string, string>>({});

  const [kpis, setKpis] = useState({
    hoje: emptyKpi(),
    ontem: emptyKpi(),
    semana: emptyKpi(),
    mes: emptyKpi(),
  });
  const [loadingKpis, setLoadingKpis] = useState(true);

  const [selectedRow, setSelectedRow] = useState<FaturacaoRow | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const { empresas } = useClientesEmpresas();
  const emitente: FaturacaoDocEmitente | null = useMemo(
    () =>
      empresas.length === 1
        ? { nomeCompleto: empresas[0].nomeCompleto, nif: empresas[0].nif, sede: empresas[0].sede }
        : null,
    [empresas]
  );
  const [actionOrgId, setActionOrgId] = useState('');
  const [reciboOpen, setReciboOpen] = useState(false);
  const [reciboAlvo, setReciboAlvo] = useState<ReciboCobrancaAlvo | null>(null);
  const [ncAlvo, setNcAlvo] = useState<NotaCreditoCobranca | null>(null);
  const [ncJaCreditado, setNcJaCreditado] = useState(0);
  const [ncMotivo, setNcMotivo] = useState('');
  const [anularRow, setAnularRow] = useState<FaturacaoRow | null>(null);
  const [anularBusy, setAnularBusy] = useState(false);
  const [anularMotivo, setAnularMotivo] = useState('');
  const [parcelamentoAlvo, setParcelamentoAlvo] = useState<ParcelamentoFaturaAlvo | null>(null);
  // Decide se o botão de parcelamento abre o ParcelamentoDialog (sem acordo vivo)
  // ou navega para o acordo já existente (useAcordoAtivoPorCobranca, Fase 4A).
  const { data: acordoAtivo } = useAcordoAtivoPorCobranca(selectedRow?.cobrancaId ?? null);

  async function resolverCobranca(cobrancaId: string) {
    const { data: cob } = await supabase
      .from('contrato_cobrancas')
      .select(
        'id,org_id,descricao,valor_total,taxa_iva,emite_fatura_fiscal,estado,destinatario_id,destinatario_nome,contrato_id,documento_externo_ref'
      )
      .eq('id', cobrancaId)
      .single();
    if (!cob) return null;
    const { data: recs } = await supabase
      .from('recibos')
      .select('valor')
      .eq('referencia', cobrancaId)
      .eq('estado', 'ativo');
    const pago = (recs ?? []).reduce((s: number, r: any) => s + Number(r.valor || 0), 0);
    const { data: ncs } = await supabase
      .from('notas_credito')
      .select('valor')
      .eq('cobranca_id', cobrancaId)
      .eq('estado', 'ativo');
    const creditado = (ncs ?? []).reduce((s: number, n: any) => s + Number(n.valor || 0), 0);
    return { cob: cob as any, pago, creditado };
  }

  async function abrirReciboParaRow(row: FaturacaoRow) {
    if (!row.cobrancaId) return;
    setDialogOpen(false);
    const r = await resolverCobranca(row.cobrancaId);
    if (!r) {
      toast.error('Cobrança não encontrada.');
      return;
    }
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

  async function abrirNcParaRow(row: FaturacaoRow, motivoPadrao = '') {
    if (!row.cobrancaId) return;
    setDialogOpen(false);
    const r = await resolverCobranca(row.cobrancaId);
    if (!r) {
      toast.error('Cobrança não encontrada.');
      return;
    }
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

  async function abrirParcelarParaRow(row: FaturacaoRow) {
    if (!row.cobrancaId) return;
    const invoice = docFiscalDaLinha(row);
    if (!invoice || invoice.tipo !== 'FT') {
      toast.error('Só é possível parcelar uma Factura (FT) por liquidar.');
      return;
    }
    setDialogOpen(false);
    const r = await resolverCobranca(row.cobrancaId);
    if (!r) {
      toast.error('Cobrança não encontrada.');
      return;
    }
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

  async function abrirAnular(row: FaturacaoRow) {
    if (row.docTipo === 'fatura') {
      await abrirNcParaRow(
        row,
        `Anulação da fatura ${row.numeroDoc !== '—' ? row.numeroDoc : row.contratoLabel}`.trim()
      );
      return;
    }
    setDialogOpen(false);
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
        if (row.referencia)
          await supabase
            .from('contrato_cobrancas')
            .update({ estado: 'emitida' })
            .eq('id', row.referencia)
            .eq('estado', 'paga');
        // Se este recibo pertence a uma parcela de acordo, reabre-a (estava
        // liquidacao_pendente/paga) e fecha a linha do outbox associada —
        // sem isto a parcela ficava presa e o drain (5 em 5 min) tentava
        // emitir um RC para um pagamento já anulado. No-op se não pertencer
        // a nenhum acordo.
        const { error: parcelaErr } = await supabase.rpc(
          'acordo_parcela_reverter_pagamento' as any,
          { p_recibo_id: row.reciboId }
        );
        if (parcelaErr) {
          console.error('Falha ao reverter parcela do acordo:', parcelaErr);
          toast.error(
            `Recibo anulado, mas a parcela do acordo pode ter ficado desatualizada: ${parcelaErr.message}`
          );
        }
        await anularReciboNoProvider(row.reciboId);
        toast.success('Recibo anulado (anulamento lançado na conta-corrente).');
      } else if (row.docTipo === 'nota_credito' && row.notaCreditoId) {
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
      setReloadToken((t) => t + 1);
      setAnularRow(null);
      setAnularMotivo('');
    } catch (e: any) {
      console.error('Erro ao anular:', e);
      toast.error(`Erro ao anular: ${e?.message ?? 'tente novamente'}`);
    } finally {
      setAnularBusy(false);
    }
  }

  function docFiscalDaLinha(row: FaturacaoRow | null): InvoiceMetadata | null {
    if (!row) return null;
    if (row.docTipo === 'fatura' || row.docTipo === 'fatura_recibo')
      return (row.cobrancaId && invoiceByCobranca.get(row.cobrancaId)?.ft) || null;
    if (row.docTipo === 'nota_credito')
      return (row.cobrancaId && invoiceByCobranca.get(row.cobrancaId)?.nc) || null;
    if (row.docTipo === 'recibo')
      // Prioriza o documento DESTA linha (numeroDoc = documento_externo_ref do
      // recibo, único por recibo) — o fallback por cobrança só serve dados
      // antigos, de antes do write-back existir, e só está certo se a
      // cobrança tiver tido um único recibo alguma vez.
      return (
        (row.numeroDoc !== '—' && invoiceByNumero.get(row.numeroDoc)) ||
        (row.referencia && invoiceByCobranca.get(row.referencia)?.rc) ||
        null
      );
    return null;
  }

  const stationSel = estacaoId !== TODAS;
  const metodoSel = metodo !== TODOS;
  const periodoInicio = periodo === 'mes' ? startOfMonth(selectedWeek) : weekStart;
  const periodoFim = periodo === 'mes' ? endOfMonth(selectedWeek) : weekEnd;
  const dateFrom = periodo === 'tudo' ? null : fmtDay(periodoInicio);
  const dateTo = periodo === 'tudo' ? null : fmtDay(periodoFim);
  const periodoLabel =
    periodo === 'tudo' ? 'Todas as datas' : `${fmtDay(periodoInicio)} – ${fmtDay(periodoFim)}`;
  const navegacaoNoFim = periodo === 'mes' ? isSameMonth(selectedWeek, new Date()) : isCurrentWeek;

  const resolveProfiles = useCallback(async (ids: Array<string | null>) => {
    const missing = Array.from(
      new Set(ids.filter((id): id is string => !!id && !(id in profilesRef.current)))
    );
    if (!missing.length) return;
    missing.forEach((id) => {
      if (!(id in profilesRef.current)) profilesRef.current[id] = '—';
    });
    const { data } = await supabase.from('profiles').select('id, nome').in('id', missing);
    if (data?.length) {
      const r: Record<string, string> = {};
      data.forEach((p: any) => {
        r[p.id] = p.nome || '—';
        profilesRef.current[p.id] = p.nome || '—';
      });
      setProfilesMap((prev) => ({ ...prev, ...r }));
    }
  }, []);

  // ── KPIs ──
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoadingKpis(true);
      try {
        const now = new Date(),
          todayStr = fmtDay(now),
          yStr = fmtDay(subDays(now, 1));
        const wS = fmtDay(startOfWeek(now, { weekStartsOn: WEEK_STARTS_ON })),
          wE = fmtDay(endOfWeek(now, { weekStartsOn: WEEK_STARTS_ON }));
        const mS = fmtDay(startOfMonth(now)),
          mE = fmtDay(endOfMonth(now));
        const { data, error } = await supabase
          .from('conta_movimentos')
          .select(
            'valor,tipo,origem,data_movimento,contrato:contratos_renting!conta_movimentos_contrato_id_fkey(estacao_entrega_id)'
          )
          .in('origem', ['cobranca', 'nota_credito'])
          .gte('data_movimento', [mS, wS, yStr].sort()[0]);
        if (error || cancelled) return;
        const k = {
          hoje: emptyKpi(format(now, 'dd/MM')),
          ontem: emptyKpi(format(subDays(now, 1), 'dd/MM')),
          semana: emptyKpi(`${format(wS, 'dd/MM')} – ${format(wE, 'dd/MM')}`),
          mes: emptyKpi(capitalize(format(now, 'MMMM', { locale: pt }))),
        };
        (data ?? []).forEach((m: any) => {
          const d = m.data_movimento;
          if (!d) return;
          const v = Number(m.valor) || 0,
            signed = m.tipo === 'debito' ? v : -v,
            isF = m.tipo === 'debito' && m.origem === 'cobranca';
          const est = m.contrato?.estacao_entrega_id ?? null;
          if (stationSel && est !== estacaoId) return;
          if (d === todayStr) {
            k.hoje.valor += signed;
            if (isF) k.hoje.count += 1;
          }
          if (d === yStr) {
            k.ontem.valor += signed;
            if (isF) k.ontem.count += 1;
          }
          if (d >= wS && d <= wE) {
            k.semana.valor += signed;
            if (isF) k.semana.count += 1;
          }
          if (d >= mS && d <= mE) {
            k.mes.valor += signed;
            if (isF) k.mes.count += 1;
          }
        });
        if (!cancelled) setKpis(k);
      } catch (e) {
        console.error('Erro ao carregar KPIs:', e);
      } finally {
        if (!cancelled) setLoadingKpis(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estacaoId, stationSel, reloadToken]);

  // ── Movimentos ──
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        let q = supabase
          .from('conta_movimentos')
          .select(movimentoSelect({ contratoInner: stationSel }))
          .order('data_movimento', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(LIST_CAP + 1);
        if (stationSel) q = q.eq('contrato.estacao_entrega_id', estacaoId);
        if (dateFrom) q = q.gte('data_movimento', dateFrom);
        if (dateTo) q = q.lte('data_movimento', dateTo);
        const { data, error } = await q;
        if (error) throw error;
        if (cancelled) return;
        const recebidos = (data ?? []) as unknown as MovimentoRaw[];
        const all = recebidos.slice(0, LIST_CAP);
        setCapped(recebidos.length > LIST_CAP);
        setRawMovimentos(all);
        resolveProfiles(all.map((m) => m.created_by));
      } catch (e) {
        console.error('Erro ao carregar lista:', e);
        toast.error('Erro ao carregar faturação');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estacaoId, stationSel, dateFrom, dateTo, reloadToken]);

  // ── Documentos fiscais ──
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const ids = Array.from(
        new Set(
          rawMovimentos
            .flatMap((m) => [m.cobranca_id, m.recibo?.referencia ?? null])
            .filter((x): x is string => !!x)
        )
      );
      if (!ids.length) {
        if (!cancelled) setInvoiceByCobranca(new Map());
        return;
      }
      const { data, error } = await supabase
        .from('invoices')
        .select('*')
        .in('cobranca_id', ids)
        .eq('status', 'emitida');
      if (error || cancelled) return;
      const m = new Map<string, InvoiceDocs>();
      const porNumero = new Map<string, InvoiceMetadata>();
      for (const inv of (data ?? []) as InvoiceMetadata[]) {
        if (inv.numero) porNumero.set(inv.numero, inv);
        if (!inv.cobranca_id) continue;
        const slot = m.get(inv.cobranca_id) ?? {};
        const key: keyof InvoiceDocs = inv.tipo === 'NC' ? 'nc' : inv.tipo === 'RC' ? 'rc' : 'ft';
        const prev = slot[key];
        if (!prev || (inv.created_at ?? '') > (prev.created_at ?? '')) slot[key] = inv;
        m.set(inv.cobranca_id, slot);
      }
      if (!cancelled) {
        setInvoiceByCobranca(m);
        setInvoiceByNumero(porNumero);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rawMovimentos]);

  const allDocs = useMemo(
    () => mergeMovimentosToRows(rawMovimentos, estacoesMap, profilesMap),
    [rawMovimentos, estacoesMap, profilesMap]
  );
  const filtrosLista = useMemo(
    () => ({
      pesquisa,
      metodo: metodoSel ? metodo : '',
      docTipo: docTipoFiltro !== TODOS ? docTipoFiltro : '',
      utilizador: utilizadorFiltro !== TODOS ? utilizadorFiltro : '',
    }),
    [pesquisa, metodoSel, metodo, docTipoFiltro, utilizadorFiltro]
  );
  const filteredDocs = useMemo(
    () => filtrarFaturacao(allDocs, filtrosLista),
    [allDocs, filtrosLista]
  );
  const utilizadoresOpcoes = useMemo(() => {
    const nomes = new Set(allDocs.map((d) => d.utilizador).filter((n) => n && n !== '—'));
    if (utilizadorFiltro !== TODOS) nomes.add(utilizadorFiltro);
    return Array.from(nomes).sort((a, b) => a.localeCompare(b, 'pt'));
  }, [allDocs, utilizadorFiltro]);
  const totalCount = filteredDocs.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const rows = useMemo(
    () => filteredDocs.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredDocs, page]
  );
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [totalPages, page]);

  const scopeLabel = stationSel ? estacoesMap[estacaoId] || 'Estação' : 'Todas as estações';

  const pageWindow = useMemo(() => {
    const maxB = 5;
    let s = Math.max(1, page - 2);
    const e = Math.min(totalPages, s + maxB - 1);
    s = Math.max(1, e - maxB + 1);
    const a: number[] = [];
    for (let p = s; p <= e; p++) a.push(p);
    return a;
  }, [page, totalPages]);

  const goToPage = (p: number) => {
    if (p >= 1 && p <= totalPages) setPage(p);
  };
  const hasFilters =
    stationSel ||
    metodoSel ||
    docTipoFiltro !== TODOS ||
    utilizadorFiltro !== TODOS ||
    pesquisa.trim() !== '' ||
    periodo !== 'semana';
  const limparFiltros = () => {
    setEstacaoId(TODAS);
    setMetodo(TODOS);
    setDocTipoFiltro(TODOS);
    setUtilizadorFiltro(TODOS);
    setPesquisa('');
    setPeriodo('semana');
    setPage(1);
  };

  const fetchAllRows = useCallback(async (): Promise<FaturacaoRow[]> => {
    let q = supabase
      .from('conta_movimentos')
      .select(movimentoSelect({ contratoInner: stationSel }))
      .order('data_movimento', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(EXPORT_CAP);
    if (stationSel) q = q.eq('contrato.estacao_entrega_id', estacaoId);
    if (dateFrom) q = q.gte('data_movimento', dateFrom);
    if (dateTo) q = q.lte('data_movimento', dateTo);
    const { data, error } = await q;
    if (error) throw error;
    const raw = (data ?? []) as unknown as MovimentoRaw[];
    const ids = Array.from(new Set(raw.map((m) => m.created_by).filter((x): x is string => !!x)));
    const lp: Record<string, string> = { ...profilesMap };
    const missing = ids.filter((id) => !(id in lp));
    if (missing.length) {
      const { data: profs } = await supabase.from('profiles').select('id, nome').in('id', missing);
      (profs ?? []).forEach((p: any) => (lp[p.id] = p.nome || '—'));
    }
    const docs = mergeMovimentosToRows(raw, estacoesMap, lp);
    return filtrarFaturacao(docs, filtrosLista);
  }, [estacaoId, stationSel, dateFrom, dateTo, filtrosLista, estacoesMap, profilesMap]);

  const handleExportExcel = async () => {
    const tid = toast.loading('A exportar…');
    try {
      const all = await fetchAllRows();
      if (!all.length) {
        toast.error('Nada para exportar.', { id: tid });
        return;
      }
      const ws = XLSX.utils.json_to_sheet(
        all.map((r) => ({
          ID: r.numeroDoc !== '—' ? r.numeroDoc : r.id.slice(0, 8).toUpperCase(),
          Contrato: r.contratoLabel,
          Cliente: r.clienteNome,
          Crédito: r.credito ?? 0,
          Débito: r.debito ?? 0,
          Descritivo: r.descritivo,
          'Método Pagamento': r.metodoLabel,
          Estação: r.estacaoNome,
          Utilizador: r.utilizador,
          Data: formatDateTime(r.createdAt),
        }))
      );
      ws['!cols'] = [
        { wch: 12 },
        { wch: 10 },
        { wch: 26 },
        { wch: 12 },
        { wch: 12 },
        { wch: 34 },
        { wch: 20 },
        { wch: 16 },
        { wch: 18 },
        { wch: 18 },
      ];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Faturação');
      XLSX.writeFile(wb, `faturacao_${format(new Date(), 'yyyyMMdd_HHmm')}.xlsx`);
      toast.success(
        all.length >= EXPORT_CAP
          ? `Exportados os primeiros ${EXPORT_CAP} movimentos.`
          : `${all.length} movimentos exportados.`,
        { id: tid }
      );
    } catch (e) {
      console.error('Erro a exportar:', e);
      toast.error('Erro ao exportar.', { id: tid });
    }
  };

  const handlePrint = async () => {
    const tid = toast.loading('A preparar impressão…');
    try {
      const all = await fetchAllRows();
      if (!all.length) {
        toast.error('Nada para imprimir.', { id: tid });
        return;
      }
      const tCred = all.reduce((s, r) => s + (r.credito ?? 0), 0),
        tDeb = all.reduce((s, r) => s + (r.debito ?? 0), 0);
      const estLbl = stationSel ? estacoesMap[estacaoId] || '—' : 'Todas';
      const rHtml = all
        .map(
          (r) => `<tr>
        <td>${r.numeroDoc !== '—' ? r.numeroDoc : r.id.slice(0, 8).toUpperCase()}</td>
        <td>${r.contratoLabel}</td><td>${r.clienteNome}</td>
        <td style="text-align:right;color:#059669">${formatCurrency(r.credito)}</td>
        <td style="text-align:right">${formatCurrency(r.debito)}</td>
        <td>${r.descritivo}</td><td>${r.metodoLabel}</td>
        <td>${r.estacaoNome}</td><td>${r.utilizador}</td>
        <td>${formatDateTime(r.createdAt)}</td></tr>`
        )
        .join('');
      const w = window.open('', '_blank');
      if (!w) {
        toast.error('Pop-up bloqueado.', { id: tid });
        return;
      }
      w.document
        .write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Faturação — WeGest</title>
      <style>*{margin:0;padding:0;box-sizing:border-box}
        body{font-family:'Segoe UI',Arial,sans-serif;font-size:11px;color:#1a1a1a;padding:24px}
        h1{font-size:18px;margin-bottom:4px}.meta{font-size:10px;color:#6b7280;margin-bottom:12px}
        .stats{display:flex;gap:16px;margin-bottom:16px;font-size:12px}.stats b{display:block;font-size:15px}
        table{width:100%;border-collapse:collapse}
        th{background:#f9fafb;border-bottom:2px solid #d1d5db;padding:6px 8px;text-align:left;font-size:9.5px;text-transform:uppercase;letter-spacing:.03em;color:#374151}
        td{border-bottom:1px solid #f3f4f6;padding:6px 8px}
        tbody tr:nth-child(even){background:#f9fafb}
        @media print{body{padding:8px}@page{margin:10mm;size:landscape}}
      </style></head><body onload="window.print()">
      <h1>Faturação — Movimentos de Conta-Corrente</h1>
      <div class="meta">Estação: ${estLbl} · Período: ${periodoLabel}${pesquisa.trim() ? ` · Pesquisa: ${escHtml(pesquisa.trim())}` : ''}${docTipoFiltro !== TODOS ? ` · Tipo: ${DOC_TIPO_LABEL[docTipoFiltro as DocTipo] ?? docTipoFiltro}` : ''}${utilizadorFiltro !== TODOS ? ` · Utilizador: ${escHtml(utilizadorFiltro)}` : ''} · ${all.length} registos</div>
      <div class="stats"><span>Crédito total<b style="color:#059669">${formatCurrency(tCred)}</b></span><span>Débito total<b>${formatCurrency(tDeb)}</b></span></div>
      <table><thead><tr><th>ID</th><th>Contrato</th><th>Cliente</th><th style="text-align:right">Crédito</th>
      <th style="text-align:right">Débito</th><th>Descritivo</th><th>Método</th><th>Estação</th><th>Utilizador</th><th>Data</th>
      </tr></thead><tbody>${rHtml}</tbody></table></body></html>`);
      w.document.close();
      toast.success('Pronto para imprimir.', { id: tid });
    } catch (e) {
      console.error('Erro a imprimir:', e);
      toast.error('Erro ao imprimir.', { id: tid });
    }
  };

  const openRow = (row: FaturacaoRow) => {
    setSelectedRow(row);
    setDialogOpen(true);
  };

  return (
    <div className="space-y-4">
      <StickyPageHeader
        title="Faturação"
        description="Movimentos de conta-corrente e faturação dos contratos"
        icon={Banknote}
      >
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <Button variant="outline" onClick={handleExportExcel} className="w-full sm:w-auto">
            <FileSpreadsheet className="mr-2 h-4 w-4" /> Exportar Excel
          </Button>
          <Button variant="outline" onClick={handlePrint} className="w-full sm:w-auto">
            <Printer className="mr-2 h-4 w-4" /> Imprimir
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={() => setReloadToken((t) => t + 1)}
            title="Recarregar"
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
        </div>
      </StickyPageHeader>

      <FaturacaoToolbarSection
        estacoes={estacoes}
        estacaoId={estacaoId}
        onEstacaoChange={(v) => {
          setEstacaoId(v);
          setPage(1);
        }}
        metodo={metodo}
        onMetodoChange={(v) => {
          setMetodo(v);
          setPage(1);
        }}
        pesquisa={pesquisa}
        onPesquisaChange={(v) => {
          setPesquisa(v);
          setPage(1);
        }}
        docTipo={docTipoFiltro}
        onDocTipoChange={(v) => {
          setDocTipoFiltro(v);
          setPage(1);
        }}
        utilizador={utilizadorFiltro}
        utilizadores={utilizadoresOpcoes}
        onUtilizadorChange={(v) => {
          setUtilizadorFiltro(v);
          setPage(1);
        }}
        periodo={periodo}
        onPeriodoChange={(v) => {
          setPeriodo(v);
          setPage(1);
        }}
        weekStart={weekStart}
        weekEnd={weekEnd}
        selectedWeek={selectedWeek}
        isCurrentWeek={navegacaoNoFim}
        onPreviousWeek={goToPreviousWeek}
        onNextWeek={goToNextWeek}
        onWeekDayClick={handleWeekDayClick}
        onWeekShortcut={selectWeekShortcut}
        getWeekLabel={getWeekLabel}
        weekShortcuts={weekShortcuts}
        weekStartsOn={WEEK_STARTS_ON}
        hasFilters={hasFilters}
        onLimparFiltros={limparFiltros}
        totalCount={totalCount}
        TODAS={TODAS}
        TODOS={TODOS}
      />

      <FaturacaoListaSection
        rows={rows}
        loading={loading}
        pageSize={PAGE_SIZE}
        page={page}
        totalPages={totalPages}
        pageWindow={pageWindow}
        capped={capped}
        listCap={LIST_CAP}
        onRowClick={openRow}
        goToPage={goToPage}
      />

      <FaturacaoDialogsSection
        selectedRow={selectedRow}
        invoice={docFiscalDaLinha(selectedRow)}
        dialogOpen={dialogOpen}
        onDialogOpenChange={setDialogOpen}
        onFazerRecibo={selectedRow ? () => abrirReciboParaRow(selectedRow) : undefined}
        onNotaCredito={selectedRow ? () => abrirNcParaRow(selectedRow) : undefined}
        onParcelar={
          selectedRow
            ? acordoAtivo
              ? () => navigate(`/acordos/${acordoAtivo.id}`)
              : () => abrirParcelarParaRow(selectedRow)
            : undefined
        }
        parcelarLabel={acordoAtivo ? 'Ver plano de pagamentos' : 'Parcelar'}
        onAnular={selectedRow ? () => abrirAnular(selectedRow) : undefined}
        reciboOpen={reciboOpen}
        onReciboOpenChange={setReciboOpen}
        actionOrgId={actionOrgId}
        reciboAlvo={reciboAlvo}
        onReciboEmitido={() => setReloadToken((t) => t + 1)}
        ncAlvo={ncAlvo}
        onNcOpenChange={(o) => {
          if (!o) setNcAlvo(null);
        }}
        emitente={emitente}
        ncJaCreditado={ncJaCreditado}
        ncMotivo={ncMotivo}
        onNcEmitida={() => setReloadToken((t) => t + 1)}
        anularRow={anularRow}
        onAnularOpenChange={() => {
          if (!anularBusy) {
            setAnularRow(null);
            setAnularMotivo('');
          }
        }}
      />

      <ParcelamentoDialog
        open={!!parcelamentoAlvo}
        onOpenChange={(o) => {
          if (!o) setParcelamentoAlvo(null);
        }}
        alvo={parcelamentoAlvo}
        onCriado={() => setReloadToken((t) => t + 1)}
      />

      <FaturacaoAlertasSection
        anularRow={anularRow}
        anularMotivo={anularMotivo}
        anularBusy={anularBusy}
        onAnularMotivoChange={setAnularMotivo}
        onConfirmarAnular={confirmarAnular}
        onOpenChange={() => {
          if (!anularBusy) {
            setAnularRow(null);
            setAnularMotivo('');
          }
        }}
      />
    </div>
  );
}

/**
 * Wrapper público — mantém a API original (<FaturacaoTab />) para páginas
 * que já a importam. Delega para o componente partilhado FinanceiroSection.
 */
export function FaturacaoTab() {
  return <FinanceiroSection entidade="global" />;
}
