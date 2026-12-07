# Giai đoạn 9. Website giới thiệu (trungsaucannxi.com)

> **Mục tiêu:** có website công khai giới thiệu sản phẩm, trang trại, blog kinh nghiệm và các chính sách, để khách xem, Google tìm thấy, Facebook / TikTok duyệt app. Nút "Đăng nhập quản lý" ở cuối trang dẫn sang web quản lý đơn.  
> **Làm khi nào:** sau khi web quản lý đã chạy (Giai đoạn 4).  
> **Thời gian:** khoảng 15 phút cài, còn lại là viết nội dung.

```
https://trungsaucannxi.com        ← website công khai (cùng server, cùng container với web quản lý)
https://www.trungsaucannxi.com    ← tự chuyển về trungsaucannxi.com
https://don.trungsaucannxi.com    ← web quản lý đơn (như cũ)
```

Server nhìn **tên miền** để biết trả trang nào. Ở tên miền công khai không có API quản lý nào (gọi `/api/...` chỉ ra trang "Không tìm thấy").

## 1. Các trang có sẵn

| Đường dẫn | Nội dung | Sửa ở đâu (web quản lý → **Website**) |
|---|---|---|
| `/` | Trang chủ: khẩu hiệu, nút Messenger / Zalo / Gọi, sản phẩm, cách dùng, bài viết mới | Thông tin shop, Sản phẩm |
| `/san-pham` | Sản phẩm, giá, cách dùng và bảo quản | Sản phẩm, Thông tin shop |
| `/trang-trai` | Câu chuyện và hình ảnh trang trại | Thông tin shop |
| `/blog`, `/blog/<bài>` | Kinh nghiệm chăn nuôi | Bài viết |
| `/lien-he` | SĐT, Zalo, Messenger, địa chỉ, thông tin hộ kinh doanh | Thông tin shop |
| `/chinh-sach/bao-mat` · `dieu-khoan` · `giao-hang` · `doi-tra` · `xoa-du-lieu` | Các chính sách (có **bản nháp sẵn**, cần đọc lại và sửa cho đúng) | Chính sách |
| `/sitemap.xml`, `/robots.txt` | Cho Google | Tự tạo |
| `/dang-nhap` | Chuyển sang web quản lý | — |

Trang chủ có: số liệu nổi bật, *Sâu canxi là gì*, bảng dinh dưỡng, lợi ích cho gà / vịt / chim / cá / ếch…, lợi ích khi tự nuôi, quy trình 4 bước có ảnh, sản phẩm, ảnh trang trại, câu hỏi thường gặp, bài viết mới, nguồn tham khảo.

- **Nội dung mặc định** (đã viết sẵn, dựa trên tài liệu có nguồn): `server/src/site/content.js` (`SITE_DEFAULTS`, `HOME`). Mục nào chủ shop sửa trong web quản lý thì chỉ lưu mục đó; mục chưa sửa luôn theo bản mặc định mới nhất.
- **3 bài viết mẫu** (`server/src/site/seed-posts.js`) tự đăng **1 lần** khi website chạy lần đầu: *Sâu canxi là gì*, *Hướng dẫn ấp trứng và nuôi sâu*, *Cách cho gà, vịt, chim, cá ăn sâu canxi*. Sửa / gỡ trong **Website → Bài viết**.
- **Ảnh và logo có sẵn:** `server/site/img/` (logo.svg, ảnh trang trại, hũ trứng). Muốn thêm ảnh: tải lên trong web quản lý.
- Sản phẩm là **trứng ruồi lính đen để khách tự ấp nở**, nuôi thành sâu canxi — nội dung không ghi "cho vật nuôi ăn trứng trực tiếp".
- Giao diện sẽ đổi tiếp theo mẫu chủ shop gửi (`server/site/site.css`, `server/src/site/render.js`).

## 2. Chạy thử trên máy

`npm run dev` như Giai đoạn 1, rồi mở **http://site.localhost:3000** (Chrome / Edge tự hiểu `*.localhost`). Web quản lý vẫn ở http://localhost:3000.

## 3. Nối tên miền gốc trên Cloudflare (✅ đã làm 24/11/2026)

