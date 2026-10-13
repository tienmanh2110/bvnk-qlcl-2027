# BVNK – Quản lý chỉ số chất lượng 2027 | NÂNG CẤP 1 (v1.1)

Được tạo trên mã nguồn website v1.0 đã gửi trong cuộc trao đổi: **Phương án A – phòng/khoa phụ trách nhập tập trung**. Bổ sung quản lý khoa/phòng, hồ sơ nhân viên, tài khoản và quy trình đổi mật khẩu lần đầu. Giữ nguyên các chức năng báo cáo v1.0.

## Phải làm theo đúng thứ tự

1. **Sao lưu database Neon** và lưu bản code GitHub v1.0 trước khi thay đổi (ít nhất tạo Git commit / tag trước bản nâng cấp).
2. Mở **Neon Console → đúng project → SQL Editor**, chạy **toàn bộ nội dung** `sql/01_nang_cap_quan_tri.sql`. Đó là SQL cập nhật, không phải SQL dựng lại. Tuyệt đối **không chạy lại hoặc thay thế bằng lệnh DROP DATABASE**.
3. Kiểm tra trong Neon:

```sql
SELECT (SELECT count(*) FROM departments) AS khoa_phong,
       (SELECT count(*) FROM app_users) AS tai_khoan,
       (SELECT count(*) FROM employees) AS nhan_vien;
```

Bảng `employees` mới ban đầu sẽ có 0 dòng. Các tài khoản Admin đã tạo vẫn giữ nguyên.

4. Mở repository GitHub **bvnk-qlcl-2027**. Tải **nội dung của ZIP** lên thư mục gốc, ghi đè các file hiện có cùng tên và bổ sung API mới. Bạn có thể thay cả repository nếu chắc chắn không có code tự chỉnh sau bản 401 fix; nếu đã tự chỉnh, cần so sánh/merge trước để tránh ghi đè.
5. Kiểm tra thư mục gốc GitHub vẫn có `index.html`, `api/`, `lib/`, `assets/`, `package.json`, `vercel.json`. **Không đặt tất cả trong thư mục con**. Không đưa `.env` thật hay mật khẩu lên GitHub.
6. Vercel tự động deploy khi GitHub có commit mới; xem **Deployments → Ready**. Nếu không tự deploy thì redeploy. Các biến `DATABASE_URL`, `SESSION_SECRET`, `SETUP_TOKEN` **giữ nguyên**, không phải nhập lại.
7. Truy cập website Vercel và **đăng nhập lại bằng tài khoản Admin hiện có** (session cũ hết hiệu lực vì nâng cấp định dạng phiên). Không tạo lại Admin.

## Chức năng mới

- **Quản lý khoa/phòng:** Thêm, sửa tên, khóa và kích hoạt lại. Mã khoa/phòng không đổi sau khi tạo. Khóa khoa/phòng làm người dùng thuộc đơn vị không đăng nhập/truy cập API nghiệp vụ; người dùng mới không thể được gán vào khoa/phòng đã khóa. Dữ liệu, báo cáo, tài khoản cũ vẫn tồn tại.
- **Quản lý nhân viên:** Thêm nhân viên với mã như `NV001`; tự tạo tài khoản `nv001` có vai trò khoa/phòng, thuộc đúng đơn vị. Chỉnh sửa họ tên/chức danh/khoa. Ngừng nhân viên sẽ đồng thời khóa tài khoản, kích hoạt lại cần khoa/phòng hoạt động.
- **Quản lý tài khoản:** Danh sách tài khoản, khóa/kích hoạt tài khoản không phải Admin, cấp lại mật khẩu tạm cho tài khoản không phải Admin. Những tài khoản thủ công đã tạo từ trước vẫn giữ nguyên.
- **Đổi mật khẩu bắt buộc:** Mật khẩu tạm sinh ngẫu nhiên tại server, chỉ hiển thị 1 lần sau khi tạo/cấp lại. Người dùng phải đổi mật khẩu lần đầu trước khi xem Dashboard hoặc nhập số liệu. Không sử dụng mã nhân viên làm mật khẩu mặc định vì dễ đoán.
- **Bảo vệ phiên:** Khóa tài khoản, ngừng nhân viên, điều chuyển nhân viên, đặt lại mật khẩu và đổi mật khẩu đều làm phiên cũ mất hiệu lực (đơn vị bị khóa bị kiểm tra khi xác thực).
- Nhật ký tạo/sửa/khóa tại `audit_logs`.

