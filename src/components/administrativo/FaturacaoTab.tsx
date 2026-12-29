import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Banknote, FileSpreadsheet, Printer, RefreshCw } from 'lucide-react';
import { ParcelamentoDialog } from '@/components/faturacao/ParcelamentoDialog';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FinanceiroSection } from '@/components/ui/financeiro-section';
import { StickyPageHeader } from '@/components/ui/StickyPageHeader';
import { useAcoesFaturacao } from '@/hooks/useAcoesFaturacao';
import { useClientesEmpresas } from '@/hooks/useClientesEmpresas';
import { useEstacoes } from '@/hooks/useEstacoes';
import { FATURACAO_QUERY_KEY, useFaturacaoDocumentos } from '@/hooks/useFaturacaoDocumentos';
import { TODAS, TODOS, useFiltrosFaturacao, WEEK_STARTS_ON } from '@/hooks/useFiltrosFaturacao';
import { useListaFaturacao } from '@/hooks/useListaFaturacao';
import { useSaidasFaturacao } from '@/hooks/useSaidasFaturacao';
import { cn } from '@/lib/utils';
import { getWeekShortcuts } from '@/utils/financeiro';
import { AnulamentosLista } from './faturacao/AnulamentosLista';
import type { LinhaFaturacao, Relacao } from './faturacao/documentosFiscais';
import { FaturacaoSeparadores } from './faturacao/FaturacaoSeparadores';
import { PainelDocumento, type SelecaoDocumento } from './faturacao/PainelDocumento';
import { FaturacaoAlertasSection } from './faturacao/sections/FaturacaoAlertasSection';
import { FaturacaoDialogsSection } from './faturacao/sections/FaturacaoDialogsSection';
import { FaturacaoListaSection } from './faturacao/sections/FaturacaoListaSection';
import { FaturacaoToolbarSection } from './faturacao/sections/FaturacaoToolbarSection';
import { FaturacaoTabela } from './FaturacaoTabela';

export type { PeriodoFaturacao } from '@/hooks/useFiltrosFaturacao';

const PAGE_SIZE = 50;
const LIST_CAP = 1000;

