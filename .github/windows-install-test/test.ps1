<#
Installs TJC Information the way a user does and checks that it works:
browser-marked download, SmartScreen prompt, installer wizard, launch from
Finish and the Start menu, live slide switching, uninstall, and an upgrade
from the previous release that keeps saved data. Windows PowerShell 5.1.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string] $InstallersDir,
  [Parameter(Mandatory = $true)][string] $ResultsDir
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
New-Item -ItemType Directory -Force -Path $ResultsDir | Out-Null
$ResultsDir = (Resolve-Path $ResultsDir).Path
$InstallersDir = (Resolve-Path $InstallersDir).Path
Start-Transcript -Path (Join-Path $ResultsDir 'test.log') -Force | Out-Null

Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class NativeWindows {
  delegate bool EnumProc(IntPtr hwnd, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc callback, IntPtr data);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int count);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hwnd, StringBuilder text, int count);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumProc callback, IntPtr data);
  [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr hwnd);
  [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr hwnd);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll", EntryPoint = "SendMessageTimeoutW")]
  static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam, uint flags, uint timeout, out IntPtr result);
  [DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageTimeoutW")]
  static extern IntPtr SendMessageTimeoutText(IntPtr hwnd, uint msg, IntPtr wParam, StringBuilder text, uint flags, uint timeout, out IntPtr result);

  const uint WM_CLOSE = 0x0010, WM_GETTEXT = 0x000D, WM_COMMAND = 0x0111, BM_GETCHECK = 0x00F0, BM_SETCHECK = 0x00F1, BM_CLICK = 0x00F5, SMTO_ABORTIFHUNG = 2;

  public class Window { public IntPtr Handle; public int ProcessId; public string Title; public string ClassName; }
  public class Control { public IntPtr Handle; public int Id; public string ClassName; public string Text; public bool Visible; public bool Enabled; public int Checked; }

  // Unlike UI Automation's desktop children, EnumWindows also returns immersive
  // windows such as the SmartScreen prompt.
  public static List<Window> Visible() {
    var windows = new List<Window>();
    EnumWindows((hwnd, data) => {
      if (!IsWindowVisible(hwnd)) return true;
      uint pid;
      GetWindowThreadProcessId(hwnd, out pid);
      var title = new StringBuilder(512);
      var className = new StringBuilder(256);
      GetWindowText(hwnd, title, title.Capacity);
      GetClassName(hwnd, className, className.Capacity);
      windows.Add(new Window { Handle = hwnd, ProcessId = (int)pid, Title = title.ToString(), ClassName = className.ToString() });
      return true;
    }, IntPtr.Zero);
    return windows;
  }

  static int Send(IntPtr hwnd, uint msg, int wParam) {
    IntPtr result;
    if (SendMessageTimeout(hwnd, msg, (IntPtr)wParam, IntPtr.Zero, SMTO_ABORTIFHUNG, 2000, out result) == IntPtr.Zero) return -1;
    return (int)result.ToInt64();
  }

  static string Text(IntPtr hwnd) {
    var text = new StringBuilder(1024);
    IntPtr result;
    if (SendMessageTimeoutText(hwnd, WM_GETTEXT, (IntPtr)text.Capacity, text, SMTO_ABORTIFHUNG, 2000, out result) == IntPtr.Zero) return "";
    return text.ToString();
  }

  // Classic dialog controls, such as the NSIS wizard's, which UI Automation may only expose as plain panes.
  public static List<Control> Controls(IntPtr parent) {
    var controls = new List<Control>();
    EnumChildWindows(parent, (hwnd, data) => {
      var className = new StringBuilder(256);
      GetClassName(hwnd, className, className.Capacity);
      var name = className.ToString();
      controls.Add(new Control {
        Handle = hwnd, Id = GetDlgCtrlID(hwnd), ClassName = name, Text = Text(hwnd),
        Visible = IsWindowVisible(hwnd), Enabled = IsWindowEnabled(hwnd), Checked = name == "Button" ? Send(hwnd, BM_GETCHECK, 0) : -1
      });
      return true;
    }, IntPtr.Zero);
    return controls;
  }

  // The WM_COMMAND notification a dialog receives when a user clicks one of its buttons.
  public static bool Click(IntPtr control) {
    return PostMessage(GetParent(control), WM_COMMAND, (IntPtr)(GetDlgCtrlID(control) & 0xFFFF), control);
  }
  public static bool Press(IntPtr button) { return PostMessage(button, BM_CLICK, IntPtr.Zero, IntPtr.Zero); }
  public static void SetCheck(IntPtr button, bool check) { Send(button, BM_SETCHECK, check ? 1 : 0); }
  public static bool Close(IntPtr window) { return PostMessage(window, WM_CLOSE, IntPtr.Zero, IntPtr.Zero); }
}
'@
[void][NativeWindows]::SetProcessDPIAware()

