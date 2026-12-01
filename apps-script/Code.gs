/**
 * Hội Khoa Y Khoa Huế - 2027 — backend nhận đăng ký.
 *
 * Ghi dữ liệu vào Google Sheet, dựa trên bố cục file export.xlsm nhưng đã
 * bỏ hai cột Ngày và Tháng sinh:
 *   - tiêu đề bảng ở dòng 7, dữ liệu bắt đầu từ dòng 8
 *   - A STT | B Ngày đăng ký | C Họ tên | D Người đi kèm | E Lớp |
 *     F Nhóm lớp | G Số thành viên | H Tỉnh Thành (địa chỉ cũ) | I Năm sinh |
 *     J Giới tính | K CCCD/Hộ chiếu | L Số điện thoại | M Nộp phí HK |
 *     N-O Tham gia đầy đủ: Phòng 2 người / Phòng 1 người |
 *     P-Q Chỉ tham gia GALA: Phòng 2 người / Phòng 1 người |
 *     R Không đăng ký KS tại Huế | S Ghi chú |
 *     T Đã đóng phí | U Tài trợ | V Đăng ký KS | W Phí hội khoá
 *   - N..R: đánh "x" vào đúng một ô theo lựa chọn của người đăng ký,
 *     chỉ trên dòng bác sĩ đăng ký
 *   - M và T..W do ban tổ chức tự điền, form không bao giờ ghi vào
 *   - mỗi phiếu = 1 dòng bác sĩ + n dòng người đi kèm
 *   - cột A đánh số thứ tự liên tục cho mọi dòng, không bỏ trống
 *   - cột D ghi mối quan hệ của người đi kèm với người đăng ký
 *     (vợ, con, bạn cùng khóa…); bác sĩ trong hội khóa đi cùng còn có
 *     Lớp riêng ở cột E, đó cũng là cách nhận ra họ
 *   - cột F "Nhóm lớp" mang lớp của người đăng ký, lặp lại trên mọi
 *     dòng của phiếu để gom nhóm cả đoàn
 *
 * Cách dùng: xem README.md ở thư mục gốc.
 */

var SHEET_NAME     = 'dang ky Hoi khoa Hue';
var TITLE_TEXT     = 'Đăng ký Hội khóa Huế-2027';
var HEADER_ROW     = 7;
var FIRST_DATA_ROW = 8;
var LAST_COL       = 23; // đến cột W (cột cuối có tiêu đề)

var HEADERS = [
  'STT', 'Ngày đăng ký', 'Họ tên', 'Người đi kèm', 'Lớp', 'Nhóm lớp',
  'Số thành viên', 'Nơi ở hiện nay (Tỉnh thành trước sáp nhập)', 'Năm sinh', 'Giới tính',
  'CCCD/ Hộ chiếu', 'Số điện thoại', 'Nộp phí HK',
  'Phòng 2 người', 'Phòng 1 người', 'Phòng 2 người', 'Phòng 1 người',
  'Không đăng ký KS tại Huế', 'Ghi chú',
  'Đã đóng phí', 'Tài trợ', 'Đăng ký KS', 'Phí hội khoá'
];

var COL_WIDTHS = [40, 105, 185, 90, 55, 65, 55, 130, 65, 60, 115, 105,
                  70, 70, 70, 70, 70, 90, 230, 75, 75, 75, 80];

var COL_TINH          = 8;   // cột H
var COL_NAM_SINH      = 9;   // cột I
var COL_SO_THANH_VIEN = 7;   // cột G — chỉ dòng bác sĩ đăng ký mới có
var COL_GIOI_TINH     = 10;  // cột J
var COL_CCCD          = 11;  // cột K — cùng cột SĐT giữ dạng chữ
var COL_LUA_CHON      = 14;  // cột N — đầu khối N..R đánh dấu x
var SO_COT_LUA_CHON   = 5;   // N, O, P, Q, R
var COL_GHI_CHU       = 19;  // cột S
var COL_DATA_END      = 12;  // cột L — khối A..L ghi liền một lần

// Ô (tính từ N) được đánh x theo hình thức tham gia + loại phòng
function viTriX_(thamGia, phong) {
  if (thamGia === 'Đầy đủ') return phong === '1' ? 1 : 0;   // O : N
  if (thamGia === 'Gala')   return phong === '1' ? 3 : 2;   // Q : P
  if (thamGia === 'Nhà tại Huế') return 4;                  // R
  return -1;
}

