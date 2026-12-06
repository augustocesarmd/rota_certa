import Fastify, { LogController } from 'fastify';
import { z } from 'zod';
import type { Banco } from '../db/conexao.js';
import { consultarEntrega, consultarEntregas, resumirParaTela } from '../db/consultas-entregas.js';
import { logger } from '../logger.js';
import { registrarTela } from './tela.js';

// API de consulta: só lê o banco, nunca fala com o portal.
// Por isso continua respondendo mesmo com o portal fora do ar.

// Campo de formulário vazio ("status=") chega como texto vazio: vira "sem filtro".
const textoOpcional = z
  .string()
  .trim()
  .max(100)
  .optional()
  .transform((valor) => valor || undefined);

const esquemaFiltro = z.object({
  status: textoOpcional,
  busca: textoOpcional,
  pagina: z.coerce.number().int().min(1).default(1),
  por_pagina: z.coerce.number().int().min(1).max(100).default(20),
});

export interface OpcoesServidor {
  /** Pasta com a tela já compilada. Sem ela, a API responde só às rotas /api. */
  pastaDaTela?: string;
}

export async function criarServidor(banco: Banco, opcoes: OpcoesServidor = {}) {
  // A tela consulta a cada poucos segundos: logar cada requisição só poluiria o terminal.
  const app = Fastify({
    loggerInstance: logger,
    logController: new LogController({ disableRequestLogging: true }),
  });

  app.setErrorHandler((erro, requisicao, resposta) => {
    if (erro instanceof z.ZodError) {
      return resposta.status(400).send({
        erro: 'parametros_invalidos',
        campos: erro.issues.map((problema) => problema.path.join('.')),
      });
    }
    requisicao.log.error({ err: erro, url: requisicao.url }, 'Erro na API');
    return resposta.status(500).send({ erro: 'erro_interno' });
  });

  app.get('/api/entregas', async (requisicao) => {
    const filtro = esquemaFiltro.parse(requisicao.query);
    return consultarEntregas(banco, {
      status: filtro.status,
      busca: filtro.busca,
      pagina: filtro.pagina,
      porPagina: filtro.por_pagina,
    });
  });

  app.get('/api/entregas/:codigo', async (requisicao, resposta) => {
    const { codigo } = z.object({ codigo: z.string().min(1) }).parse(requisicao.params);
    const entrega = await consultarEntrega(banco, codigo);
    if (!entrega) return resposta.status(404).send({ erro: 'entrega_nao_encontrada' });
    return entrega;
  });

  app.get('/api/resumo', async () => resumirParaTela(banco));

  if (opcoes.pastaDaTela) {
    await registrarTela(app, opcoes.pastaDaTela);
  } else {
    app.setNotFoundHandler((_requisicao, resposta) =>
      resposta.status(404).send({ erro: 'rota_nao_encontrada' }),
    );
  }

  return app;
}
