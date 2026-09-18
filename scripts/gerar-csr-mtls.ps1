param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern("^\d{14}$")]
  [string]$Cnpj,

  [Parameter(Mandatory = $true)]
  [string]$RazaoSocial,

  [Parameter(Mandatory = $true)]
  [ValidateSet("prd", "hml")]
  [string]$Ambiente,

  [Parameter(Mandatory = $true)]
  [string]$SanDns
)

$ErrorActionPreference = "Stop"

$openssl = "C:\Program Files\OpenSSL-Win64\bin\openssl.exe"
if (-not (Test-Path $openssl)) {
  $openssl = "C:\Users\marcos.vinicius\AppData\Local\Programs\Git\usr\bin\openssl.exe"
}

$root = Split-Path $PSScriptRoot -Parent
$out = Join-Path $root "certs"
New-Item -ItemType Directory -Force -Path $out | Out-Null

$key = Join-Path $out "client.key"
$csr = Join-Path $out "client.csr"
$subj = "/CN=$Cnpj/O=$RazaoSocial/OU=mTLS,$Ambiente/L=Sao Paulo/ST=SP/C=BR"

if (Test-Path $key) {
  throw "certs/client.key ja existe. Nao sobrescrevo a chave privada."
}

& $openssl genrsa -out $key 2048
if ($LASTEXITCODE -ne 0) { throw "falha ao gerar a chave" }

& $openssl req -new -key $key -out $csr -subj $subj -addext "subjectAltName=DNS:$SanDns"
if ($LASTEXITCODE -ne 0) { throw "falha ao gerar o CSR" }

Write-Host "chave  $key  (nao envie)"
Write-Host "csr    $csr  (envie ao suporte)"
& $openssl req -noout -text -in $csr | Select-String -Pattern "Subject:|DNS:"
