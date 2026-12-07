param([int]$Port = 7860)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Get-Command uv -ErrorAction SilentlyContinue)) {
    throw 'Chưa có uv. Cài bằng: python -m pip install uv; rồi chạy lại .\run.ps1'
}
uv sync --frozen --extra dev
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
uv run veribrief serve --port $Port
exit $LASTEXITCODE