// Giữ giống hệt danh sách trong assets/provinces.js
var PROVINCES = [
  'Bình Định', 'Bình Phước', 'Bình Thuận', 'Bà Rịa - Vũng Tàu', 'Đà Nẵng',
  'Đắk Lắk', 'Đắk Nông', 'Đồng Nai', 'Gia Lai', 'Hà Nội', 'Hồ Chí Minh',
  'Huế', 'Khánh Hòa', 'Kon Tum', 'Lâm Đồng', 'Ninh Thuận', 'Phú Yên',
  'Quảng Bình', 'Quảng Nam', 'Quảng Ngãi', 'Quảng Trị', 'Vĩnh Long'
];

var PROVINCE_COL = 38;  // cột AL — nguồn cho dropdown (cũ là AB, dời theo các cột mới)
var PROVINCE_MAX = 60;  // số dòng dọn dẹp khi danh sách rút ngắn

/* ===================== Điểm vào ===================== */

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return json({ ok: false, error: 'Không nhận được dữ liệu.' });
    }
    var payload = JSON.parse(e.postData.contents);
    var clean = validate(payload);
    var stt = writeRegistration(clean);
    return json({ ok: true, stt: stt, soThanhVien: 1 + clean.nguoiDiKem.length });
  } catch (err) {
    return json({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doGet() {
  var sheet = getSheet_();
  return json({
    ok: true,
    service: TITLE_TEXT,
    sheet: SHEET_NAME,
    soPhieu: countRegistrations_(sheet)
  });
}

function json(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ===================== Kiểm tra dữ liệu ===================== */

function validate(p) {
  var hoTen = str(p.hoTen);
  var lop   = str(p.lop);
  var tinh  = str(p.tinh);
  var sdt   = str(p.sdt);

  var gioiTinh = str(p.gioiTinh);

  if (!hoTen)    throw new Error('Thiếu họ tên bác sĩ.');
  if (!gioiTinh) throw new Error('Thiếu giới tính.');
  if (!lop)      throw new Error('Thiếu lớp.');
  if (!tinh)     throw new Error('Thiếu nơi ở hiện nay.');
  if (!sdt)      throw new Error('Thiếu số điện thoại.');

  var thamGia = str(p.thamGia);
  var phong   = str(p.phong);
  if (['Đầy đủ', 'Gala', 'Nhà tại Huế'].indexOf(thamGia) < 0)
    throw new Error('Thiếu hình thức tham gia.');
  if (thamGia === 'Nhà tại Huế') phong = '';
  else if (phong !== '1' && phong !== '2') throw new Error('Thiếu loại phòng.');

  var kem = [];
  var list = p.nguoiDiKem || [];
  if (list.length > 20) throw new Error('Quá nhiều người đi kèm trong một phiếu.');
  for (var i = 0; i < list.length; i++) {
    var n = list[i];
    var ten = str(n.hoTen);
    if (!ten) continue; // bỏ qua dòng trống
    kem.push({
      hoTen: ten,
      loai: str(n.loai) || 'Hội khóa',
      lop: str(n.lop),          // chỉ có với BS trong hội khóa
      quanHe: str(n.quanHe),    // chỉ có với người thân đi kèm
      namSinh: num(n.namSinh),
      gioiTinh: str(n.gioiTinh),
      cccd: str(n.cccd)
    });
  }

  return {
    hoTen: hoTen, lop: lop, tinh: tinh, sdt: sdt, gioiTinh: gioiTinh,
    cccd: str(p.cccd),
    namSinh: num(p.namSinh),
    thamGia: thamGia, phong: phong,
    ghiChu: str(p.ghiChu),
    nguoiDiKem: kem
  };
}

function str(v) {
  return v === null || v === undefined ? '' : String(v).trim().slice(0, 500);
}

function num(v) {
  if (v === null || v === undefined || v === '') return '';
  var n = Number(v);
  return isNaN(n) ? '' : n;
}

/* ===================== Ghi vào Sheet ===================== */

function writeRegistration(d) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000); // tránh hai người gửi cùng lúc ghi đè nhau
  try {
    var sheet = getSheet_();
    var startRow = nextRow_(sheet);
    var soPhieu = countRegistrations_(sheet) + 1;
    var now = new Date();
    var soThanhVien = 1 + d.nguoiDiKem.length;

    var rows = [];

    // Dòng bác sĩ đăng ký. Cột F "Nhóm lớp" chính là lớp của người này
    // và được lặp lại y hệt trên mọi dòng của phiếu.
    // Cột A để tạm rỗng, sẽ đánh số ở dưới.
    rows.push([
      '', now, d.hoTen, '', d.lop, d.lop, soThanhVien, d.tinh,
      d.namSinh, d.gioiTinh, d.cccd, d.sdt
    ]);

    // Khối N..S: 5 ô đánh x + Ghi chú. Chỉ dòng bác sĩ đăng ký có nội dung,
    // dòng người đi kèm để trống để đếm phòng không bị trùng.
    var tail = [['', '', '', '', '', d.ghiChu]];
    var x = viTriX_(d.thamGia, d.phong);
    if (x >= 0) tail[0][x] = 'x';

    // Các dòng người đi kèm.
    // Cột D ghi mối quan hệ với người đăng ký (vợ, con, bạn cùng khóa…)
    // cho cả hai loại người đi kèm. Muốn biết ai là BS trong hội khóa
    // thì xem cột E "Lớp" — chỉ họ mới có lớp riêng.
    // Cột Ghi chú luôn để trống — chỉ dòng bác sĩ đăng ký mới mang nội
    // dung do người dùng tự nhập.
    d.nguoiDiKem.forEach(function (n) {
      rows.push([
        '', now, n.hoTen, n.quanHe || (n.loai === 'Gia đình' ? 1 : ''),
        n.lop, d.lop, '', '',
        n.namSinh, n.gioiTinh, n.cccd, ''
      ]);
      tail.push(['', '', '', '', '', '']);
    });

    // Cột A đánh số thứ tự cho MỌI dòng, tăng dần liên tục theo vị trí
    // dòng trong bảng — dòng người đi kèm cũng có số, không bỏ trống.
    rows.forEach(function (r, i) {
      r[0] = startRow + i - FIRST_DATA_ROW + 1;
    });

    // Ghi hai khối A..L và N..S, chừa cột M và T..W cho ban tổ chức.
    sheet.getRange(startRow, 1, rows.length, COL_DATA_END).setValues(rows);
    sheet.getRange(startRow, COL_LUA_CHON, tail.length, SO_COT_LUA_CHON + 1).setValues(tail);
    formatRows_(sheet, startRow, rows.length);
    SpreadsheetApp.flush();
    return soPhieu;
  } finally {
    lock.releaseLock();
  }
}

function nextRow_(sheet) {
  var last = sheet.getLastRow();
  if (last < FIRST_DATA_ROW) return FIRST_DATA_ROW;
  var col = sheet.getRange(FIRST_DATA_ROW, 3, last - FIRST_DATA_ROW + 1, 1).getValues();
  for (var i = col.length - 1; i >= 0; i--) {
    if (String(col[i][0]).trim() !== '') return FIRST_DATA_ROW + i + 1;
  }
  return FIRST_DATA_ROW;
}

/**
 * Số phiếu đã có = số dòng có điền "Số thành viên" (cột F).
 * Không dùng cột D làm mốc được nữa: bác sĩ trong hội khóa đi kèm cũng
 * để trống cột D giống dòng bác sĩ đăng ký.
 */
function countRegistrations_(sheet) {
  var last = sheet.getLastRow();
  if (last < FIRST_DATA_ROW) return 0;
  var vals = sheet.getRange(FIRST_DATA_ROW, COL_SO_THANH_VIEN, last - FIRST_DATA_ROW + 1, 1).getValues();
  var n = 0;
  for (var i = 0; i < vals.length; i++) {
    if (String(vals[i][0]).trim() !== '') n++;
  }
  return n;
}

/**
 * Tô định dạng cho các dòng vừa ghi.
 *
 * Định dạng chỉ để nhìn cho dễ, KHÔNG được phép làm hỏng phiếu đăng ký.
 * Nếu sheet đã được chuyển thành Bảng (Table) hoặc cột bị gán "loại cột"
 * cố định thì Google chặn setNumberFormat và ném lỗi — khi đó dữ liệu đã
 * ghi xong nhưng người đăng ký lại nhận thông báo thất bại rồi gửi lại,
 * sinh ra phiếu trùng. Vì vậy mỗi bước định dạng chạy riêng và lỗi thì
 * bỏ qua.
 */
function formatRows_(sheet, startRow, count) {
  tryFormat_(function () {
    sheet.getRange(startRow, 2, count, 1).setNumberFormat('dd/mm/yyyy hh:mm');
  });
  tryFormat_(function () {
    sheet.getRange(startRow, COL_NAM_SINH, count, 1).setNumberFormat('0');
  });
  tryFormat_(function () {
    // CCCD & SĐT giữ dạng chữ để không mất số 0 ở đầu
    sheet.getRange(startRow, COL_CCCD, count, 2).setNumberFormat('@');
  });
  tryFormat_(function () {
    sheet.getRange(startRow, 1, count, LAST_COL)
         .setVerticalAlignment('middle')
         .setBorder(true, true, true, true, true, true, '#d9d9d9', SpreadsheetApp.BorderStyle.SOLID);
  });
  tryFormat_(function () {
    sheet.getRange(startRow, COL_LUA_CHON, count, SO_COT_LUA_CHON)
         .setHorizontalAlignment('center');
  });
  tryFormat_(function () {
    sheet.getRange(startRow, COL_GHI_CHU, count, 1).setWrap(true);
  });
}

function tryFormat_(fn) {
  try {
    fn();
  } catch (err) {
    Logger.log('Bỏ qua lỗi định dạng: %s', err && err.message ? err.message : err);
  }
}

/* ===================== Tạo / lấy sheet ===================== */

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) sheet = buildSheet_(ss);
  return sheet;
}

