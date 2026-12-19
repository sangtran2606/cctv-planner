# CCTV Planner (MVP)

App web chạy trên **PC và Android** (mở bằng trình duyệt) để:
- Tải bản vẽ **PDF**
- Đánh dấu vị trí **camera / WiFi / thiết bị** và **trung tâm**
- Vẽ **đường đi dây** từ thiết bị về trung tâm
- Tính **chiều dài dây** (theo tỉ lệ) + dự phòng
- Xuất **báo cáo PDF** gồm *bản vẽ đã đánh dấu* + *bảng tính toán*

## Chạy app

Không cần cài Node. Máy cần có Python (đã có).

1. Mở terminal tại thư mục project:
   ```powershell
   cd "cctv-planner"
   python -m http.server 8000
   ```
2. Mở trình duyệt:
   - PC: http://localhost:8000
3. Trên Android (cùng mạng WiFi với PC):
   - Tìm IP máy PC (ví dụ `192.168.1.10`)
   - Mở: `http://192.168.1.10:8000`

> Lưu ý: App dùng thư viện CDN (PDF.js, Konva, jsPDF) nên cần có Internet khi mở lần đầu.

### Giao diện
- **PC (trên 768px):** giữ nguyên bố cục 3 cột như cũ.
- **Điện thoại (tự động dưới 768px):** bản vẽ gần full màn hình; thanh công cụ ngang phía dưới (vuốt ngang để xem hết); 3 tab **Bản vẽ / Cài đặt / Kết quả**; nút trang/zoom nổi trên bản vẽ; bảng kết quả cuộn ngang.
- Muốn xem thử giao diện điện thoại trên PC: mở `http://localhost:8000/?mobile=1`.
- **Thao tác cảm ứng trên bản vẽ:** kéo 1 ngón để di chuyển bản vẽ, chụp 2 ngón để phóng to/thu nhỏ, chạm đúp để zoom nhanh.
- **Mọi thao tác chọn/đặt trên điện thoại dùng nhấn giữ 1s** (hiện vòng tròn tiến trình): giữ 1s để lấy điểm tỉ lệ, giữ 1s để đặt camera/WiFi/thiết bị/trung tâm, giữ 1s để chọn đối tượng, giữ 1s cho từng điểm gãy khi vẽ dây. Chạm nhanh chỉ dùng để zoom/pan/bấm nút, không làm thay đổi bản vẽ.
- **Chỉnh góc camera trên điện thoại:** chọn camera (giữ 1s vào nó) → hiện nút **−15° / +15°** và độ hiện tại ngay trên bản vẽ, bấm để xoay góc FOV. Tab Cài đặt vẫn có dải trượt để đặt chính xác hơn.
- **Vẽ đường dây trên điện thoại:** sau khi bắt đầu từ thiết bị, **chạm nhanh** ở điểm muốn gãy để thêm điểm — không cần nhấn giữ 1s nữa.
- **Đặt tỉ lệ trên điện thoại:** phóng to chỗ ghi kích thước → giữ 1s ở đầu thứ 1 → giữ 1s ở đầu thứ 2 → kéo 2 mũi tên xanh cho khớp → bấm **✓ Nhập số mét**. (Không cần chạm quá chính xác ngay từ đầu.)
- APK dùng chế độ toàn màn hình immersive: nút Home/Back ẩn, vuốt lên từ cạnh màn hình để hiện tạm.
- Bản live (dùng cho APK): https://sangtran2606.github.io/cctv-planner/

## Cách sử dụng

1. **Tải PDF** bản vẽ.
2. **Đặt tỉ lệ (bắt buộc để tính toán)**:
   - Chọn công cụ `Đặt tỉ lệ` → click 2 điểm có khoảng cách đã biết trên bản vẽ → nhập số mét.
   - Nếu PDF thiếu thông số/tỉ lệ: nhập tay ô `Tỉ lệ (px/m)`.
3. Đặt **Camera/WiFi/Thiết bị** và đặt **Trung tâm** (NVR/tủ rack).
4. Chọn công cụ `Vẽ dây`:
   - Click vào 1 thiết bị (điểm đầu)
   - Click các điểm gãy để đi dây
   - Click vào **Trung tâm** để kết thúc tuyến
5. Ở bảng bên phải: chọn **loại dây**, nhập **chiều cao đi đứng (m)** nếu có. App tự tính tổng.
6. Bấm **Xuất báo cáo PDF** để tải file gồm bản vẽ đã đánh dấu + bảng tính toán.

## Công thức tính
- `Dài theo bản vẽ (m) = chiều dài đường vẽ (px) / tỉ lệ (px/m)`
- `Tổng (m) = (Dài theo bản vẽ + đi đứng) x (1 + % dự phòng) + phụ trội mỗi đầu nối (m)`

## Lưu/ mở dự án
- **Lưu dự án**: tải file `.cctvproj.json` (có nhúng dữ liệu PDF) để mở lại sau.
- **Mở dự án**: chọn file `.json` đã lưu.

## Giới hạn MVP
- Vẽ đường dây thủ công (polyline), chưa tự dò đường tránh tường.
- Tỉ lệ đặt theo từng trang PDF (mỗi trang có thể đặt khác nhau).
- Chưa có quản lý nhiều trung tâm theo sơ đồ mạng phức tạp (nhưng có thể đặt nhiều trung tâm và chọn khi vẽ dây).
