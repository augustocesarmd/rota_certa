import { criarBanco } from '../db/conexao.js';
import { logger } from '../logger.js';
import { criarServidor } from './servidor.js';

// Ponto de entrada da API.
const PORTA = Number(process.env.PORTA ?? 3000);
// Pasta da tela compilada; no Docker vem da variável PASTA_DA_TELA.
const PASTA_DA_TELA = process.env.PASTA_DA_TELA;

async function iniciarApi(): Promise<void> {
  const banco = criarBanco();
  const app = await criarServidor(banco, PASTA_DA_TELA ? { pastaDaTela: PASTA_DA_TELA } : {});

  for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(sinal, () => {
      logger.info('Desligando a API...');
      void app.close().then(() => banco.end());
    });
  }

  await app.listen({ host: '0.0.0.0', port: PORTA });
  logger.info({ porta: PORTA }, 'API e tela no ar: só leem o banco, nunca falam com o portal');
}

iniciarApi().catch((erro: unknown) => {
  logger.fatal({ err: erro }, 'A API não conseguiu iniciar');
  process.exitCode = 1;
});