1. **Cloudflare → trungsaucannxi.com → DNS → Records**: xóa bản ghi `A trungsaucannxi.com → 103.200.23.139` (trang chờ của Vietnix; còn bản ghi này thì `trungsaucannxi.com` vẫn hiện trang Vietnix) và `CNAME www` nếu có. Bấm vào dòng → **Edit** → **Delete**. **Giữ nguyên** bản ghi TXT `google-site-verification=…`.
2. **Zero Trust → Networks → Tunnels → quanly-don**. Giao diện mới không còn mục *Public Hostname*: ở sơ đồ **Routes** bấm **+ Add route** → **Published application**:

   | Subdomain | Domain | Service |
   |---|---|---|
   | *(để trống)* | `trungsaucannxi.com` | HTTP → `web:3000` |
   | `www` | `trungsaucannxi.com` | HTTP → `web:3000` |

3. Kiểm tra lại **DNS → Records** phải có: `trungsaucannxi.com | Tunnel | quanly-don`, `www.trungsaucannxi.com | Tunnel | quanly-don`, `don.trungsaucannxi.com | Tunnel | quanly-don`, và dòng TXT của Google.
4. Đợi 1–2 phút rồi mở https://trungsaucannxi.com bằng **tab ẩn danh** (trình duyệt có thể còn nhớ trang Vietnix).

Kiểm tra nhanh bằng lệnh (máy nào cũng được):
```bash
curl -sI https://trungsaucannxi.com | head -1            # HTTP/2 200
curl -sI https://www.trungsaucannxi.com | grep -i location   # → https://trungsaucannxi.com/
curl -s https://trungsaucannxi.com/api/orders -o /dev/null -w "%{http_code}
"   # 404: không lộ API quản lý
```

Cloudflare có hiện khuyến nghị *"Email cannot reach @trungsaucannxi.com"*: shop không dùng email theo tên miền nên bỏ qua.

Không cần sửa `.env`: server mặc định coi `trungsaucannxi.com`, `www.trungsaucannxi.com` là website công khai. Đổi tên miền khác thì đặt `SITE_HOSTS=ten-mien.vn,www.ten-mien.vn` trong `.env`.

## 4. Viết nội dung

> **Việc đầu tiên sau khi lên mạng:** vào **Website → Thông tin shop** điền SĐT và link Messenger (`https://m.me/<tên-page>`). Chưa điền thì website **không hiện nút liên hệ / đặt hàng** nào.


Vào web quản lý → **Website**:

- **Thông tin shop:** tên, khẩu hiệu, ảnh trang chủ, logo, SĐT / Zalo / link Messenger (`https://m.me/<tên-page>`), fanpage, TikTok, địa chỉ, thông tin hộ kinh doanh, nội dung trang Trang trại, cách dùng.
- **Sản phẩm:** tên, quy cách, giá (để 0 thì hiện "Giá: liên hệ"), ảnh, mô tả.
- **Bài viết:** *Viết bài mới* → tiêu đề, ảnh bìa, nội dung → **Lưu nháp** (chưa ai thấy) hoặc **Đăng bài**. Nút **Chèn ảnh** tải ảnh lên và chèn vào chỗ con trỏ; **Xem trước** để xem bài trông thế nào.
- **Chính sách:** chọn từng chính sách, sửa, Lưu.

Cách viết nội dung (Markdown):

```
## Tiêu đề mục
Đoạn văn. Dòng trống để sang đoạn mới.

- gạch đầu dòng
1. đánh số

**chữ đậm**, *chữ nghiêng*, [chữ có link](https://...)
> trích dẫn / mẹo
```

Ảnh tải lên được tự thu nhỏ (cạnh dài tối đa 1600px), lưu ở `data/uploads/` trên server (nằm trong thư mục dữ liệu, giữ qua các lần deploy).

## 5. Dùng khi nộp duyệt app (Facebook, TikTok, Google)

| Ô cần điền | Link |
|---|---|
| Website / Trang chủ | `https://trungsaucannxi.com` |
| Chính sách quyền riêng tư | `https://trungsaucannxi.com/chinh-sach/bao-mat` |
| Điều khoản dịch vụ | `https://trungsaucannxi.com/chinh-sach/dieu-khoan` |
| Hướng dẫn xóa dữ liệu | `https://trungsaucannxi.com/chinh-sach/xoa-du-lieu` |

Trước khi nộp: điền đủ **Liên hệ** và **thông tin hộ kinh doanh**, đọc lại các chính sách. Link cũ `https://don.trungsaucannxi.com/privacy.html` (đã khai báo cho Google) vẫn chạy.

## 6. Sắp làm

- Đổi giao diện theo mẫu chủ shop gửi.
- Form **đặt hàng trên website** (đơn vào thẳng trang Kho, kiểm tra trùng SĐT / Sổ đỏ, chống spam).

---

← [Giai đoạn 8: Messenger](8-messenger.md) · [Mục lục](README.md)
