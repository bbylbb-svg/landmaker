$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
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
    foreach ($line in ($raw -split "\r?\n")) {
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
$form.Text = '랜드메이커 카톡 자동수집 시험판'
$form.Size = New-Object System.Drawing.Size(820, 590)
$form.StartPosition = 'CenterScreen'
$intro = New-Object System.Windows.Forms.Label
$intro.Text = '업무방을 별도 창으로 열고 선택하세요. 시작 후 10초마다 읽을 수 있는 새 글을 PC에 보관합니다.'
$intro.SetBounds(15,15,770,40); $form.Controls.Add($intro)
$windows = New-Object System.Windows.Forms.ComboBox
$windows.DropDownStyle = 'DropDownList'; $windows.DisplayMember = 'Title'; $windows.SetBounds(15,65,550,30); $form.Controls.Add($windows)
$reload = New-Object System.Windows.Forms.Button
$reload.Text = '창 목록 새로고침'; $reload.SetBounds(580,63,195,32); $form.Controls.Add($reload)
$room = New-Object System.Windows.Forms.TextBox
$room.SetBounds(15,110,550,30); $form.Controls.Add($room)
$roomLabel = New-Object System.Windows.Forms.Label
$roomLabel.Text = '랜드메이커의 기존 업무방 이름'; $roomLabel.SetBounds(580,113,200,25); $form.Controls.Add($roomLabel)
$start = New-Object System.Windows.Forms.Button
$start.Text = '자동수집 시작'; $start.SetBounds(15,155,175,36); $form.Controls.Add($start)
$stop = New-Object System.Windows.Forms.Button
$stop.Text = '중지'; $stop.Enabled = $false; $stop.SetBounds(205,155,100,36); $form.Controls.Add($stop)
$open = New-Object System.Windows.Forms.Button
$open.Text = '보관 폴더 열기'; $open.SetBounds(320,155,175,36); $form.Controls.Add($open)
$status = New-Object System.Windows.Forms.Label
$status.Text = '실제 카톡에서 대화 읽기 가능 여부를 먼저 확인합니다.'; $status.SetBounds(15,205,760,50); $form.Controls.Add($status)
$pathLabel = New-Object System.Windows.Forms.TextBox
$pathLabel.Text = $logPath; $pathLabel.ReadOnly = $true; $pathLabel.SetBounds(15,260,760,28); $form.Controls.Add($pathLabel)
$preview = New-Object System.Windows.Forms.TextBox
$preview.Multiline=$true; $preview.ReadOnly=$true; $preview.ScrollBars='Both'; $preview.SetBounds(15,305,760,200); $form.Controls.Add($preview)
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 10000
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
        $condition=[System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::IsTextPatternAvailableProperty,$true)
        $nodes=$script:target.FindAll([System.Windows.Automation.TreeScope]::Descendants,$condition)
        $best=''; $bestItems=@()
        for ($i=0;$i -lt [Math]::Min($nodes.Count,50);$i++) {
            $node=$nodes.Item($i)
            if ($node.Current.ControlType -eq [System.Windows.Automation.ControlType]::Edit) { continue }
            try {
                $pattern=$node.GetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern)
                $raw=$pattern.DocumentRange.GetText(200000)
                $items=Read-Messages $raw $script:selectedRoom
                if ($items.Count -gt $bestItems.Count) { $best=$raw; $bestItems=$items }
            } catch {}
        }
        if (-not $bestItems.Count) {
            $status.Text='대화 형식을 읽지 못했습니다. 이 PC에서는 자동수집을 확인하지 못했어요. 기존 TXT 가져오기를 이용할 수 있습니다.'
            $preview.Text=''; return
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
    & $read; $timer.Start()
})
$stop.Add_Click({ $timer.Stop();$start.Enabled=$true;$stop.Enabled=$false;$reload.Enabled=$true;$room.Enabled=$true;$windows.Enabled=$true;$status.Text='자동수집을 중지했습니다. 보관한 대화는 파일에 남아 있습니다.' })
$open.Add_Click({ Start-Process explorer.exe -ArgumentList @($folder) })
$form.Add_FormClosing({$timer.Stop();$timer.Dispose()})
$form.Add_Shown({$reload.PerformClick()})
[void]$form.ShowDialog()
