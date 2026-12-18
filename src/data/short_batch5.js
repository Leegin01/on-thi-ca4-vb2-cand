(function () {
  const rows = [
    ['Nhà nước học', 'Nhận biết', 'Theo Điều 117 Hiến pháp 2013, Hội đồng bầu cử quốc gia gồm Chủ tịch, các Phó Chủ tịch và các Ủy viên; ai là cơ quan thành lập ra Hội đồng bầu cử quốc gia? (Gợi ý: 2 từ)', 'Nhập tên cơ quan', ['quoc hoi', 'quốc hội'], 'Quốc hội', 'Quốc hội thành lập Hội đồng bầu cử quốc gia gồm Chủ tịch, các Phó Chủ tịch và các Ủy viên.'],
    ['Nhà nước học', 'Nhận biết', 'Theo Điều 118 Hiến pháp 2013, người đứng đầu cơ quan Kiểm toán nhà nước do Quốc hội bầu ra gọi là chức danh gì? (Gợi ý: 5 từ: Tổng Kiểm ...)', 'Nhập chức danh', ['tong kiem toan nha nuoc', 'tổng kiểm toán nhà nước', 'tong kiem toan', 'tổng kiểm toán'], 'Tổng Kiểm toán nhà nước', 'Tổng Kiểm toán nhà nước do Quốc hội bầu với nhiệm kỳ 5 năm theo luật định.'],
    ['Nhà nước học', 'Nhận biết', 'Theo Điều 17 Hiến pháp 2013, công dân Việt Nam có thể bị trục xuất, giao nộp cho nhà nước khác không? (Nhập Có hoặc Không)', 'Nhập Có hoặc Không', ['khong', 'không', 'khong the', 'không thể'], 'Không thể (cấm trục xuất, giao nộp)', 'Khoản 2 Điều 17 Hiến pháp 2013: Công dân Việt Nam không thể bị trục xuất, giao nộp cho nhà nước khác.'],
    ['Nhà nước học', 'Thông hiểu', 'Trong mô hình Nhà nước đơn nhất Việt Nam, quan hệ quản lý giữa Chính phủ (cơ quan hành chính nhà nước cao nhất) với Ủy ban nhân dân cấp tỉnh mang tính chất phục tùng mệnh lệnh hành chính dọc hay hoàn toàn độc lập cát cứ? (Gợi ý: 3 từ: phục tùng / chấp hành)', 'Nhập cụm từ', ['phuc tung', 'phục tùng', 'chap hanh', 'chấp hành', 'quan he cap tren cap duoi', 'quan hệ cấp trên cấp dưới'], 'Phục tùng hành chính (cấp dưới chấp hành cấp trên)', 'UBND chịu trách nhiệm trước HĐND cùng cấp VÀ trước cơ quan hành chính nhà nước cấp trên theo nguyên tắc tập trung dân chủ.'],
    ['Pháp luật học', 'Nhận biết', 'Theo Luật Doanh nghiệp 2020, vốn do các thành viên/cổ đông góp hoặc cam kết góp trong một thời hạn nhất định và được ghi vào Điều lệ công ty gọi là vốn gì? (Gợi ý: 3 từ: vốn điều ...)', 'Nhập 3 từ', ['von dieu le', 'vốn điều lệ'], 'Vốn điều lệ', 'Phân biệt Vốn điều lệ (vốn cam kết ghi Điều lệ) với Vốn pháp định (mức vốn tối thiểu do pháp luật quy định đối với một số ngành nghề kinh doanh có điều kiện).'],
    ['Pháp luật học', 'Nhận biết', 'Theo Bộ luật Hình sự 2015, hành vi của người dùng vũ lực, đe dọa dùng vũ lực hoặc lợi dụng tình trạng quẫn bách để giao cấu hoặc thực hiện hành vi quan hệ tình dục khác bằng thủ đoạn ép buộc người đang lệ thuộc mình hoặc người đang trong tình trạng quẫn bách gọi là tội gì? (Gợi ý: 2 từ: cưỡng ...)', 'Nhập tên tội danh', ['cuong dam', 'cưỡng dâm', 'toi cuong dam', 'tội cưỡng dâm'], 'Tội cưỡng dâm', 'Điều 143 BLHS 2015: Tội cưỡng dâm (phân biệt với Hiếp dâm ở thủ đoạn lợi dụng sự lệ thuộc/quẫn bách để miễn cưỡng thuận tình).'],
    ['Pháp luật học', 'Nhận biết', 'Theo Bộ luật Dân sự 2015, thời hạn để chủ sở hữu tài sản bị đánh rơi đến nhận lại tài sản kể từ ngày UBND/Công an cấp xã thông báo công khai trước khi xác lập quyền sở hữu cho người nhặt được (trừ di vật cổ vật) là bao nhiêu năm? (Nhập số năm)', 'Nhập số năm', ['1', '1 nam', '1 năm'], '1 năm', 'Khoản 2 Điều 230 BLDS 2015 quy định thời hạn 01 năm kể từ ngày thông báo công khai.'],
    ['Pháp luật học', 'Nhận biết', 'Theo Luật An ninh quốc gia 2004, cơ quan nào là cơ quan chuyên trách bảo vệ an ninh quốc gia thuộc lực lượng Công an nhân dân? (Gợi ý: 4 từ: Cơ quan An ninh ... / Lực lượng An ninh nhân dân)', 'Nhập tên lực lượng/cơ quan', ['an ninh nhan dan', 'an ninh nhân dân', 'co quan an ninh dieu tra', 'cơ quan an ninh điều tra', 'luc luong an ninh nhan dan', 'lực lượng an ninh nhân dân'], 'Lực lượng An ninh nhân dân / Cơ quan An ninh điều tra', 'Lực lượng An ninh nhân dân cùng Cảnh sát nhân dân hợp thành hai lực lượng nòng cốt của Công an nhân dân.']
  ];

  window.CA4_SHORT_BATCH_5 = rows.map(function (s) {
    return {
      type: 'short',
      topic: s[0],
      level: s[1],
      prompt: s[2],
      placeholder: s[3],
      acceptedAnswers: s[4],
      displayAnswer: s[5],
      explanation: s[6]
    };
  });
})();
