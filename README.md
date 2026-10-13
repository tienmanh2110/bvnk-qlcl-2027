# BVNK – Quản lý chỉ số chất lượng 2027 (v1.0)

Bộ khởi tạo website báo cáo QLCL theo **phương án A: khoa/phòng phụ trách nhập tập trung**, dùng đúng bảng Neon đã tạo bằng file `qlcl_2027_neon_schema.sql`.

## 1. Điều kiện trước khi bắt đầu
- Bạn đã chạy file SQL trước đó trong Neon và có các bảng `departments`, `indicators`, `indicator_items`, `indicator_fields`, `reports`, `report_values`, `app_users`.
- Trong Neon SQL Editor chạy:
```sql
SELECT (SELECT count(*) FROM departments) AS departments,
       (SELECT count(*) FROM indicators) AS indicators,
       (SELECT count(*) FROM indicator_items) AS indicator_items;
```
- Kết quả dự kiến `12 | 18 | 112`.

## 2. Upload lên GitHub
1. Tạo repository **Private** tên `bvnk-qlcl-2027` (hoặc tên tùy chọn).
2. Giải nén ZIP này trên máy.
3. Trong GitHub, chọn **Add file → Upload files**.
4. Kéo **toàn bộ file và các thư mục BÊN TRONG** thư mục `BVNK_QLCL_2027_v1` lên repository, KHÔNG tải cả thư mục cha thành một thư mục con.
5. Kiểm tra GitHub ở thư mục gốc thấy `index.html`, `setup.html`, `package.json`, thư mục `api/`, `lib/`, `assets/`.
6. **KHÔNG** tải file `.env` chứa mật khẩu thật lên GitHub.

## 3. Tạo Project Vercel
1. Mở https://vercel.com/dashboard → **Add New → Project**.
2. Import repository GitHub trên.
3. Framework Preset chọn **Other** (hoặc để Vercel tự nhận diện), Root Directory để `./`.
4. Không nhập Build Command tùy chỉnh, Output Directory để mặc định.
5. Vào **Project → Settings → Environment Variables** và tạo:

| Name | Value | Lưu ý |
|------|-------|-------|
| `DATABASE_URL` | Neon **Pooled connection string** | Từ Neon Console → Connect. Có `-pooler` trong hostname. |
| `SESSION_SECRET` | chuỗi ngẫu nhiên tối thiểu 32 ký tự | Tự tạo, giữ bí mật, không đổi nếu không cần. |
| `SETUP_TOKEN` | mã ngẫu nhiên tối thiểu 24 ký tự | Dùng một lần ở `/setup.html`. |

Nếu đã Deploy trước khi thêm biến, vào **Deployments → Redeploy** để deployment mới nhận biến. Chọn **Production** cho cả ba biến.

Cách tạo 2 chuỗi bí mật bằng Node trên máy (không cần gửi cho ai):
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```
Chạy hai lần: một lần cho `SESSION_SECRET`, một lần cho `SETUP_TOKEN`.

## 4. Tạo Admin đầu tiên
1. Truy cập `https://TEN-PROJECT.vercel.app/setup.html` (thay tên bằng tên miền Vercel thực tế của bạn).
2. Điền `SETUP_TOKEN` bạn vừa cấu hình, tên đăng nhập Admin và mật khẩu **ít nhất 12 ký tự**.
3. Nhấn **Tạo tài khoản đầu tiên**.
4. Trở về trang chủ `/` để đăng nhập.
5. Sau khi tạo thành công, endpoint này từ chối tạo lại Admin vì DB đã có người dùng. Có thể loại bỏ `SETUP_TOKEN` khỏi môi trường production và triển khai lại nếu muốn.

## 5. Tạo tài khoản cho các khoa/phòng
Vào **Tài khoản & phân quyền**, chọn vai trò **Nhân viên khoa/phòng**, chọn khoa/phòng, nhập username + mật khẩu. Mỗi tài khoản chỉ nhìn thấy và được lưu dữ liệu của phòng/khoa mình. Admin và QLCL Manager có thể xem tất cả đơn vị.

