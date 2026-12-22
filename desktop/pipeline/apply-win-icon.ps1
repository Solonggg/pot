param(
  [string]$ExePath = "dist\win-unpacked\Pot.exe",
  [string]$IconPath = "build\icon.ico",
  [switch]$RefreshOnly
)

$resolvedExe = Resolve-Path -LiteralPath $ExePath

Add-Type @"
using System;
using System.Runtime.InteropServices;

public static class WinResource {
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  public static extern IntPtr BeginUpdateResource(string pFileName, bool bDeleteExistingResources);

  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool UpdateResource(IntPtr hUpdate, IntPtr lpType, IntPtr lpName, ushort wLanguage, byte[] lpData, uint cbData);

  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern bool EndUpdateResource(IntPtr hUpdate, bool fDiscard);

  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  public static extern void SHChangeNotify(int wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);

  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  public static extern void SHChangeNotify(int wEventId, uint uFlags, string dwItem1, IntPtr dwItem2);
}
"@

function Notify-ShellIconRefresh {
  param([string]$TargetExePath)
  $parentDir = Split-Path -Parent $TargetExePath
  # SHCNE_UPDATEITEM (0x2000) + SHCNE_UPDATEDIR (0x1000) + SHCNE_ASSOCCHANGED (0x08000000)
  # SHCNF_PATHW (0x0005) | SHCNF_FLUSH (0x1000) = 0x1005
  [WinResource]::SHChangeNotify(0x00002000, 0x1005, $TargetExePath, [IntPtr]::Zero)
  if ($parentDir) {
    [WinResource]::SHChangeNotify(0x00001000, 0x1005, $parentDir, [IntPtr]::Zero)
  }
  [WinResource]::SHChangeNotify(0x08000000, 0x1000, [IntPtr]::Zero, [IntPtr]::Zero)
  Write-Host "[icon] notified Windows Explorer to refresh icon cache for $TargetExePath"
}

if ($RefreshOnly) {
  Notify-ShellIconRefresh -TargetExePath $resolvedExe.Path
  exit 0
}

$resolvedIcon = Resolve-Path -LiteralPath $IconPath

function Read-IconFile {
  param([string]$Path)

  $bytes = [System.IO.File]::ReadAllBytes($Path)
  $stream = [System.IO.MemoryStream]::new($bytes)
  $reader = [System.IO.BinaryReader]::new($stream)

  $reserved = $reader.ReadUInt16()
  $type = $reader.ReadUInt16()
  $count = $reader.ReadUInt16()
  if ($reserved -ne 0 -or $type -ne 1 -or $count -lt 1) {
    throw "Invalid .ico file: $Path"
  }

  $entries = @()
  for ($i = 0; $i -lt $count; $i++) {
    $width = $reader.ReadByte()
    $height = $reader.ReadByte()
    $colorCount = $reader.ReadByte()
    $entryReserved = $reader.ReadByte()
    $planes = $reader.ReadUInt16()
    $bitCount = $reader.ReadUInt16()
    $bytesInRes = $reader.ReadUInt32()
    $imageOffset = $reader.ReadUInt32()

    $oldPosition = $stream.Position
    $stream.Position = $imageOffset
    $imageBytes = $reader.ReadBytes([int]$bytesInRes)
    $stream.Position = $oldPosition

    $entries += [PSCustomObject]@{
      Width = $width
      Height = $height
      ColorCount = $colorCount
      Reserved = $entryReserved
      Planes = $planes
      BitCount = $bitCount
      BytesInRes = $bytesInRes
      ImageBytes = $imageBytes
      ResourceId = $i + 1
    }
  }

  $reader.Dispose()
  $stream.Dispose()

  return $entries
}

function New-GroupIconResource {
  param($Entries)

  $stream = [System.IO.MemoryStream]::new()
  $writer = [System.IO.BinaryWriter]::new($stream)
  $writer.Write([UInt16]0)
  $writer.Write([UInt16]1)
  $writer.Write([UInt16]$Entries.Count)

  foreach ($entry in $Entries) {
    $writer.Write([byte]$entry.Width)
    $writer.Write([byte]$entry.Height)
    $writer.Write([byte]$entry.ColorCount)
    $writer.Write([byte]$entry.Reserved)
    $writer.Write([UInt16]$entry.Planes)
    $writer.Write([UInt16]$entry.BitCount)
    $writer.Write([UInt32]$entry.BytesInRes)
    $writer.Write([UInt16]$entry.ResourceId)
  }

  $bytes = $stream.ToArray()
  $writer.Dispose()
  $stream.Dispose()
  return ,$bytes
}

$entries = Read-IconFile -Path $resolvedIcon.Path
$group = New-GroupIconResource -Entries $entries

$hUpdate = [WinResource]::BeginUpdateResource($resolvedExe.Path, $false)
if ($hUpdate -eq [IntPtr]::Zero) {
  throw "BeginUpdateResource failed: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())"
}

try {
  # 统一写入 lang=1033（en-US）并移除可能残留的 lang=0 条目，避免双语言冲突
  foreach ($entry in $entries) {
    [WinResource]::UpdateResource($hUpdate, [IntPtr]3, [IntPtr]$entry.ResourceId, 0, $null, 0) | Out-Null
    $ok = [WinResource]::UpdateResource($hUpdate, [IntPtr]3, [IntPtr]$entry.ResourceId, 1033, $entry.ImageBytes, [uint32]$entry.ImageBytes.Length)
    if (-not $ok) {
      throw "UpdateResource RT_ICON failed: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())"
    }
  }

  [WinResource]::UpdateResource($hUpdate, [IntPtr]14, [IntPtr]1, 0, $null, 0) | Out-Null
  $ok = [WinResource]::UpdateResource($hUpdate, [IntPtr]14, [IntPtr]1, 1033, $group, [uint32]$group.Length)
  if (-not $ok) {
    throw "UpdateResource RT_GROUP_ICON failed: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())"
  }
}
catch {
  [WinResource]::EndUpdateResource($hUpdate, $true) | Out-Null
  throw
}

$committed = [WinResource]::EndUpdateResource($hUpdate, $false)
if (-not $committed) {
  throw "EndUpdateResource failed: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())"
}

Write-Host "[icon] applied $($resolvedIcon.Path) -> $($resolvedExe.Path)"
Notify-ShellIconRefresh -TargetExePath $resolvedExe.Path
