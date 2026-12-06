import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { logger } from '../logger.js';

/** O servidor da API, com o logger pino do projeto. */
type Aplicacao = FastifyInstance<Server, IncomingMessage, ServerResponse, typeof logger>;

// Serve a tela (arquivos gerados pelo Vite) pela própria API: um endereço só, sem container novo.

/** Arquivos em /assets têm o hash no nome: podem ficar no cache do navegador "para sempre". */
const CACHE_DOS_ARQUIVOS_COM_HASH = 'public, max-age=31536000, immutable';

export async function registrarTela(app: Aplicacao, pasta: string): Promise<void> {
  await app.register(fastifyStatic, {
    root: pasta,
    setHeaders: (resposta, caminho) => {
      if (caminho.includes('/assets/')) {
        resposta.header('Cache-Control', CACHE_DOS_ARQUIVOS_COM_HASH);
      }
    },
  });

  // Endereço que não é arquivo nem rota da API (ex.: /entregas/RC123) é rota da tela:
  // devolve o index.html e o navegador decide o que mostrar.
  app.setNotFoundHandler((requisicao, resposta) => {
    const ehPaginaDaTela = requisicao.method === 'GET' && !requisicao.url.startsWith('/api/');
    if (!ehPaginaDaTela) {
      return resposta.status(404).send({ erro: 'rota_nao_encontrada' });
    }
    // O index.html nunca fica em cache (max-age=0): uma versão nova da tela chega no próximo acesso.
    return resposta.sendFile('index.html');
  });
}
