# Publica Edge Functions no Supabase, uma por vez. Uso: .\scripts\publicar-funcoes.ps1 ia_conversar ia_tela
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Nomes)
foreach ($n in $Nomes) {
  Write-Host "== $n"
  npx.cmd -y supabase@latest functions deploy $n --project-ref pmqxeikcnuywvcxkeoep --use-api --yes
  if ($LASTEXITCODE -ne 0) { Write-Host "FALHOU: $n"; exit 1 }
}
Write-Host "TUDO PUBLICADO"
