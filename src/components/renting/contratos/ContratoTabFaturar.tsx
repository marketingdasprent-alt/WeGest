import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import {
  Receipt,
  Lock,
  FileText,
  Download,
  Loader2,
  Send,
  RotateCcw,
  Mail,
  CalendarClock,
  Eye,
  HandCoins,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { SortableTableHead, toggleSort } from '@/components/ui/sortable-table-head';
import { formatCurrency, formatDate } from '@/utils/formatters';
import { cn } from '@/lib/utils';
import { contratoDias } from '@/lib/contratoDias';
import { baseFaturaContrato, motivoBaseFaturaIndisponivel } from '@/lib/faturaContrato';
import { usePrecoSemanalTvdeContrato } from '@/hooks/usePrecoSemanalTvdeContrato';
import { useContratoCoberturas } from '@/hooks/useContratoCoberturas';
import { useContratoExtras, calcExtraTotal } from '@/hooks/useContratoExtras';
import { useContratoTaxas, calcTaxaValor } from '@/hooks/useContratoTaxas';
import { useContratoCondutores } from '@/hooks/useContratoCondutores';
import { useClientesEmpresas } from '@/hooks/useClientesEmpresas';
import { faturaAnuladaNoFornecedor, temDocumentoFiscalCertificado } from '@/lib/cobrancaFiscal';
import { useInvoicesByContrato, useEmitirEEscreverFatura } from '@/hooks/useFaturacao';
import { useAvaliacaoFecho } from '@/hooks/useAvaliacaoFecho';
import { usePedirFornecedor } from '@/hooks/useOpcoesFaturacao';
import {
  baixarDocumentoPdf,
  baixarPdfEmSegundoPlano,
  carregarClienteParaFatura,
  anularCobrancasFaturacao,
  anularFaturaNoProvider,
} from '@/lib/faturacao';
import {
  anularCobrancas,
  faturaDeHoje,
  textoMotivoAnulacao,
  type MotivoAnulacao,
} from '@/lib/anulacaoFaturacao';
import {
  AnularFaturaFornecedorDialog,
  MotivoAnulacaoFatura,
} from '@/components/faturacao/AnulacaoFatura';
import { observacoesIniciais } from '@/lib/observacoesFatura';
import {
  ASSUNTO_DIFERENCAS,
  diferencasPorFaturar,
  type DiferencasPorFaturar,
} from '@/lib/diferencasFecho';
import { DiferencasFechoAviso } from './DiferencasFechoAviso';
import { DURACAO_AVISO_FALHA_MS, mensagemFalhaEmissao } from '@/lib/faturacaoFalha';
import { DocumentoPreviewDialog } from '@/components/faturacao/acordo/DocumentoPreviewDialog';
import { estadoCobrancaDisplay } from '@/lib/estadoCobranca';
import type { InvoiceMetadata, ItemFatura } from '@/types/faturacao';
import type { ContratoRenting } from '@/types/contratoRenting';
import type { FaturacaoDocEmitente } from '@/types/faturacao';
import {
  ContratoFaturarDialog,
  type FaturaCalculo,
  type EntidadeOption,
} from './ContratoFaturarDialog';
import {
  FaturacaoActionsToolbar,
  type ToolbarCobranca,
} from '@/components/faturacao/FaturacaoActionsToolbar';
import {
  NovaFaturaDialog,
  type NovaFaturaPreenchida,
} from '@/components/faturacao/NovaFaturaDialog';
import { EnviarDocumentoEmailDialog } from '@/components/faturacao/EnviarDocumentoEmailDialog';
import { DocumentosEmitidosExtra } from '@/components/faturacao/DocumentosEmitidosExtra';
import {
  ParcelamentoDialog,
  type ParcelamentoFaturaAlvo,
} from '@/components/faturacao/ParcelamentoDialog';
import { NotaCreditoDialog, type NotaCreditoCobranca } from './NotaCreditoDialog';
import { useContactosDocumento } from '@/hooks/useContactosDocumento';
import {
  useAcordoAtivoPorCobranca,
  useAcordosAtivosPorCobrancas,
} from '@/hooks/useAcordosPagamento';

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Dias entre datas (ceil; 1d+1h = 2 dias) — ver lib/contratoDias.ts. */
const calcDias = contratoDias;

// Estado mostrado (inclui "Creditada" quando as NCs cobrem a fatura toda) —
// ver src/lib/estadoCobranca.ts para o porquê de não se usar "Anulada".

interface CobrancaRow {
  id: string;
  documento_externo_ref: string | null;
  estado: string;
  valor_total: number | null;
  valor_sem_iva: number | null;
  taxa_iva: number | null;
  emite_fatura_fiscal: boolean;
  emitida_em: string | null;
  created_at: string;
  descricao: string | null;
  destinatario_id: string;
  destinatario_nome: string;
}

interface NotaCreditoRow {
  cobranca_id: string;
  valor: number;
  estado: string;
  documento_externo_ref: string | null;
}

interface ReciboRow {
  referencia: string | null;
  valor: number;
  estado: string;
  documento_externo_ref: string | null;
}

interface Props {
  contrato: ContratoRenting;
}

export function ContratoTabFaturar({ contrato }: Props) {
  const qc = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [novaFaturaOpen, setNovaFaturaOpen] = useState(false);
  const [faturaPreenchida, setFaturaPreenchida] = useState<NovaFaturaPreenchida | null>(null);
  const [reemitindoId, setReemitindoId] = useState<string | null>(null);
  const [baixandoId, setBaixandoId] = useState<string | null>(null);
  const [anularOpen, setAnularOpen] = useState(false);
  const [anularBusy, setAnularBusy] = useState(false);
  // Um contrato pode ter várias cobranças ativas (ciclos de faturação
  // diferentes) — "Anular faturação" anulava todas de vez, sem escolha
  // nenhuma (achado ao testar manualmente). Pré-selecionadas todas ao abrir,
  // para o comportamento antigo continuar a ser o valor por omissão.
  const [cobrancasSelecionadas, setCobrancasSelecionadas] = useState<Set<string>>(new Set());
  // Proposta automática de NC logo a seguir a anular — só faz sentido para
  // cobranças com documento fiscal certificado (emite_fatura_fiscal); uma
  // cobrança interna não tem nada a creditar no software de faturação.
  const [ncAutoAlvo, setNcAutoAlvo] = useState<NotaCreditoCobranca | null>(null);
  // Motivo da anulação (regra da AT): anula a fatura no programa de faturação ou
  // corrige-a por nota de crédito. Os erros ficam escritos na janela.
  const [motivoAnulacao, setMotivoAnulacao] = useState<MotivoAnulacao | null>(null);
  const [detalheAnulacao, setDetalheAnulacao] = useState('');
  const [errosAnulacao, setErrosAnulacao] = useState<string[]>([]);
  // Notas de crédito a emitir a seguir à anulação, uma de cada vez, com o motivo.
  const [ncFila, setNcFila] = useState<CobrancaRow[]>([]);
  const [ncMotivo, setNcMotivo] = useState<string | null>(null);
  const [anularFaturaAlvo, setAnularFaturaAlvo] = useState<{
    cobrancaId: string;
    ref: string | null;
  } | null>(null);
  const [enviarInvoice, setEnviarInvoice] = useState<InvoiceMetadata | null>(null);
  const [previewInvoiceId, setPreviewInvoiceId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  // Fecha a janela anterior se houver duplo-clique antes do preview anterior
  // resolver — mesmo motivo do fix equivalente em AcordoDetalhePanel.tsx.
  const [previewWindow, setPreviewWindow] = useState<Window | null>(null);
  const [parcelamentoAlvo, setParcelamentoAlvo] = useState<ParcelamentoFaturaAlvo | null>(null);
  const [sortField, setSortField] = useState<string>('created_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const handleSort = (f: string) => toggleSort(f, { sortField, sortDir }, setSortField, setSortDir);

  const { data: coberturas } = useContratoCoberturas(contrato.id);
  const { data: extras } = useContratoExtras(contrato.id);
  const { data: avaliacaoFecho } = useAvaliacaoFecho(contrato.id);
  const { data: taxas } = useContratoTaxas(contrato.id);
  const { data: condutores } = useContratoCondutores(contrato.id);
  const { empresas } = useClientesEmpresas();

  // Emitente do cabeçalho do documento: só é inequívoco quando a org tem
  // exatamente uma empresa. Com várias (ou nenhuma) fica sem cabeçalho de emitente.
  const emitente: FaturacaoDocEmitente | null = useMemo(() => {
    if (empresas.length === 1) {
      const e = empresas[0];
      return { nomeCompleto: e.nomeCompleto, nif: e.nif, sede: e.sede };
    }
    return null;
  }, [empresas]);

  // Condutor principal — cliente (rent-a-car) OU motorista (TVDE), XOR.
  const principal = useMemo(
    () => (condutores ?? []).find((c) => c.is_principal) ?? null,
    [condutores]
  );
  const { data: contactosEnvio = [] } = useContactosDocumento({
    clienteId: contrato.cliente_id,
    condutor: principal
      ? { cliente_id: principal.cliente_id, motorista_id: principal.motorista_id }
      : null,
  });

  const idsClientes = useMemo(() => {
    const ids = [contrato.cliente_id, principal?.cliente_id].filter(Boolean) as string[];
    return Array.from(new Set(ids));
  }, [contrato.cliente_id, principal]);

  // Nome do motorista principal (se o condutor principal for TVDE) — para o
  // botão "Motorista" em ContratoFaturarDialog/NovaFaturaDialog. Consulta à
  // parte de clientesNomes porque motoristas_ativos é uma tabela diferente
  // de clientes (mesmo motivo de useAcordoResponsaveisElegiveis).
  const { data: motoristaPrincipalNome } = useQuery({
    queryKey: ['faturar-motorista-nome', principal?.motorista_id ?? null],
    queryFn: async () => {
      if (!principal?.motorista_id) return null;
      const { data } = await supabase
        .from('motoristas_ativos')
        .select('nome')
        .eq('id', principal.motorista_id)
        .maybeSingle();
      return data?.nome ?? null;
    },
    enabled: !!principal?.motorista_id,
  });

  const { data: clientesNomes } = useQuery({
    queryKey: ['faturar-clientes-nomes', idsClientes.slice().sort().join(',')],
    queryFn: async () => {
      if (!idsClientes.length) return {} as Record<string, string>;
      const { data } = await supabase.from('clientes').select('id, nome').in('id', idsClientes);
      const m: Record<string, string> = {};
      (data ?? []).forEach((c: any) => (m[c.id] = c.nome));
      return m;
    },
    enabled: idsClientes.length > 0,
  });

  const { data: cobrancas, refetch: refetchCobrancas } = useQuery({
    queryKey: ['contrato-cobrancas', contrato.id],
    queryFn: async (): Promise<CobrancaRow[]> => {
      const { data, error } = await supabase
        .from('contrato_cobrancas')
        .select(
          'id, documento_externo_ref, estado, valor_total, valor_sem_iva, taxa_iva, emite_fatura_fiscal, emitida_em, created_at, descricao, destinatario_id, destinatario_nome'
        )
        .eq('contrato_id', contrato.id)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as CobrancaRow[];
    },
  });

  // Busca-se TUDO (não só 'ativo') porque os anulados também são precisos —
  // para tirar da lista "Notas de crédito e recibos" os documentos cujo
  // registo interno já foi anulado (ver documentosAnuladosRefs abaixo). Os
  // totais ativos continuam derivados só das linhas 'ativo', como antes.
  const { data: notasCreditoRows, refetch: refetchNC } = useQuery({
    queryKey: ['contrato-notas-credito', contrato.id],
    queryFn: async (): Promise<NotaCreditoRow[]> => {
      const { data, error } = await supabase
        .from('notas_credito')
        .select('cobranca_id, valor, estado, documento_externo_ref')
        .eq('contrato_id', contrato.id);
      if (error) {
        // a tabela pode ainda não estar na BD — não partir a aba
        console.warn('notas_credito indisponível:', error.message);
        return [];
      }
      return (data ?? []) as unknown as NotaCreditoRow[];
    },
  });

  // Total já creditado (NC ativas) por cobrança — para o saldo e o botão de NC.
  const ncPorCobranca = useMemo(() => {
    const m: Record<string, number> = {};
    (notasCreditoRows ?? []).forEach((n) => {
      if (n.estado === 'ativo') m[n.cobranca_id] = (m[n.cobranca_id] ?? 0) + Number(n.valor || 0);
    });
    return m;
  }, [notasCreditoRows]);

  const { data: recibosRows, refetch: refetchRecibos } = useQuery({
    queryKey: ['contrato-recibos', contrato.id],
    queryFn: async (): Promise<ReciboRow[]> => {
      const { data, error } = await supabase
        .from('recibos')
        .select('referencia, valor, estado, documento_externo_ref')
        .eq('contrato_id', contrato.id);
      if (error) {
        console.warn('recibos indisponível:', error.message);
        return [];
      }
      return (data ?? []) as unknown as ReciboRow[];
    },
  });

  // Total já liquidado (recibos ativos) por cobrança — para o saldo a pagar.
  const recibosPorCobranca = useMemo(() => {
    const m: Record<string, number> = {};
    (recibosRows ?? []).forEach((r) => {
      if (r.estado === 'ativo' && r.referencia)
        m[r.referencia] = (m[r.referencia] ?? 0) + Number(r.valor || 0);
    });
    return m;
  }, [recibosRows]);

  // Nºs de documento (RC/NC) cujo registo interno (recibo ou nota de crédito)
  // já está anulado — usado para tirar esses documentos da lista "Notas de
  // crédito e recibos" (achado ao testar manualmente: a `invoices` fiscal
  // fica 'emitida' para sempre, mesmo depois de o recibo/NC ser anulado, por
  // isso a lista continuava a mostrá-los como se nada tivesse acontecido).
  const documentosAnuladosRefs = useMemo(() => {
    const set = new Set<string>();
    (recibosRows ?? []).forEach((r) => {
      if (r.estado === 'anulado' && r.documento_externo_ref) set.add(r.documento_externo_ref);
    });
    (notasCreditoRows ?? []).forEach((n) => {
      if (n.estado === 'anulado' && n.documento_externo_ref) set.add(n.documento_externo_ref);
    });
    return set;
  }, [recibosRows, notasCreditoRows]);

  const { data: invoices = [], refetch: refetchInvoices } = useInvoicesByContrato(contrato.id);
  const emitirMut = useEmitirEEscreverFatura();
  const pedirFornecedor = usePedirFornecedor();

  // Documentos (NC/RC) ligados às cobranças do contrato — o RC pode não ter
  // contrato_id preenchido, por isso procuramos também por cobranca_id.
  const cobrancaIds = useMemo(() => (cobrancas ?? []).map((c) => c.id), [cobrancas]);
  const { data: invoicesExtra = [], refetch: refetchInvoicesExtra } = useQuery({
    queryKey: ['contrato-invoices-cobrancas', contrato.id, cobrancaIds.slice().sort().join(',')],
    enabled: cobrancaIds.length > 0,
    queryFn: async (): Promise<InvoiceMetadata[]> => {
      const { data, error } = await supabase
        .from('invoices')
        .select('*')
        .in('cobranca_id', cobrancaIds);
      if (error) {
        console.warn('invoices por cobrança indisponíveis:', error.message);
        return [];
      }
      return (data ?? []) as unknown as InvoiceMetadata[];
    },
  });

  const refetchAll = () => {
    refetchCobrancas();
    refetchNC();
    refetchRecibos();
    refetchInvoices();
    refetchInvoicesExtra();
  };

  // Pode anular se o contrato está facturado/pago, OU se há cobranças activas
  // (cobre o edge-case de um FR em que o recibo falhou a meio: contrato fica
  // pendente mas a cobrança ficou emitida — o botão precisa de aparecer na mesma).
  const temCobrancasAtivas = (cobrancas ?? []).some(
    (c) => c.estado === 'emitida' || c.estado === 'paga'
  );
  const podeAnularFaturacao =
    contrato.estado_financeiro === 'facturado' ||
    contrato.estado_financeiro === 'pago' ||
    temCobrancasAtivas;

  // Para avisar, linha a linha, na checklist de anulação: anular uma cobrança
  // com um acordo de pagamento ativo também cancela esse acordo (ver
  // anularCobrancasFaturacao) — o utilizador precisa de saber isto ANTES de
  // confirmar, não descobrir depois de já ter acontecido.
  const cobrancasAtivasIds = useMemo(
    () =>
      (cobrancas ?? [])
        .filter((c) => c.estado === 'emitida' || c.estado === 'paga')
        .map((c) => c.id),
    [cobrancas]
  );
  const { data: acordosAtivosPorCobranca } = useAcordosAtivosPorCobrancas(cobrancasAtivasIds);

  /**
   * Anula a faturação do contrato → volta a "não faturado" (Pendente), re-faturável.
   * Desfaz tudo o que a faturação criou na conta-corrente: anula recibos e notas de
   * crédito ativos (estornos a débito) e a(s) cobrança(s) (estorno a crédito) — os
   * estornos cancelam-se entre si, deixando o saldo a zero. NÃO emite Nota de Crédito
   * nem cancela o documento fiscal no provider (isso, se necessário, é manual).
   */
  // Faturas anuladas (internamente) que ainda têm documento fiscal certificado
  // por creditar — via para chegar à Nota de Crédito mais tarde, se o pop-up
  // logo a seguir a anular for dispensado. "Faturas do Contrato" não as lista
  // (deixam de contar como ativas), por isso ficam aqui, à parte.
  const cobrancasAnuladasPorCreditar = useMemo(
    () =>
      (cobrancas ?? []).filter(
        (c) =>
          c.estado === 'anulada' &&
          c.emite_fatura_fiscal &&
          temDocumentoFiscalCertificado(c, invoices) &&
          !faturaAnuladaNoFornecedor(c, invoices) &&
          round2((c.valor_total ?? 0) - (ncPorCobranca[c.id] ?? 0)) > 0.005
      ),
    [cobrancas, ncPorCobranca, invoices]
  );

  function cobrancaParaNC(c: CobrancaRow): NotaCreditoCobranca {
    return {
      id: c.id,
      descricao: c.descricao,
      valor_total: c.valor_total,
      taxa_iva: c.taxa_iva,
      destinatario_id: c.destinatario_id,
      destinatario_nome: c.destinatario_nome,
      contrato_id: contrato.id,
      documento_externo_ref: c.documento_externo_ref,
    };
  }

  const ehFiscal = (c: CobrancaRow) =>
    c.emite_fatura_fiscal && temDocumentoFiscalCertificado(c, invoices);
  const dataDaFatura = (c: CobrancaRow) =>
    invoices.find((i) => i.cobranca_id === c.id && (i.tipo === 'FT' || i.tipo === 'FR'))
      ?.data_emissao ?? c.emitida_em;
  const selecionadasParaAnular = (cobrancas ?? []).filter(
    (c) => (c.estado === 'emitida' || c.estado === 'paga') && cobrancasSelecionadas.has(c.id)
  );
  const anulacaoPedeMotivo = selecionadasParaAnular.some(ehFiscal);
  const anulacaoDeOutroDia = selecionadasParaAnular.some(
    (c) => ehFiscal(c) && !faturaDeHoje(dataDaFatura(c))
  );

  function abrirNotasCredito(fila: CobrancaRow[], motivo: string | null) {
    const [primeira, ...resto] = fila;
    setNcMotivo(motivo);
    setNcFila(resto);
    setNcAutoAlvo(primeira ? cobrancaParaNC(primeira) : null);
  }

  function fecharAnulacao() {
    setAnularOpen(false);
    if (ncFila.length > 0 && !ncAutoAlvo) abrirNotasCredito(ncFila, ncMotivo);
  }

  async function anularFaturacao() {
    const ativas = (cobrancas ?? []).filter((c) => c.estado === 'emitida' || c.estado === 'paga');
    const alvos = ativas.filter((c) => cobrancasSelecionadas.has(c.id));
    if (!alvos.length) {
      toast.error('Seleciona pelo menos uma fatura para anular.');
      return;
    }
    if (alvos.some(ehFiscal) && !motivoAnulacao) {
      setErrosAnulacao(['Escolha o motivo da anulação.']);
      return;
    }
    setAnularBusy(true);
    setErrosAnulacao([]);
    try {
      const texto = motivoAnulacao ? textoMotivoAnulacao(motivoAnulacao, detalheAnulacao) : null;
      const resultados = await anularCobrancas(
        alvos.map((c) => ({ id: c.id, ref: c.documento_externo_ref, fiscal: ehFiscal(c) })),
        motivoAnulacao && texto ? { motivo: motivoAnulacao, texto } : null,
        {
          anularNoFornecedor: anularFaturaNoProvider,
          anularLocal: (id) => anularCobrancasFaturacao([id]),
        }
      );
      const feitas = new Set(resultados.filter((r) => r.estado !== 'erro').map((r) => r.id));
      const erros = resultados.flatMap((r) => (r.estado === 'erro' ? [r.erro] : []));
      const paraNc = alvos.filter((c) =>
        resultados.some((r) => r.id === c.id && r.estado === 'por_creditar')
      );

      if (feitas.size > 0) {
        // Só repõe o contrato a "não faturado" (limpa o snapshot de totais
        // congelado) se NÃO sobrar nenhuma cobrança ativa — anular só ALGUMAS
        // (ex.: um ciclo de faturação a mais, mantendo os restantes) não pode
        // apagar o estado financeiro de cobranças que continuam válidas.
        if (ativas.every((c) => feitas.has(c.id))) {
          const { error: upErr } = await supabase
            .from('contratos_renting')
            .update({
              estado_financeiro: 'pendente',
              facturado_em: null,
              total_subtotal: null,
              total_iva: null,
              total_final: null,
            })
            .eq('id', contrato.id);
          if (upErr) erros.push(`O contrato não voltou a "não faturado": ${upErr.message}`);
        }
        const noFornecedor = resultados.filter(
          (r) => r.estado === 'anulada' && r.noFornecedor !== 'sem_documento'
        ).length;
        const base =
          feitas.size === ativas.length
            ? 'Faturação anulada — o contrato voltou a "não faturado".'
            : `${feitas.size} fatura(s) anulada(s).`;
        toast.success(noFornecedor > 0 ? `${base} Também anulada no programa de faturação.` : base);
        qc.invalidateQueries({ queryKey: ['renting'] });
        qc.invalidateQueries({ queryKey: ['contrato-historico', contrato.id] });
        qc.invalidateQueries({ queryKey: ['invoices-by-contrato', contrato.id] });
        refetchAll();
      }

      for (const r of resultados) {
        if (r.estado === 'por_creditar' && r.aviso) toast.info(r.aviso);
      }

      if (erros.length > 0) {
        // A janela fica aberta com os erros escritos; as que correram bem saem da seleção.
        setErrosAnulacao(erros);
        setCobrancasSelecionadas((prev) => new Set([...prev].filter((id) => !feitas.has(id))));
        if (paraNc.length > 0) {
          setNcMotivo(texto);
          setNcFila((prev) => [...prev, ...paraNc]);
        }
      } else {
        setAnularOpen(false);
        if (paraNc.length > 0 || ncFila.length > 0)
          abrirNotasCredito([...ncFila, ...paraNc], texto);
      }
    } catch (e: any) {
      console.error('Erro ao anular faturação:', e);
      setErrosAnulacao([`Erro ao anular faturação: ${e?.message ?? 'tente novamente'}`]);
    } finally {
      setAnularBusy(false);
    }
  }

  // Última fatura fiscal (FT/FR emitida) por cobrança — p/ download do PDF.
  // A `invoices` é 1-para-N por cobrança (uma FT + eventuais NC partilham cobranca_id).
  const invoiceByCobranca = useMemo(() => {
    const m = new Map<string, InvoiceMetadata>();
    for (const inv of invoices) {
      if (!inv.cobranca_id || inv.status !== 'emitida') continue;
      if (inv.tipo !== 'FT' && inv.tipo !== 'FR') continue;
      const prev = m.get(inv.cobranca_id);
      if (!prev || (inv.created_at ?? '') > (prev.created_at ?? '')) m.set(inv.cobranca_id, inv);
    }
    return m;
  }, [invoices]);

  async function baixarPdf(inv: InvoiceMetadata) {
    setBaixandoId(inv.cobranca_id ?? inv.id);
    try {
      await baixarDocumentoPdf(inv);
    } catch (e: any) {
      toast.error(`Erro ao obter PDF: ${e?.message ?? 'indisponível'}`);
    } finally {
      setBaixandoId(null);
    }
  }

  /** Emite (ou reemite) o documento fiscal de uma cobrança que ficou "por emitir". */
  async function reemitirFatura(c: CobrancaRow) {
    setReemitindoId(c.id);
    try {
      const isFR = /^fa[c]?tura-recibo/i.test((c.descricao ?? '').trim());
      const escolhido = await pedirFornecedor.pedir(isFR ? 'FR' : 'FT', { cobranca_id: c.id });
      if (escolhido === 'cancelado') return;
      const cliente = await carregarClienteParaFatura(c.destinatario_id, c.destinatario_nome);
      const codigoLabel = `Contrato #${String(contrato.codigo).padStart(4, '0')}`;
      const itens: ItemFatura[] = [
        {
          descricao: `Aluguer — ${codigoLabel}`,
          quantidade: 1,
          preco_unitario: c.valor_sem_iva ?? 0,
          taxa_iva: c.taxa_iva ?? 0,
        },
      ];
      // Reconfirmar p/ não duplicar só depois do diálogo: aberto, outro pode ter emitido.
      const { data: fresh, error: fErr } = await supabase
        .from('contrato_cobrancas')
        .select('documento_externo_ref')
        .eq('id', c.id)
        .single();
      if (fErr) throw fErr;
      if (fresh?.documento_externo_ref) {
        toast.info('Esta fatura já tem documento fiscal emitido.');
        refetchCobrancas();
        return;
      }
      const res = await emitirMut.mutateAsync({
        payload: {
          tipo: isFR ? 'FR' : 'FT',
          cliente,
          itens,
          contrato_id: contrato.id,
          cobranca_id: c.id,
          integracao_id: escolhido.integracaoId ?? undefined,
          referencia_externa: codigoLabel,
          // Emissão directa da cobrança, sem diálogo: a matrícula e as notas
          // externas do contrato vão na mesma para o documento.
          observacoes:
            observacoesIniciais({
              matricula: contrato.matricula,
              notasExternas: contrato.observacoes,
            }) || undefined,
        },
        cobrancaId: c.id,
        contratoId: contrato.id,
      });
      toast.success(
        `Documento fiscal emitido${res.fullDocNumber ? ` (${res.fullDocNumber})` : ''}.`
      );
      if (res.warning) toast.warning(res.warning);
      refetchCobrancas();
      refetchInvoices();
      // Depois do sucesso e sem esperar: o PDF do Primavera pode levar dezenas de segundos.
      baixarPdfEmSegundoPlano(res.invoice, (m) => toast.warning(m));
    } catch (e: any) {
      console.error('Erro a reemitir documento fiscal:', e);
      // 'unknown': o documento pode existir; o texto genérico de falha convidava a reemitir.
      if (e?.classe === 'unknown') {
        toast.error(mensagemFalhaEmissao(e), { duration: DURACAO_AVISO_FALHA_MS });
      } else {
        toast.error(`Falha a emitir o documento fiscal: ${e?.message ?? 'tente novamente'}`);
      }
    } finally {
      setReemitindoId(null);
    }
  }

  const precoSemanal = usePrecoSemanalTvdeContrato({
    regime: contrato.regime,
    precoSemanaAcordado: contrato.preco_semana_acordado,
    tarifaId: contrato.tarifa_id,
    viaturaId: contrato.viatura_id,
  });
  const dias = calcDias(contrato.data_inicio, contrato.data_fim);
  const base = useMemo(
    () =>
      baseFaturaContrato({
        regime: contrato.regime,
        valorTotalManual: contrato.valor_total_manual,
        tarifaDiaria: contrato.tarifa_diaria,
        dias,
        precoSemanalTvde: precoSemanal.preco,
        carregando: precoSemanal.carregando,
        erro: precoSemanal.erro,
      }),
    [contrato.regime, contrato.valor_total_manual, contrato.tarifa_diaria, dias, precoSemanal]
  );
  // Sem base fiável não se factura: 0 € seria uma fatura errada.
  const motivoSemBase = motivoBaseFaturaIndisponivel(base);

  const fatura: FaturaCalculo = useMemo(() => {
    const baseAluguer = base.estado === 'ok' ? base.valor : 0;
    const origem = base.estado === 'ok' ? base.origem : null;

    const itens: FaturaCalculo['itens'] = [
      {
        descricao:
          origem === 'manual'
            ? 'Aluguer (valor manual)'
            : origem === 'semanal-tvde'
              ? 'Aluguer (semana)'
              : `Aluguer${dias ? ` (${dias} dia${dias !== 1 ? 's' : ''})` : ''}`,
        valor: round2(baseAluguer),
      },
    ];

    let custoCoberturas = 0;
    (coberturas ?? []).forEach((c) => {
      const v = (c.preco_dia ?? 0) * dias;
      custoCoberturas += v;
      itens.push({ descricao: `Cobertura: ${c.cobertura_nome}`, valor: round2(v) });
    });

    let custoExtras = 0;
    (extras ?? []).forEach((e) => {
      const v = calcExtraTotal(e as any, dias);
      custoExtras += v;
      itens.push({ descricao: `Extra: ${e.extra_nome}`, valor: round2(v) });
    });

    const subtotalBruto = baseAluguer + custoCoberturas + custoExtras;
    const descPct = contrato.desconto_percentagem ?? 0;
    const desconto = subtotalBruto * (descPct / 100);
    if (desconto > 0) itens.push({ descricao: `Desconto (${descPct}%)`, valor: -round2(desconto) });

    // Rent-a-Car: o preço da tarifa é SEM IVA — soma-se por cima. TVDE/slot:
    // o preço já vem com IVA incluído — decompõe-se (divide), nunca soma
    // (duplicaria o imposto). Mesma lógica que a view contrato_renting_totais
    // e o trigger de congelamento usam.
    const isRentACar = contrato.regime === 'rent_a_car';
    const taxaIva = contrato.taxa_iva ?? (contrato.regime === 'tvde' ? 6 : 23);
    const subtotalBrutoComDesconto = subtotalBruto - desconto;
    let subtotal: number;
    let iva: number;
    let totalComIva: number;
    if (isRentACar) {
      subtotal = subtotalBrutoComDesconto;
      iva = taxaIva > 0 ? subtotal * (taxaIva / 100) : 0;
      totalComIva = subtotal + iva;
    } else {
      totalComIva = subtotalBrutoComDesconto;
      subtotal = taxaIva > 0 ? totalComIva / (1 + taxaIva / 100) : totalComIva;
      iva = totalComIva - subtotal;
    }

    const taxasItens: FaturaCalculo['taxasItens'] = [];
    let custoTaxas = 0;
    (taxas ?? []).forEach((t) => {
      const v = calcTaxaValor(t as any, totalComIva);
      custoTaxas += v;
      taxasItens.push({ descricao: `Taxa: ${t.taxa_nome}`, valor: round2(v) });
    });

    const subtotalR = round2(subtotal);
    const ivaR = round2(iva);
    const custoTaxasR = round2(custoTaxas);
    return {
      dias,
      itens,
      subtotal: subtotalR,
      iva: ivaR,
      taxasItens,
      custoTaxas: custoTaxasR,
      total: round2(totalComIva + custoTaxasR),
      // movimento WeGest = valor cobrado pelo aluguer (já com IVA) — sem duplicar o imposto
      valorRegistado: round2(totalComIva),
      taxaIva,
    };
  }, [contrato, coberturas, extras, taxas, base, dias]);

  const clienteEntidade: EntidadeOption = {
    id: contrato.cliente_id,
    nome: clientesNomes?.[contrato.cliente_id] || 'Cliente do contrato',
  };
  const condutorEntidade: EntidadeOption | null = principal?.cliente_id
    ? {
        id: principal.cliente_id,
        nome: clientesNomes?.[principal.cliente_id] || 'Condutor principal',
        contratoCondutorId: principal.id,
      }
    : null;

  // Motorista principal (TVDE) — passa a poder ser o destinatário fiscal: a
  // factura sai em nome dele, com o NIF dele. Como `destinatario_id` tem FK
  // para `clientes`, o id do motorista é trocado pelo da ficha de cliente
  // dele na emissão (RPC garantir_cliente_do_motorista) — daí `tipo`.
  // Substitui a cessão de dívida de 20260730170000: já não é preciso ceder
  // nada quando a dívida nasce logo no motorista.
  const motoristaEntidade: EntidadeOption | null = principal?.motorista_id
    ? {
        id: principal.motorista_id,
        nome: motoristaPrincipalNome || 'Motorista principal',
        tipo: 'motorista',
        contratoCondutorId: principal.id,
      }
    : null;

  const jaFacturado = contrato.estado_financeiro !== 'pendente';

  // Só com tudo lido: sem as cobranças, propunha faturar o que já foi faturado.
  const diferencas = useMemo(
    () =>
      avaliacaoFecho && extras && cobrancas
        ? diferencasPorFaturar({
            contrato,
            avaliacao: avaliacaoFecho,
            extras,
            cobrancas,
            creditado: ncPorCobranca ?? {},
          })
        : null,
    [contrato, avaliacaoFecho, extras, cobrancas, ncPorCobranca]
  );

  function faturarDiferencas({ linhas, taxaIva }: DiferencasPorFaturar) {
    setFaturaPreenchida({
      assunto: ASSUNTO_DIFERENCAS,
      taxaIva,
      linhas,
      aindaPorFaturar: async (rotulos) => {
        const { data } = await refetchCobrancas({ throwOnError: true });
        const agora = diferencasPorFaturar({
          contrato,
          avaliacao: avaliacaoFecho ?? { km: null, combustivel: null },
          extras: extras ?? [],
          cobrancas: data ?? [],
          creditado: ncPorCobranca ?? {},
        });
        return rotulos.every((r) => agora?.linhas.some((l) => l.rotulo === r));
      },
    });
    setNovaFaturaOpen(true);
  }

  // Cobranças com saldos pré-computados — alvo de recibo / nota de crédito na toolbar.
  const toolbarCobrancas: ToolbarCobranca[] = useMemo(
    () =>
      (cobrancas ?? []).map((c) => {
        const total = round2(c.valor_total ?? 0);
        const creditado = round2(ncPorCobranca?.[c.id] ?? 0);
        const pago = round2(recibosPorCobranca?.[c.id] ?? 0);
        return {
          id: c.id,
          descricao: c.descricao,
          valor_total: c.valor_total,
          taxa_iva: c.taxa_iva,
          destinatario_id: c.destinatario_id,
          destinatario_nome: c.destinatario_nome,
          contrato_id: contrato.id,
          documento_externo_ref: c.documento_externo_ref,
          emite_fatura_fiscal: c.emite_fatura_fiscal,
          estado: c.estado,
          saldoPagar: round2(total - pago - creditado),
          saldoCreditar: round2(total - creditado),
          jaCreditado: creditado,
        };
      }),
    [cobrancas, ncPorCobranca, recibosPorCobranca, contrato.id]
  );

  const cobrancasVisiveis = useMemo(() => {
    const list = (cobrancas ?? []).filter((c) => c.estado !== 'anulada');
    list.sort((a, b) => {
      let va: string | number = '';
      let vb: string | number = '';
      if (sortField === 'documento_externo_ref') {
        va = a.documento_externo_ref || '';
        vb = b.documento_externo_ref || '';
      } else if (sortField === 'destinatario_nome') {
        va = a.destinatario_nome || '';
        vb = b.destinatario_nome || '';
      } else if (sortField === 'valor_total') {
        va = a.valor_total || 0;
        vb = b.valor_total || 0;
      } else if (sortField === 'estado') {
        va = a.estado || '';
        vb = b.estado || '';
      } else if (sortField === 'created_at') {
        va = a.emitida_em || a.created_at || '';
        vb = b.emitida_em || b.created_at || '';
      }
      if (va < vb) return sortDir === 'asc' ? -1 : 1;
      if (va > vb) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    return list;
  }, [cobrancas, sortField, sortDir]);

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={cn('p-2 rounded-lg', jaFacturado ? 'bg-indigo-500/10' : 'bg-primary/10')}
            >
              {jaFacturado ? (
                <Lock className="h-5 w-5 text-indigo-500" />
              ) : (
                <Receipt className="h-5 w-5 text-primary" />
              )}
            </div>
            <div>
              {jaFacturado ? (
                <>
                  <p className="text-sm font-medium">
                    Contrato {contrato.estado_financeiro === 'pago' ? 'pago' : 'facturado'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {contrato.facturado_em
                      ? `Facturado em ${formatDate(contrato.facturado_em)}`
                      : 'Os totais estão congelados.'}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm font-medium">Faturar este contrato</p>
                  <p className="text-xs text-muted-foreground">
                    Total a faturar:{' '}
                    <span className="font-semibold">
                      {motivoSemBase ? '—' : formatCurrency(fatura.valorRegistado)}
                    </span>
                    {fatura.dias > 0 ? ` · ${fatura.dias} dia${fatura.dias !== 1 ? 's' : ''}` : ''}
                  </p>
                  {motivoSemBase && (
                    <p className="text-xs text-amber-600 dark:text-amber-400">{motivoSemBase}</p>
                  )}
                </>
              )}
              {podeAnularFaturacao && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2 h-7 gap-1.5 text-rose-600 hover:text-rose-700 dark:text-rose-400"
                  onClick={() => {
                    setCobrancasSelecionadas(
                      new Set(
                        (cobrancas ?? [])
                          .filter((c) => c.estado === 'emitida' || c.estado === 'paga')
                          .map((c) => c.id)
                      )
                    );
                    setMotivoAnulacao(null);
                    setDetalheAnulacao('');
                    setErrosAnulacao([]);
                    setAnularOpen(true);
                  }}
                  disabled={anularBusy}
                >
                  {anularBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  Anular faturação
                </Button>
              )}
            </div>
          </div>
          <FaturacaoActionsToolbar
            orgId={contrato.org_id}
            emitente={emitente}
            onFaturar={jaFacturado || motivoSemBase ? undefined : () => setDialogOpen(true)}
            faturarLabel="Faturar contrato"
            onNovaFatura={() => {
              setFaturaPreenchida(null);
              setNovaFaturaOpen(true);
            }}
            cobrancas={toolbarCobrancas}
            onChanged={refetchAll}
          />
        </CardContent>
      </Card>

      {diferencas && (
        <DiferencasFechoAviso
          diferencas={diferencas}
          onFaturar={() => faturarDiferencas(diferencas)}
        />
      )}

      {/* Faturas/cobranças deste contrato */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2 flex items-center gap-1.5">
          <FileText className="h-3.5 w-3.5" /> Faturas do contrato
        </p>
        <div className="rounded-md border overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <SortableTableHead
                  field="documento_externo_ref"
                  sortField={sortField}
                  sortDir={sortDir}
                  onSort={handleSort}
                >
                  Nº / Ref.
                </SortableTableHead>
                <SortableTableHead
                  field="destinatario_nome"
                  sortField={sortField}
                  sortDir={sortDir}
                  onSort={handleSort}
                >
                  Destinatário
                </SortableTableHead>
                <SortableTableHead
                  field="valor_total"
                  sortField={sortField}
                  sortDir={sortDir}
                  onSort={handleSort}
                  align="right"
                >
                  Total
                </SortableTableHead>
                <SortableTableHead
                  field="estado"
                  sortField={sortField}
                  sortDir={sortDir}
                  onSort={handleSort}
                >
                  Estado
                </SortableTableHead>
                <SortableTableHead
                  field="created_at"
                  sortField={sortField}
                  sortDir={sortDir}
                  onSort={handleSort}
                >
                  Data
                </SortableTableHead>
                <TableHead className="text-right">Nota de Crédito</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(() => {
                const visiveis = cobrancasVisiveis;
                if (visiveis.length === 0)
                  return (
                    <TableRow>
                      <TableCell
                        colSpan={6}
                        className="h-20 text-center text-muted-foreground text-sm"
                      >
                        Ainda sem faturas para este contrato.
                      </TableCell>
                    </TableRow>
                  );
                return visiveis.map((c) => {
                  const creditado = round2(ncPorCobranca?.[c.id] ?? 0);
                  const saldo = round2((c.valor_total ?? 0) - creditado);
                  // Saldo por liquidar (p/ gate + seed do ParcelamentoDialog) — MESMA fórmula
                  // que toolbarCobrancas usa para `saldoPagar`: total − recibos ativos − NC ativas.
                  const pago = round2(recibosPorCobranca?.[c.id] ?? 0);
                  const saldoPagar = round2((c.valor_total ?? 0) - pago - creditado);
                  const inv = invoiceByCobranca.get(c.id);
                  const porEmitir =
                    !temDocumentoFiscalCertificado(c, invoices) &&
                    c.emite_fatura_fiscal &&
                    (c.estado === 'emitida' || c.estado === 'paga') &&
                    (c.valor_total ?? 0) > 0;
                  return (
                    <TableRow key={c.id}>
                      <TableCell className="font-mono text-xs">
                        {c.documento_externo_ref ? (
                          <div className="flex items-center gap-1.5">
                            <span>{c.documento_externo_ref}</span>
                            {inv && (
                              <>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6 shrink-0"
                                  title="Ver documento"
                                  onClick={() => {
                                    // Janela aberta SINCRONAMENTE dentro do clique — ver
                                    // comentário em DocumentoPreviewDialog.tsx sobre o
                                    // popup-blocker do Safari.
                                    const win = window.open('', '_blank');
                                    setPreviewWindow((prev) => {
                                      prev?.close();
                                      return win;
                                    });
                                    setPreviewInvoiceId(inv.id);
                                    setPreviewOpen(true);
                                  }}
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6 shrink-0"
                                  title="Descarregar PDF"
                                  onClick={() => baixarPdf(inv)}
                                  disabled={baixandoId === c.id}
                                >
                                  {baixandoId === c.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Download className="h-3.5 w-3.5" />
                                  )}
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6 shrink-0"
                                  title="Enviar por email"
                                  onClick={() => setEnviarInvoice(inv)}
                                >
                                  <Mail className="h-3.5 w-3.5" />
                                </Button>
                                <AcaoParcelar
                                  cobranca={c}
                                  contratoId={contrato.id}
                                  invoice={inv}
                                  saldoPagar={saldoPagar}
                                  onAbrir={setParcelamentoAlvo}
                                />
                              </>
                            )}
                          </div>
                        ) : porEmitir ? (
                          <div className="flex items-center gap-1.5">
                            <Badge
                              variant="outline"
                              className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                            >
                              Por emitir
                            </Badge>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 gap-1"
                              onClick={() => reemitirFatura(c)}
                              disabled={reemitindoId === c.id}
                            >
                              {reemitindoId === c.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Send className="h-3.5 w-3.5" />
                              )}
                              Reemitir
                            </Button>
                          </div>
                        ) : (
                          c.id.slice(0, 8).toUpperCase()
                        )}
                      </TableCell>
                      <TableCell className="max-w-[200px] truncate" title={c.destinatario_nome}>
                        {c.destinatario_nome}
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        {formatCurrency(c.valor_total)}
                        {creditado > 0 && (
                          <span className="block text-[11px] font-normal text-fuchsia-600 dark:text-fuchsia-400">
                            − {formatCurrency(creditado)} creditado
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        {(() => {
                          const est = estadoCobrancaDisplay(
                            c.estado,
                            c.valor_total,
                            creditado,
                            porEmitir
                          );
                          return (
                            <Badge
                              variant="outline"
                              className={cn(
                                'border',
                                !est.semDocumentoFiscal && 'capitalize',
                                est.className
                              )}
                              title={
                                est.totalmenteCreditada
                                  ? 'Fatura integralmente regularizada por nota(s) de crédito. A fatura mantém-se emitida para efeitos fiscais.'
                                  : est.semDocumentoFiscal
                                    ? 'A cobrança está registada, mas o documento fiscal ainda não foi emitido. Não é uma fatura. Use Reemitir.'
                                    : undefined
                              }
                            >
                              {est.label}
                            </Badge>
                          );
                        })()}
                      </TableCell>
                      <TableCell className="text-sm whitespace-nowrap">
                        {formatDate(c.emitida_em || c.created_at)}
                      </TableCell>
                      <TableCell className="text-right">
                        {creditado > 0 ? (
                          <span className="text-xs text-fuchsia-600 dark:text-fuchsia-400">
                            {saldo <= 0.005 ? 'Creditada' : 'Parcial'}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                });
              })()}
            </TableBody>
          </Table>
        </div>
      </div>

      {cobrancasAnuladasPorCreditar.length > 0 && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
            Faturas anuladas por creditar
          </p>
          <div className="rounded-md border divide-y">
            {cobrancasAnuladasPorCreditar.map((c) => (
              <div key={c.id} className="flex items-center gap-2.5 px-3 py-2 text-sm">
                <span className="font-mono text-xs">
                  {c.documento_externo_ref || c.id.slice(0, 8).toUpperCase()}
                </span>
                <span className="text-muted-foreground truncate flex-1" title={c.destinatario_nome}>
                  {c.destinatario_nome}
                </span>
                <span className="font-medium whitespace-nowrap">
                  {formatCurrency(c.valor_total)}
                </span>
                {faturaDeHoje(dataDaFatura(c)) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1.5 text-xs text-rose-600 dark:text-rose-400"
                    onClick={() =>
                      setAnularFaturaAlvo({
                        cobrancaId: c.id,
                        ref: c.documento_externo_ref,
                      })
                    }
                  >
                    Anular fatura
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 gap-1.5 text-xs text-fuchsia-700 dark:text-fuchsia-300"
                  onClick={() => abrirNotasCredito([c], null)}
                >
                  Emitir Nota de Crédito
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      <DocumentosEmitidosExtra
        invoices={invoicesExtra.filter(
          (inv) => !inv.numero || !documentosAnuladosRefs.has(inv.numero)
        )}
        onEnviar={setEnviarInvoice}
        onVer={(inv, win) => {
          setPreviewWindow((prev) => {
            prev?.close();
            return win;
          });
          setPreviewInvoiceId(inv.id);
          setPreviewOpen(true);
        }}
      />

      <DocumentoPreviewDialog
        open={previewOpen}
        onOpenChange={(o) => {
          setPreviewOpen(o);
          if (!o) {
            setPreviewInvoiceId(null);
            setPreviewWindow(null);
          }
        }}
        invoiceId={previewInvoiceId}
        previewWindow={previewWindow}
      />

      <ContratoFaturarDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        contrato={contrato}
        fatura={fatura}
        clienteEntidade={clienteEntidade}
        condutorEntidade={condutorEntidade}
        motoristaEntidade={motoristaEntidade}
        emitente={emitente}
        onFaturado={refetchAll}
      />

      <NovaFaturaDialog
        open={novaFaturaOpen}
        onOpenChange={setNovaFaturaOpen}
        alvo={{
          tipo: 'contrato',
          id: contrato.id,
          orgId: contrato.org_id,
          codigoLabel: `Contrato #${String(contrato.codigo).padStart(4, '0')}`,
          matricula: contrato.matricula,
          notasExternas: contrato.observacoes,
        }}
        destinatario={clienteEntidade}
        motoristaEntidade={motoristaEntidade}
        emitente={emitente}
        preenchida={faturaPreenchida}
        onCriada={refetchAll}
      />

      <EnviarDocumentoEmailDialog
        open={!!enviarInvoice}
        onOpenChange={(o) => {
          if (!o) setEnviarInvoice(null);
        }}
        invoice={enviarInvoice}
        contextoLabel={`Contrato #${String(contrato.codigo).padStart(4, '0')}`}
        entidades={contactosEnvio}
      />

      <ParcelamentoDialog
        open={!!parcelamentoAlvo}
        onOpenChange={(o) => {
          if (!o) setParcelamentoAlvo(null);
        }}
        alvo={parcelamentoAlvo}
        onCriado={refetchAll}
      />

      <NotaCreditoDialog
        key={ncAutoAlvo?.id ?? 'nc'}
        open={!!ncAutoAlvo}
        onOpenChange={(o) => {
          if (!o) abrirNotasCredito(ncFila, ncMotivo);
        }}
        cobranca={ncAutoAlvo}
        orgId={contrato.org_id}
        emitente={emitente}
        jaCreditado={ncAutoAlvo ? (ncPorCobranca[ncAutoAlvo.id] ?? 0) : 0}
        defaultMotivo={
          ncAutoAlvo
            ? (ncMotivo ?? `Anulação da fatura ${ncAutoAlvo.documento_externo_ref ?? ''}`.trim())
            : undefined
        }
        onEmitida={refetchAll}
      />

      <AnularFaturaFornecedorDialog
        alvo={anularFaturaAlvo}
        onOpenChange={(o) => {
          if (!o) setAnularFaturaAlvo(null);
        }}
        onAnulada={() => {
          qc.invalidateQueries({ queryKey: ['invoices-by-contrato', contrato.id] });
          refetchAll();
        }}
      />

      <AlertDialog
        open={anularOpen}
        onOpenChange={(o) => {
          if (!o && !anularBusy) fecharAnulacao();
        }}
      >
        <AlertDialogContent className="max-h-[90vh] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle>Anular a faturação deste contrato?</AlertDialogTitle>
            <AlertDialogDescription>
              Escolhe abaixo quais faturas anular — um contrato pode ter várias cobranças ativas
              (ciclos de faturação diferentes). Os lançamentos na conta-corrente das selecionadas
              (cobrança, recibos e notas de crédito) são estornados — o saldo fica a zero. Se
              anulares todas, o contrato volta a <b>"não faturado"</b> e fica re-faturável. Nas
              faturas já emitidas no programa de faturação, o motivo decide se a fatura é anulada lá
              ou corrigida por nota de crédito.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5 max-h-64 overflow-y-auto rounded-md border p-2">
            {(cobrancas ?? [])
              .filter((c) => c.estado === 'emitida' || c.estado === 'paga')
              .map((c) => {
                const checked = cobrancasSelecionadas.has(c.id);
                const acordoAtivo = acordosAtivosPorCobranca?.get(c.id);
                return (
                  <div key={c.id} className="rounded px-1.5 py-1 hover:bg-muted/50">
                    <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                      <Checkbox
                        checked={checked}
                        disabled={anularBusy}
                        onCheckedChange={(v) => {
                          setCobrancasSelecionadas((prev) => {
                            const next = new Set(prev);
                            if (v) next.add(c.id);
                            else next.delete(c.id);
                            return next;
                          });
                        }}
                      />
                      <span className="font-mono text-xs">
                        {c.documento_externo_ref || c.id.slice(0, 8).toUpperCase()}
                      </span>
                      <span
                        className="text-muted-foreground truncate flex-1"
                        title={c.destinatario_nome}
                      >
                        {c.destinatario_nome}
                      </span>
                      <span className="font-medium whitespace-nowrap">
                        {formatCurrency(c.valor_total)}
                      </span>
                    </label>
                    {acordoAtivo && (
                      <p className="pl-7 text-[11px] text-amber-700 dark:text-amber-400">
                        ⚠ Tem um acordo de pagamento ativo (ACD-{acordoAtivo.codigo}) — também será
                        cancelado.
                      </p>
                    )}
                  </div>
                );
              })}
          </div>
          {anulacaoPedeMotivo && (
            <MotivoAnulacaoFatura
              motivo={motivoAnulacao}
              onMotivo={(m) => {
                setMotivoAnulacao(m);
                setErrosAnulacao([]);
              }}
              detalhe={detalheAnulacao}
              onDetalhe={setDetalheAnulacao}
              disabled={anularBusy}
              deOutroDia={anulacaoDeOutroDia}
            />
          )}
          {errosAnulacao.length > 0 && (
            <div
              role="alert"
              className="space-y-1 rounded-md border border-rose-300 bg-rose-50 p-2 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
            >
              {errosAnulacao.map((m, i) => (
                <p key={i}>{m}</p>
              ))}
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={anularBusy}>Voltar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                anularFaturacao();
              }}
              disabled={
                anularBusy ||
                cobrancasSelecionadas.size === 0 ||
                (anulacaoPedeMotivo && !motivoAnulacao)
              }
              className="bg-rose-600 hover:bg-rose-700"
            >
              {anularBusy
                ? 'A anular…'
                : `Anular ${cobrancasSelecionadas.size || ''} fatura${cobrancasSelecionadas.size === 1 ? '' : 's'}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {pedirFornecedor.dialogo}
    </div>
  );
}

/**
 * Ícone "Parcelar fatura" — célula própria porque `useAcordoAtivoPorCobranca` é um
 * hook e não pode ser chamado condicionalmente dentro do `.map()` da tabela.
 */
function AcaoParcelar({
  cobranca,
  contratoId,
  invoice,
  saldoPagar,
  onAbrir,
}: {
  cobranca: CobrancaRow;
  contratoId: string;
  invoice: InvoiceMetadata;
  /**
   * valor_total − recibos ativos − NC ativas, calculado pelo chamador com a mesma
   * fórmula de `toolbarCobrancas` — nunca recalcular aqui a partir só de
   * `cobranca.valor_total`, que ignoraria recibos já emitidos.
   */
  saldoPagar: number;
  onAbrir: (alvo: ParcelamentoFaturaAlvo) => void;
}) {
  const { data: acordoAtivo } = useAcordoAtivoPorCobranca(cobranca.id);
  const navigate = useNavigate();
  if (invoice.tipo !== 'FT') return null;

  // Já parcelada: em vez de desaparecer sem mais nada (como fazia antes — o
  // utilizador não tinha como voltar à central das parcelas a partir daqui),
  // mostra um ícone que navega para o acordo já existente.
  if (acordoAtivo) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-6 w-6 shrink-0"
        title={`Ver acordo de pagamento (ACD-${acordoAtivo.codigo})`}
        onClick={() => navigate(`/acordos/${acordoAtivo.id}`)}
      >
        <HandCoins className="h-3.5 w-3.5" />
      </Button>
    );
  }

  if (saldoPagar <= 0.005) return null;

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="h-6 w-6 shrink-0"
      title="Parcelar fatura"
      onClick={() =>
        onAbrir({
          cobrancaId: cobranca.id,
          contratoId,
          numeroDocumento: cobranca.documento_externo_ref || invoice.numero || '',
          dataDocumento: invoice.data_emissao || '',
          valorTotal: cobranca.valor_total ?? 0,
          saldoPagar,
          titularId: cobranca.destinatario_id,
          titularNome: cobranca.destinatario_nome,
          titularNif: invoice.cliente_nif,
        })
      }
    >
      <CalendarClock className="h-3.5 w-3.5" />
    </Button>
  );
}
