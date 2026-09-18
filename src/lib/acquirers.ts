/**
 * Adquirentes com leitor de EDI, extraidas de
 * API_GATEWAY/app/Models/Adquirentes/LeitorEDI/LeitorEDI_Start.js.
 *
 * `referencia` reproduz o valor gravado em `arquivos.referencia`. Onde o
 * gateway usa curinga de LIKE (EDI_PAGSEGURO_%), aqui guardamos apenas o
 * prefixo, porque a resolucao e feita por prefixo em `resolveAcquirer`.
 */
export type Acquirer = {
  /** Codigo em `acquirers.acquirer_id`. Alguns sao sufixados no gateway. */
  codigo: string;
  nome: string;
  /** Prefixo de `arquivos.referencia`. */
  referencia: string;
  /** Prefixo de `arquivos.diretorio`. */
  diretorio: string;
};

export const ACQUIRERS: Acquirer[] = [
  { codigo: "5", nome: "Rede", referencia: "EDI_REDE", diretorio: "adquirentes/edi/rede" },
  { codigo: "9", nome: "GetNet", referencia: "EDI_GETNET", diretorio: "adquirentes/edi/getnet" },
  { codigo: "17", nome: "Adiq", referencia: "EDI_ADIQ", diretorio: "adquirentes/edi/adiq" },
  { codigo: "18", nome: "PagSeguro", referencia: "EDI_PAGSEGURO", diretorio: "adquirentes/edi/pagseguro" },
  { codigo: "18_pagbank", nome: "PagBank", referencia: "EDI_PAGBANK", diretorio: "adquirentes/edi/pagbank" },
  { codigo: "19", nome: "Global Payments", referencia: "EDI_GLOBAL", diretorio: "adquirentes/edi/global" },
  { codigo: "20", nome: "Cielo", referencia: "EDI_CIELO", diretorio: "adquirentes/edi/cielo" },
  { codigo: "21", nome: "Bin", referencia: "EDI_BIN", diretorio: "adquirentes/edi/bin" },
  { codigo: "22", nome: "Safra", referencia: "EDI_SAFRA", diretorio: "adquirentes/edi/safra" },
  { codigo: "25", nome: "Worldpay", referencia: "EDI_WORLDPAY", diretorio: "adquirentes/edi/worldpay" },
  { codigo: "26", nome: "Adyen", referencia: "EDI_ADYEN", diretorio: "adquirentes/edi/adyen" },
  { codigo: "27", nome: "Pinbank", referencia: "EDI_PINBANK", diretorio: "adquirentes/edi/pinbank" },
];

/**
 * EDI_WORLDPAY_FIX_IC compartilha o prefixo de EDI_WORLDPAY, entao a busca
 * precisa ser pelo prefixo mais longo que casa, nao pelo primeiro.
 */
const POR_TAMANHO = [...ACQUIRERS].sort((a, b) => b.referencia.length - a.referencia.length);

export function resolveAcquirer(referencia: string): Acquirer | undefined {
  return POR_TAMANHO.find((a) => referencia.startsWith(a.referencia));
}

export function resolveAcquirerByCodigo(codigo: string | number): Acquirer | undefined {
  const chave = String(codigo);
  return ACQUIRERS.find((a) => a.codigo === chave);
}