$appName = 'True Jesus Church Information'
$setupTitle = "$appName Setup"
$all = [System.Windows.Automation.Condition]::TrueCondition
$children = [System.Windows.Automation.TreeScope]::Children
$descendants = [System.Windows.Automation.TreeScope]::Descendants
$types = [System.Windows.Automation.ControlType]
$startLink = Join-Path ([Environment]::GetFolderPath('Programs')) "$appName.lnk"
$desktopLink = Join-Path ([Environment]::GetFolderPath('Desktop')) "$appName.lnk"
# Electron names the data folder after package.json's name, not the installer's product name.
$userData = Join-Path $env:APPDATA 'tjc-information'
$summary = [ordered]@{ result = 'failed'; system = ''; error = $null; steps = @() }
$shot = 0

function Step([string] $message) { Write-Host "[$((Get-Date).ToString('HH:mm:ss'))] $message" }

function Add-Result([string] $name, [string] $detail) {
  $script:summary.steps += [ordered]@{ step = $name; detail = $detail }
  Step "PASS $name - $detail"
}

function Save-Screenshot([string] $name) {
  try {
    $bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
    $bitmap = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.CopyFromScreen($bounds.Left, $bounds.Top, 0, 0, $bitmap.Size)
    $script:shot++
    $bitmap.Save((Join-Path $ResultsDir ('{0:D2}-{1}.png' -f $script:shot, $name)), [System.Drawing.Imaging.ImageFormat]::Png)
    $graphics.Dispose()
    $bitmap.Dispose()
  } catch { Step "Screenshot '$name' failed: $($_.Exception.Message)" }
}

function Open-Shell([string] $path) {
  Start-Process cmd.exe -WindowStyle Hidden -ArgumentList ('/d /c start "" "' + $path + '"')
}
function Find-SetupWindows {
  # NSIS adds a trailing space to the wizard's title.
  @([NativeWindows]::Visible() | Where-Object { $_.Title.Trim() -eq $setupTitle })
}
function Get-Controls($handle) { @([NativeWindows]::Controls($handle) | Where-Object { $_.Visible }) }
function Get-Label($control) { "$($control.Text)".Replace('&', '') }
function Get-ControlTexts($controls) { @($controls | Where-Object { $_.Text } | ForEach-Object { Get-Label $_ }) }
function Find-Button($controls, [string] $pattern) {
  $controls | Where-Object { $_.ClassName -eq 'Button' -and (Get-Label $_) -match $pattern } | Select-Object -First 1
}

function Get-Name($element) {
  try { $element.Current.Name } catch { '' }
}

function Write-Windows {
  foreach ($window in [NativeWindows]::Visible()) {
    if ($window.Title -or $window.ClassName -ne 'IME') { Step "  window '$($window.Title)' class '$($window.ClassName)' process '$(Get-ProcessName $window.ProcessId)'" }
  }
}

