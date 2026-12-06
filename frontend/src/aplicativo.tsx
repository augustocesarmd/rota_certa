import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Route, Routes } from 'react-router';
import { PaginaEntregas } from './paginas/PaginaEntregas';

const clienteDeConsultas = new QueryClient({
  defaultOptions: { queries: { retry: 2, refetchOnWindowFocus: true } },
});

/** "/" e "/entregas/:codigo" são a mesma tela: o código na URL só abre o painel de detalhe. */
export function Aplicativo() {
  return (
    <QueryClientProvider client={clienteDeConsultas}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<PaginaEntregas />} />
          <Route path="/entregas/:codigo" element={<PaginaEntregas />} />
          <Route path="*" element={<PaginaEntregas />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
