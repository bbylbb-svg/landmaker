$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$tokens=$null;$errors=$null
$ast=[System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path 'pc-kakao/LandmakerKakao.ps1'),[ref]$tokens,[ref]$errors)
if($errors.Count){throw ($errors|Out-String)}
$native=$ast.FindAll({param($n) $n -is [System.Management.Automation.Language.CommandAst] -and $n.GetCommandName() -eq 'Add-Type' -and $n.Extent.Text -like '*-TypeDefinition*'},$true)
foreach($command in $native){. ([scriptblock]::Create($command.Extent.Text))}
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

Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @'
using System;
using System.Threading;
using System.Windows.Forms;
public static class ExportDialogFixture {
    public static IntPtr Root;
    public static string Selected;
    public static Exception Error;
    public static bool Accepted;
    public static ManualResetEvent Ready=new ManualResetEvent(false);
    public static ManualResetEvent Closed=new ManualResetEvent(false);
    private static Thread worker;
    public static void Start(string directory) {
        worker=new Thread(delegate(){
            try {
                using(var owner=new Form()) {
                    Root=owner.Handle; Ready.Set();
                    using(var dialog=new SaveFileDialog()) {
                        dialog.Title="Save As";
                        dialog.FileName="synthetic.txt";
                        dialog.InitialDirectory=directory;
                        Accepted=dialog.ShowDialog(owner)==DialogResult.OK;
                        Selected=dialog.FileName;
                    }
                }
            }catch(Exception ex){Error=ex;Ready.Set();}
            finally{Closed.Set();}
        });
        worker.IsBackground=true;
        worker.SetApartmentState(ApartmentState.STA);
        worker.Start();
    }
}
'@
[ExportDialogFixture]::Start($dir)
if(-not [ExportDialogFixture]::Ready.WaitOne(5000)){throw 'Save dialog fixture did not start'}
if([ExportDialogFixture]::Error){throw [ExportDialogFixture]::Error}
$dialog=$null
$watch=[Diagnostics.Stopwatch]::StartNew()
while($null -eq $dialog -and $watch.ElapsedMilliseconds -lt 8000){
 $dialog=Find-ExportDialog ([Diagnostics.Process]::GetCurrentProcess().Id) ([ExportDialogFixture]::Root)
 Start-Sleep -Milliseconds 100
}
if($null -eq $dialog){throw 'Native finder missed real Windows Save As dialog'}
$wrong=@([LandmakerWindowReader]::FindSaveDialogs(4294967295,[IntPtr]::Zero))
if($wrong.Count){throw 'Unrelated Save As dialog matched'}
$chosen=Join-Path $dir 'automatic-export-test.txt'
Save-ExportDialog $dialog $chosen
if(-not [ExportDialogFixture]::Closed.WaitOne(5000)){throw 'Save button did not close real dialog'}
if([ExportDialogFixture]::Error){throw [ExportDialogFixture]::Error}
if(-not [ExportDialogFixture]::Accepted -or [ExportDialogFixture]::Selected -ne $chosen){throw 'Wrong file selected in real Windows dialog'}
Write-Output 'PASS: native dialog discovery, unrelated-process rejection, actual filename entry, actual Save button.'
Write-Output 'Actual Kakao export writer still requires PC verification.'

