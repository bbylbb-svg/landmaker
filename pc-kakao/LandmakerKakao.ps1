$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
public static class LandmakerWindowReader {
    public sealed class Part {
        public string ClassName;
        public string Text;
        public bool InputSkipped;
    }
    private delegate bool EnumProc(IntPtr h, IntPtr p);
    [DllImport("user32.dll")] private static extern bool EnumChildWindows(IntPtr h, EnumProc callback, IntPtr p);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr h, StringBuilder text, int count);
    [DllImport("user32.dll", EntryPoint="GetWindowLongW")] private static extern int GetWindowLong(IntPtr h, int index);
    [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="SendMessageTimeoutW")]
    private static extern IntPtr GetLength(IntPtr h, uint m, UIntPtr w, IntPtr p, uint flags, uint timeout, out UIntPtr result);
    [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="SendMessageTimeoutW")]
    private static extern IntPtr GetText(IntPtr h, uint m, UIntPtr w, StringBuilder text, uint flags, uint timeout, out UIntPtr result);

    [StructLayout(LayoutKind.Sequential)] private struct InputInfo { public uint cbSize; public uint tick; }
    [DllImport("user32.dll")] private static extern bool GetLastInputInfo(ref InputInfo info);
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out uint process);
    [DllImport("user32.dll")] private static extern bool AttachThreadInput(uint from, uint to, bool attach);
    [DllImport("user32.dll")] private static extern bool GetKeyboardState([Out] byte[] state);
    [DllImport("user32.dll")] private static extern bool SetKeyboardState(byte[] state);
    [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] private static extern IntPtr GetClipboardOwner();
    public static bool OwnsClipboard(IntPtr root) {
        uint owner, target;
        GetWindowThreadProcessId(root,out target);
        GetWindowThreadProcessId(GetClipboardOwner(),out owner);
        return target != 0 && owner == target;
    }
    private static IntPtr FindList(IntPtr root) {
        IntPtr result=IntPtr.Zero;
        EnumChildWindows(root,delegate(IntPtr h, IntPtr unused) {
            var name=new StringBuilder(256);GetClassName(h,name,name.Capacity);
            if(name.ToString()=="EVA_VH_ListControl_Dblclk"){result=h;return false;}
            return true;
        },IntPtr.Zero);
        return result;
    }
    private static bool Key(IntPtr h,uint message,int key,int scan,bool up) {
        UIntPtr result;
        int flags=1|(scan<<16);
        if(up)flags|=unchecked((int)0xC0000000);
        return GetLength(h,message,new UIntPtr((uint)key),new IntPtr(flags),2,300,out result)!=IntPtr.Zero;
    }
    public static string CopyList(IntPtr root) {
        if(root==IntPtr.Zero)return "missing_window";
        var input=new InputInfo {cbSize=(uint)Marshal.SizeOf(typeof(InputInfo))};
        if(GetLastInputInfo(ref input)&&unchecked((uint)Environment.TickCount-input.tick)<250)return "busy";
        foreach(int key in new[]{1,2,4,16,17,18,91,92})if((GetAsyncKeyState(key)&0x8000)!=0)return "busy";
        IntPtr list=FindList(root);
        if(list==IntPtr.Zero)return "missing_list";
        uint process,rootProcess;
        uint target=GetWindowThreadProcessId(list,out process);
        GetWindowThreadProcessId(root,out rootProcess);
        if(process==0||process!=rootProcess)return "wrong_window";
        uint current=GetCurrentThreadId();
        bool attached=current!=target;
        if(attached&&!AttachThreadInput(current,target,true))return "attach_failed";
        var saved=new byte[256];
        if(!GetKeyboardState(saved)){if(attached)AttachThreadInput(current,target,false);return "keyboard_failed";}
        try {
            var state=(byte[])saved.Clone();state[17]=0x80;
            if(!SetKeyboardState(state))return "keyboard_failed";
            uint before=GetClipboardSequenceNumber();
            if(!Key(list,0x100,65,0x1E,false)||!Key(list,0x101,65,0x1E,true)||
               !Key(list,0x100,67,0x2E,false)||!Key(list,0x101,67,0x2E,true))return "send_failed";
            return GetClipboardSequenceNumber()!=before&&OwnsClipboard(root)?"copied":"clipboard_unchanged";
        } finally {
            SetKeyboardState(saved);
            if(attached)AttachThreadInput(current,target,false);
        }
    }

    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc callback,IntPtr unused);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] private static extern int GetWindowText(IntPtr h,StringBuilder text,int count);
    [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr h,uint command);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr h);
    public static IntPtr[] FindSaveDialogs(uint process,IntPtr root) {
        var found=new List<IntPtr>();
        EnumWindows(delegate(IntPtr h,IntPtr unused) {
            if(!IsWindowVisible(h))return true;
            var cls=new StringBuilder(256);GetClassName(h,cls,cls.Capacity);
            if(cls.ToString()!="#32770")return true;
            var title=new StringBuilder(512);GetWindowText(h,title,title.Capacity);
            string name=title.ToString().Trim();
            if(name!="다른 이름으로 저장" && name!="Save As")return true;
            uint pid;GetWindowThreadProcessId(h,out pid);
            bool owned=false;
            IntPtr owner=GetWindow(h,4);
            for(int n=0;n<16 && owner!=IntPtr.Zero;n++) {
                if(root!=IntPtr.Zero && owner==root){owned=true;break;}
                owner=GetWindow(owner,4);
            }
            if(owned || (process!=0 && pid==process))found.Add(h);
            return true;
        },IntPtr.Zero);
        return found.ToArray();
    }
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    public static uint ForegroundProcess() {
        uint process; GetWindowThreadProcessId(GetForegroundWindow(),out process); return process;
    }
    public static bool ExportIdle() {
        var input=new InputInfo {cbSize=(uint)Marshal.SizeOf(typeof(InputInfo))};
        if(GetLastInputInfo(ref input)&&unchecked((uint)Environment.TickCount-input.tick)<2000)return false;
        foreach(int key in new[]{1,2,4,16,17,18,91,92})if((GetAsyncKeyState(key)&0x8000)!=0)return false;
        return true;
    }
    public static List<Part> Read(IntPtr parent) {
        var parts = new List<Part>();
        if(parent==IntPtr.Zero)return parts;
        var watch = Stopwatch.StartNew();
        EnumChildWindows(parent, delegate(IntPtr h, IntPtr unused) {
            if (parts.Count >= 100 || watch.ElapsedMilliseconds > 1500) return false;
            var name = new StringBuilder(256);
            GetClassName(h, name, name.Capacity);
            string cls = name.ToString();
            bool editable = cls.IndexOf("edit",StringComparison.OrdinalIgnoreCase) >= 0 && (GetWindowLong(h,-16) & 0x800) == 0;
            var part = new Part {ClassName=cls,Text="",InputSkipped=editable};
            parts.Add(part);
            if (editable) return true;
            UIntPtr size;
            if (GetLength(h,14,UIntPtr.Zero,IntPtr.Zero,2,150,out size) == IntPtr.Zero) return true;
            int length = (int)Math.Min(size.ToUInt64(),200000UL);
            if (length <= 0) return true;
            var text = new StringBuilder(length+1);
            UIntPtr read;
            if (GetText(h,13,new UIntPtr((uint)text.Capacity),text,2,150,out read) != IntPtr.Zero) part.Text=text.ToString();
            return true;
        },IntPtr.Zero);
        return parts;
    }
}
'@

