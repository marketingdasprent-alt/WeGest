import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { insertMock, fromMock, rpcMock, carregarCliente, emitirMutate, toastMock } = vi.hoisted(
  () => {
    const insertMock = vi.fn();
    const fromMock = vi.fn(() => ({ insert: insertMock }));
    const toastMock = { error: vi.fn(), warning: vi.fn(), success: vi.fn() };
    return {
      insertMock,
      fromMock,
      rpcMock: vi.fn(),
      carregarCliente: vi.fn(),
      emitirMutate: vi.fn(),
      toastMock,
    };
  }
);

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: fromMock, rpc: rpcMock },
}));
vi.mock('sonner', () => ({ toast: toastMock }));
vi.mock('@/hooks/useOrgDefinicoes', () => ({ useOrgDefinicoes: () => ({ data: null }) }));
vi.mock('@/hooks/useFaturacao', () => ({
  useEmitirEEscreverFatura: () => ({ mutateAsync: emitirMutate }),
}));
vi.mock('@/hooks/useOpcoesFaturacao', () => ({
  useEscolhaFornecedor: () => ({ bloqueiaConfirmar: false, integracaoId: null }),
}));
vi.mock('@/components/faturacao/SeletorFornecedorFaturacao', () => ({
  SeletorFornecedorFaturacao: () => null,
}));
vi.mock('@/lib/faturacao', () => ({
  carregarClienteParaFatura: carregarCliente,
  baixarPdfEmSegundoPlano: vi.fn(),
}));

import { NovaFaturaDialog } from './NovaFaturaDialog';

describe('NovaFaturaDialog — leitura do cliente antes de gravar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('se a ficha do cliente não lê, não insere a cobrança nem emite', async () => {
    carregarCliente.mockRejectedValue(new Error('Ficha de cliente não encontrada'));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NovaFaturaDialog
          open
          onOpenChange={() => {}}
          alvo={{ tipo: 'contrato', id: 'ct-1', orgId: 'org-1', codigoLabel: 'Contrato #1' }}
          destinatario={{ id: 'cli-1', nome: 'Cliente Um' }}
          onCriada={() => {}}
        />
      </QueryClientProvider>
    );

    fireEvent.change(screen.getByPlaceholderText('0,00'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: /^Criar$/ }));

    await waitFor(() => expect(toastMock.error).toHaveBeenCalled());
    expect(toastMock.error.mock.calls[0][0]).toContain('Ficha de cliente não encontrada');
    expect(carregarCliente).toHaveBeenCalledWith('cli-1', 'Cliente Um');
    expect(fromMock).not.toHaveBeenCalled();
    expect(insertMock).not.toHaveBeenCalled();
    expect(emitirMutate).not.toHaveBeenCalled();
  });
});