export function FaturacaoContent() {
  const queryClient = useQueryClient();
  const { data: estacoes = [] } = useEstacoes();
  const estacoesMap = useMemo(
    () => Object.fromEntries(estacoes.map((e) => [e.id, e.nome])),
    [estacoes]
  );
  const { empresas } = useClientesEmpresas();
  const emitente = useMemo(
    () =>
      empresas.length === 1
        ? { nomeCompleto: empresas[0].nomeCompleto, nif: empresas[0].nif, sede: empresas[0].sede }
        : null,
    [empresas]
  );

  const filtros = useFiltrosFaturacao();
  const { periodo, separador } = filtros;
  const { linhas, indice, capped, isLoading, isFetching, error, refetch } = useFaturacaoDocumentos(
    filtros.filtrosServidor,
    LIST_CAP,
    estacoesMap
  );
  const lista = useListaFaturacao(linhas, filtros, PAGE_SIZE);
  const saidas = useSaidasFaturacao(filtros, estacoesMap);

  // A seleção fica guardada ao fechar, para o painel não se esvaziar enquanto desliza.
  const [selecao, setSelecao] = useState<SelecaoDocumento | null>(null);
  const [painelAberto, setPainelAberto] = useState(false);
  const recarregar = () => void queryClient.invalidateQueries({ queryKey: FATURACAO_QUERY_KEY });
  const acoes = useAcoesFaturacao({
    onFechar: () => setPainelAberto(false),
    onAlterado: recarregar,
  });

  // Ao fechar o painel, ou o diálogo aberto a partir dele, o foco volta à linha de origem.
  const origemFoco = useRef<HTMLElement | null>(null);
  const devolverFoco = () => {
    if (origemFoco.current?.isConnected) origemFoco.current.focus();
  };
  const { dialogoAberto } = acoes;
  const tinhaDialogo = useRef(false);
  useEffect(() => {
    if (tinhaDialogo.current && !dialogoAberto && origemFoco.current?.isConnected)
      origemFoco.current.focus();
    tinhaDialogo.current = dialogoAberto;
  }, [dialogoAberto]);

  const selecionar = (s: SelecaoDocumento) => {
    if (!painelAberto && document.activeElement instanceof HTMLElement)
      origemFoco.current = document.activeElement;
    acoes.cancelarPreparacao();
    setSelecao(s);
    setPainelAberto(true);
  };
  const abrirLinha = (l: LinhaFaturacao) => selecionar({ linhaId: l.id, documento: null });
  const abrirRelacao = (r: Relacao, origem: LinhaFaturacao) =>
    selecionar(
      r.linhaId
        ? { linhaId: r.linhaId, documento: null }
        : { linhaId: origem.id, documento: r.documento }
    );

  const emAnulamentos = separador === 'anulamentos';
  const semDados = !!error && linhas.length === 0;

  return (
    <div className="space-y-4">
      <StickyPageHeader title="Faturação" icon={Banknote}>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <Button variant="outline" onClick={saidas.exportar} disabled={saidas.ocupado}>
            <FileSpreadsheet className="mr-2 h-4 w-4" /> Exportar Excel
          </Button>
          <Button variant="outline" onClick={saidas.imprimir} disabled={saidas.ocupado}>
            <Printer className="mr-2 h-4 w-4" /> Imprimir
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={recarregar}
            title="Recarregar"
            aria-label="Recarregar"
          >
            <RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} />
          </Button>
        </div>
      </StickyPageHeader>

      <FaturacaoToolbarSection
        estacoes={estacoes}
        estacaoId={filtros.estacaoId}
        onEstacaoChange={filtros.setEstacaoId}
        metodo={filtros.metodo}
        onMetodoChange={filtros.setMetodo}
        pesquisa={filtros.pesquisa}
        onPesquisaChange={filtros.setPesquisa}
        docTipo={filtros.docTipo}
        docTipoOptions={lista.opcoesDocumento}
        onDocTipoChange={filtros.setDocTipo}
        utilizador={filtros.utilizador}
        utilizadores={lista.utilizadores}
        onUtilizadorChange={filtros.setUtilizador}
        periodo={periodo.periodo}
        onPeriodoChange={periodo.setPeriodo}
        weekStart={periodo.weekStart}
        weekEnd={periodo.weekEnd}
        selectedWeek={periodo.selectedWeek}
        isCurrentWeek={periodo.noFim}
        onPreviousWeek={periodo.anterior}
        onNextWeek={periodo.seguinte}
        onWeekDayClick={(d) => d && periodo.irPara(d)}
        onWeekShortcut={periodo.irPara}
        getWeekLabel={periodo.etiqueta}
        weekShortcuts={getWeekShortcuts()}
        weekStartsOn={WEEK_STARTS_ON}
        hasFilters={filtros.hasFilters}
        onLimparFiltros={filtros.limparFiltros}
        totalCount={lista.filtradas.length}
        separadores={
          <FaturacaoSeparadores
            valor={separador}
            contagens={lista.contagens}
            onChange={filtros.setSeparador}
          />
        }
        TODAS={TODAS}
        TODOS={TODOS}
      />

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="flex flex-wrap items-center gap-3">
            Não foi possível carregar a faturação.
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Tentar de novo
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {!semDados && (
        <FaturacaoListaSection
          page={lista.page}
          totalPages={emAnulamentos ? 1 : lista.totalPages}
          pageWindow={lista.pageWindow}
          capped={capped}
          listCap={LIST_CAP}
          goToPage={filtros.setPage}
        >
          {emAnulamentos ? (
            <AnulamentosLista
              linhas={lista.filtradas}
              loading={isLoading}
              docTipo={filtros.docTipo}
              onAbrir={abrirLinha}
            />
          ) : (
            <FaturacaoTabela
              rows={lista.daPagina}
              loading={isLoading}
              sortField={filtros.sortField}
              sortDir={filtros.sortDir}
              onSort={filtros.ordenar}
              onAbrir={abrirLinha}
              onAbrirRelacao={abrirRelacao}
            />
          )}
        </FaturacaoListaSection>
      )}

      <PainelDocumento
        aberto={painelAberto}
        selecao={selecao}
        linhas={linhas}
        indice={indice}
        acoes={acoes}
        onSelecionar={selecionar}
        onFechar={() => {
          acoes.cancelarPreparacao();
          setPainelAberto(false);
        }}
        onDevolverFoco={() => !dialogoAberto && devolverFoco()}
      />

      <FaturacaoDialogsSection
        reciboOpen={acoes.reciboOpen}
        onReciboOpenChange={acoes.setReciboOpen}
        actionOrgId={acoes.orgId}
        reciboAlvo={acoes.reciboAlvo}
        onReciboEmitido={recarregar}
        ncAlvo={acoes.ncAlvo}
        onNcOpenChange={(o) => !o && acoes.fecharNc()}
        emitente={emitente}
        ncJaCreditado={acoes.ncJaCreditado}
        ncMotivo={acoes.ncMotivo}
        onNcEmitida={recarregar}
      />

      <ParcelamentoDialog
        open={!!acoes.parcelamentoAlvo}
        onOpenChange={(o) => !o && acoes.fecharParcelamento()}
        alvo={acoes.parcelamentoAlvo}
        onCriado={recarregar}
      />

      <FaturacaoAlertasSection
        anularRow={acoes.anularRow}
        anularMotivo={acoes.anularMotivo}
        anularBusy={acoes.anularBusy}
        onAnularMotivoChange={acoes.setAnularMotivo}
        onConfirmarAnular={acoes.confirmarAnular}
        onOpenChange={acoes.fecharAnular}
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
