# =========================================================
#  خدمة وهمية لمحاكاة Whisper أثناء الاختبار فقط
#  التشغيل:  powershell -ExecutionPolicy Bypass -File tools/mock-whisper.ps1
#  العنوان:  http://localhost:4174/v1/audio/transcriptions
# =========================================================

param([int]$Port = 4174)

$ErrorActionPreference = 'Stop'

$transcript = 'عنوان رئيسي المقدمة نص عادي يشهد العالم اليوم تطوراً متسارعاً في تقنيات الذكاء الاصطناعي، وأصبح توظيفها في التعليم ضرورة ملحة. عنوان ثانوي أهمية الدراسة نص عادي تسعى هذه الدراسة إلى بيان أثر أدوات الذكاء الاصطناعي في تنمية مهارات البحث العلمي لدى الطلبة. وتُعدّ هذه النتائج مؤشراً مهماً للممارسات التعليمية الحديثة.'

$body = @{ text = $transcript } | ConvertTo-Json -Compress
$bytes = [System.Text.Encoding]::UTF8.GetBytes($body)

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()

Write-Host ""
Write-Host "  Mock Whisper يعمل على http://localhost:$Port/v1" -ForegroundColor Green
Write-Host "  Base URL للاختبار: http://localhost:$Port/v1" -ForegroundColor Cyan
Write-Host ""

try {
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        $request = $context.Request
        $response = $context.Response

        $response.Headers['Access-Control-Allow-Origin'] = '*'
        $response.Headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type'
        $response.Headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS'

        if ($request.HttpMethod -eq 'OPTIONS') {
            $response.StatusCode = 204
        }
        elseif ($request.HttpMethod -eq 'POST' -and $request.Url.AbsolutePath -like '*/audio/transcriptions') {
            $null = $request.InputStream.CopyTo([System.IO.Stream]::Null)
            $response.StatusCode = 200
            $response.ContentType = 'application/json; charset=utf-8'
            $response.ContentLength64 = $bytes.Length
            $response.OutputStream.Write($bytes, 0, $bytes.Length)
        }
        else {
            $response.StatusCode = 404
            $msg = [System.Text.Encoding]::UTF8.GetBytes('{"error":{"message":"not found"}}')
            $response.ContentType = 'application/json; charset=utf-8'
            $response.ContentLength64 = $msg.Length
            $response.OutputStream.Write($msg, 0, $msg.Length)
        }

        try { $response.OutputStream.Close() } catch { }
        try { $response.Close() } catch { }
    }
}
finally {
    try { $listener.Stop() } catch { }
    try { $listener.Close() } catch { }
}
