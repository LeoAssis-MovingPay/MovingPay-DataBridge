/** Conteudo do levantamento da Fase 0 (canvas EDI — Inventario de Fontes). */

export const ADQUIRENTES_INVENTARIO: Array<{
  codigo: string;
  nome: string;
  referencia: string;
  diretorio: string;
}> = [
  { codigo: "5", nome: "Rede", referencia: "EDI_REDE", diretorio: "adquirentes/edi/rede" },
  { codigo: "9", nome: "GetNet", referencia: "EDI_GETNET", diretorio: "adquirentes/edi/getnet%" },
  { codigo: "17", nome: "Adiq", referencia: "EDI_ADIQ", diretorio: "adquirentes/edi/adiq" },
  { codigo: "18", nome: "PagSeguro", referencia: "EDI_PAGSEGURO_%", diretorio: "adquirentes/edi/pagseguro/%" },
  { codigo: "18_pagbank", nome: "PagBank", referencia: "EDI_PAGBANK_%", diretorio: "adquirentes/edi/pagbank/%" },
  { codigo: "19", nome: "Global Payments", referencia: "EDI_GLOBAL", diretorio: "adquirentes/edi/global" },
  { codigo: "20", nome: "Cielo", referencia: "EDI_CIELO", diretorio: "adquirentes/edi/cielo%" },
  { codigo: "21", nome: "Bin", referencia: "EDI_BIN", diretorio: "adquirentes/edi/bin/%" },
  { codigo: "22", nome: "Safra", referencia: "EDI_SAFRA", diretorio: "adquirentes/edi/safra/%" },
  { codigo: "25", nome: "Worldpay", referencia: "EDI_WORLDPAY", diretorio: "adquirentes/edi/worldpay%" },
  {
    codigo: "25_worldpay_fix_ic",
    nome: "Worldpay (correcao IC)",
    referencia: "EDI_WORLDPAY_FIX_IC",
    diretorio: "adquirentes/edi/worldpay%",
  },
  { codigo: "26", nome: "Adyen", referencia: "EDI_ADYEN", diretorio: "adquirentes/edi/adyen%" },
  { codigo: "27", nome: "Pinbank", referencia: "EDI_PINBANK", diretorio: "adquirentes/edi/pinbank%" },
];

export const COLUNAS_ARQUIVOS: Array<{ coluna: string; valores: string; uso: string }> = [
  { coluna: "customers_id", valores: "inteiro", uso: "Escopo multi-tenant: todo EDI pertence a um cliente" },
  { coluna: "referencia", valores: "EDI_REDE, EDI_ADIQ, ...", uso: "Identifica a adquirente do arquivo" },
  { coluna: "diretorio", valores: "adquirentes/edi/{nome}", uso: "Origem do arquivo, casado com LIKE" },
  { coluna: "arquivo", valores: "nome original", uso: "Nome entregue pela adquirente" },
  { coluna: "nome", valores: "nome normalizado", uso: "Usado na ordenacao da fila" },
  { coluna: "tipo", valores: "A, G ou R", uso: "Alternado, grupo e reprocesso; define a fila de destino" },
  { coluna: "situacao", valores: "texto livre", uso: "Estado textual do processamento" },
  { coluna: "processado", valores: "0, 1, 2, 3, 4", uso: "Estado numerico, fonte mais confiavel que situacao" },
  { coluna: "queue", valores: "0 ou 1", uso: "Indica se ja foi enfileirado no Bull" },
  { coluna: "percent", valores: "0 a 100", uso: "Progresso do parse" },
  { coluna: "conta", valores: "texto", uso: "Conta da adquirente, quando aplicavel" },
  { coluna: "data_movimento", valores: "data", uso: "Data de referencia do movimento no arquivo" },
  { coluna: "started_at / finished_at", valores: "timestamp", uso: "Base para medir duracao e detectar travamento" },
];

