# CCTV Planner - đóng gói APK (Cách A: update không cần cài lại)

## Đã làm xong (APK có sẵn)
- Web app đã host tại: **https://sangtran2606.github.io/cctv-planner/**
- APK build tự động bằng GitHub Actions (`.github/workflows/build-android.yml`), file ở máy: `apk/app-debug.apk`
- Tải APK trên điện thoại: **https://github.com/sangtran2606/cctv-planner/releases/latest**
- Cài APK: bật "Cài đặt ứng dụng từ nguồn không xác định" → mở file APK → Cài đặt.
- Khi cần build lại APK: đẩy code lên `main` hoặc vào repo → Actions → "Build Android APK" → Run workflow → tải artifact `cctv-planner-apk`.
- Khi cần cập nhật nội dung app: chỉ đẩy file web (`index.html`, `app.js`, `styles.css`, `mobile.css`, `sw.js`, manifest, icon) lên `main`; tăng `APP_VERSION`/`CACHE_NAME`; mở app → "Kiểm tra cập nhật" → "Cập nhật ngay". **Không cài lại APK.**
- **Lần này có đổi vỏ native (Redmi/HyperOS 3 nút: co app nằm trên thanh Home/Back thay vì cố ẩn; chặn zoom WebView)** nên cần **cài đè APK 1.3** từ link release ở trên. Sau đó lại chỉ cần "Cập nhật ngay" như cũ.

Mục tiêu: **cài APK 1 lần**. Sau này sửa app thì **chỉ cập nhật file web trên host** (hoặc bấm "Cập nhật ngay" trong app), **không gỡ/cài lại APK**.

## Kiến trúc (để update không cần cài lại APK)
- APK chỉ là "vỏ" Android WebView mở một **URL cố định** (host web app).
- Nội dung thật (HTML/CSS/JS) nằm trên host. Khi bạn thay file trên host => app tải bản mới.
- Trong app đã có nút **Kiểm tra cập nhật / Cập nhật ngay** (service worker). 
- Chỉ khi đổi "vỏ" native (tên package, quyền Android, icon native...) mới cần build APK mới. APK mới cài đè được.

## Bước 1 — Host web app ở URL cố định (HTTPS)
Upload toàn bộ nội dung thư mục cctv-planner/ lên một host tĩnh HTTPS, ví dụ:
- GitHub Pages (khuyến nghị, miễn phí)
- Netlify / Cloudflare Pages
- Server nội bộ (cần HTTPS cho service worker trên Android)

Các file cần có: index.html, app.js, styles.css, manifest.json, sw.js, icon-192.png, icon-512.png.

Sau khi host xong bạn sẽ có URL dạng: https://your-domain/cctv-planner/ (gọi là APP_URL).

### Ví dụ nhanh với GitHub Pages
1. Tạo repo (vd cctv-planner), copy nội dung thư mục cctv-planner/ lên repo.
2. Settings -> Pages -> Deploy from branch (main / root).
3. Lấy URL Pages làm APP_URL.

## Bước 2 — Tạo APK (làm 1 lần)

### Cách A1 (dễ nhất): PWABuilder
1. Mở https://www.pwabuilder.com/
2. Nhập APP_URL -> Start.
3. Chọn Package for Stores -> **Android**.
4. Cấu hình:
   - Package ID: n.cctv.planner (hoặc tên bạn muốn)
   - App name: CCTV Planner
   - Start URL / URL: APP_URL
   - Display: standalone
5. Generate -> tải về (APK/AAB + project Android).
6. Cài APK lên điện thoại (bật "Cài từ nguồn không xác định" nếu cần).

> Lưu ý: PWABuilder có thể tạo dạng TWA; để hoạt động tốt nhất nên dùng đúng domain bạn kiểm soát.

### Cách A2 (chủ động hơn): Android Studio WebView wrapper
Dùng khi bạn muốn APK điều khiển WebView trực tiếp (dễ cho nội bộ). Tạo project Android mới và dùng cấu hình sau:

**AndroidManifest.xml (chính):**
- Quyền: INTERNET
- usesCleartextTraffic="true" nếu bạn phải dùng HTTP nội bộ (không khuyến nghị)

**MainActivity.kt (mẫu):**
`kotlin
class MainActivity : ComponentActivity() {
  private val APP_URL = "https://YOUR_DOMAIN/cctv-planner/" // đổi thành URL cố định
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val webView = WebView(this)
    webView.settings.javaScriptEnabled = true
    webView.settings.domStorageEnabled = true
    webView.settings.allowFileAccess = true
    webView.settings.allowContentAccess = true
    webView.webViewClient = WebViewClient()
    webView.webChromeClient = WebChromeClient()
    webView.addJavascriptInterface(WebAppInterface(this), "Android")
    setContentView(webView)
    webView.loadUrl(APP_URL)
  }
}
`

**WebAppInterface.kt (để nút Xuất PDF/PNG/Lưu dự án hoạt động trong WebView):**
`kotlin
class WebAppInterface(private val ctx: Context) {
  @JavascriptInterface
  fun saveBase64File(filename: String, mime: String, base64Data: String) {
    val bytes = Base64.decode(base64Data, Base64.DEFAULT)
    val values = ContentValues().apply {
      put(MediaStore.Downloads.DISPLAY_NAME, filename)
      put(MediaStore.Downloads.MIME_TYPE, mime)
      if (Build.VERSION.SDK_INT >= 29) put(MediaStore.Downloads.IS_PENDING, 1)
    }
    val uri = ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return
    ctx.contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
    if (Build.VERSION.SDK_INT >= 29) {
      values.clear(); values.put(MediaStore.Downloads.IS_PENDING, 0)
      ctx.contentResolver.update(uri, values, null, null)
    }
  }
}
`

Rồi Build APK như app ThuChiReminder:
- Android Studio -> Open project -> Build > Build APK(s)
- Cài pp-debug.apk/release APK lên máy.

## Bước 3 — Cách cập nhật sau này (KHÔNG gỡ/cài lại)
1. Sửa code trong cctv-planner/ (PC).
2. Tăng version hiển thị trong pp.js (APP_VERSION) và đổi CACHE_NAME trong sw.js (vd v2 -> v3) để chắc chắn client nhận bản mới.
3. Upload đè các file lên **đúng APP_URL cũ**.
4. Người dùng mở app -> thấy banner cập nhật hoặc bấm **Kiểm tra cập nhật** -> **Cập nhật ngay**. Xong.

=> Không gỡ app, không cài lại APK.

## Ghi chú quan trọng
- Máy hiện tại không có Android SDK/Flutter/Gradle nên **không thể xuất APK trực tiếp** từ máy này; cần Android Studio (giống lần build ThuChiReminder) hoặc PWABuilder.
- Lần đầu mở app cần Internet để tải thư viện CDN (PDF.js/Konva/jsPDF). Sau khi cache có thể mở lại nhanh hơn.
- Nếu dùng host nội bộ HTTP thuần, service worker có thể bị hạn chế trên Android; ưu tiên HTTPS.
- Tính năng xuất PDF/PNG/JSON: trên trình duyệt bình thường dùng tải file; trong WebView native cần bridge Android.saveBase64File (đã thêm hook ở pp.js).
