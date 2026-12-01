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
    [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    private static extern bool PostMessage(IntPtr h,uint message,UIntPtr w,IntPtr p);
    private static bool Key(IntPtr h,uint message,int key,int scan,bool up) {
        int flags=1|(scan<<16);
        if(up)flags|=unchecked((int)0xC0000000);
        return PostMessage(h,message,new UIntPtr((uint)key),new IntPtr(flags));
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
            // Posted keys must pass through the target message loop before Ctrl is restored.
            // This is a bounded wait; it does not activate or focus another window.
            var wait=Stopwatch.StartNew();
            while(wait.ElapsedMilliseconds<800) {
                if(GetClipboardSequenceNumber()!=before&&OwnsClipboard(root))return "copied";
                System.Threading.Thread.Sleep(10);
            }
            return "clipboard_unchanged";
        } finally {
            SetKeyboardState(saved);
            if(attached)AttachThreadInput(current,target,false);
        }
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
$form = New-Object System.Windows.Forms.Form
$form.Text = '랜드메이커 카톡 자동수집 시험판 v3.1'
$form.Size = New-Object System.Drawing.Size(820, 630)
$form.StartPosition = 'CenterScreen'
$intro = New-Object System.Windows.Forms.Label
$intro.Text = '업무방을 별도 창으로 열고 선택하세요. 시작 후 30초마다 읽을 수 있는 새 글을 PC에 보관합니다.'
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
$copyMode.Text='대화 목록 복사 방식 사용 (클립보드를 잠시 사용하고 복원)'
$copyMode.Checked=$true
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
    if ($null -eq $script:target) { return }
    try {
        $candidates=[System.Collections.Generic.List[string]]::new()
        $notes=[System.Collections.Generic.List[object]]::new()
        $all=$script:target.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
        $names=[System.Collections.Generic.List[string]]::new()
        for ($i=0;$i -lt [Math]::Min($all.Count,300);$i++) {
            $node=$all.Item($i)
            try {
                if ($node.Current.IsPassword) { continue }
                $type=$node.Current.ControlType
                if ($type -eq [System.Windows.Automation.ControlType]::Edit -or $node.Current.ClassName -match '(?i)richedit') { continue }
                $info=[ordered]@{type=$type.ProgrammaticName;class=$node.Current.ClassName;textLength=0;method='none'}
                $pattern=$null
                if ($node.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern,[ref]$pattern)) {
                    $raw=$pattern.DocumentRange.GetText(200000)
                    if ($raw.Trim()) { $candidates.Add($raw); $info.textLength=$raw.Length; $info.method='TextPattern' }
                }
                $pattern=$null
                if ($node.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$pattern) -and $pattern.Current.IsReadOnly) {
                    $raw=$pattern.Current.Value
                    if ($raw -and $raw.Trim()) { $candidates.Add($raw); $info.textLength=[Math]::Max($info.textLength,$raw.Length);$info.method+=' ValuePattern' }
                }
                if ($type -eq [System.Windows.Automation.ControlType]::Text -and $node.Current.Name) { $names.Add($node.Current.Name) }
                $notes.Add($info)
            } catch {}
        }
        if ($names.Count) { $candidates.Add(($names -join [Environment]::NewLine)) }
        $nativeParts=[LandmakerWindowReader]::Read([IntPtr]$script:target.Current.NativeWindowHandle)
        foreach ($part in $nativeParts) {
            $notes.Add([ordered]@{type='Win32';class=$part.ClassName;textLength=$part.Text.Length;inputSkipped=$part.InputSkipped;method='WM_GETTEXT'})
            if ($part.Text.Trim()) { $candidates.Add($part.Text) }
        }
        $copyResult='disabled'
        if ($copyMode.Checked) {
            $snapshot=New-Object System.Windows.Forms.DataObject
            $hadClipboard=$false;$allowed=$true;$copiedSequence=0;$beforeCopy=0
            try {
                $original=[System.Windows.Forms.Clipboard]::GetDataObject()
                if ($null -ne $original) {
                    foreach ($format in $original.GetFormats($false)) {
                        $value=$original.GetData($format,$false)
                        if ($null -ne $value) {
                            if ($value -is [System.IO.Stream]) {
                                if ($value.Length -gt 2097152) { $allowed=$false;break }
                                $bytes=New-Object byte[] ([int]$value.Length)
                                $position=$value.Position;$value.Position=0
                                [void]$value.Read($bytes,0,$bytes.Length);$value.Position=$position
                                $value=[System.IO.MemoryStream]::new($bytes)
                            }
                            if ($value -is [string] -and $value.Length -gt 2097152) { $allowed=$false;break }
                            if ($value -is [byte[]]) {
                                if ($value.Length -gt 2097152) { $allowed=$false;break }
                                $value=$value.Clone()
                            } elseif ($value -is [System.Drawing.Image]) {
                                $value=$value.Clone()
                            } elseif ($value -isnot [string] -and $value -isnot [System.IO.MemoryStream] -and $value -isnot [int] -and $value -isnot [long] -and $value -isnot [string[]]) {
                                $allowed=$false;break
                            }
                            $snapshot.SetData($format,$false,$value);$hadClipboard=$true
                        }
                    }
                }
                if ($allowed) {
                    $beforeCopy=[LandmakerWindowReader]::GetClipboardSequenceNumber()
                    $copyResult=[LandmakerWindowReader]::CopyList([IntPtr]$script:target.Current.NativeWindowHandle)
                    if ($copyResult -eq 'copied') {
                        $copiedSequence=[LandmakerWindowReader]::GetClipboardSequenceNumber()
                        $copiedText=[System.Windows.Forms.Clipboard]::GetText()
                        if ($copiedText.Trim()) { $candidates.Add($copiedText) }
                        $notes.Add([ordered]@{type='KakaoChatList';class='EVA_VH_ListControl_Dblclk';method='Ctrl+A/C';textLength=$copiedText.Length})
                    }
                } else { $copyResult='clipboard_in_use' }
            } catch { $copyResult='clipboard_error: '+$_.Exception.Message }
            finally {
                if (-not $copiedSequence -and $beforeCopy -and [LandmakerWindowReader]::GetClipboardSequenceNumber() -ne $beforeCopy -and [LandmakerWindowReader]::OwnsClipboard([IntPtr]$script:target.Current.NativeWindowHandle)) {
                    $copiedSequence=[LandmakerWindowReader]::GetClipboardSequenceNumber()
                }
                if ($copiedSequence -and [LandmakerWindowReader]::GetClipboardSequenceNumber() -eq $copiedSequence -and [LandmakerWindowReader]::OwnsClipboard([IntPtr]$script:target.Current.NativeWindowHandle)) {
                    try {
                        if ($hadClipboard) { [System.Windows.Forms.Clipboard]::SetDataObject($snapshot,$true) }
                        else { [System.Windows.Forms.Clipboard]::Clear() }
                    } catch { $copyResult+='; clipboard_restore_failed' }
                }
            }
        }
        foreach ($candidate in $candidates) {
            if ($script:lastRawHash -and (Hash-Text $candidate) -eq $script:lastRawHash) {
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
        $script:diagnostic=[ordered]@{version='3.1';copyResult=$copyResult;room=$script:selectedRoom;capturedAt=(Get-Date).ToUniversalTime().ToString('o');controls=$notes;candidateCount=$candidates.Count;candidateLength=$longest.Length;rawPreview=$longest.Substring(0,[Math]::Min(8000,$longest.Length));recognizedMessages=$bestItems.Count}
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
    } catch { $status.Text='읽기 대기 · 업무방 창이 열려 있는지 확인하세요. '+$_.Exception.Message }
}
$timer.Add_Tick($read)
$start.Add_Click({
    if (-not $windows.SelectedItem -or -not $room.Text.Trim()) { $status.Text='업무방과 보관할 이름을 선택하세요.'; return }
    $script:target=$windows.SelectedItem.Element; $script:selectedRoom=$room.Text.Trim(); $script:lastRawHash=''
    $start.Enabled=$false; $stop.Enabled=$true; $reload.Enabled=$false; $room.Enabled=$false; $windows.Enabled=$false
    & $read; if ($stop.Enabled) { $timer.Start() }
})
$stop.Add_Click({ $timer.Stop();$start.Enabled=$true;$stop.Enabled=$false;$reload.Enabled=$true;$room.Enabled=$true;$windows.Enabled=$true;$status.Text='자동수집을 중지했습니다. 보관한 대화는 파일에 남아 있습니다.' })
$open.Add_Click({ Start-Process explorer.exe -ArgumentList @($folder) })
$form.Add_FormClosing({$timer.Stop();$timer.Dispose()})
$form.Add_Shown({$reload.PerformClick()})
[void]$form.ShowDialog()