export const CICLO_VIDA: Array<{
  situacao: string;
  processado: string;
  queue: string;
  significado: string;
  tom: "ok" | "aviso" | "erro";
}> = [
  { situacao: "pendente", processado: "0", queue: "0", significado: "Arquivo registrado, ainda nao enfileirado", tom: "aviso" },
  { situacao: "na_fila", processado: "2 ou 3", queue: "1", significado: "Enfileirado no Bull, aguardando worker", tom: "aviso" },
  { situacao: "concluido", processado: "1", queue: "0", significado: "Parse finalizado, percent em 100", tom: "ok" },
  { situacao: "file_not_found", processado: "4", queue: "0", significado: "Registro existe mas o arquivo nao foi localizado", tom: "erro" },
  { situacao: "file_empty", processado: "4", queue: "0", significado: "Arquivo localizado porem sem conteudo", tom: "erro" },
];

export const AGENDA: Array<{ quando: string; job: string; oque: string }> = [
  { quando: "10:00 todo dia", job: "TaskVerificarEdi", oque: "Cruza vinculos SFTP ativos com arquivos de D-1 e alerta no Slack" },
  { quando: "A cada 5 minutos", job: "SYNC_ADQUIRENTES", oque: "Varre arquivos pendentes e enfileira ate 100 por vez" },
  { quando: "04:00 e 07:00", job: "Job_AgendaReprocessamento_EDI", oque: "Reprocessa a janela de D-10 ate D-2" },
  { quando: "14:00", job: "Job_AgendaReprocessamento_EDI", oque: "Reprocessa o dia corrente" },
  { quando: "15:00", job: "Job_Reprocessamento_EDI", oque: "Reprocessa a janela de D-25 ate D-16" },
  { quando: "20:00", job: "Job_Reprocessamento_EDI", oque: "Reprocessa a janela de D-15 ate D-2" },
];

export const SISTEMAS: Array<{ sistema: string; stack: string; papel: string; alerta?: boolean }> = [
  {
    sistema: "API_GATEWAY",
    stack: "AdonisJS + Bull + MySQL + MongoDB",
    papel: "Faz a leitura e o parse de todos os 13 EDIs. Mantem a tabela arquivos.",
  },
  {
    sistema: "ecs-image-api-backoffice",
    stack: "AdonisJS + Bull",
    papel: "Expoe consulta e disparo manual de sincronizacao para Adiq, Global e PagSeguro.",
  },
  {
    sistema: "svc-api-conciliador",
    stack: "NestJS + S3 + DynamoDB",
    papel: "Guarda arquivo no S3 e metadados no DynamoDB, apenas para Worldpay. Repositorio inacessivel.",
    alerta: true,
  },
];

export const FONTES: Array<{ fato: string; caminho: string }> = [
  { fato: "Catalogo esperado: vinculos SFTP + override de refs", caminho: "TaskVerificarEdi (API_TASK)" },
  { fato: "Janela D-1 03:00 ate D 02:59 e excecao de FDS", caminho: "TaskVerificarEdi.buscarRecebidosNoDia" },
  { fato: "Mapa de adquirentes, referencias e diretorios", caminho: "app/Models/Adquirentes/LeitorEDI/LeitorEDI_Start.js" },
  { fato: "Agenda, cron e janelas de reprocessamento", caminho: "app/Tasks/TASK_SYNC_ADQUIRENTES.js" },
  { fato: "Estados file_not_found e file_empty", caminho: "app/Jobs/JobResumoArquivosEDI.js" },
  { fato: "Estados na_fila e concluido", caminho: "app/Jobs/JobResumoValoresEDI.js" },
  { fato: "Conclusao do parse por arquivo", caminho: "app/Jobs/JobIntegraArquivoEDI.js" },
  { fato: "Endpoints de consulta e sincronizacao manual", caminho: "ecs-image-api-backoffice/start/routes.js" },
];
