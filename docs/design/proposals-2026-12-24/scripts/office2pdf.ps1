param([string]$Dir)
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  foreach ($f in Get-ChildItem $Dir -Filter *.docx) {
    $d = $word.Documents.Open($f.FullName, $false, $true)
    $d.ExportAsFixedFormat((Join-Path $Dir ($f.BaseName + '.docx.pdf')), 17)
    "$($f.Name): $($d.ComputeStatistics(2)) pages"
    $d.Close($false)
  }
} finally { $word.Quit() }
$xl = New-Object -ComObject Excel.Application
$xl.Visible = $false
$xl.DisplayAlerts = $false
try {
  foreach ($f in Get-ChildItem $Dir -Filter out-*.xlsx) {
    $wb = $xl.Workbooks.Open($f.FullName, 0, $true)
    $wb.ExportAsFixedFormat(0, (Join-Path $Dir ($f.BaseName + '.xlsx.pdf')))
    $names = ($wb.Worksheets | ForEach-Object { $_.Name }) -join ','
    "$($f.Name): sheets=$names"
    $wb.Close($false)
  }
} finally { $xl.Quit() }
