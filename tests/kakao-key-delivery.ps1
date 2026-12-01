$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Windows.Forms
$tokens=$null;$errors=$null
$ast=[System.Management.Automation.Language.Parser]::ParseFile((Resolve-Path 'pc-kakao/LandmakerKakao.ps1'),[ref]$tokens,[ref]$errors)
if($errors.Count){throw ($errors|Out-String)}
$commands=$ast.FindAll({param($n) $n -is [System.Management.Automation.Language.CommandAst] -and $n.GetCommandName() -eq 'Add-Type' -and $n.Extent.Text -like '*-TypeDefinition*'},$true)
foreach($command in $commands){. ([scriptblock]::Create($command.Extent.Text))}
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
public sealed class QueueDeliveryFixture : IMessageFilter {
    [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,IntPtr l);
    public int Seen;
    public bool PreFilterMessage(ref Message m) {
        if(m.Msg==0x100 && m.WParam.ToInt32()==65){Seen++;return true;}
        return false;
    }
    public static void Run(MethodInfo key) {
        Exception error=null;
        var thread=new Thread(delegate() {
            try {
                using(var window=new Form()) {
                    IntPtr h=window.Handle;
                    var filter=new QueueDeliveryFixture();
                    Application.AddMessageFilter(filter);
                    try {
                        SendMessage(h,0x100,new IntPtr(65),IntPtr.Zero);
                        Application.DoEvents();
                        if(filter.Seen!=0)throw new Exception("Direct send unexpectedly reached the queue filter");
                        object ok=key.Invoke(null,new object[]{h,(uint)0x100,65,0x1E,false});
                        if(!(bool)ok)throw new Exception("Queued key could not be posted");
                        var watch=Stopwatch.StartNew();
                        while(filter.Seen==0 && watch.ElapsedMilliseconds<1500){Application.DoEvents();Thread.Sleep(5);}
                        if(filter.Seen!=1)throw new Exception("Posted key did not reach the queue filter exactly once");
                    } finally {Application.RemoveMessageFilter(filter);}
                }
            } catch(Exception ex){error=ex;}
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        if(!thread.Join(5000))throw new Exception("Queue fixture timed out");
        if(error!=null)throw new Exception("Queue fixture failed",error);
    }
}
'@
$key=[LandmakerWindowReader].GetMethod('Key',[System.Reflection.BindingFlags]'Static,NonPublic')
[QueueDeliveryFixture]::Run($key)
Write-Output 'PASS: direct send bypasses preprocessing; reader queued key reaches Windows preprocessing.'
Write-Output 'This fixture verifies Windows dispatch only, not KakaoTalk compatibility.'
