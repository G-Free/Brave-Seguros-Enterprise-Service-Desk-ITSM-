/*!
 * BRAVE Enterprise Service Desk (ITSM)
 * Copyright (c) 2026 Geiger Lucas Contreiras Carlos. Todos os direitos reservados.
 *
 * Software proprietário e confidencial. É proibida a cópia, reprodução, modificação,
 * distribuição, sublicenciamento ou utilização, total ou parcial, sem autorização
 * prévia e por escrito do titular. Consulte o ficheiro LICENSE.
 */

/** Version of the PowerShell inventory agent served by GET /api/inventory/agent-script. */
export const INVENTORY_AGENT_VERSION = '1.0.0';

/**
 * Windows PowerShell 5.1+ agent. Kept as a string so it ships inside the server bundle.
 * String.raw keeps the backslashes of registry paths; the script must not contain backticks
 * or a dollar sign followed by an opening brace (they would end or interpolate this literal).
 */
export const INVENTORY_AGENT_SCRIPT = String.raw`<#
.SYNOPSIS
  Agente de inventario de software da plataforma BRAVE Enterprise Service Desk (ITSM).

.DESCRIPTION
  Recolhe o software instalado (registo do Windows, 64 e 32 bits e perfis de utilizador)
  e os dados da maquina (numero de serie, modelo, sistema operativo, ultimo utilizador)
  e envia-os por HTTPS para a plataforma. Nao altera nada na maquina alem da sua pasta
  C:\ProgramData\BRAVE (chave, copia do agente e registo de actividade).

  A chave so permite ENVIAR inventario: nao da acesso a mais nada na plataforma.

.PARAMETER Install
  Instala o agente como tarefa agendada (conta SYSTEM): 10 minutos apos o arranque e todos os
  dias as 10:00 (com atraso aleatorio ate 2 horas para nao sobrecarregar a rede).

.PARAMETER Key
  Chave de inventario gerada na plataforma (Activos & Configuracao > Software instalado >
  Agente). Na instalacao fica em C:\ProgramData\BRAVE\inventory.key, legivel so por SYSTEM e
  pelos Administradores.

.PARAMETER DryRun
  Mostra o JSON que seria enviado, sem enviar nada.

.PARAMETER Uninstall
  Remove a tarefa agendada e a pasta C:\ProgramData\BRAVE.

.EXAMPLE
  powershell.exe -ExecutionPolicy Bypass -File .\brave-inventory.ps1 -DryRun
.EXAMPLE
  powershell.exe -ExecutionPolicy Bypass -File .\brave-inventory.ps1 -Install -Key ivk_xxxxxxxx
#>
[CmdletBinding()]
param(
  [switch]$Install,
  [switch]$Uninstall,
  [switch]$DryRun,
  [string]$Key,
  [string]$ApiUrl = '__BRAVE_API_URL__'
)

$ErrorActionPreference = 'Stop'
$AgentVersion = '1.0.0'
$BaseDir = Join-Path $env:ProgramData 'BRAVE'
$KeyFile = Join-Path $BaseDir 'inventory.key'
$LogFile = Join-Path $BaseDir 'inventory.log'
$InstalledScript = Join-Path $BaseDir 'brave-inventory.ps1'
$TaskName = 'BRAVE Inventario de Software'

function Write-Log([string]$Message) {
  if (-not (Test-Path $BaseDir)) { New-Item -ItemType Directory -Path $BaseDir -Force | Out-Null }
  $line = '{0:yyyy-MM-dd HH:mm:ss} {1}' -f (Get-Date), $Message
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
  if ((Get-Item $LogFile).Length -gt 1MB) {
    $tail = Get-Content $LogFile -Tail 500
    Set-Content -Path $LogFile -Value $tail -Encoding UTF8
  }
  Write-Verbose $line
}

# Only SYSTEM and local Administrators may read or change the folder (the task runs as SYSTEM,
# so a script writable by ordinary users would be a privilege-escalation path).
function Protect-Folder([string]$Path) {
  $acl = New-Object System.Security.AccessControl.DirectorySecurity
  $acl.SetAccessRuleProtection($true, $false)
  foreach ($sid in @('S-1-5-18', 'S-1-5-32-544')) {
    $id = New-Object System.Security.Principal.SecurityIdentifier($sid)
    $rule = New-Object System.Security.AccessControl.FileSystemAccessRule($id, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
    $acl.AddAccessRule($rule)
  }
  Set-Acl -Path $Path -AclObject $acl
}

function Get-InstalledSoftware {
  $paths = @(
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
  )
  # Per-user installations (Teams, Zoom, VS Code user setup...) of the profiles currently loaded.
  $profiles = Get-ChildItem 'Registry::HKEY_USERS' -ErrorAction SilentlyContinue | Where-Object { $_.PSChildName -match '^S-1-5-21-[0-9-]+$' }
  foreach ($p in $profiles) {
    $paths += ('Registry::HKEY_USERS\{0}\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -f $p.PSChildName)
  }

  $raw = foreach ($path in $paths) { Get-ItemProperty -Path $path -ErrorAction SilentlyContinue }
  $raw |
    Where-Object {
      $_.DisplayName -and
      $_.SystemComponent -ne 1 -and
      -not $_.ParentKeyName -and
      @('Update', 'Hotfix', 'Security Update', 'Service Pack') -notcontains $_.ReleaseType -and
      $_.DisplayName -notmatch '^(Security Update|Update for|Hotfix for)|\(KB[0-9]{6,}\)'
    } |
    ForEach-Object {
      [pscustomobject]@{
        name        = ([string]$_.DisplayName).Trim()
        version     = ([string]$_.DisplayVersion).Trim()
        publisher   = ([string]$_.Publisher).Trim()
        installDate = ([string]$_.InstallDate).Trim()
      }
    } |
    Sort-Object name, version -Unique |
    Select-Object -First 3000
}

function Get-MachineInfo {
  $cs = Get-CimInstance Win32_ComputerSystem
  $bios = Get-CimInstance Win32_BIOS
  $os = Get-CimInstance Win32_OperatingSystem
  $net = Get-CimInstance Win32_NetworkAdapterConfiguration -Filter 'IPEnabled = True' |
    Where-Object { $_.DefaultIPGateway } |
    Select-Object -First 1
  $ip = ''
  $mac = ''
  if ($net) {
    $ip = [string]($net.IPAddress | Where-Object { $_ -match '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$' } | Select-Object -First 1)
    $mac = [string]$net.MACAddress
  }
  [ordered]@{
    hostname     = $env:COMPUTERNAME
    serialNumber = ([string]$bios.SerialNumber).Trim()
    manufacturer = ([string]$cs.Manufacturer).Trim()
    model        = ([string]$cs.Model).Trim()
    osName       = ([string]$os.Caption).Trim()
    osVersion    = ('{0} (build {1})' -f $os.Version, $os.BuildNumber)
    lastUser     = [string]$cs.UserName
    ipAddress    = $ip
    macAddress   = $mac
    agentVersion = $AgentVersion
  }
}

function Get-AgentKey {
  if ($Key) { return $Key.Trim() }
  if (Test-Path $KeyFile) { return (Get-Content -Path $KeyFile -Raw).Trim() }
  throw ('Chave de inventario em falta: use -Key ou crie {0}.' -f $KeyFile)
}

function Send-Inventory {
  $body = Get-MachineInfo
  $body['software'] = @(Get-InstalledSoftware)
  $json = $body | ConvertTo-Json -Depth 4 -Compress
  if ($DryRun) {
    Write-Output ('{0} programas encontrados em {1}. JSON que seria enviado:' -f $body['software'].Count, $body['hostname'])
    Write-Output $json
    return
  }
  if ($ApiUrl -notmatch '^https://' -and $ApiUrl -notmatch '^http://localhost') { throw 'O endereco da plataforma tem de usar HTTPS.' }
  $agentKey = Get-AgentKey
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)
  for ($attempt = 1; $attempt -le 3; $attempt++) {
    try {
      $result = Invoke-RestMethod -Uri $ApiUrl -Method Post -Body $bytes -ContentType 'application/json; charset=utf-8' -Headers @{ 'X-Inventory-Key' = $agentKey } -TimeoutSec 60 -UseBasicParsing
      Write-Log ('Enviado: {0} programas; activo {1}; desinstalados desde o ultimo envio: {2}' -f $result.software, $result.assetTag, $result.removed)
      return
    } catch {
      $status = 0
      if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
      Write-Log ('Tentativa {0} falhou (HTTP {1}): {2}' -f $attempt, $status, $_.Exception.Message)
      # Wrong key or rejected payload will not fix itself: stop retrying.
      if (@(400, 401, 403, 413) -contains $status) { break }
      Start-Sleep -Seconds (20 * $attempt)
    }
  }
  exit 1
}

function Install-Agent {
  $current = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  if (-not $current.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Execute a instalacao como administrador.' }
  if (-not $Key -and -not (Test-Path $KeyFile)) { throw 'Indique a chave com -Key na primeira instalacao.' }
  if (-not (Test-Path $BaseDir)) { New-Item -ItemType Directory -Path $BaseDir -Force | Out-Null }
  Protect-Folder $BaseDir
  if ($Key) { Set-Content -Path $KeyFile -Value $Key.Trim() -Encoding ASCII -NoNewline }
  if ($PSCommandPath -ne $InstalledScript) { Copy-Item -Path $PSCommandPath -Destination $InstalledScript -Force }

  $arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}"' -f $InstalledScript
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arguments
  $atStartup = New-ScheduledTaskTrigger -AtStartup
  $atStartup.Delay = 'PT10M'
  $daily = New-ScheduledTaskTrigger -Daily -At '10:00' -RandomDelay (New-TimeSpan -Hours 2)
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 15)
  $runAs = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger @($atStartup, $daily) -Settings $settings -Principal $runAs -Force | Out-Null

  Write-Log ('Agente {0} instalado.' -f $AgentVersion)
  Start-ScheduledTask -TaskName $TaskName
  Write-Output ('Agente instalado. A primeira recolha esta a correr; registo em {0}' -f $LogFile)
}

function Uninstall-Agent {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Remove-Item -Path $BaseDir -Recurse -Force -ErrorAction SilentlyContinue
  Write-Output 'Agente removido.'
}

try {
  if ($Uninstall) { Uninstall-Agent; return }
  if ($Install) { Install-Agent; return }
  Send-Inventory
} catch {
  if (-not $DryRun) { Write-Log ('Erro: {0}' -f $_.Exception.Message) }
  Write-Error $_.Exception.Message
  exit 1
}
`;
