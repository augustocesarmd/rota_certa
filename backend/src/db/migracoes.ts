import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { logger } from '../logger.js';
import { emTransacao, type Banco } from './conexao.js';

// A pasta fica fora de `src`, então o caminho funciona tanto no código-fonte quanto no build.
const PASTA_MIGRACOES = fileURLToPath(new URL('../../migracoes/', import.meta.url));

/**
 * Aplica, em ordem, os arquivos .sql da pasta de migrações que ainda não foram aplicados.
 * Cada arquivo roda numa transação e fica registrado na tabela `migracoes`.
 */
export async function aplicarMigracoes(banco: Banco, pasta = PASTA_MIGRACOES): Promise<void> {
  await banco.query(`
    CREATE TABLE IF NOT EXISTS migracoes (
      nome        text PRIMARY KEY,
      aplicada_em timestamptz NOT NULL DEFAULT now()
    )`);

  const { rows } = await banco.query<{ nome: string }>('SELECT nome FROM migracoes');
  const aplicadas = new Set(rows.map((linha) => linha.nome));
  const arquivos = (await readdir(pasta)).filter((nome) => nome.endsWith('.sql')).sort();

  for (const arquivo of arquivos) {
    if (aplicadas.has(arquivo)) continue;
    const sql = await readFile(join(pasta, arquivo), 'utf8');
    await emTransacao(banco, async (cliente) => {
      await cliente.query(sql);
      await cliente.query('INSERT INTO migracoes (nome) VALUES ($1)', [arquivo]);
    });
    logger.info({ arquivo }, 'Migração aplicada: tabela criada ou atualizada');
  }
}
