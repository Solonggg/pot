param(
  [string]$ExePath = "dist\win-unpacked\Pot.exe",
  [string]$IconPath = "build\icon.ico"
)

$resolvedExe = Resolve-Path -LiteralPath $ExePath
$resolvedIcon = Resolve-Path -LiteralPath $IconPath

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
}
"@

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
  foreach ($entry in $entries) {
    $ok = [WinResource]::UpdateResource($hUpdate, [IntPtr]3, [IntPtr]$entry.ResourceId, 0, $entry.ImageBytes, [uint32]$entry.ImageBytes.Length)
    if (-not $ok) {
      throw "UpdateResource RT_ICON failed: $([Runtime.InteropServices.Marshal]::GetLastWin32Error())"
    }
  }

  $ok = [WinResource]::UpdateResource($hUpdate, [IntPtr]14, [IntPtr]1, 0, $group, [uint32]$group.Length)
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
