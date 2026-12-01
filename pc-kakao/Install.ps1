$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
try {
    $destination = Join-Path $env:LOCALAPPDATA 'LandmakerKakao'
    New-Item -ItemType Directory -Path $destination -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'LandmakerKakao.ps1') -Destination (Join-Path $destination 'LandmakerKakao.ps1') -Force
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) '랜드메이커 카톡 자동수집.lnk'))
    $shortcut.TargetPath = Join-Path $PSHOME 'powershell.exe'
    $shortcut.Arguments = '-NoLogo -NoProfile -STA -ExecutionPolicy Bypass -File "' + (Join-Path $destination 'LandmakerKakao.ps1') + '"'
    $shortcut.WorkingDirectory = $destination
    $shortcut.Save()
    [System.Windows.Forms.MessageBox]::Show('설치했습니다. 바탕화면의 랜드메이커 카톡 점검을 실행하세요. 업무방을 선택하고 자동수집 시작을 누른 뒤, 랜드메이커에서 문서 폴더의 LandmakerKakao 안에 있는 자동수집 파일을 연결하세요. 실제 대화 읽기 가능 여부는 실행 화면에서 확인해야 합니다.', '랜드메이커') | Out-Null
} catch { [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, '설치 실패') | Out-Null; exit 1 }
