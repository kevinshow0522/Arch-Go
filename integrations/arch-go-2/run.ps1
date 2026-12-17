param([ValidateSet('test','parcels','massing','area','register')][string]$Mode='test',
      [Parameter(ValueFromRemainingArguments=$true)][string[]]$Params)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$python=Join-Path $HOME '.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe'
if(!(Test-Path -LiteralPath $python)) { $python=(Get-Command python -ErrorAction Stop).Source }
$skills=Join-Path $root '.agents/skills'
$paths=@{
  test=Join-Path $PSScriptRoot 'check.py'
  parcels=Join-Path $skills 'arch-go-2/scripts/parcels.py'
  massing=Join-Path $skills 'massing-study/scripts/massing.py'
  area=Join-Path $skills 'area-check/scripts/area_check.py'
  register=Join-Path $skills 'drawing-register-qa/scripts/register_qa.py'
}
$prev=@($env:PYTHONPATH,$env:MPLCONFIGDIR,$env:PYTHONUTF8)
try {
  $env:PYTHONUTF8='1'
  $env:PYTHONPATH=Join-Path $root '.local/pylib'
  $env:MPLCONFIGDIR=Join-Path $root '.local/matplotlib'
  & $python -B -X utf8 $paths[$Mode] @Params
  $code=$LASTEXITCODE
} finally {
  $env:PYTHONPATH,$env:MPLCONFIGDIR,$env:PYTHONUTF8=$prev
}
exit $code
