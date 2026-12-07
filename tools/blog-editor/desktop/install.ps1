$ErrorActionPreference = 'Stop'
$Project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../..')).Path
$Install = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs/SakuraBlogEditor'
$Exe = Join-Path $Install 'SakuraBlogEditor.exe'
$Compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$Node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$SdkVersion = '1.0.4370.26'
$SdkHash = '1C0DACAC84B70109B3FD42F90C53A0BA942ABC3A87590D7A4E0CCD86E4A06CF4'
$Archive = Join-Path ([IO.Path]::GetTempPath()) "sakura-webview2-$SdkVersion.nupkg"

if (-not (Test-Path -LiteralPath $Compiler)) { throw 'Windows .NET Framework x64 is required.' }
if (-not (Test-Path -LiteralPath (Join-Path $Project 'node_modules/astro'))) { throw 'Run npm ci in the blog project first.' }
if (Get-Process -Name 'SakuraBlogEditor' -ErrorAction SilentlyContinue | Where-Object Path -eq $Exe) {
    throw 'Close Sakura 写作台 before updating the desktop app.'
}
if (-not (Test-Path -LiteralPath $Archive) -or (Get-FileHash -LiteralPath $Archive).Hash -ne $SdkHash) {
    Invoke-WebRequest -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$SdkVersion/microsoft.web.webview2.$SdkVersion.nupkg" -OutFile $Archive
}
if ((Get-FileHash -LiteralPath $Archive).Hash -ne $SdkHash) { throw 'The WebView2 SDK package failed the SHA-256 check.' }

$Build = [IO.Directory]::CreateTempSubdirectory('sakura-desktop-').FullName
try {
    $Core = 'lib/net462/Microsoft.Web.WebView2.Core.dll'
    $WinForms = 'lib/net462/Microsoft.Web.WebView2.WinForms.dll'
    $Loader = 'runtimes/win-x64/native/WebView2Loader.dll'
    & tar.exe -xf $Archive -C $Build $Core $WinForms $Loader
    if ($LASTEXITCODE -ne 0) { throw 'Could not extract WebView2.' }

    # An ICO can contain the original 64x64 PNG without resampling it.
    $IconPath = Join-Path $Build 'Sakura.ico'
    $Png = [IO.File]::ReadAllBytes((Join-Path $Project 'public/Blog/assets/images/site/favicon.png'))
    $Width = [Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($Png, 16))
    $Height = [Net.IPAddress]::NetworkToHostOrder([BitConverter]::ToInt32($Png, 20))
    if ($Width -notin (1..256) -or $Height -notin (1..256)) { throw 'The site icon must be at most 256 pixels.' }
    $Icon = [IO.BinaryWriter]::new([IO.File]::Create($IconPath))
    try {
        $Icon.Write([byte[]]@(0, 0, 1, 0, 1, 0, ($Width % 256), ($Height % 256), 0, 0, 1, 0, 32, 0))
        $Icon.Write([int]$Png.Length)
        $Icon.Write([int]22)
        $Icon.Write($Png)
    } finally { $Icon.Dispose() }

    $BuildExe = Join-Path $Build 'SakuraBlogEditor.exe'
    $CompilerArgs = @('/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001',
        "/win32icon:$IconPath", "/out:$BuildExe", '/reference:System.Drawing.dll', '/reference:System.Windows.Forms.dll',
        "/reference:$(Join-Path $Build $Core)", "/reference:$(Join-Path $Build $WinForms)",
        (Join-Path $PSScriptRoot 'SakuraBlogEditor.cs'))
    & $Compiler @CompilerArgs
    if ($LASTEXITCODE -ne 0) { throw 'Could not build the desktop executable.' }

    [IO.Directory]::CreateDirectory($Install) | Out-Null
    foreach ($File in @($BuildExe, (Join-Path $Build $Core), (Join-Path $Build $WinForms), (Join-Path $Build $Loader))) {
        Copy-Item -LiteralPath $File -Destination $Install -Force
    }
    [IO.File]::WriteAllLines((Join-Path $Install 'installation.txt'), [string[]]@($Project, $Node))
    $Shell = New-Object -ComObject WScript.Shell
    foreach ($Folder in @([Environment]::GetFolderPath('DesktopDirectory'), [Environment]::GetFolderPath('Programs'))) {
        $Shortcut = $Shell.CreateShortcut((Join-Path $Folder 'Sakura 写作台.lnk'))
        $Shortcut.TargetPath = $Exe
        $Shortcut.WorkingDirectory = $Install
        $Shortcut.IconLocation = "$Exe,0"
        $Shortcut.Description = 'Sakura 博客本地写作台'
        $Shortcut.Save()
    }
    Write-Output $Exe
} finally {
    $Resolved = (Resolve-Path -LiteralPath $Build).Path
    $Temporary = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).Path.TrimEnd('\')
    if ((Split-Path -Parent $Resolved) -eq $Temporary -and (Split-Path -Leaf $Resolved) -like 'sakura-desktop-*') {
        Remove-Item -LiteralPath $Resolved -Recurse -Force
    }
}