describe('NovaFaturaDialog — inserir linha', () => {
  it('o botão fica depois da última linha e continua à vista ao inserir', async () => {
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      render(
        <QueryClientProvider client={new QueryClient()}>
          <NovaFaturaDialog
            open
            onOpenChange={() => {}}
            alvo={{ tipo: 'contrato', id: 'ct-1', orgId: 'org-1', codigoLabel: 'Contrato #1' }}
            destinatario={{ id: 'cli-1', nome: 'Cliente Um' }}
            onCriada={() => {}}
          />
        </QueryClientProvider>
      );

      const botao = screen.getByRole('button', { name: 'Inserir linha' });
      fireEvent.click(botao);

      const descricoes = screen.getAllByPlaceholderText('Descrição');
      expect(descricoes).toHaveLength(2);
      expect(
        descricoes[1].compareDocumentPosition(botao) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
      expect((scrollIntoView.mock.contexts[0] as HTMLElement).contains(botao)).toBe(true);
    } finally {
      if (original) Element.prototype.scrollIntoView = original;
      else Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });
});

describe('NovaFaturaDialog — aberta com linhas preenchidas', () => {
  const aindaPorFaturar = vi.fn();
  const preenchida = {
    assunto: 'Diferenças do fecho',
    taxaIva: 6,
    aindaPorFaturar,
    linhas: [
      { tipo: 'Extra', descricao: 'Km excedente no fecho', valor: 62.5, rotulo: 'km extra' },
      {
        tipo: 'Combustível',
        descricao: 'Combustível em falta no fecho',
        valor: 37.5,
        rotulo: 'combustível',
      },
    ],
  };
  const dialogo = (props: { open: boolean; preenchida: typeof preenchida | null }) => (
    <QueryClientProvider client={new QueryClient()}>
      <NovaFaturaDialog
        {...props}
        onOpenChange={() => {}}
        alvo={{ tipo: 'contrato', id: 'ct-1', orgId: 'org-1', codigoLabel: 'Contrato #1' }}
        destinatario={{ id: 'cli-1', nome: 'Cliente Um' }}
        onCriada={() => {}}
      />
    </QueryClientProvider>
  );
  const valores = () =>
    screen.getAllByPlaceholderText('0,00').map((i) => (i as HTMLInputElement).value);

  beforeEach(() => {
    vi.clearAllMocks();
    aindaPorFaturar.mockResolvedValue(true);
    carregarCliente.mockResolvedValue({ nome: 'Cliente Um' });
    emitirMutate.mockResolvedValue({ fullDocNumber: 'FT 1/1', invoice: null });
    insertMock.mockReturnValue({
      select: () => ({ single: () => Promise.resolve({ data: { id: 'cob-1' }, error: null }) }),
    });
  });

  it('não emite sozinha; ao criar, a cobrança leva o assunto e a soma das linhas', async () => {
    render(dialogo({ open: true, preenchida }));
    expect(valores()).toEqual(['62,50', '37,50']);
    expect(emitirMutate).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /^Criar$/ }));
    await waitFor(() => expect(emitirMutate).toHaveBeenCalledTimes(1));
    expect(insertMock.mock.calls[0][0]).toMatchObject({
      contrato_id: 'ct-1',
      valor_sem_iva: 100,
      taxa_iva: 6,
    });
    expect(insertMock.mock.calls[0][0].descricao).toContain(
      'Contrato #1 · Diferenças do fecho (km extra, combustível) ·'
    );
  });

  it('linha retirada não fica marcada como faturada', async () => {
    render(dialogo({ open: true, preenchida }));
    fireEvent.click(screen.getAllByTitle('Eliminar linha')[1]);
    fireEvent.click(screen.getByRole('button', { name: /^Criar$/ }));
    await waitFor(() => expect(insertMock).toHaveBeenCalledTimes(1));
    expect(insertMock.mock.calls[0][0].descricao).toContain('Diferenças do fecho (km extra) ·');
  });

  it('não herda as escolhas de uma "Nova fatura" cancelada', async () => {
    const { rerender } = render(dialogo({ open: true, preenchida: null }));
    fireEvent.click(screen.getByRole('button', { name: 'Factura-Recibo' }));
    rerender(dialogo({ open: false, preenchida: null }));
    rerender(dialogo({ open: true, preenchida }));
    fireEvent.click(screen.getByRole('button', { name: /^Criar$/ }));
    await waitFor(() => expect(insertMock).toHaveBeenCalledTimes(1));
    expect(insertMock.mock.calls[0][0].descricao).toMatch(/^Factura —/);
  });

  it('já faturado por outra pessoa: não grava nem emite', async () => {
    aindaPorFaturar.mockResolvedValue(false);
    render(dialogo({ open: true, preenchida }));
    fireEvent.click(screen.getByRole('button', { name: /^Criar$/ }));
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled());
    expect(aindaPorFaturar).toHaveBeenCalledWith(['km extra', 'combustível']);
    expect(insertMock).not.toHaveBeenCalled();
    expect(emitirMutate).not.toHaveBeenCalled();
  });

  it('fechada sem criar, a "Nova fatura" seguinte abre vazia', () => {
    const { rerender } = render(dialogo({ open: true, preenchida }));
    rerender(dialogo({ open: false, preenchida }));
    rerender(dialogo({ open: true, preenchida: null }));
    expect(valores()).toEqual(['']);
  });
});