function Get-AppWindows($ids) {
  # EnumWindows is more reliable than UI Automation's desktop children, which can miss windows.
  @(foreach ($native in [NativeWindows]::Visible()) {
    if ($ids -notcontains $native.ProcessId -or !$native.Title) { continue }
    try { [System.Windows.Automation.AutomationElement]::FromHandle($native.Handle) } catch { }
  })
}

function Get-Names($element) {
  try { @($element.FindAll($descendants, $all) | ForEach-Object { $_.Current.Name } | Where-Object { $_ }) } catch { @() }
}

function Find-Named($parent, [string] $pattern, $controlType = $null) {
  $condition = $all
  if ($controlType) { $condition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, $controlType) }
  try { $elements = $parent.FindAll($descendants, $condition) } catch { return $null }
  foreach ($element in $elements) {
    try { if ($element.Current.Name -match $pattern) { return $element } } catch { }
  }
  $null
}

function Invoke-Element($element) {
  $pattern = $null
  if ($element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) { $pattern.Invoke(); return }
  if ($element.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$pattern)) { $pattern.Toggle(); return }
  if ($element.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pattern)) { $pattern.Select(); return }
  throw "No supported action for '$($element.Current.Name)'"
}

function Get-ProcessName([int] $id) {
  try { (Get-Process -Id $id -ErrorAction Stop).ProcessName } catch { '' }
}

function Get-InstalledExe {
  if (Test-Path $startLink) { (New-Object -ComObject WScript.Shell).CreateShortcut($startLink).TargetPath }
}

function Get-AppIds([string] $exe) {
  @(Get-Process | Where-Object { $_.Path -and $_.Path -eq $exe } | ForEach-Object { $_.Id })
}

function Get-UninstallEntry {
  $keys = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
  foreach ($key in $keys) {
    $entry = Get-ItemProperty $key -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like "$appName*" } | Select-Object -First 1
    if ($entry) { return $entry }
  }
  $null
}

