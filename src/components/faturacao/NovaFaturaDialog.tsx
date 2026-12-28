import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Loader2, Receipt, Plus, Trash2, Info } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { resolverDestinatario } from '@/components/renting/contratos/destinatarioFatura';
import { formatCurrency } from '@/utils/formatters';
import { METODO_OPTIONS, metodoLabel } from '@/components/administrativo/faturacao';
import type { FaturacaoDocEmitente } from '@/types/faturacao';
import { baixarPdfEmSegundoPlano, carregarClienteParaFatura } from '@/lib/faturacao';
import { DURACAO_AVISO_FALHA_MS, mensagemFalhaEmissao } from '@/lib/faturacaoFalha';
import {
  ParcelamentoDialog,
  type ParcelamentoFaturaAlvo,
} from '@/components/faturacao/ParcelamentoDialog';
import { useEmitirEEscreverFatura } from '@/hooks/useFaturacao';
import { useOrgDefinicoes } from '@/hooks/useOrgDefinicoes';
import { useEscolhaFornecedor } from '@/hooks/useOpcoesFaturacao';
import { SeletorFornecedorFaturacao } from '@/components/faturacao/SeletorFornecedorFaturacao';
import { faturacaoProviderLabel } from '@/lib/faturacaoProviders';
import { FATURA_ARTIGO_TIPOS } from '@/lib/faturaArtigoTipos';
import type { ItemFatura } from '@/types/faturacao';
import { semCodigo } from '@/types/codigoPorOrg';
import { ObservacoesFaturaField } from '@/components/faturacao/ObservacoesFaturaField';
import { observacoesIniciais, observacoesParaEmitir } from '@/lib/observacoesFatura';

const IVA_PADRAO = 23;
const round2 = (v: number) => Math.round((Number(v) || 0) * 100) / 100;
const hoje = () => new Date().toISOString().slice(0, 10);
const maisDias = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
const num = (s: string) => Number(String(s).replace(',', '.')) || 0;

export type NovaFaturaAlvo =
  | {
      tipo: 'contrato';
      id: string;
      orgId: string;
      codigoLabel: string;
      matricula?: string | null;
      /** Observações externas do contrato: entram nas observações da fatura. */
      notasExternas?: string | null;
    }
  | {
      tipo: 'reserva';
      id: string;
      orgId: string;
      codigoLabel: string;
      matricula?: string | null;
      notasExternas?: string | null;
    };

export interface NovaFaturaDestinatario {
  id: string;
  nome: string;
  tipo?: 'cliente' | 'motorista';
}

interface LinhaArtigo {
  key: string;
  tipo: string;
  descricao: string;
  valor: string;
  unidades: string;
  isentoIva: boolean;
  justificacao: string;
  /** Só nas linhas que já vieram preenchidas. */
  rotulo?: string;
}

/** Fatura que já abre com linhas preenchidas; quem fatura confirma ou corrige. */
export interface NovaFaturaPreenchida {
  /** Entra na descrição da cobrança, para se saber do que é a fatura. */
  assunto: string;
  /** Taxa do contrato; sem isto valia a taxa padrão. */
  taxaIva: number;
  /** `rotulo` das linhas que ficarem vai na descrição: uma linha retirada continua por faturar. */
  linhas: { tipo: string; descricao: string; valor: number; rotulo: string }[];
  /** Relê a BD antes de gravar: outra pessoa pode ter faturado o mesmo entretanto. */
  aindaPorFaturar: (rotulos: string[]) => Promise<boolean>;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  alvo: NovaFaturaAlvo;
  destinatario: NovaFaturaDestinatario;
  motoristaEntidade?: NovaFaturaDestinatario | null;
  emitente?: FaturacaoDocEmitente | null;
  /** Referência estável: mudar o objecto repõe as linhas. */
  preenchida?: NovaFaturaPreenchida | null;
  onCriada: () => void;
}

let linhaSeq = 0;
const novaLinha = (): LinhaArtigo => ({
  key: `l${++linhaSeq}`,
  tipo: '',
  descricao: '',
  valor: '',
  unidades: '1',
  isentoIva: false,
  justificacao: '',
});

