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
public sealed class CopyCaptureFixture : IMessageFilter {
    [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
    private struct WC {
        public uint style; public IntPtr proc; public int clsExtra; public int wndExtra;
        public IntPtr instance; public IntPtr icon; public IntPtr cursor; public IntPtr background;
        public string menu; public string name;
    }
    private delegate IntPtr Proc(IntPtr h,uint msg,IntPtr w,IntPtr l);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern ushort RegisterClass(ref WC wc);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern IntPtr CreateWindowEx(uint ex,string cls,string text,uint style,int x,int y,int width,int height,IntPtr parent,IntPtr menu,IntPtr instance,IntPtr param);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern IntPtr DefWindowProc(IntPtr h,uint msg,IntPtr w,IntPtr l);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] private static extern IntPtr GetModuleHandle(string name);
    [DllImport("user32.dll")] private static extern short GetKeyState(int key);
    private static Proc callback=DefWindowProc;
    private IntPtr list;
    private bool selected;
    public const string Sample="2026년 12월 1일\r\n[시험 직원] [오후 1:00] 합성 시험 대화";
    public bool PreFilterMessage(ref Message m) {
        if(m.HWnd!=list || m.Msg!=0x100)return false;
        if((GetKeyState(17)&0x8000)==0) return false;
        if(m.WParam.ToInt32()==65){selected=true;return true;}
        if(m.WParam.ToInt32()==67 && selected){Clipboard.SetText(Sample);return true;}
        return false;
    }
    public static void Run(MethodInfo copy) {
        Exception error=null;
        var caller=new Thread(delegate(){
            Form target=null;
            IntPtr root=IntPtr.Zero;
            Exception targetError=null;
            var ready=new ManualResetEvent(false);
            var worker=new Thread(delegate(){
                try {
                    target=new Form();
                    root=target.Handle;
                    var instance=GetModuleHandle(null);
                    var wc=new WC {proc=Marshal.GetFunctionPointerForDelegate(callback),instance=instance,name="EVA_VH_ListControl_Dblclk"};
                    if(RegisterClass(ref wc)==0)throw new Exception("Could not register synthetic list");
                    var filter=new CopyCaptureFixture();
                    filter.list=CreateWindowEx(0,wc.name,"Synthetic test",0x40000000,0,0,100,100,root,IntPtr.Zero,instance,IntPtr.Zero);
                    if(filter.list==IntPtr.Zero)throw new Exception("Could not create synthetic list");
                    Application.AddMessageFilter(filter);
                    ready.Set();
                    try{Application.Run(target);}
                    finally{Application.RemoveMessageFilter(filter);target.Dispose();}
                }catch(Exception ex){targetError=ex;ready.Set();}
            });
            worker.SetApartmentState(ApartmentState.STA);
            worker.IsBackground=true;
            worker.Start();
            try {
                using(var source=new Form()){
                    IntPtr callerHandle=source.Handle;
                    if(!ready.WaitOne(5000))throw new Exception("Synthetic window did not start");
                    if(targetError!=null)throw targetError;
                    Thread.Sleep(400);
                    string result=(string)copy.Invoke(null,new object[]{root});
                    if(result!="copied")throw new Exception("Capture returned "+result);
                    if(Clipboard.GetText()!=Sample)throw new Exception("Wrong copied text");
                }
            }catch(Exception ex){error=ex;}
            finally {
                if(target!=null && target.IsHandleCreated)target.BeginInvoke(new Action(delegate(){target.Close();}));
                if(!worker.Join(3000) && error==null)error=new Exception("Synthetic window did not close");
                ready.Dispose();
            }
        });
        caller.SetApartmentState(ApartmentState.STA);
        caller.IsBackground=true;
        caller.Start();
        if(!caller.Join(12000))throw new Exception("Capture fixture timed out");
        if(error!=null)throw new Exception("Synthetic capture failed",error);
    }
}

'@
$key=[LandmakerWindowReader].GetMethod('Key',[System.Reflection.BindingFlags]'Static,NonPublic')
[QueueDeliveryFixture]::Run($key)
Write-Output 'PASS: direct send bypasses preprocessing; reader queued key reaches Windows preprocessing.'
$copy=[LandmakerWindowReader].GetMethod('CopyList')
[CopyCaptureFixture]::Run($copy)
Write-Output 'PASS: reader copied synthetic chat through queued Ctrl+A/C and detected its clipboard.'
Write-Output 'Synthetic Win32 fixture only. Actual KakaoTalk compatibility is still unverified.'