function Get-Installer([string] $folder) {
  $file = Get-ChildItem (Join-Path $InstallersDir $folder) -Filter '*-win-x64.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
  if (!$file) { return $null }
  if ($file.Name -notmatch '-(\d+\.\d+\.\d+(-rc\.\d+)?)-win-x64\.exe$') { throw "Unexpected installer name $($file.Name)" }
  $version = $Matches[1]
  $hash = (Get-FileHash $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  Step "Installer $folder`: $($file.Name), $($file.Length) bytes, SHA-256 $hash"
  [pscustomobject]@{ Path = $file.FullName; Name = $file.Name; Version = $version }
}

function Write-SystemInfo {
  $os = Get-CimInstance Win32_OperatingSystem
  $cv = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
  $release = $cv.DisplayVersion
  if (!$release) { $release = $cv.ReleaseId }
  $script:summary.system = "$($os.Caption) $release (build $($cv.CurrentBuild).$($cv.UBR), $($os.OSArchitecture))"
  $principal = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
  $smartScreen = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer' -ErrorAction SilentlyContinue).SmartScreenEnabled
  $policy = (Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\System' -ErrorAction SilentlyContinue).EnableSmartScreen
  $sac = (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' -ErrorAction SilentlyContinue).VerifiedAndReputablePolicyState
  $screens = @([System.Windows.Forms.Screen]::AllScreens | ForEach-Object { "$($_.Bounds.Width)x$($_.Bounds.Height)" }) -join ', '
  Step "System: $($script:summary.system); PowerShell $env:PROCESSOR_ARCHITECTURE; user $env:USERNAME; administrator token: $($principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))"
  Step "SmartScreen setting: '$smartScreen', policy: '$policy', Smart App Control state: '$sac', screens: $screens"
}

function Copy-AsDownload($installer) {
  $downloads = Join-Path $env:USERPROFILE 'Downloads'
  New-Item -ItemType Directory -Force -Path $downloads | Out-Null
  $target = Join-Path $downloads $installer.Name
  Copy-Item -LiteralPath $installer.Path -Destination $target -Force
  $url = "https://github.com/calebchanwy/tjc-information/releases/download/v$($installer.Version)/$($installer.Name)"
  Set-Content -LiteralPath $target -Stream Zone.Identifier -Value @('[ZoneTransfer]', 'ZoneId=3', 'ReferrerUrl=https://github.com/calebchanwy/tjc-information/releases', "HostUrl=$url")
  Step "Copied installer to $target with the Internet zone mark a browser adds"
  $target
}

function Approve-SecurityPrompt {
  foreach ($native in [NativeWindows]::Visible()) {
    $process = Get-ProcessName $native.ProcessId
    $named = $native.Title -match 'Windows protected your PC|SmartScreen|Security Warning'
    if (!$named -and $process -ne 'smartscreen') { continue }
    if ($native.ClassName -eq '#32770') {
      $controls = Get-Controls $native.Handle
      $runButton = Find-Button $controls '^Run$'
      if (!$runButton) { continue }
      Step "Security prompt '$($native.Title)' from process '$process': $((Get-ControlTexts $controls) -join ' | ')"
      Save-Screenshot 'security-prompt'
      [void][NativeWindows]::Click($runButton.Handle)
      Step "Approved security prompt: $($native.Title) -> Run"
      return "$($native.Title) -> Run"
    }
    try {
      $window = [System.Windows.Automation.AutomationElement]::FromHandle($native.Handle)
      $name = $window.Current.Name
    } catch { continue }
    $more = Find-Named $window '^More info$'
    $run = Find-Named $window '^Run anyway$' $types::Button
    if (!$run) { $run = Find-Named $window '^Run$' $types::Button }
    if (!$named -and !$more -and !$run) { continue }
    Step "Security prompt '$name' from process '$process': $((Get-Names $window) -join ' | ')"
    Save-Screenshot 'security-prompt'
    $path = $name
    if ($more -and !$run) {
      Invoke-Element $more
      Start-Sleep 2
      $path += ' -> More info'
      Step "After More info: $((Get-Names $window) -join ' | ')"
      Save-Screenshot 'security-prompt-more-info'
      $run = Find-Named $window '^Run anyway$' $types::Button
    }
    if (!$run) { throw "Security prompt offered no way to run the installer: $((Get-Names $window) -join ' | ')" }
    $path += " -> $($run.Current.Name)"
    Invoke-Element $run
    Step "Approved security prompt: $path"
    return $path
  }
  $null
}

function Get-PageTitle($controls) {
  # Modern UI shows the title of welcome and finish pages in control 1201 and other pages' titles in the header (1037).
  $title = $controls | Where-Object { $_.Id -eq 1201 -and $_.ClassName -eq 'Static' -and $_.Text } | Select-Object -First 1
  if (!$title) { $title = $controls | Where-Object { $_.Id -eq 1037 -and $_.Text } | Select-Object -First 1 }
  "$($title.Text)"
}

function Install-WithWizard($download, [string] $label) {
  $processName = [IO.Path]::GetFileNameWithoutExtension($download)
  # Explorer opens the file the way a double-click does, including the SmartScreen check;
  # cmd's start skips that check, so it is only a fallback for sessions without a usable Explorer.
  Step "Opening $download with Explorer, as a double-click does"
  Start-Process explorer.exe -ArgumentList ('"' + $download + '"')
  $launch = 'Explorer'
  $opened = Get-Date
  $started = $false
  $listed = $false
  $deadline = (Get-Date).AddMinutes(8)
  $seen = $false
  $page = $null
  $actedOn = $null
  $actedAt = Get-Date
  $pages = New-Object System.Collections.ArrayList
  $prompts = New-Object System.Collections.ArrayList
  $runAfterFinish = $null
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 800
    $prompt = Approve-SecurityPrompt
    if ($prompt) {
      if ($prompts -notcontains $prompt) { [void]$prompts.Add($prompt) }
      continue
    }
    if (!$started -and (Get-Process -Name $processName -ErrorAction SilentlyContinue)) {
      $started = $true
      Step "Installer process started after $([int]((Get-Date) - $opened).TotalSeconds) seconds"
    }
    if (!$started -and $launch -eq 'Explorer' -and $prompts.Count -eq 0 -and ((Get-Date) - $opened).TotalSeconds -gt 45) {
      Step 'Explorer did not open the installer within 45 seconds; visible windows:'
      Write-Windows
      Save-Screenshot "$label-explorer"
      Step "Opening $download with cmd's start instead (no SmartScreen check)"
      Open-Shell $download
      $launch = "cmd start"
      $opened = Get-Date
    }
    $setups = @(Find-SetupWindows)
    if (!$seen -and !$listed -and ((Get-Date) - $opened).TotalSeconds -gt 45) {
      $listed = $true
      Step 'No installer window after 45 seconds; visible windows:'
      Write-Windows
      Save-Screenshot "$label-waiting"
    }
    if ($setups.Count -eq 0) {
      if ($seen -and !(Get-Process -Name $processName -ErrorAction SilentlyContinue)) { break }
      continue
    }
    $seen = $true
    $setup = $null
    foreach ($candidate in $setups) {
      $controls = Get-Controls $candidate.Handle
      # The wizard hosts each page in a child dialog; an installer message box has none.
      if ($controls | Where-Object { $_.ClassName -eq '#32770' }) {
        $setup = $candidate
        $setupControls = $controls
        break
      }
      if ($controls | Where-Object { $_.ClassName -eq 'Button' }) {
        Save-Screenshot "$label-installer-message"
        throw "Installer showed a message: $((Get-ControlTexts $controls) -join ' | ')"
      }
    }
    if (!$setup) { continue }
    $main = $setupControls | Where-Object { $_.ClassName -eq 'Button' -and $_.Id -eq 1 } | Select-Object -First 1
    if (!$main) { continue }
    $title = Get-PageTitle $setupControls
    $pageKey = "$title|$(Get-Label $main)"
    if ($pageKey -ne $page) {
      $page = $pageKey
      [void]$pages.Add($title)
      Step "Installer page '$title': $((Get-ControlTexts $setupControls) -join ' | ')"
      Save-Screenshot "$label-installer"
    }
    if (!$main.Enabled -or ($page -eq $actedOn -and ((Get-Date) - $actedAt).TotalSeconds -lt 15)) { continue }

    $onlyMe = Find-Button $setupControls '^Only for me'
    if ($onlyMe) {
      if ($onlyMe.Checked -eq 1) { Step "'$(Get-Label $onlyMe)' is selected" }
      else {
        Step "Selecting '$(Get-Label $onlyMe)'"
        $allUsers = Find-Button $setupControls '^Anyone who uses this computer'
        if ($allUsers) { [NativeWindows]::SetCheck($allUsers.Handle, $false) }
        [NativeWindows]::SetCheck($onlyMe.Handle, $true)
        [void][NativeWindows]::Click($onlyMe.Handle)
        Start-Sleep 1
        $onlyMe = Find-Button (Get-Controls $setup.Handle) '^Only for me'
        if ($onlyMe.Checked -ne 1) { throw "Could not select '$(Get-Label $onlyMe)'" }
      }
    }
    $buttonName = Get-Label $main
    if ($buttonName -notmatch '^(Next >|Install|Finish|Close)$') { throw "Unexpected installer button '$buttonName' on page '$title'" }
    if ($buttonName -eq 'Finish') {
      $runBox = Find-Button $setupControls "^Run $appName"
      if ($runBox) {
        $runAfterFinish = $runBox.Checked -eq 1
        Step "'$(Get-Label $runBox)' checked by default: $runAfterFinish"
      }
    }
    Step "Selecting '$buttonName'"
    if (![NativeWindows]::Click($main.Handle)) { throw "Could not select '$buttonName'" }
    $actedOn = $page
    $actedAt = Get-Date
  }
  if ((Get-Date) -ge $deadline) {
    Save-Screenshot "$label-installer-timeout"
    Write-Windows
    throw 'Installer did not finish within 8 minutes'
  }
  if (!$seen) { throw 'Installer window never appeared' }
  $promptText = 'none shown'
  if ($prompts.Count) { $promptText = $prompts -join '; ' }
  Add-Result "$label wizard" "opened with $launch; security prompt: $promptText; pages: $(($pages | Where-Object { $_ }) -join ' -> ')"
  [pscustomobject]@{ RunAfterFinish = $runAfterFinish }
}

function Install-Silently($installer) {
  Step "Installing $($installer.Name) silently"
  $process = Start-Process -FilePath $installer.Path -ArgumentList '/S' -PassThru
  if (!$process.WaitForExit(180000)) { throw "Silent install of $($installer.Name) timed out" }
  if ($process.ExitCode -ne 0) { throw "Silent install of $($installer.Name) exited with $($process.ExitCode)" }
}

function Assert-Installed([string] $version) {
  if (!(Test-Path $startLink)) { throw 'Missing Start menu shortcut' }
  $exe = Get-InstalledExe
  $actual = (Get-Item -LiteralPath $exe).VersionInfo.ProductVersion
  if ($actual -ne $version -and $actual -ne "$version.0") { throw "Installed version is $actual, expected $version" }
  if (!(Test-Path (Join-Path (Split-Path $exe) 'resources\app.asar'))) { throw 'Missing application package' }
  $entry = Get-UninstallEntry
  if (!$entry -or $entry.DisplayVersion -ne $version) { throw "Installed apps entry is missing or not version $version" }
  Add-Result "Installed $version" "$exe; Start menu shortcut; desktop shortcut: $(Test-Path $desktopLink); Installed apps entry '$($entry.DisplayName)' $($entry.DisplayVersion)"
  $exe
}

function Find-AppDialogs($windows) {
  $dialogs = @()
  $condition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ClassNameProperty, '#32770')
  foreach ($window in $windows) {
    try {
      if ($window.Current.ClassName -eq '#32770') { $dialogs += $window }
      $dialogs += @($window.FindAll($children, $condition))
    } catch { }
  }
  $dialogs
}

function Wait-App([string] $exe, [string] $label, [int] $seconds = 90) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep 1
    $ids = Get-AppIds $exe
    if (!$ids.Count) { continue }
    foreach ($dialog in ([NativeWindows]::Visible() | Where-Object { $ids -contains $_.ProcessId -and $_.ClassName -eq '#32770' })) {
      $texts = @(Get-ControlTexts (Get-Controls $dialog.Handle))
      try { $texts = @(Get-Names ([System.Windows.Automation.AutomationElement]::FromHandle($dialog.Handle))) + $texts | Select-Object -Unique } catch { }
      if ($dialog.Title -ne 'Update available') {
        Save-Screenshot 'app-dialog'
        throw "Unexpected app dialog '$($dialog.Title)': $($texts -join ' | ')"
      }
      Step "Dismissing update prompt with Later: $($texts -join ' | ')"
      $later = Find-Button (Get-Controls $dialog.Handle) '^Later'
      if ($later) { [void][NativeWindows]::Press($later.Handle) }
      for ($i = 0; $i -lt 10 -and [NativeWindows]::IsWindow($dialog.Handle); $i++) { Start-Sleep -Milliseconds 500 }
      # Closing the prompt also answers Later, its cancel choice.
      if ([NativeWindows]::IsWindow($dialog.Handle)) { [void][NativeWindows]::Close($dialog.Handle) }
    }
    $windows = Get-AppWindows $ids
    $admin = $windows | Where-Object { (Get-Name $_) -like '*Control Center*' } | Select-Object -First 1
    $projector = $windows | Where-Object { (Get-Name $_) -eq 'Projector' } | Select-Object -First 1
    if ($admin -and $projector) {
      Step "$label`: windows '$($admin.Current.Name)' and '$($projector.Current.Name)' are open"
      return [pscustomobject]@{ Ids = $ids; Admin = $admin; Projector = $projector }
    }
  }
  Save-Screenshot 'app-missing-windows'
  Write-Windows
  throw "$label`: Control Center and Projector windows did not appear within $seconds seconds"
}

