# Run in an authenticated PowerShell terminal after the release artifacts are prepared.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$githubRepo = 'InukaWijerathna/SRM_Suite'
$releaseTag = 'v0.3.1-beta'
$releaseDir = Join-Path $repoRoot ".tools/releases/$releaseTag"

function Invoke-Checked {
  param([string]$Program, [string[]]$Arguments)
  $errorFile = [System.IO.Path]::GetTempFileName()
  try {
    $ErrorActionPreference = 'Continue'
    $PSNativeCommandUseErrorActionPreference = $false
    $outputLines = @(& $Program @Arguments 2>$errorFile)
    $exitCode = $LASTEXITCODE
    $errorText = Get-Content -LiteralPath $errorFile -Raw -ErrorAction SilentlyContinue
    if ($errorText) { Write-Host $errorText.TrimEnd() }
    if ($exitCode -ne 0) { throw "$Program failed (exit $exitCode). Publishing stopped." }
    $outputLines | Write-Output
  } finally {
    Remove-Item -LiteralPath $errorFile -Force -ErrorAction SilentlyContinue
  }
}
function Invoke-Git {
  param([string[]]$GitArguments)
  Invoke-Checked 'git' (@('-c', 'http.sslBackend=openssl', '-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential') + $GitArguments)
}

Push-Location $repoRoot
try {
  Invoke-Checked 'gh' @('api', 'user', '--jq', '.login')
  if ((Invoke-Checked 'git' @('branch', '--show-current')).Trim() -ne 'main') { throw 'Switch to main before publishing.' }
  $origin = Invoke-Checked 'git' @('remote', 'get-url', 'origin')
  if ($origin -notmatch '^https://github[.]com/InukaWijerathna/SRM_Suite(?:[.]git)?/?$') { throw 'Unexpected origin repository.' }
  $package = Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json
  if ("v$($package.version)" -ne $releaseTag) { throw 'Package version differs from release tag.' }
  Invoke-Checked 'git' @('diff', '--check')

  # Ensure that the source still matches the code used to build these APKs.
  $manifest = Get-Content -LiteralPath (Join-Path $releaseDir 'SOURCE-MANIFEST.json') -Raw | ConvertFrom-Json
  $allowedFiles = @($manifest.files | ForEach-Object { $_.path })
  foreach ($file in $manifest.files) {
    $path = Join-Path $repoRoot $file.path
    if ((Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash -ne $file.sha256) {
      throw "Source changed after the build: $($file.path). Rebuild before publishing."
    }
  }
  $status = @(Invoke-Checked 'git' @('status', '--porcelain=v1', '--untracked-files=all'))
  $changed = @()
  foreach ($line in $status) {
    if (-not $line) { continue }
    $name = $line.Substring(3).Replace('\', '/')
    if ($allowedFiles -notcontains $name) { throw "Unexpected changed file: $name. Review it before publishing." }
    $changed += $name
  }

  $sumPath = Join-Path $releaseDir 'SHA256SUMS.txt'
  $expectedNames = @(
    "SRM-Suite-$releaseTag-debug.apk", "SRM-Suite-$releaseTag-release-test-signed.apk",
    "SRM-Suite-$releaseTag-release-unsigned.apk", "SRM-Suite-$releaseTag-source.zip"
  )
  $verifiedNames = @()
  foreach ($line in Get-Content -LiteralPath $sumPath) {
    if ($line -notmatch '^([a-fA-F0-9]{64})  ([A-Za-z0-9._-]+)$') { throw 'Invalid checksum entry.' }
    $hash = $Matches[1]; $name = $Matches[2]
    if ($expectedNames -notcontains $name -or $verifiedNames -contains $name) { throw "Unexpected artifact: $name" }
    if ((Get-FileHash -LiteralPath (Join-Path $releaseDir $name) -Algorithm SHA256).Hash -ne $hash) { throw "Checksum mismatch: $name" }
    $verifiedNames += $name
  }
  if ($verifiedNames.Count -ne $expectedNames.Count) { throw 'Release artifacts are incomplete.' }
  $releaseTags = @(Invoke-Checked 'gh' @('api', "repos/$githubRepo/releases?per_page=100", '--paginate', '--jq', '.[].tag_name'))
  if ($releaseTags -contains $releaseTag) { throw 'Release already exists. Existing releases are never overwritten.' }

  Invoke-Git @('fetch', 'origin', 'main')
  $upstreamFiles = @(Invoke-Checked 'git' @('diff', '--name-only', 'HEAD...origin/main'))
  foreach ($name in $upstreamFiles) {
    if ($name -and $name -ne 'LICENSE') { throw "Upstream changed $name. Integrate it and rebuild before publishing." }
  }
  if ($changed.Count -gt 0) { Invoke-Checked 'git' (@('add', '--') + $changed) }
  $staged = @(Invoke-Checked 'git' @('diff', '--cached', '--name-only'))
  if ($staged.Count -gt 0) {
    Invoke-Checked 'git' @('commit', '-m', 'Release v0.3.1-beta with easier attendance and persistent dark mode')
  }
  Invoke-Checked 'git' @('merge', '--no-edit', 'origin/main')
  $headSha = (Invoke-Checked 'git' @('rev-parse', 'HEAD')).Trim()
  $sourcePath = Join-Path $releaseDir "SRM-Suite-$releaseTag-source.zip"
  Invoke-Checked 'git' @('archive', '--format=zip', '--prefix=SRM_Suite/', '-o', $sourcePath, 'HEAD')
  $assets = @($expectedNames | ForEach-Object { Join-Path $releaseDir $_ })
  $sumLines = @($assets | ForEach-Object { '{0}  {1}' -f (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash.ToLowerInvariant(), (Split-Path -Leaf $_) })
  [System.IO.File]::WriteAllLines($sumPath, [string[]]$sumLines, [System.Text.UTF8Encoding]::new($false))

  $localTags = @(Invoke-Checked 'git' @('tag', '--list', $releaseTag))
  if ($localTags -contains $releaseTag) {
    if ((Invoke-Checked 'git' @('rev-parse', "refs/tags/$releaseTag^{commit}")).Trim() -ne $headSha) { throw 'Local tag refers to a different commit.' }
  } else { Invoke-Checked 'git' @('tag', '-a', $releaseTag, '-m', 'SRM Suite v0.3.1-beta') }
  Invoke-Git @('push', 'origin', 'HEAD:main')
  Invoke-Git @('push', 'origin', "refs/tags/$releaseTag")
  Invoke-Checked 'gh' (@('release', 'create', $releaseTag, '--repo', $githubRepo, '--verify-tag', '--prerelease', '--title', 'SRM Suite v0.3.1-beta - Easier attendance', '--notes-file', (Join-Path $repoRoot 'docs/releases/v0.3.1-beta.md')) + $assets + @($sumPath))
  Write-Host "Published https://github.com/$githubRepo/releases/tag/$releaseTag"
} finally {
  Pop-Location
}