## Kiểm tra nhanh sau triển khai

1. Admin vào **Quản lý khoa/phòng**, thấy các đơn vị đã có từ SQL cũ. Có thể thử tạo đơn vị giả `DEMO` rồi ngừng sử dụng, **không** làm thử trên đơn vị có dữ liệu thật.
2. Admin vào **Quản lý nhân viên**, tạo `NVTEST01` cho khoa/phòng đang hoạt động. Màn hình hiển thị tên đăng nhập và mật khẩu **chỉ một lần**. Lưu an toàn trước khi đóng.
3. Đăng xuất Admin, đăng nhập `nvtest01` với mật khẩu tạm. Phần mềm yêu cầu **đổi mật khẩu**. Sau khi đổi, người dùng chỉ thấy đơn vị được gán (nhập báo cáo phương án A).
4. Đăng nhập lại Admin và khóa nhân viên thử nghiệm; xác nhận người dùng không thể đăng nhập. Mở lại khi cần. Không cần xóa hồ sơ/báo cáo.
5. Kiểm tra **Nhập báo cáo** và **Tổng hợp năm** còn hiển thị như phiên bản trước.

## Lưu ý và giới hạn

- **Giai đoạn này chỉ triển khai nhóm 1**: khoa/phòng, nhân viên, tài khoản. Phân công chỉ số hàng loạt, kỳ báo cáo, nhắc hạn, import/export Excel mới sẽ thực hiện ở giai đoạn sau.
- Thay đổi khoa/phòng trong hồ sơ nhân viên làm chuyển **phạm vi truy cập tài khoản từ thời điểm hiện tại**, không chuyển báo cáo lịch sử của đơn vị cũ.
- Hiện giao diện thống kê chỉ chọn các khoa/phòng còn hoạt động. Việc tra cứu lịch sử của đơn vị đã khóa trên giao diện riêng sẽ bổ sung sau; dữ liệu gốc vẫn lưu trong Neon.
- Mỗi nhân viên mới được gán **vai trò `department`**, đúng mô hình nhập tập trung. Nếu cần QLCL manager có thể tạo tài khoản riêng từ trang **Tài khoản & phân quyền**.
- Mã nhân viên (ví dụ `NV001`) được chuyển thành username viết thường (`nv001`); tài khoản có username trùng sẽ bị từ chối.
- **Bảo mật:** Website mới ở mức thử nghiệm nội bộ, không nhập hồ sơ hay thông tin định danh bệnh nhân. Cần thêm rate-limit đăng nhập, CSRF defense phù hợp, giám sát và thử nghiệm bảo mật trước khi đưa vào vận hành chính thức. Không gửi mật khẩu, `DATABASE_URL`, `SESSION_SECRET` hoặc `SETUP_TOKEN` trong ảnh/chát.
- Mã nguồn đã kiểm tra **cú pháp Node.js**, các ID giao diện trùng/thiếu. Chưa thể chạy kiểm thử với Neon/Vercel của bạn từ đây, nên cần thực hiện các ca kiểm thử sau khi deploy.

## Khi báo lỗi

- Nếu `/api/departments` hoặc `/api/employees` báo `500`, thường là **chưa chạy đúng file SQL nâng cấp** hoặc kết nối tới **database Neon khác**. Xem **Vercel → Logs** để tìm thông báo cụ thể, không chia sẻ secret.
- Nếu lỗi 404 API, kiểm tra file mới có `api/departments.mjs`, `api/employees.mjs`, `api/profile.mjs` tại đúng thư mục gốc.
- Nếu sau nâng cấp thấy màn hình đăng nhập, đây là bình thường: phiên cũ không còn hiệu lực, đăng nhập lại bằng mật khẩu Admin cũ.
