import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { useIsMobile } from '@/hooks/use-mobile';
import { useOrgDefinicoes } from '@/hooks/useOrgDefinicoes';
import { faturacaoProviderLabel } from '@/lib/faturacaoProviders';
import { DOC_TIPO_LABEL } from '../faturacao';
import { AcoesDocumento, type AcoesSobreLinha } from './AcoesDocumento';
import {
  documentosRelacionados,
  documentoSolto,
  NOME_DOCUMENTO,
  type DocumentoFiscal,
  type IndiceDocumentos,
  type LinhaFaturacao,
} from './documentosFiscais';
import { FichaDocumento } from './FichaDocumento';
import { ListaRelacionados } from './ListaRelacionados';
import { VistaPdf } from './VistaPdf';

/** O que está aberto: uma linha da lista ou, a partir dela, um documento de outro período. */
export interface SelecaoDocumento {
  linhaId: string;
  documento: DocumentoFiscal | null;
}

interface PainelDocumentoProps {
  aberto: boolean;
  selecao: SelecaoDocumento | null;
  linhas: LinhaFaturacao[];
  indice: IndiceDocumentos;
  acoes: AcoesSobreLinha;
  onSelecionar: (s: SelecaoDocumento) => void;
  onFechar: () => void;
  /** O painel não tem botão próprio que o abra: quem o usa diz para onde volta o foco. */
  onDevolverFoco: () => void;
}

/** Painel lateral com o documento à esquerda e os dados dele à direita. */
export function PainelDocumento({
  aberto,
  selecao,
  linhas,
  indice,
  acoes,
  onSelecionar,
  onFechar,
  onDevolverFoco,
}: PainelDocumentoProps) {
  const compacta = useIsMobile();
  const { data: orgDef } = useOrgDefinicoes();
  const linha = selecao ? linhas.find((l) => l.id === selecao.linhaId) : undefined;
  const solto = selecao?.documento ? documentoSolto(selecao.documento) : null;
  const documento = solto ? solto.documento : (linha?.documento ?? null);
  const numero = solto?.numero ?? linha?.numeroDoc ?? '';
  const nome = documento ? NOME_DOCUMENTO[documento.tipo] : linha && DOC_TIPO_LABEL[linha.docTipo];
  const titulo = [nome, numero !== '—' && numero].filter(Boolean).join(' ') || 'Documento';

  return (
    <Sheet open={aberto && !!linha} onOpenChange={(o) => !o && onFechar()}>
      <SheetContent
        className="w-full overflow-y-auto p-0 sm:max-w-none lg:w-[min(1040px,92vw)] lg:overflow-hidden"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          onDevolverFoco();
        }}
      >
        <SheetTitle className="sr-only">{titulo}</SheetTitle>
        <SheetDescription className="sr-only">
          Documento fiscal, dados e documentos relacionados.
        </SheetDescription>
        {linha && (
          <div className="lg:grid lg:h-full lg:grid-cols-[minmax(0,1fr)_400px]">
            <VistaPdf
              key={solto?.chave ?? linha.id}
              titulo={titulo}
              documento={documento}
              clienteId={linha.entidadeId}
              contextoLabel={`Contrato ${linha.contratoLabel}`}
              compacta={compacta}
              emailBloqueado={acoes.aPreparar}
            />
            <div className="flex min-h-0 flex-col">
              <div className="flex-1 space-y-6 p-5 lg:overflow-y-auto">
                <FichaDocumento linha={linha} solto={solto} />
                <ListaRelacionados
                  documentos={documentosRelacionados(linha, linhas, indice)}
                  atual={solto?.chave ?? linha.id}
                  onAbrir={(d) =>
                    onSelecionar({
                      linhaId: d.linhaId ?? linha.id,
                      documento: d.linhaId ? null : d.documento,
                    })
                  }
                />
                <p className="text-xs text-muted-foreground">
                  Os movimentos de conta-corrente são um registo imutável. A faturação fiscal é
                  emitida no {faturacaoProviderLabel(orgDef?.faturacao_provider)}.
                </p>
              </div>
              {!solto && <AcoesDocumento linha={linha} acoes={acoes} />}
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