[System.Windows.Forms.Application]::EnableVisualStyles()
$folder = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'LandmakerKakao'
[void][System.IO.Directory]::CreateDirectory($folder)
$logPath = Join-Path $folder 'landmaker-kakao-live.jsonl'
$utf8 = New-Object System.Text.UTF8Encoding($false)
if (-not [System.IO.File]::Exists($logPath)) { [System.IO.File]::WriteAllText($logPath, '', $utf8) }
$seen = [System.Collections.Generic.HashSet[string]]::new()
foreach ($line in [System.IO.File]::ReadLines($logPath, $utf8)) {
    try { $entry = $line | ConvertFrom-Json; if ($entry.key) { [void]$seen.Add([string]$entry.key) } } catch {}
}
function Hash-Text([string]$value) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($utf8.GetBytes($value)))).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
}
function Read-Messages([string]$raw, [string]$room) {
    $date = ''; $items = [System.Collections.Generic.List[object]]::new(); $last = $null
    foreach ($line in ($raw -split "\r\n|\r|\n")) {
        if ($line -match '^-*\s*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일(?:\s+[월화수목금토일]요일)?\s*-*\s*$') {
            $date = '{0}-{1:D2}-{2:D2}' -f $Matches[1], [int]$Matches[2], [int]$Matches[3]; $last = $null; continue
        }
        if ($line -match '^\[([^\]]+)\]\s*\[((?:오전|오후)?\s*\d{1,2}:\d{2})\]\s?(.*)$') {
            if (-not $date) { $last = $null; continue }
            $last = [ordered]@{room=$room;date=$date;time=$Matches[2];author=$Matches[1];text=$Matches[3];source='PC 카톡 자동수집'}
            $items.Add($last); continue
        }
        if ($line -match '^(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s*((?:오전|오후)?\s*\d{1,2}:\d{2}),\s*(.+?)\s*:\s?(.*)$') {
            $last = [ordered]@{room=$room;date=('{0}-{1:D2}-{2:D2}' -f $Matches[1],[int]$Matches[2],[int]$Matches[3]);time=$Matches[4];author=$Matches[5];text=$Matches[6];source='PC 카톡 자동수집'}
            $items.Add($last); continue
        }
        if ($null -ne $last) { $last.text += [Environment]::NewLine + $line }
    }
    return ,$items
}
function Find-ExportDialog([int]$processId,[IntPtr]$rootHandle) {
    $handles=@([LandmakerWindowReader]::FindSaveDialogs([uint32]$processId,$rootHandle))
    if($handles.Count -gt 1) { throw '카톡 저장창이 여러 개 열려 있습니다. 저장창을 닫고 다시 시작하세요.' }
    if($handles.Count -eq 1) { return [System.Windows.Automation.AutomationElement]::FromHandle($handles[0]) }
    return $null
}
function Wait-ExportStep([int]$milliseconds) {
    $until=[DateTime]::UtcNow.AddMilliseconds($milliseconds)
    do {
        [System.Windows.Forms.Application]::DoEvents()
        if(-not $script:collecting) { throw '사용자가 수집을 중지했습니다.' }
        [System.Threading.Thread]::Sleep(30)
    } while([DateTime]::UtcNow -lt $until)
}
function Read-CompleteExport([string]$path) {
    $stream=[IO.File]::Open($path,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::None)
    try {
        if($stream.Length -eq 0) { return '' }
        $reader=[IO.StreamReader]::new($stream,[Text.UTF8Encoding]::new($false,$true),$true)
        try { return $reader.ReadToEnd() } finally { $reader.Dispose() }
    } finally { $stream.Dispose() }
}
function Commit-Export([string]$path,[string]$directory) {
    $latest=Join-Path $directory 'landmaker-kakao-export-latest.txt'
    $previous=Join-Path $directory 'landmaker-kakao-export-previous.txt'
    if([IO.File]::Exists($latest)) { [IO.File]::Replace($path,$latest,$previous) }
    else { [IO.File]::Move($path,$latest) }
}
function Save-ExportDialog($dialog,[string]$path) {
    $editCondition=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty,[System.Windows.Automation.ControlType]::Edit)
    $edits=$dialog.FindAll([System.Windows.Automation.TreeScope]::Descendants,$editCondition)
    $fileEdits=@($edits | Where-Object { $_.Current.AutomationId -in @('1001','1148') })
    $saveCondition=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::AutomationIdProperty,'1')
    $save=$dialog.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$saveCondition)
    if($fileEdits.Count -ne 1 -or $null -eq $save -or $save.Current.ControlType -ne [System.Windows.Automation.ControlType]::Button) {
        throw '저장창의 파일 이름 또는 저장 버튼을 확실히 찾지 못했습니다. 저장창은 그대로 두었습니다.'
    }
    $value=$null;$invoke=$null
    if(-not $fileEdits[0].TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$value) -or $value.Current.IsReadOnly) { throw '파일 이름을 자동 입력할 수 없습니다.' }
    if(-not $save.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern,[ref]$invoke)) { throw '저장 버튼을 자동 실행할 수 없습니다.' }
    $value.SetValue($path)
    if($value.Current.Value -ne $path) { throw '저장 경로 확인에 실패했습니다.' }
    $invoke.Invoke()
}
function Export-ChatText($target,[string]$directory) {
    $rootHandle=[IntPtr]$target.Current.NativeWindowHandle
    $processId=[int]$target.Current.ProcessId
    if((Get-Process -Id $processId).ProcessName -ne 'KakaoTalk') { throw '선택한 창이 카카오톡이 아닙니다.' }
    if(Find-ExportDialog $processId $rootHandle) { throw '이미 열린 카톡 저장창을 먼저 닫아주세요.' }
    if(-not [LandmakerWindowReader]::ExportIdle()) { return $null }
    $previousWindow=[LandmakerWindowReader]::GetForegroundWindow()
    $shell=New-Object -ComObject WScript.Shell
    if(-not $shell.AppActivate([string]$target.Current.Name)) { throw '업무방 창을 앞으로 열지 못했습니다.' }
    Wait-ExportStep 400
    if([LandmakerWindowReader]::GetForegroundWindow() -ne $rootHandle) { throw '선택한 업무방과 활성 창이 달라 저장을 중지했습니다.' }
    $shell.SendKeys('^s')
    $deadline=[DateTime]::UtcNow.AddSeconds(8)
    $dialog=$null
    while($null -eq $dialog -and [DateTime]::UtcNow -lt $deadline) {
        Wait-ExportStep 200
        $dialog=Find-ExportDialog $processId $rootHandle
    }
    if($null -eq $dialog) { throw '열린 카톡 저장창을 감지하지 못했습니다.' }
    $path=Join-Path $directory ('landmaker-kakao-pending-'+[Guid]::NewGuid().ToString('N')+'.txt')
    Save-ExportDialog $dialog $path
    $deadline=[DateTime]::UtcNow.AddSeconds(90)
    $signature='';$stableSince=[DateTime]::UtcNow
    while([DateTime]::UtcNow -lt $deadline) {
        Wait-ExportStep 300
        if(-not [IO.File]::Exists($path)) { continue }
        $file=Get-Item -LiteralPath $path
        $current=[string]$file.Length+'|'+$file.LastWriteTimeUtc.Ticks
        if($current -ne $signature) { $signature=$current;$stableSince=[DateTime]::UtcNow;continue }
        if($file.Length -eq 0 -or ([DateTime]::UtcNow-$stableSince).TotalSeconds -lt 2) { continue }
        # A save dialog still open means the export has not completed.
        if(Find-ExportDialog $processId $rootHandle) { continue }
        try { $raw=Read-CompleteExport $path } catch [IO.IOException] { continue }
        if($raw) {
            # Restore the previous window only while Kakao still owns the foreground.
            if([LandmakerWindowReader]::ForegroundProcess() -eq $processId -and $previousWindow -ne [IntPtr]::Zero) {
                [void][LandmakerWindowReader]::SetForegroundWindow($previousWindow)
            }
            return [PSCustomObject]@{path=$path;raw=$raw}
        }
    }
    throw '내보내기 완료를 90초 안에 확인하지 못했습니다. 생성 중인 파일은 보존했습니다.'
}

