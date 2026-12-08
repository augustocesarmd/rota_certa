import { logger } from '../logger.js';
import { criarBanco } from './conexao.js';
import { aplicarMigracoes } from './migracoes.js';

// Ponto de entrada do container `migracao`: prepara o banco antes do coletor e da API subirem.
async function prepararBanco(): Promise<void> {
  const banco = criarBanco();
  try {
    await aplicarMigracoes(banco);
    logger.info('Banco pronto: todas as tabelas estão criadas e atualizadas');
  } finally {
    await banco.end();
  }
}

prepararBanco().catch((erro: unknown) => {
  logger.error({ err: erro }, 'Falha ao preparar o banco');
  process.exitCode = 1;
});