function Test-App([string] $exe, [string] $label, [string] $shotName) {
  $app = Wait-App $exe $label
  $projector = $app.Projector
  for ($i = 0; $i -lt 20; $i++) {
    $output = Get-Names $projector
    if ($output -match 'Welcome To') { break }
    Start-Sleep 1
  }
  if (!($output -match 'Welcome To')) { throw "$label`: projector did not show the Welcome slide: $($output -join ' ')" }
  Save-Screenshot "$shotName-welcome"
  $projectorWindow = $projector.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern)
  $projectorWindow.SetWindowVisualState([System.Windows.Automation.WindowVisualState]::Minimized)
  Start-Sleep 1
  [void](New-Object -ComObject WScript.Shell).AppActivate($app.Admin.Current.Name)
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep 1
    $admin = Get-AppWindows $app.Ids | Where-Object { (Get-Name $_) -like '*Control Center*' } | Select-Object -First 1
    $labels = Get-Names $admin
    if ($labels -contains 'Show Prayer requests') { break }
  }
  if (!($labels -contains 'Show Prayer requests')) { throw "$label`: Control Center controls did not load" }
  if (($labels -join ' ') -match 'Unable to load|could not be saved|could not be restored|could not be loaded') { throw "$label`: Control Center reported an error: $($labels -join ' ')" }
  Save-Screenshot "$shotName-control-center"
  Invoke-Element (Find-Named $admin '^Show Prayer requests$')
  for ($i = 0; $i -lt 10; $i++) {
    Start-Sleep 1
    $labels = Get-Names $admin
    if ($labels -match 'Live: Prayer requests') { break }
  }
  $projectorWindow.SetWindowVisualState([System.Windows.Automation.WindowVisualState]::Normal)
  for ($i = 0; $i -lt 10; $i++) {
    Start-Sleep 1
    $output = Get-Names $projector
    if ($output -match 'PRAYER REQUESTS') { break }
  }
  Save-Screenshot "$shotName-prayer-requests"
  if (!($labels -match 'Live: Prayer requests') -or !($output -match 'PRAYER REQUESTS')) { throw "$label`: switching the projector to Prayer requests failed" }
  if (Find-AppDialogs (Get-AppWindows $app.Ids)) { throw "$label`: unexpected app dialog" }
  Add-Result $label 'Control Center and Projector opened; Welcome slide shown; Prayer requests sent live and rendered'
}

