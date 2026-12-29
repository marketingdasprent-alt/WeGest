import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  abrirDocumentoPdf,
  baixarDocumentoPdf,
  fetchDocumentoPdf,
  guardarDocumentoPdf,
} from '@/lib/faturacao';
import type { InvoiceMetadata } from '@/types/faturacao';

const avisarErro = (e: unknown) =>
  toast.error(`Erro ao obter PDF: ${e instanceof Error && e.message ? e.message : 'indisponível'}`);

/** PDF de um documento já emitido, pronto a mostrar dentro da página. */
export function useDocumentoPdf(invoice: InvoiceMetadata | null, ativo: boolean) {
  const query = useQuery({
    // Uma Nota de Débito partilha o id da NC que anulou: o tipo distingue as duas.
    queryKey: ['documento-pdf', invoice?.id ?? null, invoice?.tipo ?? null, invoice?.status],
    queryFn: async () => {
      if (!invoice) throw new Error('Sem documento fiscal');
      return fetchDocumentoPdf(invoice);
    },
    enabled: ativo && !!invoice,
    staleTime: Infinity,
    retry: 1,
  });
  const base64 = query.data ?? null;
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!base64) {
      setUrl(null);
      return;
    }
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const novo = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    setUrl(novo);
    return () => URL.revokeObjectURL(novo);
  }, [base64]);

  return { url, base64, isLoading: query.isLoading, error: query.error, refetch: query.refetch };
}

/** Ver e descarregar um documento, com o estado de espera e o aviso de erro. */
export function useAcoesPdf() {
  const [ocupado, setOcupado] = useState<'ver' | 'descarregar' | null>(null);

  async function executar(acao: 'ver' | 'descarregar', trabalho: () => Promise<void>) {
    setOcupado(acao);
    try {
      await trabalho();
    } catch (e: unknown) {
      avisarErro(e);
    } finally {
      setOcupado(null);
    }
  }

  return {
    ocupado,
    ver: (invoice: InvoiceMetadata) => {
      // Abrir a janela JÁ, no gesto do clique (window.open após await é bloqueado).
      const janela = window.open('', '_blank');
      return executar('ver', () => abrirDocumentoPdf(invoice, janela));
    },
    /** Com o PDF já em memória não volta a pedi-lo ao programa de faturação. */
    descarregar: (invoice: InvoiceMetadata, base64?: string | null) =>
      executar('descarregar', async () => {
        if (base64) guardarDocumentoPdf(invoice, base64);
        else await baixarDocumentoPdf(invoice);
      }),
  };
}