$form = New-Object System.Windows.Forms.Form
$form.Text = '랜드메이커 카톡 자동수집 시험판 v4.1 · 대화 저장'
$form.Size = New-Object System.Drawing.Size(820, 630)
$form.StartPosition = 'CenterScreen'
$intro = New-Object System.Windows.Forms.Label
$intro.Text = '업무방을 선택하세요. 5분마다 대화를 내보냅니다. 저장할 때 카톡 창이 잠깐 앞으로 열립니다.'
$intro.SetBounds(15,15,770,40); $form.Controls.Add($intro)
$windows = New-Object System.Windows.Forms.ComboBox
$windows.DropDownStyle = 'DropDownList'; $windows.DisplayMember = 'Title'; $windows.SetBounds(15,65,550,30); $form.Controls.Add($windows)
$reload = New-Object System.Windows.Forms.Button
$reload.Text = '창 목록 새로고침'; $reload.SetBounds(580,63,195,32); $form.Controls.Add($reload)
$room = New-Object System.Windows.Forms.TextBox
$room.SetBounds(15,110,550,30); $form.Controls.Add($room)
$roomLabel = New-Object System.Windows.Forms.Label
$roomLabel.Text = '랜드메이커의 기존 업무방 이름'; $roomLabel.SetBounds(580,113,200,25); $form.Controls.Add($roomLabel)
$copyMode=New-Object System.Windows.Forms.CheckBox
$copyMode.Text='대화 내용 저장 방식 · 입력 중에는 대기 · 대화 기록은 계속 보존'
$copyMode.Checked=$true;$copyMode.Enabled=$false
$copyMode.SetBounds(15,145,760,25);$form.Controls.Add($copyMode)
$start = New-Object System.Windows.Forms.Button
$start.Text = '자동수집 시작'; $start.SetBounds(15,180,175,36); $form.Controls.Add($start)
$stop = New-Object System.Windows.Forms.Button
$stop.Text = '중지'; $stop.Enabled = $false; $stop.SetBounds(205,180,100,36); $form.Controls.Add($stop)
$open = New-Object System.Windows.Forms.Button
$open.Text = '보관 폴더 열기'; $open.SetBounds(320,180,175,36); $form.Controls.Add($open)
$diagnose = New-Object System.Windows.Forms.Button
$diagnose.Text='읽기 진단 저장';$diagnose.SetBounds(510,180,175,36);$form.Controls.Add($diagnose)
$diagnose.Add_Click({
    if ($null -eq $script:diagnostic) { $status.Text='먼저 업무방을 선택하고 자동수집 시작을 누르세요.';return }
    $dialog=New-Object System.Windows.Forms.SaveFileDialog
    $dialog.Filter='JSON (*.json)|*.json';$dialog.FileName='landmaker-kakao-diagnostic.json'
    if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
        $script:diagnostic | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $dialog.FileName -Encoding UTF8
        $status.Text='읽기 진단을 저장했습니다. 이 JSON을 보내주시면 실제 창 구조를 확인할 수 있습니다.'
    }
})
$status = New-Object System.Windows.Forms.Label
$status.Text = '실제 카톡에서 대화 읽기 가능 여부를 먼저 확인합니다.'; $status.SetBounds(15,230,760,50); $form.Controls.Add($status)
$pathLabel = New-Object System.Windows.Forms.TextBox
$pathLabel.Text = $logPath; $pathLabel.ReadOnly = $true; $pathLabel.SetBounds(15,285,760,28); $form.Controls.Add($pathLabel)
$preview = New-Object System.Windows.Forms.TextBox
$preview.Multiline=$true; $preview.ReadOnly=$true; $preview.ScrollBars='Both'; $preview.SetBounds(15,330,760,200); $form.Controls.Add($preview)
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 30000
$script:diagnostic=$null
$script:collecting=$false;$script:reading=$false;$script:nextExport=[DateTime]::MinValue
$script:target = $null; $script:selectedRoom = ''; $script:lastRawHash = ''
$reload.Add_Click({
    $windows.Items.Clear()
    foreach ($process in @(Get-Process -Name 'KakaoTalk' -ErrorAction SilentlyContinue)) {
        $condition = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ProcessIdProperty,[int]$process.Id)
        foreach ($element in [System.Windows.Automation.AutomationElement]::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children,$condition)) {
            try { if ($element.Current.Name) { [void]$windows.Items.Add([PSCustomObject]@{Title=$element.Current.Name;Element=$element}) } } catch {}
        }
    }
    if ($windows.Items.Count) { $windows.SelectedIndex=0 }
    else { $status.Text='PC 카톡 업무방을 별도 창으로 열어주세요.' }
})
$windows.Add_SelectedIndexChanged({ if ($windows.SelectedItem) { $room.Text=$windows.SelectedItem.Title } })
$read = {
    if ($null -eq $script:target -or $script:reading -or -not $script:collecting) { return }
    if([DateTime]::UtcNow -lt $script:nextExport) { return }
    $script:reading=$true
    $export=$null
    try {
        $status.Text='카톡 대화 내보내기 확인 중 · 중지 버튼으로 멈출 수 있습니다.'
        $export=Export-ChatText $script:target $folder
        if($null -eq $export) { $status.Text='키보드 또는 마우스 사용 중 · 입력이 멈춘 뒤 다시 확인합니다.';return }
        $script:nextExport=[DateTime]::UtcNow.AddMinutes(5)
        $candidates=[System.Collections.Generic.List[string]]::new()
        $candidates.Add($export.raw)
        $notes=@([ordered]@{type='KakaoExport';method='Ctrl+S / UIAutomation Save';textLength=$export.raw.Length})
        $copyResult='exported'
        foreach ($candidate in $candidates) {
            if ($script:lastRawHash -and (Hash-Text $candidate) -eq $script:lastRawHash) {
                Commit-Export $export.path $folder
                $status.Text='확인 '+(Get-Date -Format 'HH:mm:ss')+' · 새 대화 대기 중'
                return
            }
        }
        $best='';$bestItems=@();$longest=''
        foreach ($raw in ($candidates | Select-Object -Unique)) {
            if ($raw.Length -gt $longest.Length) { $longest=$raw }
            $items=Read-Messages $raw $script:selectedRoom
            if ($items.Count -gt $bestItems.Count) { $best=$raw;$bestItems=$items }
        }
        $script:diagnostic=[ordered]@{version='4.1-export';copyResult=$copyResult;room=$script:selectedRoom;capturedAt=(Get-Date).ToUniversalTime().ToString('o');controls=$notes;candidateCount=$candidates.Count;candidateLength=$longest.Length;rawPreview=$longest.Substring(0,[Math]::Min(8000,$longest.Length));recognizedMessages=$bestItems.Count}
        if (-not $bestItems.Count) {
            if ($copyResult -in @('busy','clipboard_in_use')) {
                $status.Text='다른 작업의 입력 또는 클립보드 사용 중 · 다음 확인 때 다시 읽습니다.'
                return
            }
            $timer.Stop()
            $start.Enabled=$true;$stop.Enabled=$false;$reload.Enabled=$true;$room.Enabled=$true;$windows.Enabled=$true
            $preview.Text=($script:diagnostic | ConvertTo-Json -Depth 6)
            $status.Text='대화 읽기 실패 · 아래 진단 결과가 표시됩니다. 읽기 진단 저장을 눌러 결과를 보내주세요.'
            return
        }
        Commit-Export $export.path $folder
        $rawHash=Hash-Text $best
        if ($rawHash -eq $script:lastRawHash) { return }
        $preview.Text=$best.Substring([Math]::Max(0,$best.Length-8000))
        $counts=@{}; $added=0
        $stream=[System.IO.File]::Open($logPath,[System.IO.FileMode]::Append,[System.IO.FileAccess]::Write,[System.IO.FileShare]::Read)
        $writer=New-Object System.IO.StreamWriter($stream,$utf8)
        try {
            foreach ($item in $bestItems) {
                $base=Hash-Text (($item.room,$item.date,$item.time,$item.author,$item.text) -join [char]31)
                $occurrence=0; if ($counts.ContainsKey($base)) { $occurrence=$counts[$base] }
                $counts[$base]=$occurrence+1; $key=$base+'-'+$occurrence
                if ($seen.Contains($key)) { continue }
                $item.occurrence=$occurrence
                $entry=[ordered]@{format='landmaker-kakao-live-v1';key=$key;message=$item}
                $writer.WriteLine(($entry | ConvertTo-Json -Depth 5 -Compress)); $writer.Flush()
                [void]$seen.Add($key); $added++
            }
        } finally { $writer.Dispose() }
        $script:lastRawHash=$rawHash
        $status.Text='확인 '+(Get-Date -Format 'HH:mm:ss')+' · 새 대화 '+$added+'건 PC 보관 · 랜드메이커에서 자동수집 파일을 연결하세요.'
    } catch {
        $timer.Stop();$script:collecting=$false
        $start.Enabled=$true;$stop.Enabled=$false;$reload.Enabled=$true;$room.Enabled=$true;$windows.Enabled=$true
        $status.Text='수집 중지 · '+$_.Exception.Message
    } finally { $script:reading=$false }
}
$timer.Add_Tick($read)
$start.Add_Click({
    if (-not $windows.SelectedItem -or -not $room.Text.Trim()) { $status.Text='업무방과 보관할 이름을 선택하세요.'; return }
    $script:collecting=$true;$script:nextExport=[DateTime]::MinValue
    $script:target=$windows.SelectedItem.Element; $script:selectedRoom=$room.Text.Trim(); $script:lastRawHash=''
    $start.Enabled=$false; $stop.Enabled=$true; $reload.Enabled=$false; $room.Enabled=$false; $windows.Enabled=$false
    & $read; if ($stop.Enabled) { $timer.Start() }
})
$stop.Add_Click({ $script:collecting=$false;$timer.Stop();$start.Enabled=$true;$stop.Enabled=$false;$reload.Enabled=$true;$room.Enabled=$true;$windows.Enabled=$true;$status.Text='자동수집을 중지했습니다. 보관한 대화는 파일에 남아 있습니다.' })
$open.Add_Click({ Start-Process explorer.exe -ArgumentList @($folder) })
$form.Add_FormClosing({$script:collecting=$false;$timer.Stop();$timer.Dispose()})
$form.Add_Shown({$reload.PerformClick()})
[void]$form.ShowDialog()