## 6. Kiểm thử đầu tiên (không dùng dữ liệu bệnh nhân)
- Đăng nhập Admin, chọn **Nhập báo cáo → Phòng KHTH → Tháng 1/2027**.
- Nhập thử một ô (ví dụ Số lần khám bệnh / Toàn viện), chọn **Lưu bản nháp**.
- Tải lại trang và kiểm tra số đã lưu vẫn giữ.
- Vào **Tổng quan** để xem thanh tiến độ thay đổi.
- Vào **Tổng hợp năm** để xem giá trị tháng 1.
- Không nhấn **Gửi báo cáo** khi còn trống các ô cần nhập.

## 7. Đã có trong v1
- Giao diện Dashboard, Sidebar thu gọn, Header dùng chung, tương thích màn hình nhỏ.
- Đăng nhập bằng mật khẩu hash bcrypt, session cookie HttpOnly/Secure/SameSite.
- Tạo Admin lần đầu bằng mã thiết lập riêng.
- Admin thêm tài khoản khoa/phòng; khóa truy cập khoa khác tại API.
- Đọc danh mục 18 chỉ số, các dòng và trường nhập từ Neon.
- Nhập báo cáo hằng tháng hoặc theo năm (chỉ số 11).
- Lưu bản nháp; gửi báo cáo khi đủ trường; khóa sửa sau khi gửi. Admin / QLCL Manager có thể mở lại.
- Dashboard theo dõi **số ô nhập**, không tự tuyên bố đạt/chưa đạt mục tiêu.
- Bảng tổng hợp 12 tháng; xuất CSV mở bằng Excel.
- Quý tính **chỉ với** quy tắc SUM, AVERAGE, LAST_VALUE đã đặt chính thức trong `indicators.quarter_rollup`. Các chỉ số còn lại hiển thị `—` vì cần duyệt công thức.
- Nhật ký cơ bản khi thao tác.

## 8. Chưa triển khai trong v1
- Giao diện quản lý mục tiêu và quy tắc tính toán tử số/mẫu số.
- Tự kết luận ĐẠT/KHÔNG ĐẠT khi chưa có mục tiêu năm 2027.
- Workflow phê duyệt hoàn chỉnh, đổi mật khẩu, vô hiệu hóa tài khoản và xuất PDF.
- Xác thực đa yếu tố, khóa/rate limit đăng nhập phân tán, cơ chế thu hồi session tức thì, kiểm tra bảo mật chuyên sâu.
- Đồng bộ ghi 2 chiều với Google Sheet nguồn. Google Sheet chỉ dùng làm nguồn thiết kế danh mục ban đầu.
- Trang cấu hình tự tạo chỉ số ngay trên website.

**Lưu ý bảo mật:** Bản này phù hợp để **triển khai thử nghiệm nội bộ với dữ liệu chỉ số tổng hợp không định danh**. Trước khi vận hành thực tế, cần tăng cường kiểm soát đăng nhập và nhật ký, chính sách sao lưu, kiểm thử phân quyền, HTTPS/tên miền, yêu cầu bảo mật CNTT của bệnh viện. Không nhập dữ liệu bệnh nhân, danh tính hoặc hồ sơ y tế cá nhân trong phiên bản thử nghiệm.

## 9. Lưu ý về SQL đã chạy
- File SQL cũ phân loại chỉ số 11 là `YEAR`, các chỉ số còn lại là `MONTH`.
- Chỉ số 19 có 2 nhóm **Thực tế / Làm báo cáo** × 3 trường số; phiên bản hiện tại nhập số thủ công, chưa tự tính tỷ lệ.
- Mục tiêu năm 2027 đang là `UNSET`, không tự ý coi là đạt hay không đạt.
- Hai tab `Khám bệnh` và `Tổ chức-nhân sự-pháp chế` hiện chưa có chỉ số được xác định, nên sẽ không có form nhập ở bản khởi tạo.

## 10. Khi website lỗi
- Mã 500 ở `/api/setup`: kiểm tra Vercel Logs, `DATABASE_URL`, Neon DB/schema.
- Login không hoạt động sau khi tạo Admin: kiểm tra `SESSION_SECRET` dài >= 32 ký tự, HTTPS, biến production.
- Báo cáo trống: kiểm tra phòng/khoa và chu kỳ MONTH/YEAR; xem lại câu SELECT tại bước 1.
- Không lưu được: xem lỗi trả từ `/api/report` trong Network tab; kiểm tra trạng thái báo cáo (SUBMITTED thì phải mở lại).
