$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Set-Location -LiteralPath $PSScriptRoot

$NodeVersion = if ($env:AURORA_NODE_VERSION) { $env:AURORA_NODE_VERSION } else { "22.23.1" }
$RuntimeDir = Join-Path $PSScriptRoot ".runtime"
$NodeHome = Join-Path $RuntimeDir "node"
$NodeExe = $null

function Test-NodeVersion([string]$Exe) {
    if (-not (Test-Path -LiteralPath $Exe)) { return $false }
    & $Exe -e "process.exit(Number(process.versions.node.split('.')[0]) >= 20 ? 0 : 1)" 2>$null
    return $LASTEXITCODE -eq 0
}

$SystemNode = Get-Command node -ErrorAction SilentlyContinue
if ($SystemNode -and (Test-NodeVersion $SystemNode.Source) -and (Get-Command npm -ErrorAction SilentlyContinue)) {
    $NodeExe = $SystemNode.Source
} elseif (Test-NodeVersion (Join-Path $NodeHome "node.exe")) {
    $NodeExe = Join-Path $NodeHome "node.exe"
    $env:Path = "$NodeHome;$env:Path"
} else {
    $Arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "arm64" } else { "x64" }
    $Url = "https://nodejs.org/dist/v$NodeVersion/node-v$NodeVersion-win-$Arch.zip"
    $Archive = Join-Path $RuntimeDir "node.zip"
    $Temp = Join-Path $RuntimeDir "node-temp"
    Write-Host "[aurora] 未检测到 Node.js 20+，正在安装便携版 Node.js v$NodeVersion（无需管理员权限）..." -ForegroundColor Cyan
    New-Item -ItemType Directory -Force -Path $RuntimeDir | Out-Null
    Invoke-WebRequest -Uri $Url -OutFile $Archive -UseBasicParsing
    if (Test-Path -LiteralPath $Temp) { Remove-Item -LiteralPath $Temp -Recurse -Force }
    Expand-Archive -LiteralPath $Archive -DestinationPath $Temp -Force
    $Inner = Get-ChildItem -LiteralPath $Temp -Directory | Select-Object -First 1
    if (-not $Inner) { throw "Node.js archive did not contain a folder." }
    if (Test-Path -LiteralPath $NodeHome) { Remove-Item -LiteralPath $NodeHome -Recurse -Force }
    Move-Item -LiteralPath $Inner.FullName -Destination $NodeHome
    Remove-Item -LiteralPath $Temp -Recurse -Force
    Remove-Item -LiteralPath $Archive -Force
    $NodeExe = Join-Path $NodeHome "node.exe"
    $env:Path = "$NodeHome;$env:Path"
    Write-Host "[aurora] Node.js installed at $NodeHome" -ForegroundColor Cyan
}

if (-not (Test-NodeVersion $NodeExe)) {
    throw "Node.js 20+ is required, but the local runtime could not be prepared."
}

& $NodeExe (Join-Path $PSScriptRoot "scripts/bootstrap.mjs") @args
exit $LASTEXITCODE
