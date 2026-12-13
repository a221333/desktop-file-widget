# Run with the PID of one already running widget, not a WebView2 process.
param(
    [Parameter(Mandatory)][int]$WidgetId,
    [int]$Samples = 30,
    [int]$IntervalSeconds = 2,
    [string]$Label = 'idle',
    [double]$BaselineMiB = -1,
    [string]$CsvPath
)
$ErrorActionPreference = 'Stop'
if ($Samples -lt 1 -or $IntervalSeconds -lt 1) { throw 'Expected positive sample count and interval.' }
$started = (Get-Process -Id $WidgetId).StartTime
$values = for ($i=0; $i -lt $Samples; $i++) {
    if ((Get-Process -Id $WidgetId).StartTime -ne $started) { throw 'The widget restarted.' }
    $ids = @($WidgetId)
    $webviews = Get-CimInstance Win32_Process -Filter "Name = 'msedgewebview2.exe'"
    do {
        $more = @($webviews | Where-Object {
            $ids -contains $_.ParentProcessId -and $ids -notcontains $_.ProcessId
        } | Select-Object -ExpandProperty ProcessId)
        $ids += $more
    } while ($more.Count)
    $counters = @(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process |
        Where-Object { $ids -contains $_.IDProcess })
    if ($counters.Count -ne $ids.Count -or $ids.Count -lt 2) {
        throw 'Incomplete process tree or counters. Wait for WebView2 to stabilize and repeat.'
    }
    $bytes = ($counters | Measure-Object WorkingSetPrivate -Sum).Sum
    $row = [pscustomobject]@{
        Label=$Label; Time=(Get-Date -Format o); Processes=$ids.Count
        PrivateMiB=[math]::Round($bytes/1MB,3)
    }
    if ($CsvPath) { $row | Export-Csv -NoTypeInformation -Append -Path $CsvPath }
    $row.PrivateMiB
    if ($i -lt $Samples-1) { Start-Sleep -Seconds $IntervalSeconds }
}
$ordered = @($values | Sort-Object)
$median = ($ordered[[math]::Floor(($Samples-1)/2)] + $ordered[[math]::Floor($Samples/2)]) / 2
[pscustomobject]@{
    Label=$Label; MedianMiB=$median; PeakMiB=$ordered[-1]
    DeltaMiB=if ($BaselineMiB -ge 0) { $median-$BaselineMiB }
}
if ($BaselineMiB -ge 0 -and $median-$BaselineMiB -gt 20) { throw 'Idle delta exceeds 20 MiB' }
