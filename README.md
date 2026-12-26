# PathFinder AI · Hoàn Kiếm

**Bài tập lớn môn Trí tuệ nhân tạo · Nhóm 15**

Ứng dụng tìm đường trên mạng đường có hướng tại Hoàn Kiếm, Hà Nội. Chọn hai trong 600 điểm để so sánh BFS, Dijkstra, A* và Greedy Best-First. Có thể xem chỉ dẫn từng chặng, mô phỏng hành trình và tìm thêm tối đa năm tuyến thay thế bằng thuật toán Yen.

## Chạy thử

1. Tại trang chính của kho mã nguồn, chọn **Code → Download ZIP** và giải nén.
2. Mở [PathFinder_Offline.html](PathFinder_Offline.html) từ thư mục đã giải nén bằng Chrome hoặc Edge. Bản này chạy trực tiếp trên máy, không cần cài Python.
3. Giữ tuyến mẫu từ **Nhà thờ Lớn** đến **Nhà hát Lớn**. Chọn **So sánh** để xem kết quả của bốn thuật toán, hoặc **Mô phỏng hành trình** để theo dõi đường đi.

## Mã nguồn

| Thành phần | Vị trí |
| --- | --- |
| Máy chủ Flask, đồ thị và tìm kiếm | [app.py](app.py), [cartography.py](cartography.py) |
| Giao diện web | [templates](templates/), [static/css](static/css/), [static/js](static/js/) |
| Mạng đường và các điểm có thể chọn | [static/geo](static/geo/) |
| Tìm đường trong trình duyệt | [standalone/engine.js](standalone/engine.js) |
| Đóng gói bản ngoại tuyến | [build_offline.py](build_offline.py) |
| Kiểm thử và kiểm tra dữ liệu | [test_project.py](test_project.py), [test_navigation.py](test_navigation.py), [check_nodes.py](check_nodes.py) |

## Chạy bản Python trên Windows

Giải nén toàn bộ ZIP vào thư mục mới. Dùng Python 3.12 hoặc 3.13 và nhấp đúp **CHAY_PATHFINDER.bat**. Lần đầu cần Internet để cài các thư viện. Trình khởi động dùng cổng trống trên máy, in địa chỉ và mở trình duyệt. Giữ cửa sổ lệnh trong lúc dùng và nhấn Ctrl+C để tắt.

Cách chạy bằng PowerShell trong thư mục chứa `app.py` nếu muốn cố định cổng 5000

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
```

Mở [http://127.0.0.1:5000](http://127.0.0.1:5000). Nếu cổng đang bận, chạy `.\.venv\Scripts\python.exe launch.py` để tự chọn cổng.

## Kiểm thử và tạo lại bản ngoại tuyến

Từ thư mục chứa `app.py`, sau khi cài thư viện, chạy bộ kiểm thử bằng PowerShell.

```powershell
.\.venv\Scripts\python.exe -m unittest -v
```

Sau khi thay đổi giao diện, dữ liệu hoặc mã JavaScript, dùng lệnh sau để tạo lại `PathFinder_Offline.html`.

```powershell
.\.venv\Scripts\python.exe build_offline.py
```

Khi sửa thuật toán trong `app.py`, cập nhật cả `standalone/engine.js` để hai phiên bản cho kết quả nhất quán.

## Chọn điểm và đọc bản đồ

- Nhập tên phố, địa danh hoặc mã HK rồi chọn gợi ý. Có thể gõ không dấu như `nha tho lon`, `ho guom` và `cho dong xuan`. Một phố có thể có nhiều điểm. Mã HK và tọa độ giúp phân biệt chúng.
- Có thể nhấn biểu tượng đầu ô rồi nhấn trên bản đồ. Nếu đã có đủ hai điểm, nhấn vị trí khác để chọn **Từ đây** hoặc **Đến đây**. Ô tìm kiếm trên bản đồ cũng dùng dữ liệu tại máy.
- Trong **Lớp bản đồ**, bật tên đường, địa danh, ranh giới, 600 điểm hoặc số chặng tùy mục đích. Phóng to để xem thêm tên phố. Nền OSM chi tiết cần mạng và có sẵn nhãn của nhà cung cấp.
- Mốc địa danh được quy về điểm hợp lệ trong bộ 600 nút. Tên phố và khoảng cách xấp xỉ từ mốc đến nút được ghi ở cuối danh sách từng chặng. Với Hồ Hoàn Kiếm, ứng dụng lấy một mốc ven bờ bắc. Tháp Rùa và Đền Ngọc Sơn chỉ được chỉ đường đến điểm đường bộ lân cận. Khoảng cách đến mốc tính theo đường chim bay, không cộng vào chiều dài tuyến xe chạy.

## Dữ liệu và thuật toán

- Nguồn gồm 3.892 nút và 6.406 cạnh có hướng. Sau khi lọc ranh giới lịch sử Hoàn Kiếm trước 01/07/2025 và lấy thành phần liên thông mạnh lớn nhất, chương trình dùng 2.510 nút và 4.151 cạnh. Điểm đầu và cuối giới hạn trong 600 điểm, gồm 597 điểm gốc và 3 điểm thay thế. Các nút trung gian thuộc toàn bộ đồ thị đã lọc.
- BFS tối thiểu hóa số cạnh. Dijkstra và A* ưu tiên tổng chiều dài theo mét. Greedy Best-First ưu tiên khoảng cách đường chim bay đến đích. Yen xét tối đa 30 đường đơn, bỏ các đường đã có ở 4 thuật toán và chọn tối đa 5 đường thay thế, ưu tiên giảm chồng lặp. Dijkstra ngược cung cấp cận dưới cho các lần tìm nhánh trong Yen.
- Trên bản đồ đơn, mỗi mũi tên trắng thể hiện chiều tuyến. Khi so sánh, nét và màu khác nhau cho biết phần trùng giữa các thuật toán. Số liệu thời gian thực thi chỉ phản ánh lần chạy hiện tại. Bản HTML dùng JavaScript trong trình duyệt, bản Flask dùng Python trên máy chủ. Không so trực tiếp thời gian thực thi giữa hai môi trường.
- Mô phỏng nội suy theo chiều dài thực của từng cạnh ở tốc độ giả định 25 km/h nhân hệ số phát. Các chỉ dẫn gộp cạnh cùng tên, giảm đoạn nối ngắn dưới 15 m và dùng góc phương vị để ước lượng hướng rẽ. Dữ liệu tĩnh không bao gồm GPS, tắc đường, hạn chế theo giờ hay trạng thái đóng đường mới nhất. Chỉ dùng để học và trình diễn.

## Nguồn bản đồ và thư viện

Dữ liệu mạng đường và ranh giới lịch sử © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL](https://opendatacommons.org/licenses/odbl/1-0/). Nguồn và mạng đường đóng gói tại `static/geo/`. Tệp `landmarks.json` ghi mã mốc đối chiếu trên [Mapcarta](https://mapcarta.com/) bằng trường `source` tương ứng với đoạn cuối đường dẫn, ví dụ [Nhà thờ Lớn](https://mapcarta.com/W28912942) và [Nhà hát Lớn](https://mapcarta.com/W37933050). Các vùng nước, mảng xanh và khối phố được khái quát hóa để định hướng trực quan. Thuật toán chỉ sử dụng đồ thị đường phố.

Leaflet 1.9.4, Lucide và Inter được đóng gói tại máy. Xem giấy phép tại `static/vendor/` và trong bản HTML.
