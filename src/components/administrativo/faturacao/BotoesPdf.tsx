import { Download, Eye, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAcoesPdf } from '@/hooks/useDocumentoPdf';
import type { DocumentoFiscal } from './documentosFiscais';

interface BotoesPdfProps {
  documento: DocumentoFiscal | null;
  /** Nº do documento, para quem ouve a página em vez de a ver. */
  numero: string;
}

/** Ver e descarregar o PDF sem sair da lista. */
export function BotoesPdf({ documento, numero }: BotoesPdfProps) {
  const { ocupado, ver, descarregar } = useAcoesPdf();
  const inativo = !documento || ocupado !== null;
  const motivo = documento ? undefined : 'Sem documento fiscal';
  return (
    // Um botão inativo deixa passar o clique: sem isto, abria o painel da linha.
    <div
      role="presentation"
      className="flex items-center justify-end"
      title={motivo}
      onClick={(e) => e.stopPropagation()}
    >
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        disabled={inativo}
        aria-label={`Ver ${numero}`}
        title={motivo ?? 'Ver'}
        onClick={() => documento && void ver(documento)}
      >
        {ocupado === 'ver' ? <Loader2 className="animate-spin" /> : <Eye />}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        disabled={inativo}
        aria-label={`Descarregar ${numero}`}
        title={motivo ?? 'Descarregar'}
        onClick={() => documento && void descarregar(documento)}
      >
        {ocupado === 'descarregar' ? <Loader2 className="animate-spin" /> : <Download />}
      </Button>
    </div>
  );
}