function Close-App([string] $exe) {
  $windows = Get-AppWindows (Get-AppIds $exe)
  foreach ($window in ($windows | Sort-Object { (Get-Name $_) -like '*Control Center*' })) {
    try { $window.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern).Close() } catch { }
    Start-Sleep 1
  }
  for ($i = 0; $i -lt 30 -and (Get-AppIds $exe).Count; $i++) { Start-Sleep 1 }
  if ((Get-AppIds $exe).Count) {
    Step 'App was still running 30 seconds after closing its windows; stopping it'
    Get-AppIds $exe | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }
  } else { Step 'App exited after closing its windows' }
}

function Uninstall-App {
  $entry = Get-UninstallEntry
  $command = $entry.QuietUninstallString
  if (!$command) { $command = "$($entry.UninstallString) /S" }
  if ($command -notmatch '^"([^"]+)"\s*(.+)$') { throw "Unexpected uninstall command: $command" }
  $uninstaller = $Matches[1]
  $arguments = $Matches[2]
  $exe = Get-InstalledExe
  Step "Uninstalling with: $command"
  $process = Start-Process -FilePath $uninstaller -ArgumentList $arguments -PassThru
  [void]$process.WaitForExit(120000)
  for ($i = 0; $i -lt 90 -and ((Get-UninstallEntry) -or (Test-Path $exe) -or (Test-Path $startLink)); $i++) { Start-Sleep 1 }
  if ((Get-UninstallEntry) -or (Test-Path $exe) -or (Test-Path $startLink)) { throw 'Uninstall left the app, shortcut or Installed apps entry behind' }
  Add-Result 'Uninstalled' "app, Start menu shortcut and Installed apps entry removed; user data kept: $(Test-Path $userData)"
}

