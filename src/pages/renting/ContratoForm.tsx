import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useGoBack } from '@/hooks/useGoBack';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  Printer,
  Trash2,
  XCircle,
} from 'lucide-react';

import { Alert, AlertDescription } from '@/components/ui/alert';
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
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Form } from '@/components/ui/form';
import { StickyPageHeader } from '@/components/ui/StickyPageHeader';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

import { AnyRentDadosSaidaAlert } from '@/components/renting/contratos/AnyRentDadosSaidaAlert';
import { FolhaDanosPendenteAlert } from '@/components/renting/contratos/FolhaDanosPendenteAlert';
import { ClienteDialog } from '@/components/renting/ClienteDialog';
import { MotoristaDialog } from '@/components/motoristas/MotoristaDialog';
import { ContratoDocumentosDialog } from '@/components/renting/contratos/ContratoDocumentosDialog';
import { ContratoDeleteConfirm } from '@/components/renting/contratos/ContratoDeleteConfirm';
import { ContratoEstadoActions } from '@/components/renting/contratos/ContratoEstadoActions';
import {
  FecharContratoDialog,
  type AlteracaoMaterial,
} from '@/components/renting/contratos/FecharContratoDialog';
import { ContratoTabHistorico } from '@/components/renting/contratos/ContratoTabHistorico';
import { DadosViaturaFechoCard } from '@/components/renting/contratos/DadosViaturaFechoCard';
import { RealizarEntregaDialog } from '@/components/renting/contratos/RealizarEntregaDialog';
import { ContratoTabAnexos } from '@/components/renting/contratos/ContratoTabAnexos';
import { ContratoTabDanos } from '@/components/renting/contratos/ContratoTabDanos';
import { ContratoTabFaturar } from '@/components/renting/contratos/ContratoTabFaturar';
import { ResumoContrato } from '@/components/renting/contratos/ResumoContrato';
import { PedidoPrecoSemanal } from '@/components/renting/contratos/PedidoPrecoSemanal';
import { HistoricoEdicoesContrato } from '@/components/renting/contratos/HistoricoEdicoesContrato';

import { usePermissions } from '@/hooks/usePermissions';
import { usePrecoSemanalTvdeContrato } from '@/hooks/usePrecoSemanalTvdeContrato';
import { proximaRenovacaoNoFormulario } from '@/lib/renovacaoContrato';
import { useContratoForm } from './contrato/useContratoForm';
import { ContratoTabGeral } from './contrato/tabs/ContratoTabGeral';
import { ContratoTabCoberturas } from './contrato/tabs/ContratoTabCoberturas';
import { ContratoTabExtras } from './contrato/tabs/ContratoTabExtras';
import { ContratoTabTaxas } from './contrato/tabs/ContratoTabTaxas';

