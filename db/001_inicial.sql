-- DataBridge · banco local (Postgres) · v1. Aplicado sozinho ao subir (tabela schema_migracoes).
-- Datas de origem (arquivos.created_at, transactions.start_date) ficam como `timestamp` SEM fuso,
-- exatamente como no réplica, para as janelas (00:00–23:59, 03:00–02:59) baterem com as consultas de lá.
-- Espelho enxuto do que o painel mostra, atualizado a cada 5 min a partir do réplica (Warpgate).
-- O réplica continua sendo a fonte da verdade; aqui só leitura rápida + histórico.

-- ============================================================
-- Controle da sincronização
-- ============================================================
CREATE TABLE sincronizacoes (
  id            bigserial PRIMARY KEY,
  fonte         text        NOT NULL,          -- 'cadastro' | 'arquivos' | 'vendas' | 'vendas_pendentes'
  iniciado_em   timestamptz NOT NULL DEFAULT now(),
  terminado_em  timestamptz,
  ok            boolean,
  janela_de     timestamp,                     -- intervalo relido nesta rodada (horário do réplica)
  janela_ate    timestamp,
  linhas        integer     NOT NULL DEFAULT 0, -- inseridas + atualizadas
  duracao_ms    integer,
  erro          text
);
CREATE INDEX sincronizacoes_fonte_idx ON sincronizacoes (fonte, iniciado_em DESC);

-- ============================================================
-- Cadastro (relido inteiro a cada 30 min; poucas centenas de linhas)
-- ============================================================

-- empresas + adquirentes_sftp (situacao = 1): quem o painel acompanha
CREATE TABLE subadquirentes (
  customer_id     integer PRIMARY KEY,         -- empresas.id / adquirentes_sftp.customers_id
  razao_social    text    NOT NULL,
  documento       text,                        -- empresas.cpf_cnpj
  ativo           boolean NOT NULL DEFAULT true,
  atualizado_em   timestamptz NOT NULL DEFAULT now()
);

-- adquirentes_sftp: quais EDI cada subadquirente deve receber
CREATE TABLE vinculos_sftp (
  customer_id        integer NOT NULL,
  codigo_adquirente  text    NOT NULL,
  ativo              boolean NOT NULL DEFAULT true,
  atualizado_em      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (customer_id, codigo_adquirente)
);

-- acquirer_list: nome das adquirentes (filtros de Vendas)
CREATE TABLE adquirentes (
  codigo  text PRIMARY KEY,
  nome    text NOT NULL
);

-- acquirers.horario_inicial_processamento_edi: horário esperado de cada EDI (atrasos)
CREATE TABLE horarios_edi (
  customer_id      integer NOT NULL,
  acquirer_id      text    NOT NULL,
  horario_inicial  time,
  PRIMARY KEY (customer_id, acquirer_id)
);

-- ============================================================
-- EDI (a cada 5 min: relê os últimos 3 dias, porque um arquivo muda de situação depois que chega)
-- ============================================================

-- clientes.arquivos (só referencia EDI_*)
CREATE TABLE arquivos (
  id               bigint      PRIMARY KEY,     -- arquivos.id no réplica
  customer_id      integer     NOT NULL,
  referencia       text        NOT NULL,        -- EDI_VENDAS_..., EDI_PAGBANK...
  tipo_edi         text,
  arquivo          text,
  nome             text,
  arquivo_retorno  text,
  situacao         text,                        -- texto original (concluido, file_not_found, ...)
  processado       smallint,                    -- 0 pendente · 1 concluído · 2/3 fila · 4 erro
  estado           text        NOT NULL,        -- já classificado: concluido | na_fila | pendente | erro | vazio
  percent          numeric(5,2),
  fila             text,                        -- arquivos.queue
  data_movimento   date,
  criado_em        timestamp   NOT NULL,        -- arquivos.created_at (sem fuso, como no réplica)
  iniciado_em      timestamp,                   -- arquivos.started_at
  excluido         boolean     NOT NULL DEFAULT false, -- deleted_at preenchido no réplica
  sincronizado_em  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX arquivos_criado_idx         ON arquivos (criado_em);
CREATE INDEX arquivos_cliente_criado_idx ON arquivos (customer_id, criado_em);
CREATE INDEX arquivos_erro_idx           ON arquivos (criado_em) WHERE estado = 'erro' AND NOT excluido;
CREATE INDEX arquivos_referencia_idx     ON arquivos (referencia text_pattern_ops);

-- Resumo por dia e subadquirente (recalculado pela sincronização para os dias que mudaram).
-- Alimenta a matriz de 14 dias, a série "últimos 7 dias" e o histórico longo.
CREATE TABLE arquivos_dia (
  dia          date    NOT NULL,
  customer_id  integer NOT NULL,
  concluidos   integer NOT NULL DEFAULT 0,
  erros        integer NOT NULL DEFAULT 0,
  na_fila      integer NOT NULL DEFAULT 0,
  pendentes    integer NOT NULL DEFAULT 0,
  vazios       integer NOT NULL DEFAULT 0,
  PRIMARY KEY (dia, customer_id)
);

-- ============================================================
-- Vendas (resumo; NUNCA copia a tabela transactions inteira)
-- ============================================================

-- transactions APPR, sem distribuidor, bandeiras BACEN, agrupado por dia × subadquirente × adquirente × bandeira.
-- A cada 5 min: hoje e ontem. De madrugada: os últimos 31 dias (conciliação chega atrasada).
CREATE TABLE vendas_dia (
  dia                       date    NOT NULL,
  customer_id               integer NOT NULL,
  acquirer_id               text    NOT NULL DEFAULT '',
  bandeira                  text    NOT NULL DEFAULT '',
  vendas                    integer NOT NULL,
  conciliadas               integer NOT NULL,
  valor_centavos            bigint  NOT NULL,   -- SUM(amount) × 100, arredondado
  valor_conciliado_centavos bigint  NOT NULL,
  atualizado_em             timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dia, customer_id, acquirer_id, bandeira)
);
CREATE INDEX vendas_dia_cliente_idx ON vendas_dia (customer_id, dia);

-- -- Fase 2 (ainda ao vivo no réplica: só roda quando um subadquirente é escolhido em Vendas)
-- -- Só as vendas ainda NÃO conciliadas dos últimos 31 dias (some quando concilia ou sai da janela).
-- CREATE TABLE vendas_pendentes (
--   transaction_id      bigint      PRIMARY KEY,  -- transactions.id
--   customer_id         integer     NOT NULL,
--   dia                 date        NOT NULL,
--   data_venda          timestamptz NOT NULL,     -- start_date
--   nsu                 text,
--   autorizacao         text,                     -- authorization_code
--   acquirer_id         text,
--   acquirer_nome       text,
--   bandeira            text,
--   valor_centavos      bigint      NOT NULL,
--   motivo              text,                     -- calculado igual à tela atual (EDI não recebido, falha…)
--   resolution_message  text,
--   visto_em            timestamptz NOT NULL DEFAULT now()
-- );
-- CREATE INDEX vendas_pendentes_cliente_idx ON vendas_pendentes (customer_id, dia DESC);


-- ============================================================
-- Fase 2 (opcional): alertas saem dos arquivos JSON em dados/ e vêm para cá
-- ============================================================
-- CREATE TABLE alertas_config (...);  -- hoje: dados/alertas-config.json
-- CREATE TABLE incidentes (...);      -- hoje: dados/alertas-estado.json (com histórico ilimitado aqui)