$exitCode = 1
try {
  Write-SystemInfo
  $current = Get-Installer 'current'
  if (!$current) { throw "No installer in $InstallersDir\current" }
  $previous = Get-Installer 'previous'
  if (Get-UninstallEntry) { throw 'The app is already installed; the test needs a clean user profile' }

  $wizard = Install-WithWizard (Copy-AsDownload $current) 'clean-install'
  $exe = Assert-Installed $current.Version
  if (!$wizard.RunAfterFinish) { throw 'The Finish page did not offer to open the app by default' }
  Test-App $exe 'Clean install, opened from Finish' 'clean-install'
  Close-App $exe
  Open-Shell $startLink
  Test-App $exe 'Opened from the Start menu' 'start-menu'
  Close-App $exe

  if ($previous) {
    Uninstall-App
    Install-Silently $previous
    $exe = Assert-Installed $previous.Version
    Open-Shell $startLink
    [void](Wait-App $exe "Previous version $($previous.Version)")
    Close-App $exe
    $settingsFile = Join-Path $userData 'device-settings.json'
    [IO.File]::WriteAllText($settingsFile, '{ "projectorDisplayId": null, "projectorAspectRatio": "4:3" }')
    $storage = @(Get-ChildItem (Join-Path $userData 'Local Storage') -Recurse -File -ErrorAction SilentlyContinue).Count
    Step "Saved a 4:3 projector preference; Local Storage files before upgrade: $storage"

    [void](Install-WithWizard (Copy-AsDownload $current) 'upgrade')
    $exe = Assert-Installed $current.Version
    Test-App $exe "Upgrade from $($previous.Version), opened from Finish" 'upgrade'
    $settings = Get-Content $settingsFile -Raw | ConvertFrom-Json
    $after = @(Get-ChildItem (Join-Path $userData 'Local Storage') -Recurse -File -ErrorAction SilentlyContinue).Count
    if ($settings.projectorAspectRatio -ne '4:3' -or ($storage -and !$after)) { throw 'Upgrade did not keep saved settings' }
    Add-Result 'Saved data kept after upgrade' "projector aspect ratio still $($settings.projectorAspectRatio); Local Storage files: $after"
    Close-App $exe
  } else {
    Step 'No previous release installer; skipping the upgrade check'
  }
  $summary.result = 'passed'
  $exitCode = 0
} catch {
  $summary.error = "$($_.Exception.Message) ($($_.InvocationInfo.PositionMessage -replace '\s+', ' '))"
  Step "FAIL $($summary.error)"
  Save-Screenshot 'failure'
  Write-Windows
} finally {
  [IO.File]::WriteAllText((Join-Path $ResultsDir 'summary.json'), ($summary | ConvertTo-Json -Depth 5))
  $lines = @("### $($summary.system)", '', "Result: **$($summary.result.ToUpper())**", '')
  $lines += @($summary.steps | ForEach-Object { "- **$($_.step)**: $($_.detail)" })
  if ($summary.error) { $lines += "- **Error**: $($summary.error)" }
  [IO.File]::WriteAllText((Join-Path $ResultsDir 'summary.md'), ($lines -join "`n") + "`n")
  Stop-Transcript | Out-Null
}
exit $exitCode
