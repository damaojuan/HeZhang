# Package only committed program files. Never enumerate the user's ledger folders.
[CmdletBinding()]
param()
$ErrorActionPreference='Stop'
$root=(Get-Item -LiteralPath (Split-Path -Parent $PSScriptRoot)).FullName
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression

function Get-PlainPackageDirectory([string]$parent,[string]$name) {
    $p=Join-Path $parent $name
    if((Get-Item -LiteralPath $parent -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected link'}
    [void][IO.Directory]::CreateDirectory($p)
    if((Get-Item -LiteralPath $p -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Unexpected link'}
    return $p
}

$work=Get-PlainPackageDirectory $root 'work'
$releases=Get-PlainPackageDirectory $work 'releases'
$job=Get-PlainPackageDirectory $releases ([Guid]::NewGuid().ToString('N'))
$tree=Get-PlainPackageDirectory $job 'source'
$archive=Join-Path $job 'source.zip'
$partial=Join-Path $job 'empty.zip'
Push-Location -LiteralPath $root
try {
    $revision=git rev-parse --verify HEAD
    if ($LASTEXITCODE -ne 0){throw 'Please run this script from a Git checkout with a commit.'}
    git archive --format=zip "--output=$archive" $revision -- native runtime licenses ui docs templates package.json
    if ($LASTEXITCODE -ne 0){throw 'git archive failed'}
    [IO.Compression.ZipFile]::ExtractToDirectory($archive,$tree)
    $version=(Get-Content -LiteralPath (Join-Path $tree 'package.json') -Encoding UTF8 -Raw|ConvertFrom-Json).version
    if($version -notmatch '^\d+\.\d+\.\d+$'){throw 'Invalid version'}
    $dest=Join-Path $releases ("合账本-$version-空白版.zip")
    if(Test-Path -LiteralPath $dest){throw "已存在同名压缩包，请先另存旧版本。$dest"}
    $sheet='templates\银行卡流水模板.xlsx'
    if((Get-FileHash -LiteralPath (Join-Path $tree $sheet)).Hash -ne '57EDB795B216A84AFDDB75DDB35A45688E57B09C9096A65212C9F6B6199ACE15'){
        throw '模板和已验证的空白副本不一致，停止打包。'
    }
    & (Join-Path $tree 'native\build.ps1') -CheckOnly
    $exe=Join-Path $tree 'work\build\合账本.exe'
    if((Get-Item -LiteralPath $exe).VersionInfo.FileVersion -ne "$version.0"){throw 'Inconsistent executable version'}
    $files=[ordered]@{
        '合账本.exe'='work\build\合账本.exe'
        '合账本.exe.config'='native\app.config'
        '先读我.txt'='docs\先读我.txt'
        '快速上手.html'='docs\快速上手.html'
        'outputs/accounts-v15/银行卡流水模板.xlsx'=$sheet
    }
    foreach($group in 'ui','runtime','licenses'){
        foreach($f in Get-ChildItem -LiteralPath (Join-Path $tree $group) -Recurse -Force -File){
            $rel=$f.FullName.Substring($tree.Length+1).Replace('\','/')
            if($rel -notmatch '^(ui/[\w-]+\.(css|js)|ui/(index\.html|mark\.svg|wechat\.png|alipay\.png)|ui/vendor/(zip\.js|pdf/((pdf|pdf\.worker)\.js|cmaps/([\w-]+\.bcmap|LICENSE)|standard_fonts/([\w-]+\.(pfb|ttf)|LICENSE_(FOXIT|LIBERATION))))|licenses/(Lucide|ZipJS|WebView2|PDFjs)\.txt|runtime/(WebView2Loader|Microsoft\.Web\.WebView2\.(Core|WinForms))\.dll)$'){
                throw "Unexpected distribution file $rel"
            }
            $files[$rel]=$rel
        }
    }
    $zip=[IO.Compression.ZipFile]::Open($partial,[IO.Compression.ZipArchiveMode]::Create,[Text.Encoding]::UTF8)
    try {
        foreach($key in $files.Keys){
            $source=Join-Path $tree $files[$key]
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$source,("合账本/"+$key),[IO.Compression.CompressionLevel]::Optimal)
        }
    } finally { $zip.Dispose() }
    [IO.File]::Move($partial,$dest)
    Get-FileHash -LiteralPath $dest
} finally {
    Pop-Location
    # The single-use local workspace never contains any user-selected files.
    $key=[IO.Path]::GetFileName($job)
    $plain=(Resolve-Path -LiteralPath $job).Path
    if($key -match '^[0-9a-f]{32}$' -and $plain -ceq (Join-Path $releases $key) -and
        !((Get-Item -LiteralPath $job -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -and
        !@(Get-ChildItem -LiteralPath $job -Recurse -Force | Where-Object {($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or !$_.FullName.StartsWith($plain+'\',[StringComparison]::OrdinalIgnoreCase)}).Count){
        Remove-Item -LiteralPath $plain -Recurse -Force
    }
}