const ContratoForm = () => {
  const navigate = useNavigate();
  const goBack = useGoBack('/renting/contratos');
  const {
    isEdit,
    id,
    clientes,
    motoristas,
    viaturas,
    estacoes,
    coberturas,
    extrasCatalogo,
    taxasCatalogo,
    grupos,
    tarifas,
    orgDefinicoes,
    contrato,
    loadingContrato,
    vizinhos,
    reservaAssociada,
    viaturaLocked,
    condutoresDb,
    empresas,
    form,
    isPending,
    activeTab,
    setActiveTab,
    confirmDeleteOpen,
    confirmCancelOpen,
    setConfirmCancelOpen,
    podeCancelar,
    handleCancelar,
    confirmCancelar,
    setConfirmDeleteOpen,
    clienteDialogOpen,
    setClienteDialogOpen,
    motoristaDialogOpen,
    setMotoristaDialogOpen,
    novaVersaoCtx,
    setNovaVersaoCtx,
    realizarDialog,
    setRealizarDialog,
    docsDialogOpen,
    setDocsDialogOpen,
    viaturasParaSelecao,
    realizacaoPendente,
    condutoresRascunho,
    temConflito,
    dataInicio,
    dataFim,
    tarifaDiaria,
    valorTotalManual,
    baseAluguerTarifa,
    precoSemanaTarifaTvde,
    precoSemanaPretendido,
    motivoPrecoSemana,
    descontoPercentagem,
    regime,
    isLongaDuracao,
    taxaIva,
    coberturasPrecoDia,
    extrasForm,
    taxasForm,
    grupoIdAtual,
    aplicarDadosViatura,
    handleSubmit,
    handleDelete,
    confirmDelete,
    confirmarNovaVersao,
    handleClienteCriado,
    handleMotoristaCriado,
  } = useContratoForm();

  const semanalEstado = usePrecoSemanalTvdeContrato({
    regime,
    precoSemanaAcordado: contrato?.preco_semana_acordado,
    tarifaId: contrato?.tarifa_id,
    viaturaId: contrato?.viatura_id,
  });
  const precoSemanalTvde = semanalEstado.preco;

  // Eliminar contratos é de admin — ver o botão mais abaixo.
  const { isAdmin } = usePermissions();

  const motoristaIdPrincipal =
    condutoresDb?.find((c) => c.is_principal && c.motorista_id)?.motorista_id ?? null;

  // Num contrato gravado o preço (tarifa, valor semanal, kms, franquia) muda
  // por pedido ao supervisor; os restantes campos editam-se.
  const precoTravado = isEdit && !!contrato;

  const abriuEntregaAoCriarRef = useRef(false);

  useEffect(() => {
    if (abriuEntregaAoCriarRef.current) return;
    if (!realizacaoPendente || realizacaoPendente.tipo !== 'entrega') return;
    // Handled inside the hook (useSearchParams + setRealizarDialog)
  }, [realizacaoPendente]);

  if (isEdit && loadingContrato) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (isEdit && !contrato) {
    return (
      <div className="w-full">
        <StickyPageHeader title="Contrato não encontrado" icon={FileText} />
        <Card className="bg-card border-border">
          <CardContent className="py-12 text-center text-muted-foreground">
            <p>Este contrato não existe ou já foi removido.</p>
            <Button
              variant="outline"
              className="mt-4 gap-2"
              onClick={() => navigate('/renting/contratos')}
            >
              <ArrowLeft className="h-4 w-4" />
              Voltar à lista
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="w-full">
      <StickyPageHeader
        title={
          isEdit ? (
            <span className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7 -ml-1"
                disabled={!vizinhos?.anterior}
                title={
                  vizinhos?.anterior
                    ? `Contrato anterior — #${vizinhos.anterior.codigo}`
                    : undefined
                }
                onClick={() =>
                  vizinhos?.anterior && navigate(`/renting/contratos/${vizinhos.anterior.id}`)
                }
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              {`Contrato #${contrato?.codigo}`}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                disabled={!vizinhos?.seguinte}
                title={
                  vizinhos?.seguinte
                    ? `Contrato seguinte — #${vizinhos.seguinte.codigo}`
                    : undefined
                }
                onClick={() =>
                  vizinhos?.seguinte && navigate(`/renting/contratos/${vizinhos.seguinte.id}`)
                }
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </span>
          ) : (
            'Novo Contrato'
          )
        }
        description={isEdit ? 'Editar dados do contrato existente' : 'Novo contrato de renting'}
        icon={FileText}
      >
        <Button type="button" variant="outline" onClick={goBack} className="gap-2">
          <ArrowLeft className="h-4 w-4" />
          Voltar
        </Button>
        {isEdit && contrato && (
          <ContratoEstadoActions
            contrato={contrato}
            motoristaId={
              condutoresDb?.find((c) => c.is_principal && c.motorista_id)?.motorista_id ?? null
            }
          />
        )}
        {isEdit && contrato && (
          <Button
            type="button"
            variant="outline"
            onClick={() => setDocsDialogOpen(true)}
            className="gap-2"
            title="Gerar documentos (contrato, prestação, declarações...)"
          >
            <Printer className="h-4 w-4" />
            Documentos
          </Button>
        )}
        {/* Cancelar ≠ eliminar. Os dois estão disponíveis em qualquer altura;
            o que muda é o significado e quem pode. Cancelar é um facto de
            negócio e o contrato fica visível; eliminar é para enganos, esconde
            a linha do histórico, e por isso é só de admin. */}
        {isEdit && contrato && podeCancelar && (
          <Button
            type="button"
            variant="outline"
            onClick={handleCancelar}
            className="gap-2"
            title="O contrato passa a Cancelado e a viatura volta a ficar disponível. Continua visível no histórico."
          >
            <XCircle className="h-4 w-4" />
            Cancelar contrato
          </Button>
        )}
        {isEdit && contrato && isAdmin && (
          <Button
            type="button"
            variant="outline"
            onClick={handleDelete}
            disabled={false}
            className="gap-2"
            title="Remove o contrato do histórico. Só para enganos — um cancelamento usa Cancelar contrato."
          >
            <Trash2 className="h-4 w-4" />
            Eliminar
          </Button>
        )}
        <Button
          type="button"
          onClick={handleSubmit}
          disabled={isPending || contrato?.substituido_em != null || condutoresRascunho.length > 0}
          className="gap-2"
        >
          {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          {isEdit ? 'Guardar' : 'Abrir Contrato'}
        </Button>
      </StickyPageHeader>

      {condutoresRascunho.length > 0 && (
        <Alert className="mb-3 border-warning/40 bg-warning/10">
          <AlertTriangle className="h-4 w-4 text-warning" />
          <AlertDescription className="text-warning/90">
            <strong>Contrato bloqueado.</strong> O seguinte condutor tem perfil incompleto (sem NIF
            / carta de condução):{' '}
            {condutoresRascunho
              .map((c) => motoristas.find((m) => m.id === c.motorista_id)?.nome ?? c.motorista_id)
              .join(', ')}
            . Abre a ficha do motorista, preenche todos os dados obrigatórios e guarda — o contrato
            ficará disponível de seguida.
          </AlertDescription>
        </Alert>
      )}

      {isEdit && contrato?.substituido_em && (
        <div className="mb-3 flex items-start gap-2 p-3 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <p className="text-sm">
            Esta versão foi <strong>substituída</strong>. É apenas leitura — para alterações, abre a
            versão actual a partir do histórico.
          </p>
        </div>
      )}

      {isEdit && contrato?.dua_original_com_motorista && !contrato?.dua_devolvida_em && (
        <div className="mb-3 flex items-start gap-2 p-3 rounded-md border border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          <p className="text-sm">
            Este motorista saiu com a <strong>DUA original</strong> da viatura. Tem de ser{' '}
            <strong>devolvida quando o contrato for fechado</strong>.
            {contrato?.dua_observacoes ? ` (${contrato.dua_observacoes})` : ''}
          </p>
        </div>
      )}

      {contrato && <AnyRentDadosSaidaAlert contrato={contrato} />}
      {contrato && <FolhaDanosPendenteAlert contrato={contrato} />}

      {realizacaoPendente && (
        <div className="mb-3 flex flex-col gap-2 rounded-md border border-primary/40 bg-primary/5 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2 text-sm">
            <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <p>
              <strong>
                {realizacaoPendente.tipo === 'entrega' ? 'Entrega' : 'Recolha'} pendente
              </strong>{' '}
              — regista a {realizacaoPendente.tipo === 'entrega' ? 'entrega' : 'recolha'} da viatura
              (fotos, km e confirmação) quando estiver pronta.
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() =>
                setRealizarDialog({
                  eventoId: realizacaoPendente.id,
                  tipo: realizacaoPendente.tipo,
                })
              }
              className="gap-2"
            >
              <FileText className="h-4 w-4" />
              Realizar {realizacaoPendente.tipo === 'entrega' ? 'entrega' : 'recolha'}
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-4">
        <Card className="bg-card border-border">
          <CardContent className="p-4 sm:p-6">
            <Form {...form}>
              <form onSubmit={handleSubmit} className="space-y-4">
                <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
                  <TabsList className="w-full justify-start overflow-x-auto">
                    <TabsTrigger value="geral">Geral</TabsTrigger>
                    {isEdit && contrato && <TabsTrigger value="coberturas">Coberturas</TabsTrigger>}
                    {/* Extras aparece TAMBEM ao criar: o contrato nasce com os
                        extras da reserva ja pre-preenchidos (ver useContratoForm)
                        e sem esta aba eles ficavam invisiveis ate gravar — quem
                        pusesse Via Verde na reserva nao tinha onde o confirmar
                        nem onde o tirar. Sao gravados logo a seguir a criacao,
                        pelo syncRelacoes, portanto nao ha nada a esperar. */}
                    <TabsTrigger value="extras">Extras</TabsTrigger>
                    {isEdit && contrato && <TabsTrigger value="taxas">Taxas</TabsTrigger>}
                    {isEdit && contrato && <TabsTrigger value="faturar">Faturar</TabsTrigger>}
                    <TabsTrigger value="danos">Danos</TabsTrigger>
                    {isEdit && contrato && <TabsTrigger value="historico">Histórico</TabsTrigger>}
                    <TabsTrigger value="anexos">Anexos</TabsTrigger>
                  </TabsList>

                  <TabsContent value="geral" className="mt-4">
                    {isEdit && contrato && (
                      <DadosViaturaFechoCard
                        contrato={contrato}
                        tipoCombustivel={
                          viaturasParaSelecao.find((v) => v.id === contrato.viatura_id)?.combustivel
                        }
                      />
                    )}
                    <ContratoTabGeral
                      form={form}
                      clientes={clientes}
                      motoristas={motoristas}
                      viaturas={viaturasParaSelecao}
                      grupos={grupos}
                      grupoIdAtual={grupoIdAtual}
                      estacoes={estacoes}
                      viaturaLocked={viaturaLocked}
                      reservaCodigo={reservaAssociada?.codigo ?? null}
                      onViaturaChange={aplicarDadosViatura}
                      contratoId={contrato?.id ?? null}
                      onCriarNovoCliente={() => setClienteDialogOpen(true)}
                      onCriarNovoMotorista={() => setMotoristaDialogOpen(true)}
                      travado={precoTravado}
                      tarifaGravada={contrato?.tarifa_id ?? null}
                      proximaRenovacaoEm={proximaRenovacaoNoFormulario(contrato, dataInicio)}
                      precoSemanaAcordado={contrato?.preco_semana_acordado ?? null}
                      precoSemanalGravado={precoTravado ? semanalEstado : undefined}
                      precoTarifaTvde={precoTravado ? undefined : precoSemanaTarifaTvde}
                    />
                  </TabsContent>

                  {isEdit && contrato && (
                    <TabsContent value="coberturas" className="mt-4">
                      <ContratoTabCoberturas form={form} coberturas={coberturas} />
                    </TabsContent>
                  )}

                  <TabsContent value="extras" className="mt-4">
                    <ContratoTabExtras form={form} extras={extrasCatalogo} />
                  </TabsContent>

                  {isEdit && contrato && (
                    <TabsContent value="taxas" className="mt-4">
                      <ContratoTabTaxas form={form} taxas={taxasCatalogo} />
                    </TabsContent>
                  )}

                  {isEdit && contrato && (
                    <TabsContent value="faturar" className="mt-4">
                      <ContratoTabFaturar contrato={contrato} />
                    </TabsContent>
                  )}

                  <TabsContent value="danos" className="mt-4">
                    <ContratoTabDanos contratoId={contrato?.id ?? null} />
                  </TabsContent>

                  {isEdit && contrato && (
                    <TabsContent value="historico" className="mt-4">
                      <ContratoTabHistorico
                        contratoId={contrato.id}
                        onAbrirVersao={(versaoId) => navigate(`/renting/contratos/${versaoId}`)}
                      />
                    </TabsContent>
                  )}

                  <TabsContent value="anexos" className="mt-4">
                    <ContratoTabAnexos contratoId={contrato?.id ?? null} />
                  </TabsContent>
                </Tabs>

                {temConflito && (
                  <div className="flex items-start gap-2 p-3 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                    <p className="text-sm">
                      Conflito de disponibilidade — esta viatura já tem contrato ou reserva activa
                      sobreposta a este período. Guardar irá falhar.
                    </p>
                  </div>
                )}
              </form>
            </Form>
          </CardContent>
        </Card>

        <aside className="sticky top-4 space-y-4 self-start">
          <ResumoContrato
            dataInicio={dataInicio}
            dataFim={dataFim}
            tarifaDiaria={tarifaDiaria}
            valorTotalManual={valorTotalManual}
            baseAluguerTarifa={baseAluguerTarifa}
            precoSemanalTvde={precoTravado ? precoSemanalTvde : undefined}
            precoSemanalTvdeCarregando={precoTravado && semanalEstado.carregando}
            precoSemanalTvdeErro={precoTravado && semanalEstado.erro}
            descontoPercentagem={descontoPercentagem}
            taxaIva={taxaIva}
            regime={regime}
            coberturasPrecoDia={coberturasPrecoDia}
            extras={extrasForm}
            taxas={taxasForm}
            isFacturado={contrato?.estado_financeiro === 'facturado'}
            totalSnapshot={contrato?.total_final}
            subtotalSnapshot={contrato?.total_subtotal}
            ivaSnapshot={contrato?.total_iva}
            editavel={!precoTravado}
            valorAcordadoTvde={{
              precoTarifa: precoSemanaTarifaTvde,
              pretendido: precoSemanaPretendido,
              motivo: motivoPrecoSemana,
              onPretendidoChange: (valor) =>
                form.setValue('preco_semana_pretendido', valor, { shouldDirty: true }),
              onMotivoChange: (motivo) =>
                form.setValue('motivo_preco_semana', motivo, { shouldDirty: true }),
            }}
            acaoValor={
              isEdit && contrato && regime === 'tvde' ? (
                <PedidoPrecoSemanal
                  contratoId={contrato.id}
                  valorAtual={precoSemanalTvde?.valor ?? null}
                  carregando={semanalEstado.carregando}
                />
              ) : null
            }
            onValorTotalManualChange={(valor) =>
              // Nota sobre shouldDirty: o que se escreve aqui sobrevive aos
              // `form.reset` dos efeitos de hidratação das relações (condutores,
              // coberturas, extras e taxas, em useContratoForm) porque esses
              // fazem reset com { ...form.getValues(), <relação>: fresca } e o
              // spread já transporta valor_total_manual. shouldDirty fica só por
              // consistência com `aplicarDadosViatura`, o outro sítio que
              // escreve neste campo.
              form.setValue('valor_total_manual', valor, {
                shouldDirty: true,
                shouldValidate: true,
              })
            }
          />
          {isEdit && contrato && <HistoricoEdicoesContrato contratoId={contrato.id} />}
        </aside>
      </div>

      <AlertDialog open={confirmCancelOpen} onOpenChange={setConfirmCancelOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancelar contrato?</AlertDialogTitle>
            <AlertDialogDescription>
              O contrato passa a &quot;Cancelado&quot;, a reserva é cancelada e a viatura volta a
              ficar disponível. O contrato continua visível no histórico — só deixa de ocupar o
              carro. As entregas e recolhas já confirmadas mantêm-se; só se apagam as que estavam
              por realizar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Voltar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmCancelar}>Cancelar contrato</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ContratoDeleteConfirm
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        contrato={contrato ?? null}
        isPending={false}
        onConfirm={confirmDelete}
      />

      <ClienteDialog
        open={clienteDialogOpen}
        onOpenChange={setClienteDialogOpen}
        cliente={null}
        defaultTipoCliente="condutor"
        onCreated={handleClienteCriado}
      />

      <MotoristaDialog
        open={motoristaDialogOpen}
        onOpenChange={setMotoristaDialogOpen}
        motorista={null}
        onMotoristaCreated={(m) => handleMotoristaCriado(m.id)}
      />

      {/* Troca/upgrade/downgrade: alteração material detectada no submit
          (ver detectarAlteracoesMateriais) abre o mesmo popup de fecho
          normal, em modo troca — fecha o contrato actual a sério e só
          depois cria a nova versão com os valores novos (confirmarNovaVersao,
          chamado via onFechado). */}
      {contrato && (
        <FecharContratoDialog
          open={novaVersaoCtx !== null}
          onOpenChange={(o) => {
            if (!o) setNovaVersaoCtx(null);
          }}
          contratoId={contrato.id}
          contratoCodigo={contrato.codigo}
          motoristaId={motoristaIdPrincipal}
          matricula={contrato.matricula}
          viaturaId={contrato.viatura_id}
          duaOriginalComMotorista={
            contrato.dua_original_com_motorista && !contrato.dua_devolvida_em
          }
          alteracoesTroca={novaVersaoCtx?.alteracoes ?? []}
          onFechado={confirmarNovaVersao}
        />
      )}

      <RealizarEntregaDialog
        open={!!realizarDialog}
        onOpenChange={(o) => {
          if (!o) setRealizarDialog(null);
        }}
        eventoId={realizarDialog?.eventoId ?? null}
        tipo={realizarDialog?.tipo ?? 'entrega'}
        resumo={contrato ? `Contrato #${contrato.codigo} · ${contrato.matricula ?? ''}` : undefined}
      />

      {isEdit && contrato && (
        <ContratoDocumentosDialog
          open={docsDialogOpen}
          onOpenChange={setDocsDialogOpen}
          contrato={contrato}
          condutores={condutoresDb ?? []}
          clientes={clientes}
          motoristas={motoristas}
          viatura={viaturas.find((v) => v.id === contrato.viatura_id) ?? null}
          empresas={empresas}
        />
      )}
    </div>
  );
};

export default ContratoForm;