/**
 * Chạy tay một lần từ trình soạn thảo Apps Script để dựng sẵn bảng
 * (tiêu đề, khung, danh sách tỉnh thành, dropdown giới tính).
 */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME) || buildSheet_(ss);
  writeProvinceList_(sheet);
  applyValidation_(sheet);
  Logger.log('Đã chuẩn bị xong sheet "%s".', SHEET_NAME);
  return sheet.getName();
}

function buildSheet_(ss) {
  var sheet = ss.insertSheet(SHEET_NAME, 0);

  sheet.getRange('A1').setValue(TITLE_TEXT)
       .setFontSize(15).setFontWeight('bold').setFontColor('#0f5c52');

  sheet.getRange(HEADER_ROW, 1, 1, LAST_COL)
       .setValues([HEADERS])
       .setFontWeight('bold')
       .setBackground('#e8f2f0')
       .setHorizontalAlignment('center')
       .setVerticalAlignment('middle')
       .setWrap(true)
       .setBorder(true, true, true, true, true, true, '#b7c9c6', SpreadsheetApp.BorderStyle.SOLID);

  // Màu và nhóm tiêu đề cho khối lựa chọn, giống file TK them.xlsx
  sheet.getRange(HEADER_ROW, 14, 1, 2).setBackground('#ccffff');
  sheet.getRange(HEADER_ROW, 16, 1, 2).setBackground('#ffffcc');
  sheet.getRange(HEADER_ROW, 18).setBackground('#f4cccc');
  sheet.getRange(HEADER_ROW - 1, 14, 1, 2).merge()
       .setValue('Tham gia đầy đủ (3 ngày 2 đêm)').setBackground('#ccffff');
  sheet.getRange(HEADER_ROW - 1, 16, 1, 2).merge()
       .setValue('Chỉ tham gia GALA (2 ngày 1 đêm)').setBackground('#ffffcc');
  sheet.getRange(HEADER_ROW - 1, 14, 1, 4)
       .setFontWeight('bold').setHorizontalAlignment('center').setWrap(true);

  COL_WIDTHS.forEach(function (w, i) { sheet.setColumnWidth(i + 1, w); });
  sheet.setFrozenRows(HEADER_ROW);

  writeProvinceList_(sheet);
  sheet.hideColumns(LAST_COL + 1, PROVINCE_COL - LAST_COL); // ẩn X..AL

  applyValidation_(sheet);
  return sheet;
}

