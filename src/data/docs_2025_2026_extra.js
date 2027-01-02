(function () {
  // 36 câu hỏi chuyên sâu về:
  // - Nghị quyết 27-NQ/TW (09/11/2022): 12 câu
  // - Văn kiện Đại hội XIV của Đảng (19–23/01/2026): 12 câu
  // - Luật Ban hành VBQPPL 64/2025/QH15 & sửa đổi 87/2025/QH15: 6 câu
  // - Hiến pháp 2013 (sửa đổi NQ 203/2025/QH15) & Nghị quyết 66-NQ/TW: 6 câu
  // Format: [topic, level, prompt, options, answerIdx, explanation, docTag]
  const rows = [
    // ==================== NGHỊ QUYẾT 27-NQ/TW (12 câu) ====================
    [
      'Nhà nước học',
      'Nhận biết',
      'Nghị quyết số 27-NQ/TW ngày 09/11/2022 của Ban Chấp hành Trung ương Đảng khóa XIII đề cập đến chủ đề trọng tâm nào?',
      [
        'Tiếp tục xây dựng và hoàn thiện Nhà nước pháp quyền xã hội chủ nghĩa Việt Nam trong giai đoạn mới.',
        'Đổi mới căn bản, toàn diện giáo dục và đào tạo.',
        'Phát triển kinh tế tư nhân trở thành một động lực quan trọng.',
        'Chủ động ứng phó với biến đổi khí hậu và bảo vệ môi trường.'
      ],
      0,
      'Nghị quyết 27-NQ/TW (09/11/2022) là văn kiện chiến lược định hướng xây dựng và hoàn thiện Nhà nước pháp quyền XHCN Việt Nam đến năm 2030, tầm nhìn 2045.',
      'nq27'
    ],
    [
      'Nhà nước học',
      'Nhận biết',
      'Theo Nghị quyết số 27-NQ/TW năm 2022, Nhà nước pháp quyền xã hội chủ nghĩa Việt Nam được khái quát gồm bao nhiêu đặc trưng cơ bản?',
      [
        '8 đặc trưng.',
        '4 đặc trưng.',
        '5 đặc trưng.',
        '10 đặc trưng.'
      ],
      0,
      'NQ 27-NQ/TW hệ thống hóa 8 đặc trưng cơ bản: Đảng lãnh đạo; của/do/vì Nhân dân; bảo vệ quyền con người/công dân; thượng tôn HP & PL; quyền lực thống nhất có phân công – phối hợp – kiểm soát; hệ thống PL dân chủ – đồng bộ – minh bạch; Tòa án độc lập xét xử; tôn trọng điều ước quốc tế.',
      'nq27'
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Theo Nghị quyết 27-NQ/TW, đặc trưng chính trị cốt lõi bảo đảm định hướng xã hội chủ nghĩa của Nhà nước pháp quyền XHCN Việt Nam là gì?',
      [
        'Do Đảng Cộng sản Việt Nam lãnh đạo.',
        'Tổ chức theo mô hình đa đảng đối lập.',
        'Tòa án do cử tri trực tiếp bầu theo nhiệm kỳ 2 năm.',
        'Chính quyền địa phương hoàn toàn tự trị lập pháp.'
      ],
      0,
      'Đặc trưng thứ nhất trong 8 đặc trưng của Nhà nước pháp quyền XHCN Việt Nam là "do Đảng Cộng sản Việt Nam lãnh đạo".',
      'nq27'
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Về nguyên tắc tổ chức quyền lực nhà nước, Nghị quyết 27-NQ/TW yêu cầu tiếp tục hoàn thiện cơ chế nào?',
      [
        'Quyền lực nhà nước là thống nhất, được phân công rành mạch, phối hợp chặt chẽ và kiểm soát hiệu quả.',
        'Tách rời hoàn toàn 3 quyền lập pháp, hành pháp và tư pháp theo mô hình đối trọng tuyệt đối.',
        'Tập trung toàn bộ quyền xét xử vào cơ quan hành pháp.',
        'Loại bỏ cơ chế kiểm soát quyền lực giữa các cơ quan nhà nước.'
      ],
      0,
      'NQ 27-NQ/TW nhấn mạnh 3 cụm từ then chốt: "phân công rành mạch, phối hợp chặt chẽ, kiểm soát hiệu quả" trên nền tảng quyền lực thống nhất.',
      'nq27'
    ],
    [
      'Nhà nước học',
      'Nhận biết',
      'Theo Nghị quyết 27-NQ/TW, khi xét xử, Thẩm phán và Hội thẩm nhân dân thực hiện nguyên tắc nào?',
      [
        'Độc lập và chỉ tuân theo pháp luật.',
        'Phục tùng chỉ đạo hành chính của UBND cùng cấp.',
        'Xét xử theo dư luận mạng xã hội.',
        'Xin ý kiến cấp trên về mức án trước khi nghị án.'
      ],
      0,
      'Một trong 8 đặc trưng tại NQ 27-NQ/TW (và Hiến pháp 2013) là Tòa án độc lập theo thẩm quyền xét xử; thẩm phán và hội thẩm xét xử độc lập và chỉ tuân theo pháp luật.',
      'nq27'
    ],
    [
      'Nhà nước học',
      'Nhận biết',
      'Mục tiêu đến năm 2030 trong Nghị quyết 27-NQ/TW đối với nền tư pháp Việt Nam là gì?',
      [
        'Hoàn thành cơ bản việc xây dựng nền tư pháp chuyên nghiệp, hiện đại, công bằng, nghiêm minh, liêm chính, phụng sự Tổ quốc, phục vụ Nhân dân.',
        'Tư nhân hóa toàn bộ hoạt động xét xử hình sự.',
        'Bãi bỏ hoàn toàn chế độ tranh tụng tại phiên tòa.',
        'Giảm số lượng cấp xét xử xuống còn 1 cấp duy nhất trên toàn quốc.'
      ],
      0,
      'NQ 27-NQ/TW đặt mục tiêu đến 2030 cơ bản xây dựng nền tư pháp với 5 tính chất nổi bật: chuyên nghiệp, hiện đại, công bằng, nghiêm minh, liêm chính.',
      'nq27'
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Theo Nghị quyết 27-NQ/TW, tầm nhìn đến năm 2045 gắn việc hoàn thiện Nhà nước pháp quyền XHCN Việt Nam với mục tiêu phát triển đất nước nào?',
      [
        'Trở thành nước phát triển, có thu nhập cao theo định hướng xã hội chủ nghĩa.',
        'Trở thành nước đang phát triển có thu nhập trung bình thấp.',
        'Duy trì cơ cấu nông nghiệp là chủ yếu.',
        'Đạt mức thu nhập trung bình cao của khu vực Đông Nam Á.'
      ],
      0,
      'Mốc 2045 (100 năm thành lập nước): Việt Nam trở thành nước phát triển, có thu nhập cao theo định hướng XHCN.',
      'nq27'
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Trong 8 đặc trưng của Nhà nước pháp quyền XHCN Việt Nam theo NQ 27-NQ/TW, hệ thống pháp luật phải đáp ứng yêu cầu nào về khả năng tiếp cận và tính ổn định?',
      [
        'Dân chủ, công bằng, nhân đạo, đầy đủ, đồng bộ, thống nhất, kịp thời, khả thi, công khai, minh bạch, ổn định, dễ tiếp cận.',
        'Khó hiểu để chỉ chuyên gia pháp lý mới nắm được.',
        'Thường xuyên thay đổi hàng tháng theo ý chí chủ quan.',
        'Chỉ lưu hành nội bộ trong các cơ quan công quyền.'
      ],
      0,
      'NQ 27-NQ/TW nêu rõ chuỗi yêu cầu chất lượng của hệ thống pháp luật hiện đại, bảo đảm được thực hiện nghiêm minh và nhất quán.',
      'nq27'
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Theo Nghị quyết 27-NQ/TW, vai trò của "thượng tôn Hiến pháp và pháp luật" đến năm 2030 được xác định như thế nào?',
      [
        'Trở thành chuẩn mực ứng xử của mọi chủ thể trong xã hội.',
        'Chỉ áp dụng bắt buộc đối với doanh nghiệp có vốn nước ngoài.',
        'Chỉ áp dụng trong lĩnh vực hình sự và an ninh quốc gia.',
        'Thay thế hoàn toàn vai trò giáo dục của đạo đức xã hội.'
      ],
      0,
      'NQ 27-NQ/TW xác định rõ: đến năm 2030, thượng tôn Hiến pháp và pháp luật trở thành chuẩn mực ứng xử của mọi chủ thể trong xã hội.',
      'nq27'
    ],
    [
      'Nhà nước học',
      'Vận dụng',
      'Đặc trưng thứ 8 trong Nghị quyết 27-NQ/TW về quan hệ giữa Việt Nam với luật pháp quốc tế yêu cầu điều gì?',
      [
        'Tôn trọng và bảo đảm thực hiện các điều ước quốc tế mà Việt Nam là thành viên, gắn bảo vệ lợi ích quốc gia – dân tộc với luật pháp quốc tế.',
        'Từ chối ký kết mọi điều ước quốc tế đa phương.',
        'Áp dụng tự động mọi luật quốc gia nước ngoài không cần xem xét Hiến pháp.',
        'Chỉ thực hiện điều ước quốc tế khi không có quy định về quyền con người.'
      ],
      0,
      'Hội nhập quốc tế gắn với thượng tôn Hiến chương LHQ và luật pháp quốc tế trên cơ sở giữ vững độc lập, chủ quyền và lợi ích quốc gia – dân tộc.',
      'nq27'
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Theo Nghị quyết 27-NQ/TW, mối quan hệ giữa kiểm soát quyền lực nhà nước và phòng, chống tham nhũng, tiêu cực được nhìn nhận như thế nào?',
      [
        'Gắn kết chặt chẽ; kiểm soát quyền lực nhà nước phải hiệu quả để "nhốt quyền lực vào trong lồng cơ chế", phòng ngừa lạm quyền, tham nhũng, tiêu cực.',
        'Hoàn toàn tách biệt, không liên quan đến nhau.',
        'Chỉ cần tăng lương là không cần kiểm soát quyền lực.',
        'Giao quyền kiểm soát tuyệt đối cho một cá nhân duy nhất.'
      ],
      0,
      'Một trong các trọng tâm xuyên suốt của NQ 27-NQ/TW là hoàn thiện cơ chế kiểm soát quyền lực nhà nước cả bên trong và bên ngoài (của Đảng, Quốc hội, tư pháp, MTTQ và Nhân dân).',
      'nq27'
    ],
    [
      'Nhà nước học',
      'Vận dụng',
      'Điểm nối liền mạch giữa Nghị quyết 27-NQ/TW (2022) và Nghị quyết 66-NQ/TW (2025) là gì?',
      [
        'NQ 27 đặt ra khung tổng thể xây dựng Nhà nước pháp quyền XHCN VN; NQ 66 cụ thể hóa thành "đột phá của đột phá" về đổi mới xây dựng và thi hành pháp luật để tháo gỡ điểm nghẽn phát triển.',
        'NQ 66 hủy bỏ toàn bộ mục tiêu của NQ 27.',
        'Hai nghị quyết mâu thuẫn về vai trò tối cao của Hiến pháp.',
        'NQ 27 chỉ áp dụng cho tòa án, NQ 66 chỉ áp dụng cho ngành công an.'
      ],
      0,
      'NQ 66-NQ/TW (30/4/2025) kế thừa và đẩy mạnh thực thi trụ cột pháp luật của NQ 27-NQ/TW (09/11/2022) trong giai đoạn đất nước bước vào kỷ nguyên mới.',
      'nq27'
    ],

    // ==================== VĂN KIỆN ĐẠI HỘI XIV CỦA ĐẢNG (12 câu) ====================
    [
      'Nhà nước học',
      'Nhận biết',
      'Đại hội đại biểu toàn quốc lần thứ XIV của Đảng Cộng sản Việt Nam diễn ra trong thời gian nào và tại đâu?',
      [
        'Từ ngày 19 đến ngày 23/01/2026 tại Thủ đô Hà Nội.',
        'Tháng 05/2025 tại Thành phố Hồ Chí Minh.',
        'Tháng 09/2026 tại Thành phố Đà Nẵng.',
        'Tháng 12/2024 tại Thủ đô Hà Nội.'
      ],
      0,
      'Đại hội XIV của Đảng diễn ra từ ngày 19 đến 23/01/2026 tại Hà Nội (rút ngắn 1,5 ngày so với kế hoạch dự kiến ban đầu 19–25/01/2026), đánh dấu bước ngoặt đưa đất nước bước vào kỷ nguyên vươn mình của dân tộc.',
      'dh14'
    ],
    [
      'Nhà nước học',
      'Nhận biết',
      'Phương châm của Đại hội đại biểu toàn quốc lần thứ XIV của Đảng là gì?',
      [
        'Đoàn kết – Dân chủ – Kỷ cương – Đột phá – Phát triển.',
        'Đoàn kết – Dân chủ – Kỷ cương – Sáng tạo – Phát triển.',
        'Ổn định – Hội nhập – Tăng trưởng – Bền vững.',
        'Dân chủ – Công bằng – Văn minh – Hiện đại.'
      ],
      0,
      'Ghi nhớ bẫy phân biệt với ĐH XIII ("Sáng tạo"): phương châm Đại hội XIV là "Đoàn kết – Dân chủ – Kỷ cương – Đột phá – Phát triển".',
      'dh14'
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Cụm từ chiến lược mang tính dấu ấn lịch sử trong chủ đề của Đại hội XIV của Đảng là gì?',
      [
        'Tự cường, tự tin, tiến mạnh trong kỷ nguyên vươn mình của dân tộc.',
        'Duy trì cơ chế kế hoạch hóa tập trung.',
        'Chuyển sang phát triển khép kín nội địa.',
        'Chỉ ưu tiên tốc độ, không gắn với mục tiêu bền vững.'
      ],
      0,
      'Chủ đề ĐH XIV nhấn mạnh: "...tự cường, tự tin, tiến mạnh trong kỷ nguyên vươn mình của dân tộc, vì hòa bình, độc lập, dân chủ, giàu mạnh, phồn vinh, văn minh, hạnh phúc, vững bước đi lên chủ nghĩa xã hội."',
      'dh14'
    ],
    [
      'Nhà nước học',
      'Nhận biết',
      'Theo Văn kiện Đại hội XIV, mục tiêu đến năm 2030 (kỷ niệm 100 năm thành lập Đảng) phấn đấu đưa Việt Nam trở thành nước như thế nào?',
      [
        'Nước đang phát triển có công nghiệp hiện đại, thu nhập trung bình cao.',
        'Nước phát triển, có thu nhập cao.',
        'Nước công nghiệp phát triển đứng đầu thế giới.',
        'Nước đang phát triển có thu nhập trung bình thấp.'
      ],
      0,
      'Mốc 100 năm thành lập Đảng (2030): nước đang phát triển có công nghiệp hiện đại, thu nhập trung bình cao.',
      'dh14'
    ],
    [
      'Nhà nước học',
      'Nhận biết',
      'Theo Văn kiện Đại hội XIV, tầm nhìn đến năm 2045 (kỷ niệm 100 năm thành lập nước) phấn đấu đưa Việt Nam trở thành:',
      [
        'Nước phát triển, thu nhập cao.',
        'Nước đang phát triển có công nghiệp hiện đại.',
        'Nước xuất khẩu nguyên liệu thô hàng đầu.',
        'Nước thu nhập trung bình cao.'
      ],
      0,
      'Mốc 100 năm thành lập nước (2045): nước phát triển, thu nhập cao theo định hướng XHCN.',
      'dh14'
    ],
    [
      'Nhà nước học',
      'Nhận biết',
      'Văn kiện Đại hội XIV định hướng mục tiêu tốc độ tăng trưởng GDP bình quân giai đoạn 2026–2030 đạt mức nào?',
      [
        'Từ 10%/năm trở lên.',
        'Khoảng 4% – 5%/năm.',
        'Khoảng 6,5% – 7%/năm.',
        'Dưới 6%/năm.'
      ],
      0,
      'Đại hội XIV đặt mục tiêu tăng trưởng bứt phá hai con số: GDP bình quân giai đoạn 2026–2030 từ 10%/năm trở lên.',
      'dh14'
    ],
    [
      'Nhà nước học',
      'Nhận biết',
      'Theo định hướng chỉ tiêu tại Đại hội XIV, GDP bình quân đầu người của Việt Nam đến năm 2030 phấn đấu đạt khoảng bao nhiêu?',
      [
        'Khoảng 8.500 USD/năm.',
        'Khoảng 3.200 USD/năm.',
        'Khoảng 5.000 USD/năm.',
        'Khoảng 18.000 USD/năm.'
      ],
      0,
      'Văn kiện Đại hội XIV định hướng GDP bình quân đầu người đến năm 2030 đạt khoảng 8.500 USD/năm.',
      'dh14'
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Tinh thần hành động được Đại hội XIV nhấn mạnh trong khâu tổ chức thực hiện nghị quyết là gì?',
      [
        'Nói là làm, làm ngay, làm đúng, làm quyết liệt, làm hiệu quả.',
        'Chỉ ban hành nghị quyết định hướng chung, không cần kiểm tra tiến độ.',
        'Chờ đầy đủ điều kiện thuận lợi mới bắt đầu thực hiện.',
        'Giao trách nhiệm tập thể chung chung, không gắn trách nhiệm người đứng đầu.'
      ],
      0,
      'Đại hội XIV đề cao tính hành động thực chất, chuyển mạnh từ "chủ trương đúng" sang "tổ chức thực hiện hiệu quả" với phương châm "nói là làm, làm ngay, làm đúng, làm quyết liệt, làm hiệu quả".',
      'dh14'
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Ba đột phá chiến lược tiếp tục được Đại hội XIV tập trung tháo gỡ điểm nghẽn, tạo động lực bứt phá giai đoạn 2026–2030 là:',
      [
        'Thể chế, hạ tầng chiến lược và nguồn nhân lực chất lượng cao.',
        'Khai thác tài nguyên thô, tăng biên chế hành chính và mở rộng bao cấp.',
        'Giảm đầu tư khoa học công nghệ và hạn chế chuyển đổi số.',
        'Đóng cửa thị trường vốn và dừng hội nhập quốc tế.'
      ],
      0,
      'Ba đột phá chiến lược (thể chế – hạ tầng – nhân lực chất lượng cao) gắn với khoa học công nghệ, đổi mới sáng tạo và chuyển đổi số là động lực cốt lõi để đạt mục tiêu tăng trưởng cao.',
      'dh14'
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Trong Văn kiện Đại hội XIV, khái niệm "giữ vững tự chủ chiến lược" có ý nghĩa gì?',
      [
        'Nâng cao nội lực, bản lĩnh độc lập tự chủ, chủ động thích ứng và tự tin trong hội nhập quốc tế, giữ vững môi trường hòa bình để phát triển nhanh và bền vững.',
        'Từ chối mọi quan hệ đối ngoại và thương mại quốc tế.',
        'Chỉ phụ thuộc vào một đối tác kinh tế duy nhất.',
        'Tạm dừng đổi mới sáng tạo trong nước.'
      ],
      0,
      'Tự chủ chiến lược giúp Việt Nam vừa phát huy tối đa sức mạnh nội sinh vừa hội nhập quốc tế sâu rộng, chủ động ứng phó biến động địa chính trị toàn cầu.',
      'dh14'
    ],
    [
      'Pháp luật học',
      'Vận dụng',
      'Đối với ngành Công an nhân dân, yêu cầu "đột phá, kỷ cương" theo tinh thần Đại hội XIV đòi hỏi người chiến sĩ VB2 CAND phải rèn luyện điều gì?',
      [
        'Bản lĩnh chính trị vững vàng, thượng tôn pháp luật, liêm chính, thành thạo chuyển đổi số và công nghệ hiện đại, hết lòng phụng sự Nhân dân.',
        'Chỉ cần sức khỏe thể chất, không cần kiến thức pháp luật và công nghệ.',
        'Giải quyết công việc theo cảm tính cá nhân để nhanh gọn.',
        'Hạn chế học tập nâng cao trình độ ngoại ngữ và dữ liệu số.'
      ],
      0,
      'Xây dựng lực lượng CAND chính quy, tinh nhuệ, hiện đại gắn chặt với yêu cầu kỷ cương pháp luật, liêm chính công vụ và năng lực làm chủ khoa học – công nghệ.',
      'dh14'
    ],
    [
      'Nhà nước học',
      'Vận dụng',
      'Khi làm bài thi phân biệt phương châm Đại hội XIII và Đại hội XIV, từ nào được THAY THẾ để nhấn mạnh bước ngoặt phát triển mới?',
      [
        'Chữ "Sáng tạo" (ĐH XIII) được nhấn mạnh chuyển thành chữ "Đột phá" (ĐH XIV).',
        'Chữ "Đoàn kết" được bỏ khỏi phương châm ĐH XIV.',
        'Chữ "Kỷ cương" bị thay bằng "Tự do".',
        'Chữ "Phát triển" bị thay bằng "Ổn định".'
      ],
      0,
      'Mẹo nhớ cực nhanh: ĐH XIII = "Đoàn kết – Dân chủ – Kỷ cương – Sáng tạo – Phát triển"; ĐH XIV = "Đoàn kết – Dân chủ – Kỷ cương – ĐỘT PHÁ – Phát triển".',
      'dh14'
    ],

    // ==================== LUẬT BAN HÀNH VBQPPL 64/2025 & 87/2025 (6 câu) ====================
    [
      'Pháp luật học',
      'Nhận biết',
      'Luật Ban hành văn bản quy phạm pháp luật số 64/2025/QH15 được Quốc hội thông qua và có hiệu lực thi hành từ thời điểm nào?',
      [
        'Thông qua ngày 19/02/2025, có hiệu lực từ ngày 01/04/2025.',
        'Thông qua năm 2015, có hiệu lực từ 01/01/2016.',
        'Thông qua ngày 01/01/2026, chưa có hiệu lực.',
        'Thông qua ngày 30/04/2025, có hiệu lực từ 01/01/2027.'
      ],
      0,
      'Luật 64/2025/QH15 (gồm 9 chương, 72 điều) được thông qua ngày 19/02/2025, có hiệu lực từ 01/04/2025; sau đó được sửa đổi bởi Luật 87/2025/QH15 (thông qua 25/06/2025, hiệu lực 01/07/2025).',
      'vbqppl'
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Theo Điều 4 Luật Ban hành VBQPPL 2025 (được sửa đổi bởi Luật số 87/2025/QH15, hiệu lực 01/07/2025), hình thức VBQPPL của CHÍNH PHỦ gồm những loại nào?',
      [
        'Nghị định và Nghị quyết (bên cạnh nghị quyết liên tịch giữa Chính phủ với Đoàn Chủ tịch UBTƯ MTTQ VN).',
        'Chỉ duy nhất Nghị định.',
        'Pháp lệnh và Thông tư.',
        'Luật và Bộ luật.'
      ],
      0,
      'Điểm mới quan trọng của Luật 2025: bổ sung hình thức "Nghị quyết của Chính phủ" vào hệ thống VBQPPL bên cạnh Nghị định.',
      'vbqppl'
    ],
    [
      'Pháp luật học',
      'Nhận biết',
      'Theo Luật Ban hành VBQPPL năm 2025, hình thức VBQPPL do Tổng Kiểm toán nhà nước ban hành được đổi từ "Quyết định" sang hình thức nào?',
      [
        'Thông tư.',
        'Nghị quyết.',
        'Pháp lệnh.',
        'Lệnh.'
      ],
      0,
      'Luật 64/2025/QH15 chuẩn hóa hình thức VBQPPL của Tổng Kiểm toán nhà nước thành "Thông tư", đồng bộ với Bộ trưởng, Chánh án TANDTC và Viện trưởng VKSNDTC.',
      'vbqppl'
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'So sánh ĐIỂM KHÁC NHAU quan trọng về thẩm quyền ban hành VBQPPL ở địa phương giữa bản gốc Luật 64/2025 (tháng 2/2025) và bản sửa đổi Luật 87/2025 (hiệu lực 01/07/2025):',
      [
        'Luật 87/2025 BỎ cấp huyện, BỔ SUNG trở lại cấp xã (NQ HĐND cấp xã & QĐ UBND cấp xã) và BỔ SUNG Quyết định của Chủ tịch UBND cấp tỉnh (tổng 15 khoản tại Điều 4).',
        'Luật 87/2025 bỏ toàn bộ VBQPPL cấp tỉnh.',
        'Luật 87/2025 khôi phục cấp huyện và bỏ cấp xã.',
        'Hai luật hoàn toàn không khác nhau ở Điều 4.'
      ],
      0,
      'Bẫy cực hay ra thi! Bản 64/2025 ban đầu bỏ cấp xã; nhưng sau khi Hiến pháp sửa đổi (NQ 203/2025) thiết lập CQĐP 2 cấp, Luật 87/2025 (hiệu lực 01/7/2025) đã BỎ cấp huyện, BỔ SUNG cấp xã và Quyết định Chủ tịch UBND cấp tỉnh.',
      'vbqppl'
    ],
    [
      'Pháp luật học',
      'Nhận biết',
      'Chủ thể cá nhân MỚI nào ở địa phương được bổ sung thẩm quyền ban hành "Quyết định" là VBQPPL tại Điều 4 Luật 87/2025/QH15?',
      [
        'Chủ tịch Ủy ban nhân dân cấp tỉnh.',
        'Chủ tịch Ủy ban nhân dân cấp xã.',
        'Chánh văn phòng HĐND cấp tỉnh.',
        'Giám đốc công an xã.'
      ],
      0,
      'Khoản 12 Điều 4 Luật VBQPPL (sửa đổi bởi Luật 87/2025/QH15) bổ sung Quyết định của Chủ tịch UBND cấp tỉnh là VBQPPL để điều hành, phân cấp và phối hợp hoạt động.',
      'vbqppl'
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Theo Điều 4 Luật Ban hành VBQPPL (sau sửa đổi bởi Luật 87/2025/QH15), cơ quan nào ở cấp cơ sở có quyền ban hành Nghị quyết và Quyết định là VBQPPL?',
      [
        'Hội đồng nhân dân cấp xã (ban hành Nghị quyết) và Ủy ban nhân dân cấp xã (ban hành Quyết định) tại xã, phường, đặc khu trực thuộc cấp tỉnh.',
        'Hội đồng nhân dân và Ủy ban nhân dân cấp huyện.',
        'Trưởng thôn và Tổ trưởng tổ dân phố.',
        'Công an xã và Trạm y tế xã.'
      ],
      0,
      'Từ 01/07/2025, trong mô hình chính quyền địa phương 2 cấp, HĐND xã/phường/đặc khu ban hành Nghị quyết và UBND cấp xã ban hành Quyết định quy phạm pháp luật theo thẩm quyền.',
      'vbqppl'
    ],

    // ==================== HIẾN PHÁP 2013 (SỬA ĐỔI NQ 203/2025) & NQ 66-NQ/TW (6 câu) ====================
    [
      'Nhà nước học',
      'Nhận biết',
      'Nghị quyết số 203/2025/QH15 của Quốc hội sửa đổi, bổ sung một số điều của Hiến pháp năm 2013 nhằm tạo cơ sở hiến định trọng tâm cho mô hình tổ chức nào?',
      [
        'Chính quyền địa phương 2 cấp (cấp tỉnh và cấp xã/phường/đặc khu), kết thúc hoạt động của đơn vị hành chính cấp huyện.',
        'Chính quyền địa phương 4 cấp.',
        'Nhà nước liên bang.',
        'Chế độ quân chủ lập hiến.'
      ],
      0,
      'NQ 203/2025/QH15 sửa đổi các điều khoản then chốt của Hiến pháp 2013 để hiến định hóa mô hình chính quyền địa phương 2 cấp và tinh gọn hệ thống chính trị.',
      'hp_nq66'
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Theo Hiến pháp 2013 (sửa đổi năm 2025), cơ quan nào là cơ quan đại biểu cao nhất của Nhân dân, cơ quan quyền lực nhà nước cao nhất của nước CHXHCN Việt Nam?',
      [
        'Quốc hội.',
        'Chính phủ.',
        'Tòa án nhân dân tối cao.',
        'Viện kiểm sát nhân dân tối cao.'
      ],
      0,
      'Điều 69 Hiến pháp 2013 quy định Quốc hội thực hiện quyền lập hiến, quyền lập pháp, quyết định các vấn đề quan trọng của đất nước và giám sát tối cao đối với hoạt động của Nhà nước.',
      'hp_nq66'
    ],
    [
      'Pháp luật học',
      'Thông hiểu',
      'Điểm đột phá trong Nghị quyết số 66-NQ/TW (30/4/2025) về vai trò của công tác xây dựng và thi hành pháp luật là gì?',
      [
        'Xác định đây là "đột phá của đột phá" trong hoàn thiện thể chế phát triển đất nước trong kỷ nguyên mới.',
        'Xếp công tác pháp luật ở vị trí thứ yếu sau thủ tục hành chính.',
        'Tạm dừng hoàn toàn việc sửa đổi luật đến năm 2030.',
        'Chỉ chú trọng ban hành luật mà không cần tổ chức thi hành.'
      ],
      0,
      'NQ 66-NQ/TW khẳng định xây dựng và thi hành pháp luật là "đột phá của đột phá", phải gắn chặt giữa lập pháp và tổ chức thi hành nghiêm minh.',
      'hp_nq66'
    ],
    [
      'Pháp luật học',
      'Nhận biết',
      'Ghi nhớ bộ 4 mốc năm mục tiêu của Nghị quyết số 66-NQ/TW (30/4/2025) theo thứ tự đúng:',
      [
        '2025 (tháo gỡ điểm nghẽn) → 2027 (đồng bộ bộ máy mới) → 2028 (môi trường đầu tư top 3 ASEAN) → 2045 (chuẩn mực quốc tế).',
        '2025 (top 3 ASEAN) → 2028 (tháo gỡ điểm nghẽn) → 2030 (chuẩn mực 2045).',
        '2026 (bỏ hết nghị định) → 2030 (chấm dứt thi hành luật).',
        '2027 (top 1 thế giới) → 2045 (bỏ cấp tỉnh).'
      ],
      0,
      'Công thức nhớ nhanh 4 mốc NQ 66-NQ/TW: 2025 Gỡ nghẽn – 2027 Đồng bộ bộ máy – 2028 Top 3 ASEAN – 2045 Tiệm cận chuẩn mực quốc tế.',
      'hp_nq66'
    ],
    [
      'Pháp luật học',
      'Vận dụng',
      'Bốn văn kiện trụ cột định hình thể chế & pháp quyền Việt Nam giai đoạn mới mà thí sinh VB2 CAND cần nắm xuyên suốt là:',
      [
        'Hiến pháp 2013 (sửa đổi NQ 203/2025), NQ 27-NQ/TW (2022), Luật VBQPPL 2025 (64 & 87/2025) và NQ 66-NQ/TW (2025) gắn với Văn kiện Đại hội XIV (2026).',
        'Chỉ cần học một mình Hiến pháp năm 1946.',
        'Chỉ cần học điều lệ nội bộ của một doanh nghiệp.',
        'Bỏ qua toàn bộ các văn bản ban hành sau năm 2020.'
      ],
      0,
      'Các văn kiện này hợp thành một trục logic nhất quán: Hiến pháp (khung tối cao) → NQ 27 (Nhà nước pháp quyền) → Luật VBQPPL 2025 (công cụ lập pháp) → NQ 66 (đột phá thể chế) → ĐH XIV (kỷ nguyên vươn mình).',
      'hp_nq66'
    ],
    [
      'Nhà nước học',
      'Thông hiểu',
      'Theo Hiến pháp 2013 (Điều 4), Đảng Cộng sản Việt Nam gắn bó mật thiết với Nhân dân, phục vụ Nhân dân, chịu sự giám sát của Nhân dân và hoạt động trong khuôn khổ nào?',
      [
        'Hoạt động trong khuôn khổ Hiến pháp và pháp luật.',
        'Đứng trên Hiến pháp và không chịu trách nhiệm trước Nhân dân.',
        'Chỉ hoạt động theo quy ước nội bộ, tách rời pháp luật.',
        'Chỉ chịu sự giám sát của các tổ chức quốc tế.'
      ],
      0,
      'Khoản 3 Điều 4 Hiến pháp 2013 quy định rõ: Các tổ chức của Đảng và đảng viên Đảng Cộng sản Việt Nam hoạt động trong khuôn khổ Hiến pháp và pháp luật.',
      'hp_nq66'
    ]
  ];

  window.CA4_DOCS_2025_2026_EXTRA = rows.map(function (r) {
    return {
      topic: r[0],
      level: r[1],
      prompt: r[2],
      options: r[3],
      answer: r[4],
      explanation: r[5],
      docTag: r[6],
      is2025Update: true
    };
  });
})();
