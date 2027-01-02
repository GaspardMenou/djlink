$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

foreach ($taskCommand in @('python', 'javac')) {
    if (-not (Get-Command $taskCommand -ErrorAction SilentlyContinue)) {
        throw "Commande requise absente du PATH : $taskCommand"
    }
}
$taskJavaBin = Split-Path (Get-Command javac).Source
$taskJlink = Join-Path $taskJavaBin 'jlink.exe'
$taskJpackage = Join-Path $taskJavaBin 'jpackage.exe'
foreach ($taskTool in @($taskJlink, $taskJpackage)) {
    if (-not (Test-Path $taskTool -PathType Leaf)) { throw "Outil JDK absent : $taskTool" }
}

# Each build gets a fresh root. Runtime images are never reused, and prior output stays intact.
$taskRunId = 'beta7-windows-' + (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssfffZ') + '-' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
$taskTargetRoot = Join-Path $PSScriptRoot 'target'
New-Item -ItemType Directory -Path $taskTargetRoot -Force | Out-Null
$taskRunRoot = Join-Path $taskTargetRoot $taskRunId
New-Item -ItemType Directory -Path $taskRunRoot | Out-Null
$taskRuntime = Join-Path $taskRunRoot 'runtime-build'
$taskInput = Join-Path $taskRunRoot 'input'
$taskImageRoot = Join-Path $taskRunRoot 'app-image'
$taskApp = Join-Path $taskImageRoot 'DJLink'
$taskArchive = Join-Path $taskRunRoot 'DJLink-Windows-beta7.zip'
$taskChecksum = $taskArchive + '.sha256'

$taskJdkVersion = (& $taskJlink --version | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or [int]($taskJdkVersion.Split('.')[0]) -lt 17) {
    throw "Ce build requiert au moins JDK 17. Version jlink détectée : $taskJdkVersion"
}

python build.py
if ($LASTEXITCODE -ne 0) { throw 'La compilation Java a échoué.' }

& $taskJlink --add-modules java.base,java.desktop,java.logging,java.sql,java.naming,java.net.http,jdk.httpserver,jdk.unsupported,jdk.crypto.ec --strip-debug --no-header-files --no-man-pages --output $taskRuntime
if ($LASTEXITCODE -ne 0) { throw 'La création du runtime Java Windows a échoué.' }
if (-not (Test-Path (Join-Path $taskRuntime 'release') -PathType Leaf)) {
    throw 'Le runtime jlink généré ne contient pas son fichier release.'
}

New-Item -ItemType Directory -Path $taskInput, $taskImageRoot | Out-Null
Copy-Item 'target/djlink-1.1.0.jar' $taskInput
Copy-Item 'README.md', 'LICENSE', 'THIRD_PARTY.md' $taskInput
$taskAppDocs = Join-Path $taskInput 'docs'
New-Item -ItemType Directory -Path $taskAppDocs | Out-Null
$taskSourceDocs = Get-ChildItem (Join-Path $PSScriptRoot 'docs') -Filter '*.md' -File
if (-not $taskSourceDocs) { throw 'Aucun document utilisateur trouvé dans docs/.' }
Copy-Item $taskSourceDocs.FullName $taskAppDocs

& $taskJpackage --type app-image --name DJLink --input $taskInput --main-jar djlink-1.1.0.jar --main-class local.djlink.WindowsLauncher --runtime-image $taskRuntime --dest $taskImageRoot --app-version 1.1.0 --vendor DJLink --icon (Join-Path $PSScriptRoot 'assets/DJLink.ico')
if ($LASTEXITCODE -ne 0) { throw "La création de l'image applicative Windows a échoué." }

$taskRequiredFiles = @(
    (Join-Path $taskApp 'DJLink.exe'),
    (Join-Path $taskApp 'app/djlink-1.1.0.jar'),
    (Join-Path $taskApp 'app/README.md'),
    (Join-Path $taskApp 'app/LICENSE'),
    (Join-Path $taskApp 'app/THIRD_PARTY.md'),
    (Join-Path $taskApp 'runtime/bin/java.exe'),
    (Join-Path $taskApp 'runtime/release')
)
foreach ($taskFile in $taskRequiredFiles) {
    if (-not (Test-Path $taskFile -PathType Leaf)) { throw "Fichier requis absent de l’image : $taskFile" }
}
foreach ($taskDoc in $taskSourceDocs) {
    $taskPackagedDoc = Join-Path (Join-Path $taskApp 'app/docs') $taskDoc.Name
    if (-not (Test-Path $taskPackagedDoc -PathType Leaf)) { throw "Document absent de l’image : $taskPackagedDoc" }
}

Compress-Archive -Path $taskApp -DestinationPath $taskArchive -CompressionLevel Optimal
if (-not (Test-Path $taskArchive -PathType Leaf)) { throw "Le ZIP Windows n'a pas été créé." }
$taskHash = (Get-FileHash -Algorithm SHA256 $taskArchive).Hash.ToLowerInvariant()
Set-Content -Path $taskChecksum -Value ($taskHash + '  DJLink-Windows-beta7.zip') -Encoding ascii -NoNewline
if (-not (Test-Path $taskChecksum -PathType Leaf)) { throw "Le fichier SHA256 n'a pas été créé." }

Write-Host "Image Windows : $taskApp"
Write-Host "Archive bêta 7 : $taskArchive"
Write-Host "SHA256 : $taskChecksum"
