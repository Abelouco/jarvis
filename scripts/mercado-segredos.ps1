# Guarda os segredos da Action "Mercado diário" no GitHub (investimentos, "O que fazer?").
# A chave de serviço do Supabase vai direto da CLI para o GitHub; a da brapi o dono cola sem aparecer na tela.
# Nenhuma das duas fica em arquivo ou no histórico do terminal.
$ErrorActionPreference = 'Stop'
$repo = 'Abelouco/jarvis'
$ref = 'pmqxeikcnuywvcxkeoep'
Write-Host ''
Write-Host 'J.A.R.V.I.S. - segredos do mercado diario' -ForegroundColor Cyan

# O gh fica em D:\Ferramentas\GitHubCLI (nada no C:); se estiver no PATH, usa o do PATH.
$gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
if (-not $gh -and (Test-Path 'D:\Ferramentas\GitHubCLI\gh.exe')) { $gh = 'D:\Ferramentas\GitHubCLI\gh.exe' }
if (-not $gh) {
  throw 'Falta o GitHub CLI (gh). Instale em D:\Ferramentas\GitHubCLI e rode: gh auth login'
}
# O gh escreve o status no stderr; no PowerShell 5.1 isso viraria erro com 'Stop'.
$ErrorActionPreference = 'Continue'
& $gh auth status *> $null
$logado = $LASTEXITCODE -eq 0
$ErrorActionPreference = 'Stop'
if (-not $logado) { throw "Entre no GitHub CLI primeiro: & '$gh' auth login" }

# 1. URL do projeto (não é segredo, mas a Action lê daqui).
"https://$ref.supabase.co" | & $gh secret set SUPABASE_URL -R $repo
Write-Host 'SUPABASE_URL guardada.'

# 2. Chave de serviço: lida pela CLI do Supabase e passada direto ao gh.
$chaves = npx.cmd -y supabase@latest projects api-keys --project-ref $ref -o json | ConvertFrom-Json
$servico = $chaves | Where-Object { $_.name -eq 'service_role' } | Select-Object -First 1
if (-not $servico) { $servico = $chaves | Where-Object { $_.type -eq 'secret' } | Select-Object -First 1 }
if (-not $servico -or -not $servico.api_key) { throw 'Nao achei a chave de servico do Supabase.' }
$servico.api_key | & $gh secret set SUPABASE_SERVICE_ROLE_KEY -R $repo
$servico = $null; $chaves = $null
Write-Host 'SUPABASE_SERVICE_ROLE_KEY guardada.'

# 3. Token da brapi (crie em https://brapi.dev/dashboard, plano gratuito).
$seguro = Read-Host 'Token da brapi (nao aparece enquanto cola)' -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro)
try {
  $token = [Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr).Trim()
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}
if ($token.Length -lt 8) { throw 'Token vazio ou curto demais.' }
$token | & $gh secret set BRAPI_TOKEN -R $repo
$token = $null
Write-Host 'BRAPI_TOKEN guardado.'

# 4. Primeira rodada agora (com a CVM), sem esperar as 21:00.
& $gh workflow run mercado-diario.yml -R $repo
Write-Host ''
Write-Host 'Pronto: segredos guardados e a primeira atualizacao foi disparada. Pode fechar esta aba.' -ForegroundColor Green
