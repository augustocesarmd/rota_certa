-- Pedido de prioridade para o histórico de uma entrega: a API grava aqui quando alguém abre o
-- detalhe de uma entrega ainda sem histórico, e o coletor busca essas primeiro.
-- A API continua sem falar com o portal: ela só deixa o pedido no banco.
ALTER TABLE entregas ADD COLUMN historico_pedido_em timestamptz;
