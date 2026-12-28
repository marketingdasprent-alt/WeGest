import { useRef, useState } from 'react';
import { Download, Eye, Loader2, Mail, Printer } from 'lucide-react';
import { EnviarDocumentoEmailDialog } from '@/components/faturacao/EnviarDocumentoEmailDialog';
import { Button } from '@/components/ui/button';
import { useContactosDocumento } from '@/hooks/useContactosDocumento';
import { useAcoesPdf, useDocumentoPdf } from '@/hooks/useDocumentoPdf';
import type { DocumentoFiscal } from './documentosFiscais';

interface VistaPdfProps {
  titulo: string;
  documento: DocumentoFiscal | null;
  clienteId: string | null;
  contextoLabel: string;
  /** Em ecrãs pequenos o PDF abre à parte: dentro do painel não se lia. */
  compacta: boolean;
  /** Há outro diálogo a caminho: o email aberto agora perdia-se quando ele chegasse. */
  emailBloqueado: boolean;
}

/** O documento fiscal em si: ver, enviar, imprimir e descarregar. */
export function VistaPdf({
  titulo,
  documento,
  clienteId,
  contextoLabel,
  compacta,
  emailBloqueado,
}: VistaPdfProps) {
  const pdf = useDocumentoPdf(documento, !compacta);
  const { ocupado, ver, descarregar } = useAcoesPdf();
  const { data: entidades = [] } = useContactosDocumento({ clienteId });
  const [emailAberto, setEmailAberto] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  // Num tablet o PDF dentro da página costuma mostrar só a primeira folha: abre-se também à parte.
  const tactil = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
  const inativo = !documento || ocupado !== null;
  const motivo = documento ? undefined : 'Sem documento fiscal';

  function imprimir() {
    const janela = iframeRef.current?.contentWindow;
    if (!documento) return;
    if (tactil || !janela || !pdf.url) {
      void ver(documento);
      return;
    }
    try {
      janela.focus();
      janela.print();
    } catch (e: unknown) {
      // Alguns leitores de PDF não deixam imprimir a partir da página: abre-se à parte.
      console.warn('Impressão no painel indisponível, a abrir o PDF à parte:', e);
      void ver(documento);
    }
  }

  return (
    <div className="flex min-w-0 flex-col lg:h-full lg:border-r">
      <div className="flex flex-wrap items-center gap-2 border-b py-3 pl-5 pr-12 lg:pr-5">
        <h2 className="mr-auto text-base font-semibold">{titulo}</h2>
        <div className="flex flex-wrap gap-2" title={motivo}>
          {(compacta || tactil) && (
            <Button
              variant="outline"
              size="sm"
              disabled={inativo}
              onClick={() => documento && void ver(documento)}
            >
              {ocupado === 'ver' ? <Loader2 className="animate-spin" /> : <Eye />} Ver PDF
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={!documento || emailBloqueado}
            onClick={() => setEmailAberto(true)}
          >
            <Mail /> Enviar
          </Button>
          {!compacta && (
            <Button
              variant="outline"
              size="sm"
              disabled={inativo || pdf.isLoading}
              onClick={imprimir}
            >
              <Printer /> Imprimir
            </Button>
          )}
          <Button
            size="sm"
            disabled={inativo}
            onClick={() => documento && void descarregar(documento, pdf.base64)}
          >
            {ocupado === 'descarregar' ? <Loader2 className="animate-spin" /> : <Download />}
            Descarregar PDF
          </Button>
        </div>
      </div>

      {!documento ? (
        <p className="p-5 text-sm text-muted-foreground lg:m-auto lg:max-w-sm lg:text-center">
          Sem documento fiscal. Esta operação ficou registada só na conta-corrente do cliente.
        </p>
      ) : compacta ? null : (
        <div className="min-h-0 flex-1 bg-muted/40 p-4">
          {pdf.url ? (
            <iframe
              ref={iframeRef}
              // Sem a coluna das miniaturas, a folha ocupa a largura toda.
              src={`${pdf.url}#navpanes=0&view=FitH`}
              title={`PDF: ${titulo}`}
              className="h-full w-full rounded-md border bg-background"
            />
          ) : pdf.error ? (
            <div
              role="alert"
              className="grid h-full place-content-center gap-3 text-center text-sm"
            >
              <p>Não foi possível obter o PDF: {pdf.error.message || 'indisponível'}</p>
              <Button
                variant="outline"
                size="sm"
                className="mx-auto"
                onClick={() => void pdf.refetch()}
              >
                Tentar de novo
              </Button>
            </div>
          ) : (
            <p
              role="status"
              className="grid h-full place-content-center justify-items-center gap-2 text-sm text-muted-foreground"
            >
              <Loader2 className="h-5 w-5 animate-spin" /> A obter o documento…
            </p>
          )}
        </div>
      )}

      <EnviarDocumentoEmailDialog
        open={emailAberto}
        onOpenChange={setEmailAberto}
        invoice={documento}
        contextoLabel={contextoLabel}
        entidades={entidades}
      />
    </div>
  );
}