export function NovaFaturaDialog({
  open,
  onOpenChange,
  alvo,
  destinatario,
  motoristaEntidade,
  emitente,
  preenchida,
  onCriada,
}: Props) {
  const qc = useQueryClient();
  const emitirMut = useEmitirEEscreverFatura();
  const { data: orgDef } = useOrgDefinicoes();
  const providerLabel = faturacaoProviderLabel(orgDef?.faturacao_provider);
  const [tipoDoc, setTipoDoc] = useState<'fatura' | 'fatura_recibo'>('fatura');
  const escolha = useEscolhaFornecedor(
    tipoDoc === 'fatura_recibo' ? 'FR' : 'FT',
    alvo.tipo === 'contrato' ? { contrato_id: alvo.id } : { reserva_id: alvo.id },
    open
  );
  const [entidade, setEntidade] = useState<'cliente' | 'motorista'>('cliente');
  const [metodo, setMetodo] = useState<string>('transferencia');
  const [dataDoc, setDataDoc] = useState<string>(hoje());
  const [dataVenc, setDataVenc] = useState<string>(maisDias(30));
  const [linhas, setLinhas] = useState<LinhaArtigo[]>([novaLinha()]);
  const [submitting, setSubmitting] = useState(false);
  // Observações impressas no documento: matrícula e notas externas ao abrir;
  // quem fatura acrescenta o resto.
  const [observacoes, setObservacoes] = useState('');
  useEffect(() => {
    if (!open) return;
    setObservacoes(
      observacoesIniciais({ matricula: alvo.matricula, notasExternas: alvo.notasExternas })
    );
  }, [open, alvo.id, alvo.matricula, alvo.notasExternas]);
  useEffect(() => {
    if (!open || !preenchida) return;
    // Cancelar uma "Nova fatura" deixa as escolhas dela no diálogo.
    setTipoDoc('fatura');
    setMetodo('transferencia');
    setDataDoc(hoje());
    setDataVenc(maisDias(30));
    setEntidade('cliente');
    setLinhas(
      preenchida.linhas.map((l) => ({
        ...novaLinha(),
        tipo: l.tipo,
        descricao: l.descricao,
        valor: l.valor.toFixed(2).replace('.', ','),
        rotulo: l.rotulo,
      }))
    );
    // Ao fechar limpa-se: a próxima "Nova fatura" não pode abrir com estas linhas.
    return () => setLinhas([novaLinha()]);
  }, [open, preenchida]);
  const [parcelamentoAlvo, setParcelamentoAlvo] = useState<ParcelamentoFaturaAlvo | null>(null);

  function patchLinha(key: string, patch: Partial<LinhaArtigo>) {
    setLinhas((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }
  const rodapeLinhasRef = useRef<HTMLDivElement>(null);
  function addLinha() {
    setLinhas((prev) => [...prev, novaLinha()]);
    // A linha nova empurra o botão para baixo; sem isto saía da área visível.
    requestAnimationFrame(() => rodapeLinhasRef.current?.scrollIntoView({ block: 'nearest' }));
  }
  function removeLinha(key: string) {
    setLinhas((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  }

  const taxaIva = preenchida?.taxaIva ?? IVA_PADRAO;
  const calc = useMemo(() => {
    let subtotal = 0;
    let totalIva = 0;
    let totalIsento = 0;
    const itens: ItemFatura[] = [];

    for (const l of linhas) {
      const valorUnit = round2(num(l.valor));
      const unidades = Math.max(1, Math.floor(Number(l.unidades) || 1));
      const linhaSemIva = round2(valorUnit * unidades);
      if (linhaSemIva <= 0) continue;

      const taxa = l.isentoIva ? 0 : taxaIva;
      const linhaIva = round2(linhaSemIva * (taxa / 100));

      subtotal += linhaSemIva;
      totalIva += linhaIva;
      if (l.isentoIva) totalIsento += linhaSemIva;

      const base = [l.tipo, l.descricao].filter(Boolean).join(' — ') || l.tipo || 'Artigo';
      // O provider não tem campo estruturado; inclua o motivo fiscal na descrição.
      const descricaoFinal =
        l.isentoIva && l.justificacao.trim()
          ? `${base} (Isento de IVA: ${l.justificacao.trim()})`
          : base;

      itens.push({
        descricao: descricaoFinal,
        quantidade: unidades,
        preco_unitario: valorUnit, // já SEM IVA
        taxa_iva: taxa,
      });
    }

    subtotal = round2(subtotal);
    totalIva = round2(totalIva);
    const totalComIva = round2(subtotal + totalIva);
    const taxaEfetiva = subtotal > 0 ? round2((totalComIva / subtotal - 1) * 100) : 0;
    return {
      subtotal,
      iva: totalIva,
      totalComIva,
      taxaEfetiva,
      itens,
      totalIsento: round2(totalIsento),
    };
  }, [linhas, taxaIva]);

  const linhasSemJustificacao = useMemo(
    () => linhas.filter((l) => num(l.valor) > 0 && l.isentoIva && !l.justificacao.trim()),
    [linhas]
  );

  const podeCriar = calc.totalComIva > 0 && !!destinatario.id && linhasSemJustificacao.length === 0;

  const { destinatario: alvoFatura, precisaFichaCliente } = resolverDestinatario(entidade, {
    cliente: destinatario,
    motorista: motoristaEntidade,
  });

  async function resolverIdFiscal(): Promise<string> {
    if (!precisaFichaCliente) return alvoFatura.id;
    const { data, error } = await supabase.rpc('garantir_cliente_do_motorista' as any, {
      p_motorista_id: alvoFatura.id,
    });
    if (error || !data) {
      throw new Error(
        `Não foi possível preparar a ficha de faturação de ${alvoFatura.nome}: ${error?.message ?? 'sem resposta'}`
      );
    }
    return data as string;
  }

  function reset() {
    setLinhas([novaLinha()]);
    setTipoDoc('fatura');
    setMetodo('transferencia');
    setDataDoc(hoje());
    setDataVenc(maisDias(30));
    setEntidade('cliente');
  }

  async function handleCriar() {
    if (!podeCriar) {
      if (linhasSemJustificacao.length > 0) {
        toast.error('Indique a justificação da isenção de IVA nas linhas isentas.');
      } else {
        toast.error('Adicione pelo menos uma linha com valor para criar a fatura.');
      }
      return;
    }
    setSubmitting(true);
    try {
      const tipoLabel = tipoDoc === 'fatura_recibo' ? 'Factura-Recibo' : 'Factura';
      const rotulos = linhas.flatMap((l) => (l.rotulo && num(l.valor) > 0 ? [l.rotulo] : []));
      if (preenchida && rotulos.length > 0 && !(await preenchida.aindaPorFaturar(rotulos))) {
        toast.error('Estes valores já foram faturados.');
        onOpenChange(false);
        return;
      }
      const assunto =
        preenchida && rotulos.length > 0 ? ` · ${preenchida.assunto} (${rotulos.join(', ')})` : '';
      const descricao = `${tipoLabel} — ${alvo.codigoLabel}${assunto} · Venc: ${dataVenc.split('-').reverse().join('/')}`;
      const emitidaEm = new Date(`${dataDoc}T12:00:00`).toISOString();
      const periodo = dataDoc; // fatura manual: período pontual (data do documento)

      // A FK exige `clientes`; converta o motorista antes de gravar.
      const destinatarioIdFiscal = await resolverIdFiscal();
      // Antes de gravar: se a ficha não lê, falha sem deixar cobrança nem documento a meio.
      const cliente = await carregarClienteParaFatura(destinatarioIdFiscal, alvoFatura.nome);

      const { data: cobInserida, error: cobErr } = await supabase
        .from('contrato_cobrancas')
        .insert({
          org_id: alvo.orgId,
          contrato_id: alvo.tipo === 'contrato' ? alvo.id : null,
          reserva_id: alvo.tipo === 'reserva' ? alvo.id : null,
          periodo_de: periodo,
          periodo_ate: periodo,
          descricao,
          destinatario_id: destinatarioIdFiscal,
          destinatario_papel: precisaFichaCliente ? 'condutor' : 'cliente',
          destinatario_nome: alvoFatura.nome,
          valor_sem_iva: calc.subtotal,
          taxa_iva: calc.taxaEfetiva,
          emite_fatura_fiscal: true,
          estado: 'emitida',
          emitida_em: emitidaEm,
          manual: true,
        })
        .select('id')
        .single();
      if (cobErr) throw cobErr;
      const cobrancaId: string = cobInserida.id;

      // Não ceda dívida ao motorista: já nasce na conta-corrente dele.

      if (tipoDoc === 'fatura_recibo' && calc.totalComIva > 0) {
        const { error: recErr } = await supabase.from('recibos').insert(
          semCodigo<'recibos'>({
            org_id: alvo.orgId,
            entidade_id: destinatarioIdFiscal,
            contrato_id: alvo.tipo === 'contrato' ? alvo.id : null,
            valor: calc.totalComIva,
            data_recibo: dataDoc,
            metodo,
            estado: 'ativo',
            referencia: cobrancaId,
            observacoes: `Liquidação ${descricao}`,
          })
        );
        if (recErr) throw recErr;
      }

      qc.invalidateQueries({ queryKey: ['contrato-cobrancas', alvo.id] });
      qc.invalidateQueries({ queryKey: ['reserva-cobrancas', alvo.id] });
      qc.invalidateQueries({ queryKey: ['renting'] });

      try {
        const res = await emitirMut.mutateAsync({
          payload: {
            tipo: tipoDoc === 'fatura_recibo' ? 'FR' : 'FT',
            cliente,
            itens: calc.itens,
            contrato_id: alvo.tipo === 'contrato' ? alvo.id : undefined,
            cobranca_id: cobrancaId,
            integracao_id: escolha.integracaoId ?? undefined,
            referencia_externa: alvo.codigoLabel,
            observacoes: observacoesParaEmitir(observacoes),
          },
          cobrancaId,
          contratoId: alvo.id, // só p/ chave de invalidação
        });
        toast.success(
          `Documento fiscal emitido no ${escolha.providerLabel ?? providerLabel}${res.fullDocNumber ? ` (${res.fullDocNumber})` : ''}.`,
          // Só ofereça parcelamento para contratos com saldo ainda por liquidar.
          alvo.tipo === 'contrato' && tipoDoc === 'fatura'
            ? {
                action: {
                  label: 'Parcelar',
                  onClick: () =>
                    setParcelamentoAlvo({
                      cobrancaId,
                      contratoId: alvo.id,
                      numeroDocumento: res.fullDocNumber ?? '',
                      dataDocumento: dataDoc,
                      valorTotal: calc.totalComIva,
                      saldoPagar: calc.totalComIva,
                      titularId: destinatarioIdFiscal,
                      titularNome: alvoFatura.nome,
                      titularNif: cliente.nif ?? null,
                    }),
                },
              }
            : undefined
        );
        if (res.warning) toast.warning(res.warning);
        // Depois do sucesso e sem esperar: o PDF do Primavera pode levar dezenas de segundos.
        baixarPdfEmSegundoPlano(res.invoice, (m) => toast.warning(m));
      } catch (kiErr: any) {
        console.error('Falha a emitir o documento fiscal da nova fatura:', kiErr);
        // Sem documento nenhum: emitir uma factura é acto de software
        // certificado. Se o provider não emitiu, não há factura.
        toast.warning(mensagemFalhaEmissao(kiErr), { duration: DURACAO_AVISO_FALHA_MS });
      }

      onCriada();
      reset();
      onOpenChange(false);
    } catch (e: any) {
      console.error('Erro ao criar nova fatura:', e);
      toast.error(`Erro ao criar fatura: ${e?.message ?? 'tente novamente'}`);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(o) => {
          if (!submitting) onOpenChange(o);
        }}
      >
        <DialogContent className="max-w-5xl max-h-[92vh] flex flex-col p-0 gap-0 overflow-hidden">
          <DialogHeader className="px-6 pt-4 pb-4 border-b bg-card shrink-0">
            <DialogTitle className="flex items-center gap-2">
              <Receipt className="h-5 w-5 text-primary" />
              Nova fatura — {alvo.codigoLabel}
            </DialogTitle>
            <DialogDescription>
              Fatura adicional para {destinatario.nome}. Os valores são indicados{' '}
              <strong>sem IVA</strong>; o IVA ({taxaIva}%) é somado no resumo.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs">Tipo de documento</Label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant={tipoDoc === 'fatura' ? 'default' : 'outline'}
                    size="sm"
                    className="flex-1"
                    onClick={() => setTipoDoc('fatura')}
                  >
                    Factura
                  </Button>
                  <Button
                    type="button"
                    variant={tipoDoc === 'fatura_recibo' ? 'default' : 'outline'}
                    size="sm"
                    className="flex-1"
                    onClick={() => setTipoDoc('fatura_recibo')}
                  >
                    Factura-Recibo
                  </Button>
                </div>
              </div>
              <SeletorFornecedorFaturacao
                {...escolha}
                onChange={escolha.setIntegracaoId}
                disabled={submitting}
              />
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1.5">
                  <Label className="text-xs">Método</Label>
                  <Select value={metodo} onValueChange={setMetodo}>
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {METODO_OPTIONS.map((m) => (
                        <SelectItem key={m.value} value={m.value}>
                          {m.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Data doc.</Label>
                  <Input
                    type="date"
                    value={dataDoc}
                    onChange={(e) => setDataDoc(e.target.value)}
                    className="h-9"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs">Vencimento</Label>
                  <Input
                    type="date"
                    value={dataVenc}
                    onChange={(e) => setDataVenc(e.target.value)}
                    className="h-9"
                  />
                </div>
              </div>
            </div>

            <ObservacoesFaturaField
              value={observacoes}
              onChange={setObservacoes}
              disabled={submitting}
            />

            {motoristaEntidade && (
              <div className="space-y-1.5">
                <Label className="text-xs">Entidade de Faturação</Label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant={entidade === 'cliente' ? 'default' : 'outline'}
                    size="sm"
                    className="flex-1"
                    onClick={() => setEntidade('cliente')}
                  >
                    {destinatario.nome}
                  </Button>
                  <Button
                    type="button"
                    variant={entidade === 'motorista' ? 'default' : 'outline'}
                    size="sm"
                    className="flex-1"
                    onClick={() => setEntidade('motorista')}
                  >
                    Motorista — {motoristaEntidade.nome}
                  </Button>
                </div>
                {entidade === 'motorista' && (
                  <p className="text-[11px] text-muted-foreground rounded-md border p-2 mt-1.5">
                    ⓘ A fatura sai em nome de {motoristaEntidade.nome}, com o NIF e a morada dele. A
                    dívida fica na conta-corrente do próprio — {destinatario.nome} não é debitado.
                  </p>
                )}
              </div>
            )}

            <div className="rounded-md border">
              <div className="px-3 py-2 border-b bg-muted/40">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Artigos · preços sem IVA
                </span>
              </div>

              <div className="hidden sm:grid grid-cols-[170px_1fr_120px_70px_70px_110px_36px] gap-2 px-3 py-1.5 text-[11px] font-medium uppercase text-muted-foreground border-b">
                <span>Tipo</span>
                <span>Descrição</span>
                <span className="text-right">Valor (s/ IVA)</span>
                <span className="text-right">Unid.</span>
                <span className="text-center">Isento</span>
                <span className="text-right">Total linha</span>
                <span />
              </div>

              <div className="divide-y">
                {linhas.map((l) => {
                  const valorUnit = round2(num(l.valor));
                  const unidades = Math.max(1, Math.floor(Number(l.unidades) || 1));
                  const linhaSemIva = round2(valorUnit * unidades);
                  const linhaTotal = l.isentoIva
                    ? linhaSemIva
                    : round2(linhaSemIva * (1 + taxaIva / 100));
                  const faltaMotivo = linhaSemIva > 0 && l.isentoIva && !l.justificacao.trim();

                  return (
                    <div key={l.key} className="px-3 py-2 space-y-2">
                      <div className="grid grid-cols-2 sm:grid-cols-[170px_1fr_120px_70px_70px_110px_36px] gap-2 items-center">
                        <Select
                          value={l.tipo}
                          // Outro artigo no lugar da diferença: ela continua por faturar.
                          onValueChange={(v) => patchLinha(l.key, { tipo: v, rotulo: undefined })}
                        >
                          <SelectTrigger className="h-9">
                            <SelectValue placeholder="Tipo…" />
                          </SelectTrigger>
                          <SelectContent>
                            {FATURA_ARTIGO_TIPOS.map((t) => (
                              <SelectItem key={t} value={t}>
                                {t}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Input
                          value={l.descricao}
                          onChange={(e) => patchLinha(l.key, { descricao: e.target.value })}
                          placeholder="Descrição"
                          className="h-9 col-span-2 sm:col-span-1"
                        />
                        <Input
                          inputMode="decimal"
                          value={l.valor}
                          onChange={(e) => patchLinha(l.key, { valor: e.target.value })}
                          placeholder="0,00"
                          className="h-9 text-right"
                        />
                        <Input
                          inputMode="numeric"
                          value={l.unidades}
                          onChange={(e) => patchLinha(l.key, { unidades: e.target.value })}
                          className="h-9 text-right"
                        />
                        <div className="flex justify-center">
                          <Checkbox
                            checked={l.isentoIva}
                            onCheckedChange={(c) =>
                              patchLinha(l.key, {
                                isentoIva: c === true,
                                ...(c === true ? {} : { justificacao: '' }),
                              })
                            }
                          />
                        </div>
                        <span className="text-sm text-right tabular-nums text-muted-foreground">
                          {linhaSemIva > 0 ? formatCurrency(linhaTotal) : '—'}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-rose-600"
                          onClick={() => removeLinha(l.key)}
                          disabled={linhas.length <= 1}
                          title="Eliminar linha"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>

                      {l.isentoIva && (
                        <div className="sm:pl-[178px]">
                          <Input
                            value={l.justificacao}
                            onChange={(e) => patchLinha(l.key, { justificacao: e.target.value })}
                            placeholder="Justificação da isenção de IVA (obrigatório) — ex.: Artigo 9.º do CIVA"
                            className={cn('h-9', faltaMotivo && 'border-destructive')}
                          />
                          {faltaMotivo && (
                            <p className="mt-1 text-[11px] text-destructive">
                              A lei obriga a indicar o motivo da isenção.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div ref={rodapeLinhasRef} className="px-3 py-2 border-t">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 w-full gap-1"
                  onClick={addLinha}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Inserir linha
                </Button>
              </div>
            </div>
          </div>

          <div className="border-t bg-muted/20 px-6 py-3 shrink-0">
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
              <div className="space-y-1 text-sm min-w-[240px]">
                <ResumoRow label="Subtotal (s/ IVA)" value={formatCurrency(calc.subtotal)} />
                {calc.totalIsento > 0 && (
                  <ResumoRow
                    label="Do qual isento"
                    value={formatCurrency(calc.totalIsento)}
                    muted
                  />
                )}
                <ResumoRow label={`IVA (${taxaIva}%)`} value={formatCurrency(calc.iva)} muted />
                <div className="border-t border-border/60 my-1" />
                <ResumoRow label="Total" value={formatCurrency(calc.totalComIva)} strong />
              </div>

              <div className="rounded-md bg-background border px-4 py-2 text-center min-w-[180px]">
                <div className="text-xs text-muted-foreground">Total</div>
                <div className="text-2xl font-semibold text-foreground tabular-nums">
                  {formatCurrency(calc.totalComIva)}
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5">IVA incluído</div>
              </div>
            </div>

            {linhasSemJustificacao.length > 0 && (
              <p className="mt-2 flex items-center gap-1.5 text-[11px] text-destructive">
                <Info className="h-3.5 w-3.5 shrink-0" />
                Há {linhasSemJustificacao.length} linha(s) isenta(s) sem justificação.
              </p>
            )}
          </div>

          <div className="px-6 py-4 border-t bg-card flex items-center justify-end gap-3 shrink-0">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancelar
            </Button>
            <Button
              onClick={handleCriar}
              disabled={submitting || !podeCriar || escolha.bloqueiaConfirmar}
              className="gap-2"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Criar
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <ParcelamentoDialog
        open={!!parcelamentoAlvo}
        onOpenChange={(o) => {
          if (!o) setParcelamentoAlvo(null);
        }}
        alvo={parcelamentoAlvo}
        onCriado={() => {
          setParcelamentoAlvo(null);
          onCriada();
        }}
      />
    </>
  );
}

function ResumoRow({
  label,
  value,
  muted,
  strong,
}: {
  label: string;
  value: string;
  muted?: boolean;
  strong?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-6">
      <span className={cn('text-xs', muted ? 'text-muted-foreground' : 'text-foreground')}>
        {label}
      </span>
      <span
        className={cn(
          'tabular-nums',
          strong ? 'text-base font-bold text-foreground' : 'text-sm text-foreground',
          muted && 'text-muted-foreground text-xs'
        )}
      >
        {value}
      </span>
    </div>
  );
}
