<#
Gets a certificate from SSLgenro and renews it before it runs out.
Run it once a day with Task Scheduler. It does nothing until a new
certificate is needed. Settings are read from sslgenro.json next to this file.

  .\sslgenro.ps1          normal run
  .\sslgenro.ps1 -Force   get a new certificate now

The private key is made on this computer and never leaves it.
Needs Windows PowerShell 5.1 with .NET Framework 4.7.2 or later.
#>
param(
  [string]$Config,
  [switch]$Force,
  [switch]$NoWait
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Net.Http

function Say([string]$Text) { Write-Output "sslgenro: $Text" }

if (-not $Config) { $Config = Join-Path $PSScriptRoot 'sslgenro.json' }
if (-not (Test-Path $Config)) { throw "Can't find the settings file: $Config" }
$s = Get-Content $Config -Raw | ConvertFrom-Json
foreach ($name in 'Site', 'ApiKey', 'Domains', 'WebRoot') {
  if (-not $s.$name) { throw "Set $name in $Config." }
}
if (-not (Test-Path $s.WebRoot -PathType Container)) { throw "WebRoot is not a folder: $($s.WebRoot)" }
if (-not $s.IisSite -and -not $s.PfxFile) { throw "Set IisSite or PfxFile in $Config." }
if ($s.PfxFile -and -not $s.PfxPassword) { throw "Set PfxPassword in $Config." }
if ($s.AgreeTos -ne $true) { throw "Set AgreeTos to true in $Config to accept the provider's subscriber agreement." }

$provider = if ($s.Provider) { $s.Provider } else { 'letsencrypt' }
$renewDays = if ($s.RenewDays) { [int]$s.RenewDays } else { 20 }
$domains = @($s.Domains | ForEach-Object { $_ -split '[,\s]+' } | Where-Object { $_ } | ForEach-Object { $_.ToLower() })
$want = "$provider $($domains -join ' ')"
$stateFile = [IO.Path]::ChangeExtension($Config, '.state.json')

function Install-InIis([string]$Thumbprint) {
  if (-not $s.IisSite) { return }
  Import-Module WebAdministration
  foreach ($domain in $domains) {
    # Several names can share port 443 because each asks for its own by name (SNI).
    if (-not (Get-WebBinding -Name $s.IisSite -Protocol https -Port 443 -HostHeader $domain)) {
      New-WebBinding -Name $s.IisSite -Protocol https -Port 443 -HostHeader $domain -SslFlags 1
    }
    (Get-WebBinding -Name $s.IisSite -Protocol https -Port 443 -HostHeader $domain).AddSslCertificate($Thumbprint, 'My')
  }
}

function Save-State([string]$Thumbprint, [DateTime]$Expires, [bool]$Installed) {
  @{ want = $want; thumbprint = $Thumbprint; expires = $Expires.ToUniversalTime().ToString('o'); installed = $Installed } |
    ConvertTo-Json | Set-Content $stateFile
}

if ((Test-Path $stateFile) -and -not $Force) {
  $state = Get-Content $stateFile -Raw | ConvertFrom-Json
  # Newer PowerShell versions already turn this text into a date.
  $expires = if ($state.expires -is [DateTime]) { $state.expires } else {
    [DateTime]::Parse($state.expires, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind)
  }
  $present = if ($s.IisSite) { Test-Path "Cert:\LocalMachine\My\$($state.thumbprint)" } else { Test-Path $s.PfxFile }
  if ($present -and $state.want -eq $want -and $expires.ToUniversalTime() -gt [DateTime]::UtcNow.AddDays($renewDays)) {
    if (-not $state.installed) {
      # Saved last time but not switched on, so finish that first.
      Install-InIis $state.thumbprint
      Save-State $state.thumbprint $expires $true
    }
    Say 'The certificate is still good. Nothing to do.'
    exit 0
  }
}

# Spread scheduled runs out, so everyone doesn't call at the same moment.
if (-not $NoWait -and -not $Force -and -not [Environment]::UserInteractive) { Start-Sleep -Seconds (Get-Random -Maximum 300) }

$client = New-Object System.Net.Http.HttpClient
$client.Timeout = [TimeSpan]::FromSeconds(290)
$client.DefaultRequestHeaders.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue('Bearer', $s.ApiKey)

function Invoke-Api([string]$Path, $Body) {
  $json = if ($Body) { $Body | ConvertTo-Json -Depth 4 } else { '{}' }
  $content = New-Object System.Net.Http.StringContent($json, [Text.Encoding]::UTF8, 'application/json')
  $reply = $client.PostAsync("$($s.Site.TrimEnd('/'))/api/v1/$Path", $content).GetAwaiter().GetResult()
  $text = $reply.Content.ReadAsStringAsync().GetAwaiter().GetResult()
  $data = try { $text | ConvertFrom-Json } catch { $null }
  if (-not $reply.IsSuccessStatusCode -or -not $data) {
    $details = @($data.failures | Where-Object { $_ } | ForEach-Object { "$($_.domain): $($_.errors -join ' ')" })
    $message = if ($data.error) { $data.error } else { "Unexpected answer from $($s.Site) ($([int]$reply.StatusCode))." }
    throw ((@($message) + $details) -join "`n")
  }
  return $data
}

# Make the private key and the request for it.
$rsa = [Security.Cryptography.RSA]::Create(2048)
$cn = @($domains | Where-Object { $_.Length -le 64 }) | Select-Object -First 1
$subject = New-Object Security.Cryptography.X509Certificates.X500DistinguishedName($(if ($cn) { "CN=$cn" } else { '' }))
$request = New-Object Security.Cryptography.X509Certificates.CertificateRequest($subject, $rsa,
  [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pkcs1)
$names = New-Object Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder
$domains | ForEach-Object { $names.AddDnsName($_) }
$request.CertificateExtensions.Add($names.Build())
$csr = "-----BEGIN CERTIFICATE REQUEST-----`n" +
  [Convert]::ToBase64String($request.CreateSigningRequest(), 'InsertLineBreaks') +
  "`n-----END CERTIFICATE REQUEST-----`n"

Say "Requesting a certificate for $($domains -join ' ')"
$order = Invoke-Api 'orders' @{ domains = $domains; provider = $provider; agreeTos = $true; csr = $csr }
if ($order.id -notmatch '^[0-9a-f-]{36}$') { throw "Unexpected answer from $($s.Site)." }

$folder = Join-Path (Join-Path $s.WebRoot '.well-known') 'acme-challenge'
$placed = @()
try {
  New-Item -ItemType Directory -Force -Path $folder | Out-Null
  # IIS refuses files with no extension unless it's told what they are.
  $webConfig = Join-Path $folder 'web.config'
  if ($s.IisSite -and -not (Test-Path $webConfig)) {
    Set-Content $webConfig '<?xml version="1.0"?><configuration><system.webServer><staticContent><remove fileExtension="." /><mimeMap fileExtension="." mimeType="text/plain" /></staticContent></system.webServer></configuration>'
    $placed += $webConfig
  }
  foreach ($challenge in $order.challenges) {
    $token = $challenge.path.Split('/')[-1]
    if ($token -notmatch '^[A-Za-z0-9_-]+$') { throw "Unexpected answer from $($s.Site)." }
    $file = Join-Path $folder $token
    [IO.File]::WriteAllText($file, $challenge.contents)
    $placed += $file
  }

  for ($try = 1; ; $try++) {
    try { Invoke-Api "orders/$($order.id)/check" | Out-Null; break }
    catch { if ($try -ge 3) { throw }; Start-Sleep -Seconds 10 }
  }
  $issued = Invoke-Api "orders/$($order.id)/issue"
}
finally {
  $placed | ForEach-Object { Remove-Item $_ -Force -ErrorAction SilentlyContinue }
}

$parts = @([regex]::Matches($issued.chain, '-----BEGIN CERTIFICATE-----([^-]+)-----END CERTIFICATE-----') | ForEach-Object {
  New-Object Security.Cryptography.X509Certificates.X509Certificate2(, [Convert]::FromBase64String($_.Groups[1].Value))
})
if (-not $parts.Count) { throw "Unexpected answer from $($s.Site)." }
# This fails if the certificate isn't for the key made above.
$withKey = [Security.Cryptography.X509Certificates.RSACertificateExtensions]::CopyWithPrivateKey($parts[0], $rsa)
$bundle = New-Object Security.Cryptography.X509Certificates.X509Certificate2Collection
[void]$bundle.Add($withKey)
$parts | Select-Object -Skip 1 | ForEach-Object { [void]$bundle.Add($_) }

if ($s.PfxFile) {
  $fresh = "$($s.PfxFile).new"
  [IO.File]::WriteAllBytes($fresh, $bundle.Export('Pfx', $s.PfxPassword))
  Move-Item $fresh $s.PfxFile -Force
  Say "Saved $($s.PfxFile)"
}
if ($s.IisSite) {
  $password = [Guid]::NewGuid().ToString()
  $flags = [Security.Cryptography.X509Certificates.X509KeyStorageFlags]'MachineKeySet, PersistKeySet'
  $stored = New-Object Security.Cryptography.X509Certificates.X509Certificate2($withKey.Export('Pfx', $password), $password, $flags)
  $stored.FriendlyName = "SSLgenro $($domains[0])"
  foreach ($entry in @(@('My', @($stored)), @('CA', @($parts | Select-Object -Skip 1)))) {
    $store = New-Object Security.Cryptography.X509Certificates.X509Store($entry[0], 'LocalMachine')
    $store.Open('ReadWrite')
    foreach ($certificate in $entry[1]) { $store.Add($certificate) }
    $store.Close()
  }
}

Save-State $withKey.Thumbprint $withKey.NotAfter $false
Install-InIis $withKey.Thumbprint
Save-State $withKey.Thumbprint $withKey.NotAfter $true
Say "Done. Valid until $($withKey.NotAfter.ToUniversalTime().ToString('d MMMM yyyy'))."
