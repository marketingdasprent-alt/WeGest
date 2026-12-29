import { cn } from '@/lib/utils';
import { formatCurrency, formatDate } from '@/utils/formatters';
import { DocTipoBadge } from './DocTipoBadge';
import type { DocumentoRelacionado } from './documentosFiscais';

interface ListaRelacionadosProps {
  documentos: DocumentoRelacionado[];
  /** Chave do documento que está aberto. */
  atual: string;
  onAbrir: (d: DocumentoRelacionado) => void;
}

/** Fatura, notas e recibos ligados entre si, por ordem de data. */
export function ListaRelacionados({ documentos, atual, onAbrir }: ListaRelacionadosProps) {
  if (documentos.length < 2) return null;
  return (
    <section aria-labelledby="documentos-relacionados" className="space-y-2">
      <h3 id="documentos-relacionados" className="text-sm font-semibold">
        Documentos relacionados
      </h3>
      <ul className="divide-y overflow-hidden rounded-md border">
        {documentos.map((d) => (
          <li key={d.chave}>
            <button
              type="button"
              aria-current={d.chave === atual ? 'true' : undefined}
              onClick={() => onAbrir(d)}
              className={cn(
                'flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                d.chave === atual && 'bg-muted'
              )}
            >
              <span className="min-w-0 flex-1">
                <DocTipoBadge docTipo={d.docTipo} />
                <span className="mt-1 block text-xs text-muted-foreground">
                  {[d.numero !== '—' && d.numero, formatDate(d.data)].filter(Boolean).join(', ')}
                </span>
              </span>
              {d.valor != null && (
                <span
                  className={cn(
                    'font-semibold tabular-nums',
                    d.anulado && 'text-muted-foreground line-through'
                  )}
                >
                  {formatCurrency(d.valor)}
                </span>
              )}
              {d.anulado && <span className="sr-only">anulado</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