/** Ghi (hoặc ghi đè) danh sách tỉnh thành ở cột AL — nguồn của dropdown. */
function writeProvinceList_(sheet) {
  sheet.getRange(HEADER_ROW, PROVINCE_COL).setValue('Tỉnh thành').setFontWeight('bold');
  sheet.getRange(FIRST_DATA_ROW, PROVINCE_COL, PROVINCE_MAX, 1).clearContent();
  sheet.getRange(FIRST_DATA_ROW, PROVINCE_COL, PROVINCES.length, 1)
       .setValues(PROVINCES.map(function (p) { return [p]; }));
}

function applyValidation_(sheet) {
  var n = 500; // số dòng áp dụng quy tắc nhập liệu

  var gioiTinh = SpreadsheetApp.newDataValidation()
    .requireValueInList(['Nam', 'Nữ'], true).setAllowInvalid(true).build();
  sheet.getRange(FIRST_DATA_ROW, COL_GIOI_TINH, n, 1).setDataValidation(gioiTinh);

  var tinh = SpreadsheetApp.newDataValidation()
    .requireValueInRange(sheet.getRange(FIRST_DATA_ROW, PROVINCE_COL, PROVINCES.length, 1), true)
    .setAllowInvalid(true).build();
  sheet.getRange(FIRST_DATA_ROW, COL_TINH, n, 1).setDataValidation(tinh);
}
