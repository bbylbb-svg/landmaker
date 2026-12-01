$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$tokens=$null;$errors=$null
$ast=[System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path 'pc-kakao/LandmakerKakao.ps1'),[ref]$tokens,[ref]$errors)
if($errors.Count){throw ($errors|Out-String)}
$defs=$ast.FindAll({param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst]},$true)
foreach($d in $defs){. ([scriptblock]::Create($d.Extent.Text))}
$dir=Join-Path $env:RUNNER_TEMP ('lm-export-'+[Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($dir)
$utf8=[Text.UTF8Encoding]::new($false)
$original=Join-Path $dir 'original-user-file.txt'
[IO.File]::WriteAllText($original,'keep',$utf8)
foreach($n in 1..3){
 $p=Join-Path $dir ('pending-'+$n+'.txt')
 [IO.File]::WriteAllText($p,('시험 대화 '+$n),$utf8)
 $lock=[IO.File]::Open($p,[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
 $rejected=$false
 try{Read-CompleteExport $p|Out-Null}catch [IO.IOException]{$rejected=$true}finally{$lock.Dispose()}
 if(-not $rejected){throw 'Still-writing file was accepted'}
 if((Read-CompleteExport $p) -ne ('시험 대화 '+$n)){throw 'Korean export text changed'}
 Commit-Export $p $dir
 if((Read-CompleteExport (Join-Path $dir 'landmaker-kakao-export-latest.txt')) -ne ('시험 대화 '+$n)){throw 'Latest snapshot wrong'}
 if($n -gt 1 -and (Read-CompleteExport (Join-Path $dir 'landmaker-kakao-export-previous.txt')) -ne ('시험 대화 '+($n-1))){throw 'Previous snapshot wrong'}
}
if((Read-CompleteExport $original) -ne 'keep'){throw 'Original file changed'}
$script:collecting=$false
$cancelled=$false
try{Wait-ExportStep 1}catch{$cancelled=$true}
if(-not $cancelled){throw 'Stop was ignored'}
Write-Output 'PASS: exclusive read, Korean text, snapshot rotation, original preservation, cancellation.'
Write-Output 'Actual Kakao Save dialog automation is not covered by this test.'
