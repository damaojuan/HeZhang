param([switch]$CheckOnly)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$meta=Join-Path $env:WINDIR 'System32\WinMetadata'
$exe = ([char]0x5408).ToString() + [char]0x8d26 + [char]0x672c + '.exe'
$priorTemp=$env:TEMP
$priorTmp=$env:TMP
$build=Join-Path $root 'work\build'
$temp=Join-Path $root 'work\temp'
Push-Location -LiteralPath $root
try {
    foreach($p in @((Join-Path $root 'work'),$build,$temp)) {
        [void][IO.Directory]::CreateDirectory($p)
        if ((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Build directories must not be links.' }
    }
    $env:TEMP=$temp
    $env:TMP=$temp
    $refs=@('/reference:System.Windows.Forms.dll,System.Drawing.dll,System.Security.dll,System.Web.Extensions.dll,System.Runtime.WindowsRuntime.dll,System.Runtime.dll','/reference:runtime\Microsoft.Web.WebView2.Core.dll,runtime\Microsoft.Web.WebView2.WinForms.dll')
    foreach ($part in 'Foundation','Globalization','Graphics','Media','Storage') { $refs+="/reference:$meta\Windows.$part.winmd" }
    & $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /utf8output "/out:$build\$exe" /win32icon:native\icon.ico /win32manifest:native\app.manifest @refs native\Program.cs native\Vault.cs native\ProjectFiles.cs native\ScreenReader.cs native\Diagnostics.cs
    if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
    if (!$CheckOnly) {
        Copy-Item -LiteralPath "$build\$exe" -Destination (Join-Path $root $exe) -Force
        Copy-Item -LiteralPath 'native\app.config' -Destination "$exe.config" -Force
        Remove-Item -LiteralPath "$build\$exe" -Force
        # Never overwrite a user's saved workbook or customized local guide.
        foreach($dir in @('templates','docs','outputs','outputs\accounts-v15')){
            if((Test-Path -LiteralPath $dir) -and ((Get-Item -LiteralPath $dir -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Distribution folders must not be links.'}
        }
        [void][IO.Directory]::CreateDirectory((Join-Path $root 'outputs\accounts-v15'))
        $sheets=@(Get-ChildItem -LiteralPath 'templates' -File -Filter '*.xlsx')
        if($sheets.Count -ne 1){throw 'Expected one empty template.'}
        $copy=Join-Path 'outputs\accounts-v15' $sheets[0].Name
        if(!(Test-Path -LiteralPath $copy)){[IO.File]::Copy($sheets[0].FullName,(Join-Path $root $copy),$false)}
        foreach($help in Get-ChildItem -LiteralPath 'docs' -File -Filter '*.html'){
            if(!(Test-Path -LiteralPath $help.Name)){[IO.File]::Copy($help.FullName,(Join-Path $root $help.Name),$false)}
        }
        Get-Item -LiteralPath $exe | Select-Object FullName,Length,LastWriteTime
    }
} finally {
    $env:TEMP=$priorTemp
    $env:TMP=$priorTmp
    Pop-Location
}
